import { ProjectWorkflow } from "@/components/ProjectWorkflow";
import { BillingCycleControl } from "@/components/PublicControls";
import "@/landing.css";
import { WorkspaceComparison } from "@/components/WorkspaceComparison";
import { FlowLines, WorkspacePreview } from "@/components/WorkspacePreview";
import { BrandMark } from "@/components/BrandMark";
import { useState, useEffect } from "react";
import { Link, useLocation } from "wouter";
import { trpc } from "@/lib/trpc";
import { PRODUCT_NAME } from "@/lib/brand";
import { savePendingOrgSetupDraft } from "@/lib/pendingOrgSetup";
import { trackLogin, trackSignUp } from "@/lib/analytics";
import { useAuth } from "@/contexts/AuthContext";
import {
  AlertCircle,
  ArrowRight,
  BarChart3,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Eye,
  EyeOff,
  FileText,
  Menu,
  Globe,
  KeyRound,
  Loader2,
  Lock,
  LogIn,
  MailCheck,
  Receipt,
  Search,
  ShieldCheck,
  UserCheck,
  Users,
  X,
} from "lucide-react";

interface LandingPageProps {
  onSignInSuccess?: () => void;
}

type AuthMode =
  | "none"
  | "login"
  | "employeeSignup"
  | "verifyEmail"
  | "registerOrg"
  | "setup"
  | "forgotPassword"
  | "verifyResetCode"
  | "resetPassword";

type RoleKey = "consultant" | "manager" | "finance" | "admin";

const ROLE_DETAILS: Record<
  RoleKey,
  {
    label: string;
    title: string;
    summary: string;
    allows: string[];
    blocks: string[];
  }
> = {
  consultant: {
    label: "Consultant",
    title: "Track your work",
    summary:
      "Consultants record billable hours, attendance, and draft expenses using locked project currencies and hourly rate snapshots.",
    allows: [
      "Log weekly billable & non-billable timesheets",
      "Track live attendance sign-in & sign-out timers",
      "Create and submit own draft expenses",
    ],
    blocks: [
      "Cannot view organization invoices or payments",
      "Cannot approve own timesheets or expenses",
      "Cannot modify billing rates after submission",
    ],
  },
  manager: {
    label: "Delivery Manager",
    title: "Review project delivery",
    summary:
      "Delivery managers keep engagements on schedule and verify consultant hours while remaining isolated from sensitive invoicing controls.",
    allows: [
      "Manage clients, projects, and active retainers",
      "Review, approve, or reject submitted timesheets",
      "Monitor utilization & delivery health",
    ],
    blocks: [
      "Cannot view client invoices or totals",
      "Cannot create invoices or record payments",
      "Cannot approve org-wide financial expenses",
    ],
  },
  finance: {
    label: "Finance Manager",
    title: "Manage client billing",
    summary:
      "Review expenses, send invoices and track payments in each client's currency.",
    allows: [
      "Create & send invoices across INR, USD, EUR, GBP",
      "Record partial/full payments with unique references",
      "Review and correct currency mismatches",
    ],
    blocks: [
      "Cannot overpay an invoice past remaining balance",
      "Cannot mix currencies without explicit FX rate",
      "Cannot alter another organization's ledgers",
    ],
  },
  admin: {
    label: "Organization Admin",
    title: "Manage team access",
    summary:
      "Review membership requests and manage roles, settings and subscription seats.",
    allows: [
      "Approve or reject employee join requests",
      "Assign roles and link consultant profiles",
      "Manage subscription plan & active seat limits",
    ],
    blocks: [
      "Cannot manage members of another organization",
      "Cannot exceed active plan seat limits",
      "Cannot approve client invoices with the admin role",
    ],
  },
};

