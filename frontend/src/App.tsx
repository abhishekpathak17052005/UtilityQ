import { lazy, Suspense, useLayoutEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, Route, Switch, useLocation } from "wouter";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/views/NotFound";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";
import AdminDashboard from "./views/AdminDashboard";
import { trpc } from "@/lib/trpc";
import { useScopedOrganizationId } from "@/lib/orgScope";
import type { BackendStatus } from "@/lib/backendService";
import {
  AuthProvider,
  roleHasPermission,
  useAuth,
  type ClientPermission,
  type ClientRole,
} from "@/contexts/AuthContext";
import { Loader2, Lock, ShieldAlert } from "lucide-react";
import { LoadingScreen } from "@/components/LoadingScreen";
import { AnalyticsTracker } from "@/components/AnalyticsTracker";
import { FeedbackWidget } from "@/components/FeedbackWidget";
import type {
  ReportingPeriod,
  Consultant,
  ConsultantFormValues,
  TimeEntry,
  TimeEntryFormValues,
  TimeEntryStatus,
  Client,
  Project,
  CurrencyCode,
  Retainer,
  RetainerFormValues,
} from "@/types";

const Home = lazy(() => import("./views/Home"));
const Consultants = lazy(() => import("./views/Consultants"));
const TimeTracking = lazy(() => import("./views/TimeTracking"));
const Utilization = lazy(() => import("./views/Utilization"));
const RevenueAnalytics = lazy(() => import("./views/RevenueAnalytics"));
const ClientsProjects = lazy(() => import("./views/ClientsProjects"));
const Alerts = lazy(() => import("./views/Alerts"));
const Retainers = lazy(() => import("./views/Retainers"));
const Invoices = lazy(() => import("./views/Invoices"));
const Expenses = lazy(() => import("./views/Expenses"));
const Reports = lazy(() => import("./views/Reports"));
const Settings = lazy(() => import("./views/Settings"));
const Pricing = lazy(() => import("./views/Pricing"));
const Superadmin = lazy(() => import("./views/Superadmin"));
const LandingPage = lazy(() => import("./views/LandingPage"));
const OnboardingPage = lazy(() =>
  import("./views/OnboardingPage").then(module => ({
    default: module.OnboardingPage,
  }))
);
const PendingApprovalView = lazy(() =>
  import("./views/PendingApprovalView").then(module => ({
    default: module.PendingApprovalView,
  }))
);
const PublicInfoPage = lazy(() => import("./views/PublicInfoPage"));

const REFERENCE_STALE_TIME = 60_000;
const directoryRoutes = new Set([
  "/consultants",
  "/time-tracking",
  "/approvals",
  "/clients-projects",
  "/clients",
  "/projects",
  "/retainers",
  "/invoices",
  "/expenses",
  "/revenue",
  "/reports",
]);
const consultantRoutes = new Set([
  "/consultants",
  "/time-tracking",
  "/approvals",
  "/utilization",
  "/revenue",
  "/expenses",
  "/reports",
  "/settings",
]);

interface RouterProps {
  period: ReportingPeriod;
  onPeriodChange: (period: ReportingPeriod) => void;
  consultants: Consultant[];
  clients: Client[];
  projects: Project[];
  retainers: Retainer[];
  backendStatus: BackendStatus;
  onCreateConsultant: (values: ConsultantFormValues) => Promise<void>;
  onUpdateConsultant: (
    id: string,
    values: ConsultantFormValues
  ) => Promise<void>;
  onDeactivateConsultant: (id: string) => Promise<void>;
  onCreateClient: (data: {
    clientCode: string;
    name: string;
    status: "Active" | "Inactive";
    defaultCurrency: CurrencyCode;
  }) => Promise<void>;
  onUpdateClient: (
    id: string,
    data: {
      clientCode: string;
      name: string;
      status: "Active" | "Inactive";
      defaultCurrency: CurrencyCode;
    }
  ) => Promise<void>;
  onCreateProject: (data: {
    clientId: string;
    name: string;
    status: "Active" | "On hold" | "Closed";
    billingCurrency: CurrencyCode;
    startDate?: string | null;
    endDate?: string | null;
  }) => Promise<void>;
  onUpdateProject: (
    id: string,
    data: {
      clientId: string;
      name: string;
      status: "Active" | "On hold" | "Closed";
      billingCurrency: CurrencyCode;
      startDate?: string | null;
      endDate?: string | null;
    }
  ) => Promise<void>;
  onTimeEntryCreate: (values: TimeEntryFormValues) => Promise<TimeEntry>;
  onTimeEntryUpdate: (
    id: string,
    values: TimeEntryFormValues
  ) => Promise<TimeEntry>;
  onTimeEntryTransition: (
    id: string,
    nextStatus: TimeEntryStatus,
    rejectionReason?: string
  ) => Promise<string | null>;
  onCreateRetainer: (values: RetainerFormValues) => Promise<void>;
  onUpdateRetainer: (id: string, values: RetainerFormValues) => Promise<void>;
  onActivateRetainer: (id: string) => Promise<void>;
  onTerminateRetainer: (id: string) => Promise<void>;
  onRetry: () => void;
}

