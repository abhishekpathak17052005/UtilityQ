import { useEffect, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import {
  Bell,
  BriefcaseBusiness,
  Building2,
  CalendarClock,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  FileBarChart2,
  FileText,
  Gauge,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  ShieldCheck,
  Timer,
  UsersRound,
  WalletCards,
  X,
} from "lucide-react";
import type { ReportingPeriod } from "@/types";
import { periodLabel } from "@/lib/calculations";
import {
  useAuth,
  type ClientPermission,
  type ClientRole,
} from "@/contexts/AuthContext";
import { trpc } from "@/lib/trpc";
import {
  setScopedOrganizationId,
  useScopedOrganizationId,
} from "@/lib/orgScope";
import { NotificationCenter } from "./NotificationCenter";
import { BrandMark } from "./BrandMark";
import { PRODUCT_NAME } from "@/lib/brand";

interface NavEntry {
  label: string;
  href: string;
  icon: typeof LayoutDashboard;
  permission?: ClientPermission;
  disallowRoles?: ClientRole[];
}

const primaryNav: NavEntry[] = [
  { label: "Overview", href: "/", icon: LayoutDashboard },
  {
    label: "Admin dashboard",
    href: "/admin",
    icon: ShieldCheck,
    permission: "users.manage",
  },
  {
    label: "Platform Control",
    href: "/superadmin",
    icon: ShieldCheck,
    permission: "platform.manage",
  },
  {
    label: "Consultants",
    href: "/consultants",
    icon: UsersRound,
    permission: "consultants.read",
    disallowRoles: ["consultant"],
  },
  {
    label: "Timesheets",
    href: "/time-tracking",
    icon: Timer,
    permission: "time.read",
  },
  {
    label: "Approvals",
    href: "/approvals",
    icon: CalendarClock,
    permission: "billing.approve",
  },
  {
    label: "Utilization",
    href: "/utilization",
    icon: Gauge,
    permission: "metrics.utilization",
  },
  {
    label: "Revenue Analytics",
    href: "/revenue",
    icon: FileBarChart2,
    permission: "metrics.financial",
  },
];

const workspaceNav: NavEntry[] = [
  {
    label: "Clients",
    href: "/clients",
    icon: Building2,
    permission: "clients.read",
  },
  {
    label: "Projects",
    href: "/projects",
    icon: Building2,
    permission: "projects.read",
  },
  {
    label: "Expenses",
    href: "/expenses",
    icon: CreditCard,
    permission: "time.read",
  },
  {
    label: "Retainers",
    href: "/retainers",
    icon: WalletCards,
    permission: "clients.read",
  },
  {
    label: "Invoices",
    href: "/invoices",
    icon: FileText,
    permission: "clients.read",
  },
  { label: "Alerts", href: "/alerts", icon: Bell, permission: "clients.read" },
  {
    label: "Reports",
    href: "/reports",
    icon: BriefcaseBusiness,
    permission: "time.read",
    disallowRoles: ["consultant"],
  },
  { label: "Plan & Pricing", href: "/pricing", icon: CreditCard },
  { label: "My Profile", href: "/settings", icon: Settings },
];

const periods: ReportingPeriod[] = [
  "this-week",
  "this-month",
  "last-month",
  "this-quarter",
  "custom",
];

interface AppShellProps {
  children: ReactNode;
  period: ReportingPeriod;
  onPeriodChange: (period: ReportingPeriod) => void;
  alertCount?: number;
  showPeriod?: boolean;
}

export function AppShell({
  children,
  period,
  onPeriodChange,
  alertCount = 0,
  showPeriod = true,
}: AppShellProps) {
  const [location, setLocation] = useLocation();
  const { user, can, logout } = useAuth();
  const { client } = trpc.useUtils();
  const isSuperadmin = user?.role === "superadmin";
  const [scopedOrgId, setScopedOrgId] = useScopedOrganizationId();
  const orgDirectoryQuery = trpc.organizations.search.useQuery(
    { query: "", limit: 50 },
    { enabled: isSuperadmin, staleTime: 60_000 }
  );
  const subscriptionQuery = trpc.billing.currentSubscription.useQuery(
    undefined,
    { enabled: Boolean(user?.organizationId), staleTime: 120_000 }
  );
  const activeSub = subscriptionQuery.data ?? null;
  const signOutAttendanceMutation = trpc.attendance.signOut.useMutation();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [periodOpen, setPeriodOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const canTrackPresence = can("time.read") && Boolean(user?.organizationId);
  const presenceQuery = useQuery({
    queryKey: ["team-presence", user?.id, user?.organizationId],
    queryFn: () => client.presence.heartbeat.mutate(),
    enabled: canTrackPresence,
    staleTime: 60_000,
    refetchInterval: 60_000,
    retry: false,
  });
  const onlineUserCount = presenceQuery.data?.onlineCount ?? null;
  const presenceUnavailable = presenceQuery.isError;

  useEffect(() => {
    if (!mobileOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [mobileOpen]);

  const hasAdminDashboard =
    user?.role === "admin" || (isSuperadmin && Boolean(scopedOrgId));
  const landingHref = hasAdminDashboard
    ? "/admin"
    : isSuperadmin
      ? "/superadmin"
      : "/";
  const activeLocation = location === "/" ? landingHref : location;
  const visiblePrimaryNav = primaryNav
    .filter(
      item =>
        (!item.permission || can(item.permission)) &&
        (item.href !== "/admin" || hasAdminDashboard) &&
        (!item.disallowRoles ||
          !user ||
          !item.disallowRoles.includes(user.role))
    )
    .map(item =>
      item.href === "/" && landingHref !== "/"
        ? { ...item, href: "/overview" }
        : item
    );
  const visibleWorkspaceNav = workspaceNav.filter(
    item =>
      (!item.permission || can(item.permission)) &&
      (!item.disallowRoles || !user || !item.disallowRoles.includes(user.role))
  );
  const currentPage =
    [...visiblePrimaryNav, ...visibleWorkspaceNav].find(
      item => item.href === activeLocation
    )?.label ?? "Overview";
  const closeMobile = () => setMobileOpen(false);

  const handleSignOut = async () => {
    setProfileOpen(false);
    try {
      await signOutAttendanceMutation.mutateAsync();
    } catch {
      // The account may already be signed out of attendance.
    }
    if (logout) {
      await logout();
    }
    setScopedOrganizationId(null);
    setLocation("/");
  };

  const handleScopeChange = (nextOrgId: string) => {
    setScopedOrgId(nextOrgId || null);
    setLocation("/");
  };

  const orgQuery = trpc.organizations.current.useQuery(undefined, {
    enabled: Boolean(user?.organizationId),
    staleTime: 60_000,
  });

  return (
    <div className="app-shell">
      <aside
        id="primary-navigation"
        className={`sidebar ${collapsed ? "is-collapsed" : ""} ${mobileOpen ? "is-mobile-open" : ""}`}
      >
        <div className="sidebar-top">
          <Link
            href="/"
            className="wordmark"
            onClick={closeMobile}
            aria-label={`${PRODUCT_NAME} home`}
          >
            <BrandMark className="wordmark-logo" />
            {!collapsed && (
              <span>
                <strong>{PRODUCT_NAME}</strong>
              </span>
            )}
          </Link>
          <button
            className="icon-button sidebar-close-mobile"
            onClick={closeMobile}
            aria-label="Close navigation"
          >
            <X size={18} />
          </button>
        </div>
        {!collapsed && canTrackPresence && (
          <div
            className={`workspace-presence-card ${presenceUnavailable ? "is-unavailable" : ""}`}
            role="status"
            aria-live="polite"
          >
            <span className="workspace-presence-indicator" aria-hidden="true" />
            <span className="workspace-presence-copy">
              <strong>
                {presenceUnavailable
                  ? "Online count unavailable"
                  : onlineUserCount === null
                    ? "Checking team presence..."
                    : `${onlineUserCount} ${onlineUserCount === 1 ? "person" : "people"} online now`}
              </strong>
              <small>
                <b>
                  {presenceUnavailable
                    ? "OFFLINE"
                    : onlineUserCount === null
                      ? "SYNCING"
                      : "LIVE"}
                </b>
                <span>
                  {presenceUnavailable
                    ? "Unable to refresh status"
                    : "Updates every 30 seconds"}
                </span>
              </small>
            </span>
          </div>
        )}
        <nav className="sidebar-nav" aria-label="Primary navigation">
          <p className="nav-section-label">Command center</p>
          {visiblePrimaryNav.map(item => (
            <NavItem
              key={item.href}
              item={item}
              active={activeLocation === item.href}
              collapsed={collapsed}
              onClick={closeMobile}
            />
          ))}
          <p className="nav-section-label">Workspace</p>
          {visibleWorkspaceNav.map(item => (
            <NavItem
              key={item.href}
              item={item}
              active={location === item.href}
              collapsed={collapsed}
              onClick={closeMobile}
            />
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="profile-mini">
            <div className="avatar avatar-teal">
              {(user?.name ?? "User")
                .split(" ")
                .map(part => part[0])
                .join("")
                .slice(0, 2)
                .toUpperCase()}
            </div>
            {!collapsed && (
              <div className="profile-mini-copy">
                <strong>{user?.name ?? "Signed-out workspace"}</strong>
                <span>{user?.role ?? "No assigned role"}</span>
              </div>
            )}{" "}
            {!collapsed && (
              <ChevronRight size={15} className="profile-chevron" />
            )}
          </div>
        </div>
      </aside>
      {mobileOpen && (
        <button
          className="mobile-scrim"
          onClick={closeMobile}
          aria-label="Close navigation overlay"
        />
      )}
      <main className={`main-shell ${collapsed ? "sidebar-collapsed" : ""}`}>
        <header className="topbar">
          <div className="topbar-leading">
            <button
              className="icon-button mobile-menu-button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation"
              aria-controls="primary-navigation"
              aria-expanded={mobileOpen}
            >
              <Menu size={20} />
            </button>
            <div className="breadcrumbs">
              <span>
                {orgQuery.data?.name ??
                  (isSuperadmin ? "All Organizations" : "Workspace")}
              </span>
              <span className="breadcrumb-slash">/</span>
              <strong>{currentPage}</strong>
            </div>
          </div>
          <div className="topbar-actions">
            {isSuperadmin && (
              <div
                className="org-scope-switcher"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "8px",
                  padding: "4px 10px",
                  borderRadius: "10px",
                  border: "1px solid #A7F3D0",
                  background: "#ECFDF5",
                }}
              >
                <Building2 size={14} color="#047857" />
                <select
                  aria-label="Organization scope"
                  value={scopedOrgId ?? ""}
                  onChange={e => handleScopeChange(e.target.value)}
                  style={{
                    background: "transparent",
                    border: "none",
                    color: "#065F46",
                    fontSize: "13px",
                    fontWeight: 600,
                    outline: "none",
                    cursor: "pointer",
                    maxWidth: "190px",
                  }}
                >
                  <option value="">All Organizations (Global)</option>
                  {(orgDirectoryQuery.data ?? []).map(org => (
                    <option key={org.id} value={org.id}>
                      {org.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {showPeriod && <div className="topbar-divider" />}
            {showPeriod && (
              <div className="period-control">
                <CalendarClock size={16} />
                <button
                  className="period-trigger"
                  onClick={() => setPeriodOpen(open => !open)}
                  aria-expanded={periodOpen}
                >
                  {periodLabel(period)}
                  <ChevronDown size={14} />
                </button>
                {periodOpen && (
                  <div className="floating-menu period-menu">
                    {periods.map(option => (
                      <button
                        key={option}
                        className={option === period ? "is-selected" : ""}
                        onClick={() => {
                          onPeriodChange(option);
                          setPeriodOpen(false);
                        }}
                      >
                        {periodLabel(option)}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            <NotificationCenter />
            {user && (
              <button
                className="sign-out-button"
                onClick={handleSignOut}
                aria-label="Log out"
              >
                <LogOut size={15} />
                <span>Log out</span>
              </button>
            )}
            <div className="profile-control">
              <button
                className="profile-trigger"
                onClick={() => setProfileOpen(open => !open)}
                aria-expanded={profileOpen}
              >
                <div className="avatar avatar-teal">
                  {(user?.name ?? "User")
                    .split(" ")
                    .map(part => part[0])
                    .join("")
                    .slice(0, 2)
                    .toUpperCase()}
                </div>
                <span className="profile-trigger-name">
                  {user?.name ?? "Signed out"}
                </span>
                {user?.role && (
                  <span className="role-indicator">{user.role}</span>
                )}
                <ChevronDown size={14} />
              </button>
              {profileOpen && (
                <div className="floating-menu profile-menu">
                  <strong>{user?.name ?? "Signed-out workspace"}</strong>
                  <span>{user?.role ?? "No assigned role"}</span>
                  <button onClick={handleSignOut}>Sign out</button>
                </div>
              )}
            </div>
          </div>
        </header>
        <button
          className="collapse-button"
          onClick={() => setCollapsed(value => !value)}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-expanded={!collapsed}
        >
          {collapsed ? <ChevronRight size={15} /> : <ChevronLeft size={15} />}
        </button>
        <div className="content-area">
          {activeLocation !== "/pricing" && activeSub?.isTrialing && (
            <div
              role="status"
              style={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "10px",
                padding: "10px 16px",
                marginBottom: "16px",
                borderRadius: "10px",
                background: "#ECFDF5",
                border: "1px solid #A7F3D0",
                color: "#064E3B",
                fontSize: "13px",
              }}
            >
              <span>
                <strong>14-Day Free Trial:</strong>{" "}
                {activeSub.trialDaysRemaining ?? 0}{" "}
                {(activeSub.trialDaysRemaining ?? 0) === 1 ? "day" : "days"}{" "}
                remaining · Growth features unlocked ({activeSub.seatsUsed}/
                {activeSub.userLimit} active users)
              </span>
              <Link
                href="/pricing"
                style={{
                  fontWeight: 700,
                  color: "#047857",
                  textDecoration: "underline",
                  whiteSpace: "nowrap",
                }}
              >
                Choose Plan →
              </Link>
            </div>
          )}
          {activeLocation !== "/pricing" && activeSub?.isExpired && (
            <div
              role="alert"
              style={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "10px",
                padding: "10px 16px",
                marginBottom: "16px",
                borderRadius: "10px",
                background: "#FEF2F2",
                border: "1px solid #FECACA",
                color: "#991B1B",
                fontSize: "13px",
              }}
            >
              <span>
                <strong>Trial / Subscription Expired (Read-Only Mode):</strong>{" "}
                All organization data is preserved safely. Editing and new team
                additions are paused until a plan is purchased.
              </span>
              <Link
                href="/pricing"
                style={{
                  fontWeight: 700,
                  color: "#B91C1C",
                  textDecoration: "underline",
                  whiteSpace: "nowrap",
                }}
              >
                Reactivate on /pricing →
              </Link>
            </div>
          )}
          <div key={activeLocation} className="page-transition-stage">
            {children}
          </div>
        </div>
      </main>
    </div>
  );
}

function NavItem({
  item,
  active,
  collapsed,
  onClick,
}: {
  item: (typeof primaryNav)[number] | (typeof workspaceNav)[number];
  active: boolean;
  collapsed: boolean;
  onClick: () => void;
}) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      className={`nav-item ${active ? "is-active" : ""}`}
      onClick={onClick}
      title={collapsed ? item.label : undefined}
      aria-current={active ? "page" : undefined}
    >
      <Icon size={18} strokeWidth={active ? 2.3 : 1.8} />
      <span>{!collapsed && item.label}</span>
      {active && !collapsed && <span className="active-line" />}
    </Link>
  );
}