export default function LandingPage({ onSignInSuccess }: LandingPageProps) {
  const [, setLocation] = useLocation();
  const { user, refresh } = useAuth();

  const [menuOpen, setMenuOpen] = useState(false);
  const [activeRole, setActiveRole] = useState<RoleKey>("finance");
  const [billingCycle, setBillingCycle] = useState<"monthly" | "annual">(
    "annual"
  );
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const roleInfo = ROLE_DETAILS[activeRole];

  // Auth modal state
  const [authMode, setAuthMode] = useState<AuthMode>("none");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [adminName, setAdminName] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);

  // Email 2-step verification state
  const [verifyEmailTarget, setVerifyEmailTarget] = useState("");
  const [verificationCode, setVerificationCode] = useState("");
  const [resendCooldown, setResendCooldown] = useState(0);

  // Password reset state
  const [resetToken, setResetToken] = useState("");
  const [resetCode, setResetCode] = useState("");
  const [newPassword, setNewPassword] = useState("");

  // Create Org state
  const [orgName, setOrgName] = useState("");
  const [orgSlug, setOrgSlug] = useState("");
  const [orgDesc, setOrgDesc] = useState("");

  // Employee Signup state
  const [employeeName, setEmployeeName] = useState("");
  const [searchOrgQuery, setSearchOrgQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [selectedOrg, setSelectedOrg] = useState<{
    id: string;
    name: string;
    slug: string;
  } | null>(null);
  const [requestedRole, setRequestedRole] = useState<
    "consultant" | "manager" | "finance"
  >("consultant");

  // Footer newsletter state
  const [newsletterEmail, setNewsletterEmail] = useState("");
  const [subscribed, setSubscribed] = useState(false);
  const [subscribeError, setSubscribeError] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const token = params.get("resetToken");
    if (token) {
      setResetToken(token);
      setAuthMode("resetPassword");
      window.history.replaceState({}, "", window.location.pathname);
      return;
    }
    const requested = params.get("auth");
    if (
      requested === "login" ||
      requested === "registerOrg" ||
      requested === "employeeSignup"
    ) {
      setAuthMode(requested);
      window.history.replaceState({}, "", window.location.pathname);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(
      () => setDebouncedSearch(searchOrgQuery.trim()),
      200
    );
    return () => window.clearTimeout(timer);
  }, [searchOrgQuery]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setTimeout(
      () => setResendCooldown(prev => Math.max(0, prev - 1)),
      1000
    );
    return () => window.clearTimeout(timer);
  }, [resendCooldown]);

  const openAuth = (mode: AuthMode) => {
    setErrorMessage(null);
    setNoticeMessage(null);
    setShowPassword(false);
    setMenuOpen(false);
    setAuthMode(mode);
  };

  const closeAuth = () => {
    setErrorMessage(null);
    setNoticeMessage(null);
    setAuthMode("none");
  };

  const canSetupQuery = trpc.auth.canSetupAdmin.useQuery(undefined, {
    enabled: authMode !== "none",
    staleTime: 60_000,
  });

  const { data: searchOrgs = [], isLoading: searchLoading } =
    trpc.organizations.search.useQuery(
      { query: debouncedSearch, limit: 5 },
      { enabled: authMode === "employeeSignup" }
    );

  const signInAttendanceMutation = trpc.attendance.signIn.useMutation();

  const finishAuthenticatedSession = async () => {
    try {
      await signInAttendanceMutation.mutateAsync();
    } catch {
      // Attendance auto-start is best-effort after sign-in.
    }
    setErrorMessage(null);
    setNoticeMessage(null);
    setAuthMode("none");
    if (refresh) await refresh();
    if (onSignInSuccess) onSignInSuccess();
    setLocation("/");
  };

  const loginMutation = trpc.auth.login.useMutation({
    onSuccess: async () => {
      trackLogin();
      await finishAuthenticatedSession();
    },
    onError: error => {
      const msg = error.message || "Invalid email or password.";
      if (msg.includes("EMAIL_VERIFICATION_REQUIRED")) {
        setVerifyEmailTarget(email.trim().toLowerCase());
        setVerificationCode("");
        setErrorMessage(null);
        setNoticeMessage(
          "Please complete 2-step email verification using the 6-digit code sent to your inbox."
        );
        setAuthMode("verifyEmail");
        return;
      }
      setErrorMessage(msg);
    },
  });

  const setupAdminMutation = trpc.auth.setupAdmin.useMutation({
    onSuccess: async () => {
      trackSignUp("initial_admin_setup");
      await finishAuthenticatedSession();
    },
    onError: error =>
      setErrorMessage(
        error.message || "Failed to initialize administrator account."
      ),
  });

  const validateOrgDraftMutation =
    trpc.auth.validateOrganizationDraft.useMutation({
      onSuccess: () => {
        savePendingOrgSetupDraft({
          mode: "newUser",
          organizationName: orgName.trim(),
          organizationSlug: orgSlug.trim(),
          description: orgDesc.trim() || undefined,
          adminName: adminName.trim(),
          adminEmail: email.trim(),
          password,
        });
        closeAuth();
        setLocation("/pricing?setup=org");
      },
      onError: error =>
        setErrorMessage(error.message || "Failed to validate organization."),
    });

  const employeeSignupMutation = trpc.auth.signup.useMutation({
    onSuccess: result => {
      trackSignUp("employee_signup");
      setErrorMessage(null);
      setVerifyEmailTarget(result.email || email.trim().toLowerCase());
      setVerificationCode("");
      setResendCooldown(30);
      setNoticeMessage(
        result.emailSent
          ? `We sent a 6-digit verification code to ${result.email}. Enter it below to activate your account.`
          : `Account created for ${result.email}. If you don't see the code in a moment, click Resend code below.`
      );
      setAuthMode("verifyEmail");
    },
    onError: error =>
      setErrorMessage(error.message || "Failed to create your account."),
  });

  const verifyEmailMutation = trpc.auth.verifyEmailCode.useMutation({
    onSuccess: async () => {
      trackLogin();
      await finishAuthenticatedSession();
    },
    onError: error =>
      setErrorMessage(error.message || "Invalid or expired verification code."),
  });

  const resendVerificationMutation =
    trpc.auth.resendVerificationCode.useMutation({
      onSuccess: () => {
        setErrorMessage(null);
        setResendCooldown(30);
        setNoticeMessage(
          `A fresh 6-digit code has been sent to ${verifyEmailTarget}.`
        );
      },
      onError: error =>
        setErrorMessage(
          error.message ||
            "Could not resend the code. Please try again shortly."
        ),
    });

  const requestResetMutation = trpc.auth.requestPasswordReset.useMutation({
    onSuccess: result => {
      setErrorMessage(null);
      setNoticeMessage(
        result.delivery === "console"
          ? "A six-digit code was generated. Check the backend terminal and enter it below."
          : "If an account exists for that email, a password reset link has been sent."
      );
      if (result.delivery === "console") setAuthMode("verifyResetCode");
    },
    onError: error =>
      setErrorMessage(
        error.message || "Could not send a reset link. Please try again."
      ),
  });

  const resetPasswordMutation = trpc.auth.resetPassword.useMutation({
    onSuccess: () => {
      setErrorMessage(null);
      setNoticeMessage("Your password has been updated. You can sign in now.");
      setPassword("");
      setNewPassword("");
      setResetCode("");
      setAuthMode("login");
    },
    onError: error =>
      setErrorMessage(error.message || "Could not reset your password."),
  });

  const subscribeMutation = trpc.system.subscribeUpdates.useMutation({
    onSuccess: () => {
      setSubscribeError(null);
      setSubscribed(true);
      setNewsletterEmail("");
      window.setTimeout(() => setSubscribed(false), 5000);
    },
    onError: err =>
      setSubscribeError(err.message || "Unable to subscribe right now."),
  });

  const handleSubscribe = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newsletterEmail.trim();
    if (!trimmed) return;
    setSubscribeError(null);
    subscribeMutation.mutate({ email: trimmed });
  };

  const handleLoginSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    if (!email.trim() || !password) {
      setErrorMessage("Please enter both your email and password.");
      return;
    }
    loginMutation.mutate({ email: email.trim(), password });
  };

  const handleEmployeeSignupSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    if (!employeeName.trim() || !email.trim() || !password) {
      setErrorMessage("Please enter your name, email, and password.");
      return;
    }
    if (password.length < 8) {
      setErrorMessage("Password must be at least 8 characters long.");
      return;
    }
    employeeSignupMutation.mutate({
      name: employeeName.trim(),
      email: email.trim(),
      password,
      organizationId: selectedOrg?.id,
      requestedRole,
    });
  };

  const handleVerifyEmailSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    const code = verificationCode.trim();
    if (!/^\d{6}$/.test(code)) {
      setErrorMessage("Enter the 6-digit numeric code from your email.");
      return;
    }
    verifyEmailMutation.mutate({ email: verifyEmailTarget, code });
  };

  const handleRegisterOrgSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    if (
      !orgName.trim() ||
      !orgSlug.trim() ||
      !adminName.trim() ||
      !email.trim() ||
      !password
    ) {
      setErrorMessage(
        "Please fill in all organization and administrator details."
      );
      return;
    }
    if (password.length < 8) {
      setErrorMessage("Password must be at least 8 characters long.");
      return;
    }
    validateOrgDraftMutation.mutate({
      organizationName: orgName.trim(),
      organizationSlug: orgSlug.trim(),
      description: orgDesc.trim() || undefined,
      adminName: adminName.trim(),
      adminEmail: email.trim(),
      password,
    });
  };

  const handleSetupSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    if (!adminName.trim() || !email.trim() || !password) {
      setErrorMessage("Please fill in all administrator setup fields.");
      return;
    }
    if (password.length < 8) {
      setErrorMessage("Password must be at least 8 characters long.");
      return;
    }
    setupAdminMutation.mutate({
      name: adminName.trim(),
      email: email.trim(),
      password,
    });
  };

  const authHeading = (() => {
    switch (authMode) {
      case "login":
        return {
          title: "Sign in to UtilityQ",
          sub: "Access your organization workspace and ledgers.",
        };
      case "employeeSignup":
        return {
          title: "Create your account",
          sub: "Step 1 of 2 — verify your email right after signup.",
        };
      case "verifyEmail":
        return {
          title: "Verify your email",
          sub: `Enter the 6-digit code sent to ${verifyEmailTarget || "your inbox"}.`,
        };
      case "registerOrg":
        return {
          title: "Create an organization",
          sub: "Validate your workspace details before selecting a plan.",
        };
      case "setup":
        return {
          title: "Initialize workspace admin",
          sub: "Create the first administrator account.",
        };
      case "forgotPassword":
        return {
          title: "Reset your password",
          sub: "We'll email you a single-use password reset link.",
        };
      case "verifyResetCode":
        return {
          title: "Enter reset code",
          sub: "Enter the 6-digit code and choose a new password.",
        };
      case "resetPassword":
        return {
          title: "Choose a new password",
          sub: "Use at least 8 characters for your new password.",
        };
      default:
        return { title: "", sub: "" };
    }
  })();

  return (
    <div className="lq-page">
      <header
        className="lq-nav"
        onKeyDown={e => {
          if (e.key === "Escape") setMenuOpen(false);
        }}
      >
        <div className="lq-container lq-nav-inner">
          <Link href="/" className="lq-brand">
            <BrandMark className="lq-brand-mark" />
            <span className="lq-brand-name">{PRODUCT_NAME}</span>
          </Link>
          <nav
            className="lq-nav-links"
            id="uq-nav"
            data-open={menuOpen}
            aria-label="Primary"
            onClick={() => setMenuOpen(false)}
          >
            <a href="#comparison" className="lq-nav-link">
              Compare
            </a>
            <a href="#roles" className="lq-nav-link">
              Roles
            </a>
            <a href="#pricing-preview" className="lq-nav-link">
              Pricing
            </a>
            <a href="#security" className="lq-nav-link">
              Security
            </a>
            <a href="#faq" className="lq-nav-link">
              FAQ
            </a>
          </nav>
          <div className="lq-nav-actions">
            {!user && (
              <button
                onClick={() => openAuth("login")}
                className="lq-btn lq-btn-ghost"
              >
                Sign in
              </button>
            )}
            {user ? (
              <Link href="/" className="lq-btn lq-btn-primary">
                Dashboard <ArrowRight size={16} />
              </Link>
            ) : (
              <button
                className="lq-btn lq-btn-primary"
                onClick={() => openAuth("registerOrg")}
              >
                Get started <ArrowRight size={16} />
              </button>
            )}
            <button
              className="uq-menu"
              aria-label="Toggle navigation"
              aria-expanded={menuOpen}
              aria-controls="uq-nav"
              onClick={() => setMenuOpen(!menuOpen)}
            >
              {menuOpen ? <X /> : <Menu />}
            </button>
          </div>
        </div>
      </header>
      <main>
        <section className="uq-intro">
          <FlowLines />
          <div className="lq-container">
            <div className="uq-copy">
              <div className="uq-tag">
                <BarChart3 size={16} /> Consulting operations platform
              </div>
              <h1>
                Run your consulting firm{" "}
                <em className="uq-phrases">
                  <span>in one workspace.</span>
                  <span aria-hidden="true">with complete visibility.</span>
                  <span aria-hidden="true">from hours to revenue.</span>
                  <span aria-hidden="true">across four currencies.</span>
                </em>
              </h1>
              <p>
                Track billable hours, manage projects and retainers, and turn
                approved work into invoices across four currencies.
              </p>
              <div className="lq-hero-ctas">
                {user ? (
                  <Link href="/" className="lq-btn lq-btn-primary lq-btn-lg">
                    Open workspace <ArrowRight size={17} />
                  </Link>
                ) : (
                  <>
                    <button
                      className="lq-btn lq-btn-primary lq-btn-lg"
                      onClick={() => openAuth("registerOrg")}
                    >
                      Create organization <ArrowRight size={17} />
                    </button>
                    <button
                      className="lq-btn lq-btn-outline lq-btn-lg"
                      onClick={() => openAuth("employeeSignup")}
                    >
                      <Users size={17} /> Join your team
                    </button>
                  </>
                )}
              </div>
              {!user && (
                <small>
                  Monthly plans from &#8377;1,499 + GST <b>&middot;</b>{" "}
                  <Link href="/pricing">Compare plans</Link>
                </small>
              )}
            </div>
            <WorkspacePreview />
          </div>
        </section>
        <ProjectWorkflow />
        <WorkspaceComparison />
        {/* Interactive Role Explorer */}
        <section id="roles" className="lq-section">
          <div className="lq-container">
            <div className="lq-section-head">
              <h2 className="lq-h2">
                One team. <em>Different roles.</em>
              </h2>
              <p className="lq-lead">
                Choose a role to see its responsibilities and access limits.
              </p>
            </div>

            <div className="lq-role-tabs" role="group" aria-label="Roles">
              {(["consultant", "manager", "finance", "admin"] as RoleKey[]).map(
                key => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={activeRole === key}
                    onClick={() => setActiveRole(key)}
                    className={`lq-role-tab ${
                      activeRole === key ? "is-active" : ""
                    }`}
                  >
                    {key === "consultant" && <Clock size={15} />}
                    {key === "manager" && <Users size={15} />}
                    {key === "finance" && <Receipt size={15} />}
                    {key === "admin" && <Building2 size={15} />}
                    {ROLE_DETAILS[key].label}
                  </button>
                )
              )}
            </div>

            <div className="lq-role-panel">
              <div>
                <h3>{roleInfo.title}</h3>
                <p>{roleInfo.summary}</p>
                <button
                  type="button"
                  onClick={() => openAuth("registerOrg")}
                  className="lq-btn lq-btn-primary"
                >
                  Create organization
                  <ArrowRight size={15} />
                </button>
              </div>

              <div className="lq-role-columns" aria-live="polite">
                <div className="lq-role-box is-allow">
                  <h4>What you can do</h4>
                  <ul>
                    {roleInfo.allows.map(item => (
                      <li key={item}>
                        <Check
                          size={15}
                          color="#059669"
                          style={{ flexShrink: 0, marginTop: "2px" }}
                        />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="lq-role-box is-deny">
                  <h4>Access limits</h4>
                  <ul>
                    {roleInfo.blocks.map(item => (
                      <li key={item}>
                        <Lock
                          size={14}
                          color="#94a3b8"
                          style={{ flexShrink: 0, marginTop: "2px" }}
                        />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="pricing-preview" className="lq-section lq-section-tinted">
          <div className="lq-container">
            <div className="lq-section-head is-center">
              <h2 className="lq-h2">
                Plans for <em>your practice.</em>
              </h2>
              <p className="lq-lead">
                Choose a plan by team size. Prices are per organization, before
                GST.
              </p>
              <BillingCycleControl
                value={billingCycle}
                onChange={setBillingCycle}
              />
            </div>

            <div className="lq-pricing-grid">
              <div className="lq-price-card">
                <div>
                  <h3>Starter</h3>
                  <div className="lq-price-sub">Up to 10 active users</div>
                </div>
                <div className="lq-price-amt">
                  <strong>
                    {billingCycle === "annual" ? "₹1,199" : "₹1,499"}
                  </strong>
                  <span>
                    {billingCycle === "annual"
                      ? "/ month, billed yearly"
                      : "/ month"}
                  </span>
                </div>
                <ul className="lq-price-features">
                  <li>
                    <Check
                      size={14}
                      color="#059669"
                      style={{ flexShrink: 0, marginTop: "2px" }}
                    />
                    Consultants, clients &amp; projects
                  </li>
                  <li>
                    <Check
                      size={14}
                      color="#059669"
                      style={{ flexShrink: 0, marginTop: "2px" }}
                    />
                    Weekly timesheets &amp; approvals
                  </li>
                  <li>
                    <Check
                      size={14}
                      color="#059669"
                      style={{ flexShrink: 0, marginTop: "2px" }}
                    />
                    Live attendance &amp; presence
                  </li>
                </ul>
                <Link href="/pricing" className="lq-btn lq-btn-outline">
                  View Starter plan
                </Link>
              </div>

              <div className="lq-price-card is-popular">
                <span className="lq-pop-badge">Most Popular</span>
                <div>
                  <h3>Growth</h3>
                  <div className="lq-price-sub">Up to 30 active users</div>
                </div>
                <div className="lq-price-amt">
                  <strong>
                    {billingCycle === "annual" ? "₹3,199" : "₹3,999"}
                  </strong>
                  <span>
                    {billingCycle === "annual"
                      ? "/ month, billed yearly"
                      : "/ month"}
                  </span>
                </div>
                <ul className="lq-price-features">
                  <li>
                    <Check
                      size={14}
                      color="#059669"
                      style={{ flexShrink: 0, marginTop: "2px" }}
                    />
                    Everything in Starter
                  </li>
                  <li>
                    <Check
                      size={14}
                      color="#059669"
                      style={{ flexShrink: 0, marginTop: "2px" }}
                    />
                    Multi-currency invoicing &amp; tax
                  </li>
                  <li>
                    <Check
                      size={14}
                      color="#059669"
                      style={{ flexShrink: 0, marginTop: "2px" }}
                    />
                    Retainers, expenses &amp; analytics
                  </li>
                </ul>
                <Link href="/pricing" className="lq-btn lq-btn-primary">
                  Get started with Growth
                  <ArrowRight size={15} />
                </Link>
              </div>

              <div className="lq-price-card">
                <div>
                  <h3>Enterprise</h3>
                  <div className="lq-price-sub">Up to 100 active users</div>
                </div>
                <div className="lq-price-amt">
                  <strong>
                    {billingCycle === "annual" ? "₹7,999" : "₹9,999"}
                  </strong>
                  <span>
                    {billingCycle === "annual"
                      ? "/ month, billed yearly"
                      : "/ month"}
                  </span>
                </div>
                <ul className="lq-price-features">
                  <li>
                    <Check
                      size={14}
                      color="#059669"
                      style={{ flexShrink: 0, marginTop: "2px" }}
                    />
                    Everything in Growth
                  </li>
                  <li>
                    <Check
                      size={14}
                      color="#059669"
                      style={{ flexShrink: 0, marginTop: "2px" }}
                    />
                    Priority onboarding and support
                  </li>
                  <li>
                    <Check
                      size={14}
                      color="#059669"
                      style={{ flexShrink: 0, marginTop: "2px" }}
                    />
                    Quarterly utilization and billing review
                  </li>
                </ul>
                <Link href="/pricing" className="lq-btn lq-btn-dark">
                  Explore Enterprise
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* Security & Governance Panel */}
        <section id="security" className="lq-section">
          <div className="lq-container">
            <div className="lq-security-panel">
              <div>
                <h2>
                  Control who <em>has access.</em>
                </h2>
                <p>
                  Verify new accounts by email and control access to client work
                  through organization membership and roles.
                </p>
                <Link
                  href="/resources/security-privacy"
                  className="lq-btn lq-btn-outline"
                  style={{
                    background: "#ffffff",
                    color: "#064e3b",
                    borderColor: "#ffffff",
                  }}
                >
                  Security and privacy
                  <ArrowRight size={15} />
                </Link>
              </div>

              <div className="lq-security-items">
                <div className="lq-security-item">
                  <strong>
                    <MailCheck size={15} color="#6ee7b7" />
                    Email verification
                  </strong>
                  <span>
                    New users enter a six-digit code sent to their email
                    address.
                  </span>
                </div>
                <div className="lq-security-item">
                  <strong>
                    <Lock size={15} color="#7dd3fc" />
                    Organization access
                  </strong>
                  <span>
                    Members work within their own organization's workspace.
                  </span>
                </div>
                <div className="lq-security-item">
                  <strong>
                    <FileText size={15} color="#fcd34d" />
                    Audit history
                  </strong>
                  <span>
                    Review who recorded payments or corrected billing details
                    and when.
                  </span>
                </div>
                <div className="lq-security-item">
                  <strong>
                    <ShieldCheck size={15} color="#6ee7b7" />
                    Role permissions
                  </strong>
                  <span>
                    Limit access to billing and payments by assigning roles.
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Interactive FAQ Accordion */}
        <section id="faq" className="lq-section lq-section-tinted">
          <div className="lq-container">
            <div className="lq-section-head is-center">
              <h2 className="lq-h2">
                Common <em>questions.</em>
              </h2>
            </div>

            <div className="lq-faq-list">
              {[
                {
                  q: "How do I join an existing team?",
                  a: "Choose Join your team, search for your organization and request a role. Your administrator reviews the request before you get access.",
                },
                {
                  q: "How is utilization calculated?",
                  a: "Utilization compares billable hours with available capacity. A consultant who bills 30 of 40 available hours has 75% utilization.",
                },
                {
                  q: "Which plans include invoicing?",
                  a: "Growth and Enterprise include invoicing, expense tracking, retainers and revenue analytics. Starter covers project staffing, utilization and timesheets.",
                },
                {
                  q: "Can we use UtilityQ with more than 100 people?",
                  a: "Yes. Select Custom Enterprise on the pricing page to request a quote for your team.",
                },
              ].map((item, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <div
                    key={item.q}
                    className={`lq-faq-item ${isOpen ? "is-open" : ""}`}
                  >
                    <button
                      type="button"
                      className="lq-faq-q"
                      aria-expanded={isOpen}
                      onClick={() => setOpenFaq(isOpen ? null : idx)}
                    >
                      <span>{item.q}</span>
                      <ChevronDown
                        size={18}
                        style={{
                          flexShrink: 0,
                          color: isOpen ? "#059669" : "#64748b",
                          transform: isOpen ? "rotate(180deg)" : "rotate(0deg)",
                          transition: "transform 0.2s ease",
                        }}
                      />
                    </button>
                    {isOpen && <div className="lq-faq-a">{item.a}</div>}
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Final High-Converting CTA Band */}
        <section className="lq-cta-band">
          <div className="lq-container">
            <h2>
              Bring your team <em>together.</em>
            </h2>
            <p>
              Create an organization for your firm or request access to an
              existing team.
            </p>
            <div className="lq-hero-ctas" style={{ marginBottom: 0 }}>
              <button
                type="button"
                onClick={() => openAuth("registerOrg")}
                className="lq-btn lq-btn-primary lq-btn-lg"
              >
                Create organization
                <ArrowRight size={17} />
              </button>
              <button
                type="button"
                onClick={() => openAuth("employeeSignup")}
                className="lq-btn lq-btn-outline lq-btn-lg"
              >
                Join your team
              </button>
              <Link href="/pricing" className="lq-btn lq-btn-dark lq-btn-lg">
                Compare plans
              </Link>
            </div>
          </div>
        </section>
      </main>
      {/* Footer */}
      <footer className="lq-footer">
        <div className="lq-container">
          <div className="lq-footer-grid">
            <div className="lq-footer-col">
              <div className="lq-brand" style={{ marginBottom: "10px" }}>
                <BrandMark className="lq-brand-mark" />
                <div>
                  <span className="lq-brand-name">{PRODUCT_NAME}</span>
                  <span className="lq-brand-sub">Consulting operations</span>
                </div>
              </div>
              <p
                style={{
                  margin: 0,
                  fontSize: "13px",
                  lineHeight: 1.6,
                  color: "#64748b",
                  maxWidth: "34ch",
                }}
              >
                Manage client work, team capacity and billing in one workspace.
              </p>
            </div>

            <div className="lq-footer-col">
              <h4>Platform</h4>
              <ul>
                <li>
                  <a href="#platform">How it works</a>
                </li>
                <li>
                  <a href="#comparison">Compare workflows</a>
                </li>
                <li>
                  <a href="#roles">Roles &amp; Access</a>
                </li>
                <li>
                  <Link href="/pricing">Pricing</Link>
                </li>
              </ul>
            </div>

            <div className="lq-footer-col">
              <h4>Resources</h4>
              <ul>
                <li>
                  <Link href="/resources/documentation">Documentation</Link>
                </li>
                <li>
                  <Link href="/resources/security-privacy">
                    Security &amp; Privacy
                  </Link>
                </li>
                <li>
                  <Link href="/pricing">Plans &amp; Pricing</Link>
                </li>
              </ul>
            </div>

            <div className="lq-subscribe-box">
              <h4>Product updates</h4>
              <p>Get release notes by email.</p>
              <form className="lq-subscribe-form" onSubmit={handleSubscribe}>
                <input
                  type="email"
                  required
                  value={newsletterEmail}
                  onChange={e => setNewsletterEmail(e.target.value)}
                  placeholder="Enter your email"
                  aria-label="Email address for product updates"
                />
                <button type="submit" disabled={subscribeMutation.isPending}>
                  {subscribeMutation.isPending ? "Joining..." : "Join"}
                </button>
              </form>
              {subscribed && (
                <div
                  style={{
                    marginTop: "8px",
                    fontSize: "12px",
                    color: "#a7f3d0",
                    fontWeight: 600,
                  }}
                >
                  Subscribed — welcome email sent!
                </div>
              )}
              {subscribeError && (
                <div
                  style={{
                    marginTop: "8px",
                    fontSize: "12px",
                    color: "#fecaca",
                  }}
                >
                  {subscribeError}
                </div>
              )}
            </div>
          </div>

          <div className="lq-footer-bottom">
            <span>
              &copy; {new Date().getFullYear()} {PRODUCT_NAME}. All rights
              reserved.
            </span>
            <span>INR · USD · EUR · GBP supported</span>
          </div>
        </div>
      </footer>

      {/* Split-Panel Auth Modal */}
      {authMode !== "none" && (
        <div
          className="aq-overlay"
          role="dialog"
          aria-modal="true"
          aria-label={authHeading.title}
        >
          <div className="aq-shell">
            <aside className="aq-rail">
              <div>
                <div className="aq-rail-brand">
                  <BrandMark className="lq-brand-mark" />
                  <span>{PRODUCT_NAME}</span>
                </div>
                <h3>Accurate consulting operations across every currency.</h3>
                <p>
                  Built for organizations that need clean approvals, segregated
                  ledgers, and verified team access.
                </p>
                <ul className="aq-rail-points">
                  <li>
                    <MailCheck size={15} />
                    <span>
                      Verify your email address with a six-digit code.
                    </span>
                  </li>
                  <li>
                    <ShieldCheck size={15} />
                    <span>
                      Strict separation between delivery, finance, and admin.
                    </span>
                  </li>
                  <li>
                    <Globe size={15} />
                    <span>
                      Dedicated INR, USD, EUR, and GBP ledgers with audit logs.
                    </span>
                  </li>
                </ul>
              </div>

              <div className="aq-rail-currencies">
                <span>₹ INR</span>
                <span>$ USD</span>
                <span>€ EUR</span>
                <span>£ GBP</span>
              </div>
            </aside>

            <div className="aq-pane">
              <div className="aq-pane-head">
                <div>
                  <h2>{authHeading.title}</h2>
                  <p>{authHeading.sub}</p>
                </div>
                <button
                  type="button"
                  onClick={closeAuth}
                  className="aq-close"
                  aria-label="Close authentication modal"
                >
                  <X size={16} />
                </button>
              </div>

              {(authMode === "employeeSignup" ||
                authMode === "verifyEmail") && (
                <div className="aq-steps">
                  <span
                    className={`aq-step ${
                      authMode === "employeeSignup" ? "is-active" : ""
                    }`}
                  >
                    <span className="aq-step-dot">1</span>
                    Account details
                  </span>
                  <span style={{ color: "#cbd5e1" }}>—</span>
                  <span
                    className={`aq-step ${
                      authMode === "verifyEmail" ? "is-active" : ""
                    }`}
                  >
                    <span className="aq-step-dot">2</span>
                    Verify email
                  </span>
                </div>
              )}

              {errorMessage && (
                <div className="aq-alert aq-alert-error" role="alert">
                  <AlertCircle size={16} style={{ flexShrink: 0 }} />
                  <span>{errorMessage}</span>
                </div>
              )}

              {noticeMessage && (
                <div className="aq-alert aq-alert-success" role="status">
                  <CheckCircle2 size={16} style={{ flexShrink: 0 }} />
                  <span>{noticeMessage}</span>
                </div>
              )}

              {authMode === "login" && (
                <>
                  <form className="aq-form" onSubmit={handleLoginSubmit}>
                    <div className="aq-field">
                      <label htmlFor="aq-login-email">Work email</label>
                      <input
                        id="aq-login-email"
                        className="aq-input"
                        type="email"
                        autoComplete="email"
                        required
                        value={email}
                        onChange={e => setEmail(e.target.value)}
                        placeholder="you@company.com"
                      />
                    </div>
                    <div className="aq-field">
                      <div className="aq-row-between">
                        <label htmlFor="aq-login-password">Password</label>
                        <button
                          type="button"
                          className="aq-link-btn"
                          onClick={() => openAuth("forgotPassword")}
                        >
                          Forgot password?
                        </button>
                      </div>
                      <div className="aq-input-wrap">
                        <input
                          id="aq-login-password"
                          className="aq-input"
                          type={showPassword ? "text" : "password"}
                          autoComplete="current-password"
                          required
                          value={password}
                          onChange={e => setPassword(e.target.value)}
                          placeholder="Enter your password"
                          style={{ paddingRight: "40px" }}
                        />
                        <button
                          type="button"
                          className="aq-pw-toggle"
                          onClick={() => setShowPassword(v => !v)}
                          aria-label={
                            showPassword ? "Hide password" : "Show password"
                          }
                        >
                          {showPassword ? (
                            <EyeOff size={15} />
                          ) : (
                            <Eye size={15} />
                          )}
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      className="aq-submit"
                      disabled={loginMutation.isPending}
                    >
                      {loginMutation.isPending ? (
                        <>
                          <Loader2 size={15} className="animate-spin" />
                          Signing in...
                        </>
                      ) : (
                        <>
                          <LogIn size={15} />
                          Sign in
                        </>
                      )}
                    </button>
                  </form>

                  <div className="aq-footer-switch">
                    <span>New here?</span>
                    <button
                      type="button"
                      className="aq-link-btn"
                      onClick={() => openAuth("employeeSignup")}
                    >
                      Create account
                    </button>
                    <span>&middot;</span>
                    <button
                      type="button"
                      className="aq-link-btn"
                      onClick={() => openAuth("registerOrg")}
                    >
                      Create organization
                    </button>
                    {canSetupQuery.data?.canSetup && (
                      <>
                        <span>&middot;</span>
                        <button
                          type="button"
                          className="aq-link-btn"
                          onClick={() => openAuth("setup")}
                        >
                          First-time admin setup
                        </button>
                      </>
                    )}
                  </div>
                </>
              )}

              {authMode === "employeeSignup" && (
                <>
                  <form
                    className="aq-form"
                    onSubmit={handleEmployeeSignupSubmit}
                  >
                    <div className="aq-field">
                      <label htmlFor="aq-signup-name">Full name</label>
                      <input
                        id="aq-signup-name"
                        className="aq-input"
                        type="text"
                        required
                        value={employeeName}
                        onChange={e => setEmployeeName(e.target.value)}
                        placeholder="Priya Sharma"
                      />
                    </div>
                    <div className="aq-field">
                      <label htmlFor="aq-signup-email">Work email</label>
                      <input
                        id="aq-signup-email"
                        className="aq-input"
                        type="email"
                        autoComplete="email"
                        required
                        value={email}
                        onChange={e => setEmail(e.target.value)}
                        placeholder="priya@company.com"
                      />
                    </div>
                    <div className="aq-field">
                      <label htmlFor="aq-signup-password">
                        Password (min 8 characters)
                      </label>
                      <div className="aq-input-wrap">
                        <input
                          id="aq-signup-password"
                          className="aq-input"
                          type={showPassword ? "text" : "password"}
                          autoComplete="new-password"
                          required
                          minLength={8}
                          value={password}
                          onChange={e => setPassword(e.target.value)}
                          placeholder="Create a strong password"
                          style={{ paddingRight: "40px" }}
                        />
                        <button
                          type="button"
                          className="aq-pw-toggle"
                          onClick={() => setShowPassword(v => !v)}
                          aria-label={
                            showPassword ? "Hide password" : "Show password"
                          }
                        >
                          {showPassword ? (
                            <EyeOff size={15} />
                          ) : (
                            <Eye size={15} />
                          )}
                        </button>
                      </div>
                    </div>

                    <div className="aq-field">
                      <label htmlFor="aq-signup-org">
                        Find your organization (optional)
                      </label>
                      {selectedOrg ? (
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            padding: "8px 12px",
                            borderRadius: "9px",
                            background: "#ecfdf5",
                            border: "1px solid #a7f3d0",
                            fontSize: "13px",
                            color: "#065f46",
                            fontWeight: 650,
                          }}
                        >
                          <span>{selectedOrg.name}</span>
                          <button
                            type="button"
                            className="aq-link-btn"
                            onClick={() => setSelectedOrg(null)}
                          >
                            Change
                          </button>
                        </div>
                      ) : (
                        <>
                          <div className="aq-input-wrap">
                            <Search
                              size={14}
                              style={{
                                position: "absolute",
                                left: "11px",
                                color: "#94a3b8",
                              }}
                            />
                            <input
                              id="aq-signup-org"
                              className="aq-input"
                              type="text"
                              value={searchOrgQuery}
                              onChange={e => setSearchOrgQuery(e.target.value)}
                              placeholder="Search organization name..."
                              style={{ paddingLeft: "34px" }}
                            />
                          </div>
                          {searchLoading && (
                            <span
                              style={{ fontSize: "11.5px", color: "#64748b" }}
                            >
                              Searching organizations...
                            </span>
                          )}
                          {!searchLoading &&
                            debouncedSearch &&
                            searchOrgs.length > 0 && (
                              <div className="aq-org-results">
                                {searchOrgs.map(org => (
                                  <button
                                    key={org.id}
                                    type="button"
                                    className="aq-org-option"
                                    onClick={() => {
                                      setSelectedOrg({
                                        id: org.id,
                                        name: org.name,
                                        slug: org.slug,
                                      });
                                      setSearchOrgQuery("");
                                    }}
                                  >
                                    <strong>{org.name}</strong>
                                    <span
                                      style={{
                                        fontSize: "11px",
                                        color: "#64748b",
                                      }}
                                    >
                                      {org.slug}
                                    </span>
                                  </button>
                                ))}
                              </div>
                            )}
                        </>
                      )}
                    </div>

                    {selectedOrg && (
                      <div className="aq-field">
                        <label htmlFor="aq-signup-role">Requested role</label>
                        <select
                          id="aq-signup-role"
                          className="aq-select"
                          value={requestedRole}
                          onChange={e =>
                            setRequestedRole(
                              e.target.value as
                                | "consultant"
                                | "manager"
                                | "finance"
                            )
                          }
                        >
                          <option value="consultant">Consultant</option>
                          <option value="manager">Delivery Manager</option>
                          <option value="finance">Finance Manager</option>
                        </select>
                      </div>
                    )}

                    <button
                      type="submit"
                      className="aq-submit"
                      disabled={employeeSignupMutation.isPending}
                    >
                      {employeeSignupMutation.isPending ? (
                        <>
                          <Loader2 size={15} className="animate-spin" />
                          Creating account...
                        </>
                      ) : (
                        <>
                          Continue to email verification
                          <ArrowRight size={15} />
                        </>
                      )}
                    </button>
                  </form>

                  <div className="aq-footer-switch">
                    <span>Already have an account?</span>
                    <button
                      type="button"
                      className="aq-link-btn"
                      onClick={() => openAuth("login")}
                    >
                      Sign in
                    </button>
                  </div>
                </>
              )}

              {authMode === "verifyEmail" && (
                <form className="aq-form" onSubmit={handleVerifyEmailSubmit}>
                  <div className="aq-field">
                    <label htmlFor="aq-otp-code">
                      6-digit verification code
                    </label>
                    <input
                      id="aq-otp-code"
                      className="aq-input aq-otp-input"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      required
                      value={verificationCode}
                      onChange={e =>
                        setVerificationCode(
                          e.target.value.replace(/\D/g, "").slice(0, 6)
                        )
                      }
                      placeholder="000000"
                    />
                  </div>

                  <button
                    type="submit"
                    className="aq-submit"
                    disabled={verifyEmailMutation.isPending}
                  >
                    {verifyEmailMutation.isPending ? (
                      <>
                        <Loader2 size={15} className="animate-spin" />
                        Verifying code...
                      </>
                    ) : (
                      <>
                        <MailCheck size={15} />
                        Verify &amp; continue
                      </>
                    )}
                  </button>

                  <div className="aq-row-between">
                    <button
                      type="button"
                      className="aq-link-btn"
                      disabled={
                        resendCooldown > 0 ||
                        resendVerificationMutation.isPending
                      }
                      onClick={() =>
                        resendVerificationMutation.mutate({
                          email: verifyEmailTarget,
                        })
                      }
                    >
                      {resendCooldown > 0
                        ? `Resend code in ${resendCooldown}s`
                        : resendVerificationMutation.isPending
                          ? "Sending..."
                          : "Resend verification code"}
                    </button>
                    <button
                      type="button"
                      className="aq-link-btn"
                      onClick={() => openAuth("login")}
                    >
                      Back to sign in
                    </button>
                  </div>
                </form>
              )}

              {authMode === "registerOrg" && (
                <>
                  <form className="aq-form" onSubmit={handleRegisterOrgSubmit}>
                    <div className="aq-field">
                      <label htmlFor="aq-org-name">Organization name</label>
                      <input
                        id="aq-org-name"
                        className="aq-input"
                        type="text"
                        required
                        value={orgName}
                        onChange={e => {
                          setOrgName(e.target.value);
                          if (!orgSlug) {
                            setOrgSlug(
                              e.target.value
                                .toLowerCase()
                                .replace(/[^a-z0-9]+/g, "-")
                                .replace(/^-|-$/g, "")
                            );
                          }
                        }}
                        placeholder="Acme Consulting Group"
                      />
                    </div>
                    <div className="aq-field">
                      <label htmlFor="aq-org-slug">Workspace identifier</label>
                      <input
                        id="aq-org-slug"
                        className="aq-input"
                        type="text"
                        required
                        value={orgSlug}
                        onChange={e =>
                          setOrgSlug(
                            e.target.value
                              .toLowerCase()
                              .replace(/[^a-z0-9-]/g, "")
                          )
                        }
                        placeholder="acme-consulting"
                      />
                    </div>
                    <div className="aq-field">
                      <label htmlFor="aq-org-admin">Administrator name</label>
                      <input
                        id="aq-org-admin"
                        className="aq-input"
                        type="text"
                        required
                        value={adminName}
                        onChange={e => setAdminName(e.target.value)}
                        placeholder="Your full name"
                      />
                    </div>
                    <div className="aq-field">
                      <label htmlFor="aq-org-email">Administrator email</label>
                      <input
                        id="aq-org-email"
                        className="aq-input"
                        type="email"
                        required
                        value={email}
                        onChange={e => setEmail(e.target.value)}
                        placeholder="admin@company.com"
                      />
                    </div>
                    <div className="aq-field">
                      <label htmlFor="aq-org-pass">Password</label>
                      <input
                        id="aq-org-pass"
                        className="aq-input"
                        type="password"
                        required
                        minLength={8}
                        value={password}
                        onChange={e => setPassword(e.target.value)}
                        placeholder="Minimum 8 characters"
                      />
                    </div>
                    <div className="aq-field">
                      <label htmlFor="aq-org-desc">
                        Short description (optional)
                      </label>
                      <input
                        id="aq-org-desc"
                        className="aq-input"
                        type="text"
                        value={orgDesc}
                        onChange={e => setOrgDesc(e.target.value)}
                        placeholder="Strategy & technology advisory"
                      />
                    </div>
                    <button
                      type="submit"
                      className="aq-submit"
                      disabled={validateOrgDraftMutation.isPending}
                    >
                      {validateOrgDraftMutation.isPending ? (
                        <>
                          <Loader2 size={15} className="animate-spin" />
                          Validating...
                        </>
                      ) : (
                        <>
                          Continue to pricing &amp; checkout
                          <ArrowRight size={15} />
                        </>
                      )}
                    </button>
                  </form>

                  <div className="aq-footer-switch">
                    <span>Already have an account?</span>
                    <button
                      type="button"
                      className="aq-link-btn"
                      onClick={() => openAuth("login")}
                    >
                      Sign in
                    </button>
                  </div>
                </>
              )}

              {authMode === "setup" && (
                <form className="aq-form" onSubmit={handleSetupSubmit}>
                  <div className="aq-field">
                    <label htmlFor="aq-setup-name">Admin name</label>
                    <input
                      id="aq-setup-name"
                      className="aq-input"
                      type="text"
                      required
                      value={adminName}
                      onChange={e => setAdminName(e.target.value)}
                    />
                  </div>
                  <div className="aq-field">
                    <label htmlFor="aq-setup-email">Admin email</label>
                    <input
                      id="aq-setup-email"
                      className="aq-input"
                      type="email"
                      required
                      value={email}
                      onChange={e => setEmail(e.target.value)}
                    />
                  </div>
                  <div className="aq-field">
                    <label htmlFor="aq-setup-pass">Password</label>
                    <input
                      id="aq-setup-pass"
                      className="aq-input"
                      type="password"
                      required
                      minLength={8}
                      value={password}
                      onChange={e => setPassword(e.target.value)}
                    />
                  </div>
                  <button
                    type="submit"
                    className="aq-submit"
                    disabled={setupAdminMutation.isPending}
                  >
                    {setupAdminMutation.isPending ? (
                      <>
                        <Loader2 size={15} className="animate-spin" />
                        Initializing...
                      </>
                    ) : (
                      <>
                        <UserCheck size={15} />
                        Create admin account
                      </>
                    )}
                  </button>
                </form>
              )}

              {authMode === "forgotPassword" && (
                <form
                  className="aq-form"
                  onSubmit={e => {
                    e.preventDefault();
                    setErrorMessage(null);
                    requestResetMutation.mutate({ email: email.trim() });
                  }}
                >
                  <div className="aq-field">
                    <label htmlFor="aq-forgot-email">Work email</label>
                    <input
                      id="aq-forgot-email"
                      className="aq-input"
                      type="email"
                      required
                      value={email}
                      onChange={e => setEmail(e.target.value)}
                      placeholder="you@company.com"
                    />
                  </div>
                  <button
                    type="submit"
                    className="aq-submit"
                    disabled={requestResetMutation.isPending}
                  >
                    {requestResetMutation.isPending ? (
                      <>
                        <Loader2 size={15} className="animate-spin" />
                        Sending link...
                      </>
                    ) : (
                      <>
                        <KeyRound size={15} />
                        Send reset link
                      </>
                    )}
                  </button>
                  <div className="aq-footer-switch">
                    <button
                      type="button"
                      className="aq-link-btn"
                      onClick={() => openAuth("login")}
                    >
                      Back to sign in
                    </button>
                  </div>
                </form>
              )}

              {authMode === "verifyResetCode" && (
                <form
                  className="aq-form"
                  onSubmit={e => {
                    e.preventDefault();
                    setErrorMessage(null);
                    resetPasswordMutation.mutate({
                      code: resetCode.trim(),
                      password: newPassword,
                    });
                  }}
                >
                  <div className="aq-field">
                    <label htmlFor="aq-reset-code">6-digit code</label>
                    <input
                      id="aq-reset-code"
                      className="aq-input aq-otp-input"
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      value={resetCode}
                      onChange={e =>
                        setResetCode(
                          e.target.value.replace(/\D/g, "").slice(0, 6)
                        )
                      }
                      placeholder="000000"
                    />
                  </div>
                  <div className="aq-field">
                    <label htmlFor="aq-reset-newpass">New password</label>
                    <input
                      id="aq-reset-newpass"
                      className="aq-input"
                      type="password"
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={e => setNewPassword(e.target.value)}
                    />
                  </div>
                  <button
                    type="submit"
                    className="aq-submit"
                    disabled={resetPasswordMutation.isPending}
                  >
                    {resetPasswordMutation.isPending
                      ? "Updating..."
                      : "Update password"}
                  </button>
                </form>
              )}

              {authMode === "resetPassword" && (
                <form
                  className="aq-form"
                  onSubmit={e => {
                    e.preventDefault();
                    setErrorMessage(null);
                    resetPasswordMutation.mutate({
                      token: resetToken,
                      password: newPassword,
                    });
                  }}
                >
                  <div className="aq-field">
                    <label htmlFor="aq-token-newpass">New password</label>
                    <input
                      id="aq-token-newpass"
                      className="aq-input"
                      type="password"
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={e => setNewPassword(e.target.value)}
                      placeholder="Minimum 8 characters"
                    />
                  </div>
                  <button
                    type="submit"
                    className="aq-submit"
                    disabled={resetPasswordMutation.isPending}
                  >
                    {resetPasswordMutation.isPending
                      ? "Updating password..."
                      : "Save new password"}
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