function CanonicalRouteRedirect({ to }: { to: string }) {
  const [location, setLocation] = useLocation();
  useLayoutEffect(() => {
    if (location === "/") {
      setLocation(to, { replace: true });
    }
  }, [location, setLocation, to]);
  return null;
}

function SubscriptionActivationRedirect() {
  const [location, setLocation] = useLocation();
  useLayoutEffect(() => {
    if (location !== "/pricing") {
      setLocation("/pricing", { replace: true });
    }
  }, [location, setLocation]);
  return <LoadingScreen message="Redirecting to workspace activation" />;
}

function ProtectedView({
  permission,
  disallowRoles,
  requireOrganizationScope = false,
  children,
}: {
  permission?: ClientPermission;
  disallowRoles?: ClientRole[];
  requireOrganizationScope?: boolean;
  children: React.ReactNode;
}) {
  const { user, loading, can, isActive } = useAuth();
  const shouldCheckSubscription = Boolean(
    isActive &&
      user?.organizationId &&
      user.role !== "superadmin" &&
      permission !== "platform.manage"
  );
  const subscriptionQuery = trpc.billing.currentSubscription.useQuery(
    undefined,
    {
      enabled: shouldCheckSubscription,
      retry: false,
      staleTime: 120_000,
    }
  );

  if (loading) {
    return (
      <div
        className="landing-container"
        style={{ minHeight: "100vh", display: "grid", placeItems: "center" }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "10px",
            color: "#38BDF8",
          }}
        >
          <Loader2 size={24} className="spin" />
          <span>Verifying session...</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div
        className="landing-container"
        style={{
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          padding: "20px",
        }}
      >
        <div
          className="auth-modal-card"
          style={{
            textAlign: "center",
            maxWidth: "460px",
            background: "#FFFFFF",
            border: "1px solid #D1E4DD",
            borderRadius: "20px",
            padding: "36px 32px",
            boxShadow: "0 24px 56px -24px rgba(4, 73, 53, 0.22)",
          }}
        >
          <div
            style={{
              width: "52px",
              height: "52px",
              borderRadius: "14px",
              background: "#ECFDF5",
              border: "1px solid #A7F3D0",
              color: "#047857",
              display: "grid",
              placeItems: "center",
              margin: "0 auto 18px",
            }}
          >
            <Lock size={24} />
          </div>
          <h3
            style={{
              fontSize: "22px",
              fontWeight: 800,
              color: "#0F172A",
              letterSpacing: "-0.025em",
              marginBottom: "10px",
            }}
          >
            Sign in required
          </h3>
          <p
            style={{
              color: "#475569",
              fontSize: "14px",
              lineHeight: "1.6",
              marginBottom: "24px",
            }}
          >
            This workspace page is protected. Sign in to access your
            organization dashboard, or return to the homepage.
          </p>
          <div style={{ display: "grid", gap: "10px" }}>
            <Link
              href="/?auth=login"
              className="btn-auth-submit"
              style={{
                display: "inline-flex",
                width: "100%",
                justifyContent: "center",
                textDecoration: "none",
              }}
            >
              Sign in to UtilityQ
            </Link>
            <Link
              href="/"
              style={{
                display: "inline-flex",
                width: "100%",
                justifyContent: "center",
                padding: "10px 16px",
                borderRadius: "10px",
                border: "1px solid #CBD5E1",
                color: "#334155",
                fontSize: "13.5px",
                fontWeight: 650,
                textDecoration: "none",
              }}
            >
              Back to Home
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (
    user.role !== "superadmin" &&
    (user.membershipStatus === "pending" ||
      user.membershipStatus === "rejected")
  ) {
    return <PendingApprovalView />;
  }

  if (user.role !== "superadmin" && user.membershipStatus === "unassigned") {
    return <OnboardingPage />;
  }

  // UQ-020: Unscoped platform Superadmins cannot access organization-level financial/tenant routes.
  if (
    requireOrganizationScope &&
    user.role === "superadmin" &&
    !user.organizationId
  ) {
    return (
      <div
        role="alert"
        style={{
          padding: "60px 24px",
          textAlign: "center",
          maxWidth: "560px",
          margin: "40px auto",
        }}
      >
        <CanonicalRouteRedirect to="/superadmin" />
        <div
          style={{
            width: "52px",
            height: "52px",
            borderRadius: "14px",
            background: "rgba(239, 68, 68, 0.12)",
            color: "#EF4444",
            display: "grid",
            placeItems: "center",
            margin: "0 auto 16px",
          }}
        >
          <ShieldAlert size={28} />
        </div>
        <h2 style={{ fontSize: "22px", fontWeight: 800, margin: "0 0 8px" }}>
          Organization Scope Required
        </h2>
        <p style={{ color: "#64748B", fontSize: "14px", lineHeight: 1.6 }}>
          Platform Superadmin accounts cannot access tenant financial or
          operational pages without an active organization context. Redirecting
          to the Superadmin Console…
        </p>
      </div>
    );
  }

  if (!isActive) {
    return (
      <div
        style={{
          padding: "60px 24px",
          textAlign: "center",
          maxWidth: "560px",
          margin: "40px auto",
        }}
      >
        <div
          style={{
            width: "52px",
            height: "52px",
            borderRadius: "14px",
            background: "rgba(239, 68, 68, 0.12)",
            color: "#EF4444",
            display: "grid",
            placeItems: "center",
            margin: "0 auto 16px",
          }}
        >
          <ShieldAlert size={28} />
        </div>
        <h2
          style={{
            fontSize: "22px",
            fontWeight: 800,
            color: "#0F172A",
            marginBottom: "8px",
          }}
        >
          Account Disabled
        </h2>
        <p style={{ color: "#64748B", fontSize: "14px", lineHeight: "1.5" }}>
          Your account is disabled. Contact your organization administrator to
          restore access.
        </p>
      </div>
    );
  }

  if (
    shouldCheckSubscription &&
    subscriptionQuery.isLoading &&
    !subscriptionQuery.data
  ) {
    return <LoadingScreen message="Verifying organization subscription" />;
  }

  if (shouldCheckSubscription && subscriptionQuery.data?.isPendingActivation) {
    return <SubscriptionActivationRedirect />;
  }

  if (
    (permission && !can(permission)) ||
    (disallowRoles && disallowRoles.includes(user.role))
  ) {
    return (
      <div
        style={{
          padding: "60px 24px",
          textAlign: "center",
          maxWidth: "560px",
          margin: "40px auto",
        }}
      >
        <div
          style={{
            width: "52px",
            height: "52px",
            borderRadius: "14px",
            background: "rgba(239, 68, 68, 0.12)",
            color: "#EF4444",
            display: "grid",
            placeItems: "center",
            margin: "0 auto 16px",
          }}
        >
          <ShieldAlert size={28} />
        </div>
        <h2
          style={{
            fontSize: "22px",
            fontWeight: 800,
            color: "#0F172A",
            marginBottom: "8px",
          }}
        >
          Access Restricted
        </h2>
        <p
          style={{
            color: "#64748B",
            fontSize: "14px",
            lineHeight: "1.5",
            marginBottom: "24px",
          }}
        >
          Your assigned role (<strong>{user.role}</strong>) does not have
          permission to view or manage this section.
        </p>
        <Link
          href="/"
          className="btn-auth-submit"
          style={{ display: "inline-flex", padding: "10px 24px" }}
        >
          Back to Dashboard
        </Link>
      </div>
    );
  }

  return <>{children}</>;
}

function Router({
  period,
  onPeriodChange,
  consultants,
  clients,
  projects,
  retainers,
  backendStatus,
  onCreateConsultant,
  onUpdateConsultant,
  onDeactivateConsultant,
  onCreateClient,
  onUpdateClient,
  onCreateProject,
  onUpdateProject,
  onTimeEntryCreate,
  onTimeEntryUpdate,
  onTimeEntryTransition,
  onCreateRetainer,
  onUpdateRetainer,
  onActivateRetainer,
  onTerminateRetainer,
  onRetry,
}: RouterProps) {
  const { user, loading } = useAuth();
  const [scopedOrgId] = useScopedOrganizationId();
  const timeTrackingProps = {
    period,
    onPeriodChange,
    consultants,
    clients,
    projects,
    backendStatus,
    onCreate: onTimeEntryCreate,
    onUpdate: onTimeEntryUpdate,
    onTransition: onTimeEntryTransition,
    onRetry,
  };
  const clientsProjectsProps = {
    period,
    onPeriodChange,
    clients,
    projects,
    backendStatus,
    onCreateClient,
    onUpdateClient,
    onCreateProject,
    onUpdateProject,
    onRetry,
  };

  return (
    <Switch>
      <Route path="/landing">{() => <LandingPage />}</Route>
      <Route path="/welcome">{() => <LandingPage />}</Route>
      <Route path="/pricing">
        {() => <Pricing period={period} onPeriodChange={onPeriodChange} />}
      </Route>
      <Route path="/onboarding">{() => <OnboardingPage />}</Route>
      <Route path="/pending">{() => <PendingApprovalView />}</Route>
      <Route path="/services/:slug?">
        {params => (
          <PublicInfoPage category="services" defaultSlug={params.slug} />
        )}
      </Route>
      <Route path="/resources/:slug?">
        {params => (
          <PublicInfoPage category="resources" defaultSlug={params.slug} />
        )}
      </Route>
      <Route path="/">
        {() => {
          if (loading) {
            return <LoadingScreen message="Loading your workspace" />;
          }
          if (!user) {
            return <LandingPage />;
          }
          if (
            user.role !== "superadmin" &&
            (user.membershipStatus === "pending" ||
              user.membershipStatus === "rejected")
          ) {
            return <PendingApprovalView />;
          }
          if (
            user.role !== "superadmin" &&
            user.membershipStatus === "unassigned"
          ) {
            return <OnboardingPage />;
          }
          if (user.role === "superadmin" && !scopedOrgId) {
            return (
              <ProtectedView permission="platform.manage">
                <CanonicalRouteRedirect to="/superadmin" />
                <Superadmin period={period} onPeriodChange={onPeriodChange} />
              </ProtectedView>
            );
          }
          if (user.role === "admin" || user.role === "superadmin") {
            return (
              <ProtectedView permission="users.manage">
                <CanonicalRouteRedirect to="/admin" />
                <AdminDashboard
                  period={period}
                  onPeriodChange={onPeriodChange}
                />
              </ProtectedView>
            );
          }
          return (
            <ProtectedView>
              <Home
                period={period}
                onPeriodChange={onPeriodChange}
                consultants={consultants}
                backendStatus={backendStatus}
                onRetry={onRetry}
              />
            </ProtectedView>
          );
        }}
      </Route>
      <Route path="/admin">
        {() => (
          <ProtectedView permission="users.manage">
            <AdminDashboard period={period} onPeriodChange={onPeriodChange} />
          </ProtectedView>
        )}
      </Route>
      <Route path="/overview">
        {() => (
          <ProtectedView>
            <Home
              period={period}
              onPeriodChange={onPeriodChange}
              consultants={consultants}
              backendStatus={backendStatus}
              onRetry={onRetry}
            />
          </ProtectedView>
        )}
      </Route>
      <Route path="/consultants">
        {() => (
          <ProtectedView
            permission="consultants.read"
            disallowRoles={["consultant"]}
          >
            <Consultants
              period={period}
              onPeriodChange={onPeriodChange}
              records={consultants}
              clients={clients}
              projects={projects}
              backendStatus={backendStatus}
              onCreate={onCreateConsultant}
              onUpdate={onUpdateConsultant}
              onDeactivate={onDeactivateConsultant}
              onRetry={onRetry}
            />
          </ProtectedView>
        )}
      </Route>
      <Route path="/time-tracking">
        {() => (
          <ProtectedView permission="time.read">
            <TimeTracking {...timeTrackingProps} />
          </ProtectedView>
        )}
      </Route>
      <Route path="/approvals">
        {() => (
          <ProtectedView permission="billing.approve" requireOrganizationScope>
            <TimeTracking
              key="approvals"
              {...timeTrackingProps}
              view="approvals"
            />
          </ProtectedView>
        )}
      </Route>
      <Route path="/utilization">
        {() => (
          <ProtectedView permission="metrics.utilization" requireOrganizationScope>
            <Utilization
              period={period}
              onPeriodChange={onPeriodChange}
              consultants={consultants}
              backendStatus={backendStatus}
              onRetry={onRetry}
            />
          </ProtectedView>
        )}
      </Route>
      <Route path="/revenue">
        {() => (
          <ProtectedView permission="metrics.financial" requireOrganizationScope>
            <RevenueAnalytics
              period={period}
              onPeriodChange={onPeriodChange}
              consultants={consultants}
              clients={clients}
              projects={projects}
              backendStatus={backendStatus}
              onRetry={onRetry}
            />
          </ProtectedView>
        )}
      </Route>
      <Route path="/clients-projects">
        {() => (
          <ProtectedView permission="clients.read" requireOrganizationScope>
            <ClientsProjects {...clientsProjectsProps} />
          </ProtectedView>
        )}
      </Route>
      <Route path="/clients">
        {() => (
          <ProtectedView permission="clients.read" requireOrganizationScope>
            <ClientsProjects {...clientsProjectsProps} initialTab="clients" />
          </ProtectedView>
        )}
      </Route>
      <Route path="/projects">
        {() => (
          <ProtectedView permission="projects.read" requireOrganizationScope>
            <ClientsProjects {...clientsProjectsProps} initialTab="projects" />
          </ProtectedView>
        )}
      </Route>
      <Route path="/alerts">
        {() => (
          <ProtectedView permission="clients.read" requireOrganizationScope>
            <Alerts period={period} onPeriodChange={onPeriodChange} />
          </ProtectedView>
        )}
      </Route>
      <Route path="/retainers">
        {() => (
          <ProtectedView
            permission="clients.read"
            disallowRoles={["admin"]}
            requireOrganizationScope
          >
            <Retainers
              period={period}
              onPeriodChange={onPeriodChange}
              retainers={retainers}
              clients={clients}
              projects={projects}
              backendStatus={backendStatus}
              onCreate={onCreateRetainer}
              onUpdate={onUpdateRetainer}
              onActivate={onActivateRetainer}
              onTerminate={onTerminateRetainer}
              onRetry={onRetry}
            />
          </ProtectedView>
        )}
      </Route>
      <Route path="/invoices">
        {() => (
          <ProtectedView permission="invoices.read" requireOrganizationScope>
            <Invoices
              period={period}
              onPeriodChange={onPeriodChange}
              clients={clients}
              projects={projects}
            />
          </ProtectedView>
        )}
      </Route>
      <Route path="/expenses">
        {() => (
          <ProtectedView permission="expenses.read" requireOrganizationScope>
            <Expenses
              period={period}
              onPeriodChange={onPeriodChange}
              consultants={consultants}
              clients={clients}
              projects={projects}
            />
          </ProtectedView>
        )}
      </Route>
      <Route path="/reports">
        {() => (
          <ProtectedView
            permission="time.read"
            disallowRoles={["consultant"]}
            requireOrganizationScope
          >
            <Reports
              period={period}
              onPeriodChange={onPeriodChange}
              consultants={consultants}
              clients={clients}
              projects={projects}
              backendStatus={backendStatus}
              onRetry={onRetry}
            />
          </ProtectedView>
        )}
      </Route>
      <Route path="/superadmin">
        {() => (
          <ProtectedView permission="platform.manage">
            <Superadmin period={period} onPeriodChange={onPeriodChange} />
          </ProtectedView>
        )}
      </Route>
      <Route path="/settings">
        {() => (
          <ProtectedView>
            <Settings
              period={period}
              onPeriodChange={onPeriodChange}
              consultants={consultants}
            />
          </ProtectedView>
        )}
      </Route>
      <Route path="/404" component={NotFound} />
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  const [period, setPeriod] = useState<ReportingPeriod>("this-month");
  const [location] = useLocation();
  useLayoutEffect(() => {
    window.scrollTo({ left: 0, top: 0, behavior: "instant" });
  }, [location]);
  const queryClient = useQueryClient();
  const utils = trpc.useUtils();
  const authQuery = trpc.auth.me.useQuery(undefined, {
    retry: false,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
  const logoutMutation = trpc.auth.logout.useMutation();

  const role = authQuery.data?.role;
  const isActiveMember = Boolean(
    authQuery.data &&
      authQuery.data.status !== "disabled" &&
      (!authQuery.data.membershipStatus ||
        authQuery.data.membershipStatus === "active")
  );
  const workspaceSubQuery = trpc.billing.currentSubscription.useQuery(
    undefined,
    {
      enabled: Boolean(isActiveMember && authQuery.data?.organizationId),
      retry: false,
      staleTime: 120_000,
    }
  );
  const workspaceSubscriptionReady =
    !authQuery.data?.organizationId ||
    authQuery.data.role === "superadmin" ||
    Boolean(
      workspaceSubQuery.data && !workspaceSubQuery.data.isPendingActivation
    );
  const isConsultant = role === "consultant";
  const route = location.replace(/\/+$/, "") || "/";
  const usesOverview =
    route === "/overview" ||
    (route === "/" && role !== "admin" && role !== "superadmin");
  const usesDirectory = directoryRoutes.has(route);
  const usesWorkOptions =
    isActiveMember &&
    workspaceSubscriptionReady &&
    isConsultant &&
    route === "/expenses";
  const canViewFinancials =
    isActiveMember &&
    workspaceSubscriptionReady &&
    roleHasPermission(role, "metrics.financial");
  const canReadConsultants =
    isActiveMember &&
    workspaceSubscriptionReady &&
    (usesOverview || consultantRoutes.has(route)) &&
    roleHasPermission(role, "consultants.read");
  const canReadClients =
    isActiveMember &&
    workspaceSubscriptionReady &&
    usesDirectory &&
    roleHasPermission(role, "clients.read");
  const canReadProjects =
    isActiveMember &&
    workspaceSubscriptionReady &&
    usesDirectory &&
    roleHasPermission(role, "projects.read");
  const canReadRetainers = canReadClients && route === "/retainers";

  const consultantQuery = trpc.consultants.list.useQuery(undefined, {
    enabled: canReadConsultants,
    retry: false,
    staleTime: REFERENCE_STALE_TIME,
  });
  const clientQuery = trpc.clients.list.useQuery(undefined, {
    enabled: canReadClients,
    retry: false,
    staleTime: REFERENCE_STALE_TIME,
  });
  const projectQuery = trpc.projects.list.useQuery(undefined, {
    enabled: canReadProjects,
    retry: false,
    staleTime: REFERENCE_STALE_TIME,
  });
  const workOptionsQuery = trpc.timeEntries.workOptions.useQuery(undefined, {
    enabled: usesWorkOptions,
    retry: false,
    staleTime: REFERENCE_STALE_TIME,
  });
  const retainerQuery = trpc.retainers.list.useQuery(undefined, {
    enabled: canReadRetainers,
    retry: false,
    staleTime: REFERENCE_STALE_TIME,
  });

  // Retainer usage queries - fetch for all retainers
  // Mutations
  const consultantCreate = trpc.consultants.create.useMutation();
  const consultantUpdate = trpc.consultants.update.useMutation();
  const consultantDeactivate = trpc.consultants.deactivate.useMutation();
  const clientCreate = trpc.clients.create.useMutation();
  const clientUpdate = trpc.clients.update.useMutation();
  const projectCreate = trpc.projects.create.useMutation();
  const projectUpdate = trpc.projects.update.useMutation();
  const timeEntryCreate = trpc.timeEntries.create.useMutation();
  const timeEntryUpdate = trpc.timeEntries.update.useMutation();
  const timeEntrySubmit = trpc.timeEntries.submit.useMutation();
  const timeEntryApprove = trpc.timeEntries.approve.useMutation();
  const timeEntryReject = trpc.timeEntries.reject.useMutation();
  const timeEntryReturn = trpc.timeEntries.returnToDraft.useMutation();
  const retainerCreate = trpc.retainers.create.useMutation();
  const retainerUpdate = trpc.retainers.update.useMutation();
  const retainerActivate = trpc.retainers.activate.useMutation();
  const retainerTerminate = trpc.retainers.terminate.useMutation();

  const activeQueries = [
    ...(canReadConsultants ? [consultantQuery] : []),
    ...(canReadClients ? [clientQuery] : []),
    ...(canReadProjects ? [projectQuery] : []),
    ...(usesWorkOptions ? [workOptionsQuery] : []),
    ...(canReadRetainers ? [retainerQuery] : []),
  ];

  const refetchBackend = async () => {
    await Promise.all(activeQueries.map(query => query.refetch()));
  };

  const handleLogout = async () => {
    try {
      await logoutMutation.mutateAsync();
      await queryClient.cancelQueries();
      utils.auth.me.setData(undefined, null);
      queryClient.removeQueries({
        predicate: ({ queryKey }) =>
          !Array.isArray(queryKey[0]) ||
          queryKey[0][0] !== "auth" ||
          queryKey[0][1] !== "me",
      });
    } catch {
      // Silently continue
    } finally {
      try {
        sessionStorage.removeItem("manus-cookie");
      } catch {}
      await authQuery.refetch();
    }
  };

  const backendStatus: BackendStatus = {
    enabled: true,
    loading: activeQueries.some(query => query.isLoading),
    error:
      activeQueries.find(query => query.error && query.data === undefined)
        ?.error ?? null,
    ready:
      isActiveMember && activeQueries.every(query => query.data !== undefined),
  };

  const consultants = consultantQuery.data ?? [];
  const clients =
    (isConsultant ? workOptionsQuery.data?.clients : clientQuery.data) ?? [];
  const projects =
    (isConsultant ? workOptionsQuery.data?.projects : projectQuery.data) ?? [];
  const retainers = retainerQuery.data ?? [];

  const handleCreateConsultant = async (values: ConsultantFormValues) => {
    await consultantCreate.mutateAsync(values);
    await consultantQuery.refetch();
  };

  const handleUpdateConsultant = async (
    id: string,
    values: ConsultantFormValues
  ) => {
    await consultantUpdate.mutateAsync({ id, data: values });
    await consultantQuery.refetch();
  };

  const handleDeactivateConsultant = async (id: string) => {
    await consultantDeactivate.mutateAsync({ id });
    await consultantQuery.refetch();
  };

  const handleCreateClient = async (data: {
    clientCode: string;
    name: string;
    status: "Active" | "Inactive";
    defaultCurrency: CurrencyCode;
  }) => {
    await clientCreate.mutateAsync(data);
    await clientQuery.refetch();
  };

  const handleUpdateClient = async (
    id: string,
    data: {
      clientCode: string;
      name: string;
      status: "Active" | "Inactive";
      defaultCurrency: CurrencyCode;
    }
  ) => {
    await clientUpdate.mutateAsync({ id, data });
    await clientQuery.refetch();
  };

  const handleCreateProject = async (data: {
    clientId: string;
    name: string;
    status: "Active" | "On hold" | "Closed";
    billingCurrency: CurrencyCode;
    startDate?: string | null;
    endDate?: string | null;
    budgetCapHours?: number | null;
    budgetCapAmount?: number | null;
  }) => {
    await projectCreate.mutateAsync(data);
    await projectQuery.refetch();
  };

  const handleUpdateProject = async (
    id: string,
    data: {
      clientId: string;
      name: string;
      status: "Active" | "On hold" | "Closed";
      billingCurrency: CurrencyCode;
      startDate?: string | null;
      endDate?: string | null;
      budgetCapHours?: number | null;
      budgetCapAmount?: number | null;
    }
  ) => {
    await projectUpdate.mutateAsync({ id, data });
    await projectQuery.refetch();
  };

  const toApiTimeEntry = (values: TimeEntryFormValues) => ({
    consultantId: values.consultantId,
    clientId: values.clientId,
    projectId: values.projectId,
    workDate: values.workDate,
    description: values.description,
    hours: Number(values.hours),
    ...(canViewFinancials
      ? {
          billingRate:
            values.billingClassification === "Billable"
              ? Number(values.billingRate)
              : null,
        }
      : {}),
    billingClassification: values.billingClassification,
    currency:
      values.billingClassification === "Billable" ? values.currency : null,
  });

  const handleCreateTimeEntry = async (values: TimeEntryFormValues) => {
    const created = await timeEntryCreate.mutateAsync(toApiTimeEntry(values));
    await refreshTimeEntryCaches();
    return created;
  };

  const handleUpdateTimeEntry = async (
    id: string,
    values: TimeEntryFormValues
  ) => {
    const updated = await timeEntryUpdate.mutateAsync({
      id,
      data: toApiTimeEntry(values),
    });
    await refreshTimeEntryCaches();
    return updated;
  };

  const handleTransitionTimeEntry = async (
    id: string,
    nextStatus: TimeEntryStatus,
    rejectionReason?: string
  ) => {
    try {
      if (nextStatus === "Submitted") {
        await timeEntrySubmit.mutateAsync({ id });
      } else if (nextStatus === "Approved") {
        await timeEntryApprove.mutateAsync({ id });
      } else if (nextStatus === "Rejected") {
        await timeEntryReject.mutateAsync({
          id,
          reason: rejectionReason ?? "",
        });
      } else {
        await timeEntryReturn.mutateAsync({ id });
      }
      await refreshTimeEntryCaches();
      return null;
    } catch (error) {
      return error instanceof Error
        ? error.message
        : "The time-entry operation failed.";
    }
  };

  const refreshTimeEntryCaches = () =>
    Promise.all([
      utils.timeEntries.invalidate(undefined, { refetchType: "none" }),
      utils.organizations.adminOverview.invalidate(undefined, {
        refetchType: "none",
      }),
      utils.projects.budgetSummaries.invalidate(undefined, {
        refetchType: "none",
      }),
      utils.alerts.operational.invalidate(undefined, { refetchType: "none" }),
      utils.retainers.invalidate(undefined, { refetchType: "none" }),
      utils.revenue.invalidate(undefined, { refetchType: "none" }),
    ]);

  const toApiRetainer = (values: RetainerFormValues) => ({
    ...values,
    contractedHours:
      values.type === "HOURS" ? Number(values.contractedHours) : null,
    contractedAmount:
      values.type === "AMOUNT" ? Number(values.contractedAmount) : null,
    alertThresholdPercent: Number(values.alertThresholdPercent),
    projectId: values.projectId || null,
  });

  const handleCreateRetainer = async (values: RetainerFormValues) => {
    await retainerCreate.mutateAsync(toApiRetainer(values));
    await retainerQuery.refetch();
  };

  const handleUpdateRetainer = async (
    id: string,
    values: RetainerFormValues
  ) => {
    await retainerUpdate.mutateAsync({ id, data: toApiRetainer(values) });
    await retainerQuery.refetch();
  };

  const handleActivateRetainer = async (id: string) => {
    await retainerActivate.mutateAsync({ id });
    await retainerQuery.refetch();
  };

  const handleTerminateRetainer = async (id: string) => {
    await retainerTerminate.mutateAsync({ id });
    await retainerQuery.refetch();
  };

  return (
    <ErrorBoundary>
      <ThemeProvider defaultTheme="light">
        <TooltipProvider>
          <Toaster position="bottom-center" richColors closeButton />
          <AuthProvider
            value={{
              user: authQuery.data ?? null,
              loading: authQuery.isLoading,
              refresh: async () => (await authQuery.refetch()).data ?? null,
              logout: handleLogout,
            }}
          >
            <AnalyticsTracker />
            <Suspense fallback={<LoadingScreen message="Loading this page" />}>
              <Router
                period={period}
                onPeriodChange={setPeriod}
                consultants={consultants}
                clients={clients}
                projects={projects}
                retainers={retainers}
                backendStatus={backendStatus}
                onCreateConsultant={handleCreateConsultant}
                onUpdateConsultant={handleUpdateConsultant}
                onDeactivateConsultant={handleDeactivateConsultant}
                onCreateClient={handleCreateClient}
                onUpdateClient={handleUpdateClient}
                onCreateProject={handleCreateProject}
                onUpdateProject={handleUpdateProject}
                onTimeEntryCreate={handleCreateTimeEntry}
                onTimeEntryUpdate={handleUpdateTimeEntry}
                onTimeEntryTransition={handleTransitionTimeEntry}
                onCreateRetainer={handleCreateRetainer}
                onUpdateRetainer={handleUpdateRetainer}
                onActivateRetainer={handleActivateRetainer}
                onTerminateRetainer={handleTerminateRetainer}
                onRetry={refetchBackend}
              />
            </Suspense>
            <FeedbackWidget />
          </AuthProvider>
        </TooltipProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;
