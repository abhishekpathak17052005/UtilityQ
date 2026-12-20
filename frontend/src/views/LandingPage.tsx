import { BrandMark } from "@/components/BrandMark";
import { useState, useEffect } from "react";
import { Link, useLocation } from "wouter";
import { trpc } from "@/lib/trpc";
import { PRODUCT_NAME } from "@/lib/brand";
import { savePendingOrgSetupDraft } from "@/lib/pendingOrgSetup";
import { trackLogin, trackSignUp } from "@/lib/analytics";
import { useAuth } from "@/contexts/AuthContext";
import {
  ShieldCheck,
  Clock,
  Gauge,
  FileBarChart2,
  Users,
  CheckCircle2,
  Lock,
  ArrowRight,
  Building,
  Building2,
  KeyRound,
  AlertCircle,
  Loader2,
  LogIn,
  UserCheck,
  UserPlus,
  Compass,
  Search,
  Hash,
  Mail,
  Phone,
  ArrowUp,
  Linkedin,
  Twitter,
  Facebook,
  Shield,
  Award,
  Send,
  Check,
} from "lucide-react";

interface LandingPageProps {
  onSignInSuccess?: () => void;
}

export default function LandingPage({ onSignInSuccess }: LandingPageProps) {
  const [, setLocation] = useLocation();
  const { user, refresh } = useAuth();
  const [previewBillableHours, setPreviewBillableHours] = useState(480.0);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setPreviewBillableHours(hours =>
        Number((hours >= 510 ? 480 : hours + 0.1).toFixed(1))
      );
    }, 1500);

    return () => window.clearInterval(timer);
  }, []);

  // Dialog / Modal state
  const [authMode, setAuthMode] = useState<
    | "none"
    | "login"
    | "forgotPassword"
    | "verifyResetCode"
    | "resetPassword"
    | "setup"
    | "registerOrg"
    | "employeeSignup"
  >("none");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [adminName, setAdminName] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [resetToken, setResetToken] = useState("");
  const [resetCode, setResetCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [resetNotice, setResetNotice] = useState<string | null>(null);

  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get("resetToken");
    if (token) {
      setResetToken(token);
      setAuthMode("resetPassword");
      window.history.replaceState({}, "", window.location.pathname);
      return;
    }
    if (new URLSearchParams(window.location.search).get("auth") === "login") {
      setAuthMode("login");
      window.history.replaceState({}, "", window.location.pathname);
    }
  }, []);

  // Register Org State
  const [orgName, setOrgName] = useState("");
  const [orgSlug, setOrgSlug] = useState("");
  const [orgDesc, setOrgDesc] = useState("");

  // Employee Signup State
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

  useEffect(() => {
    const timer = setTimeout(
      () => setDebouncedSearch(searchOrgQuery.trim()),
      200
    );
    return () => clearTimeout(timer);
  }, [searchOrgQuery]);

  // Newsletter & Footer state
  const [newsletterEmail, setNewsletterEmail] = useState("");
  const [subscribed, setSubscribed] = useState(false);
  const [subscribeError, setSubscribeError] = useState<string | null>(null);
  const [showScrollTop, setShowScrollTop] = useState(false);

  const subscribeMutation = trpc.system.subscribeUpdates.useMutation({
    onSuccess: () => {
      setSubscribeError(null);
      setSubscribed(true);
      setNewsletterEmail("");
      setTimeout(() => setSubscribed(false), 5000);
    },
    onError: err => {
      setSubscribeError(err.message || "Unable to subscribe right now.");
    },
  });

  useEffect(() => {
    const handleScroll = () => {
      setShowScrollTop(window.scrollY > 250);
    };
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  const handleSubscribe = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newsletterEmail.trim();
    if (!trimmed) return;
    setSubscribeError(null);
    subscribeMutation.mutate({ email: trimmed });
  };

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const canSetupQuery = trpc.auth.canSetupAdmin.useQuery(undefined, {
    enabled: authMode !== null,
    staleTime: 60_000,
  });
  const { data: searchOrgs = [], isLoading: searchLoading } =
    trpc.organizations.search.useQuery(
      { query: debouncedSearch, limit: 5 },
      { enabled: authMode === "employeeSignup" }
    );
  const signInAttendanceMutation = trpc.attendance.signIn.useMutation();

  const loginMutation = trpc.auth.login.useMutation({
    onSuccess: async () => {
      trackLogin();
      try {
        await signInAttendanceMutation.mutateAsync();
      } catch {
        // Login remains successful when an attendance session cannot be started.
      }
      setErrorMessage(null);
      setAuthMode("none");
      if (refresh) await refresh();
      if (onSignInSuccess) onSignInSuccess();
      setLocation("/");
    },
    onError: error => {
      setErrorMessage(
        error.message ||
          "Invalid credentials. Please verify your email and password."
      );
    },
  });

  const setupAdminMutation = trpc.auth.setupAdmin.useMutation({
    onSuccess: async () => {
      trackSignUp("initial_admin_setup");
      try {
        await signInAttendanceMutation.mutateAsync();
      } catch {}
      setErrorMessage(null);
      setAuthMode("none");
      if (refresh) await refresh();
      if (onSignInSuccess) onSignInSuccess();
      setLocation("/");
    },
    onError: error => {
      setErrorMessage(
        error.message || "Failed to initialize administrator account."
      );
    },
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
        setErrorMessage(null);
        setAuthMode("none");
        setLocation("/pricing?setup=org");
      },
      onError: error => {
        setErrorMessage(error.message || "Failed to validate organization.");
      },
    });

  const employeeSignupMutation = trpc.auth.signup.useMutation({
    onSuccess: async () => {
      trackSignUp("employee_signup");
      try {
        await signInAttendanceMutation.mutateAsync();
      } catch {}
      setErrorMessage(null);
      setAuthMode("none");
      if (refresh) await refresh();
      if (onSignInSuccess) onSignInSuccess();
      setLocation("/");
    },
    onError: error => {
      setErrorMessage(error.message || "Failed to create employee account.");
    },
  });

  const requestResetMutation = trpc.auth.requestPasswordReset.useMutation({
    onSuccess: result => {
      setErrorMessage(null);
      setResetNotice(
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
      setResetNotice("Your password has been updated. You can sign in now.");
      setPassword("");
      setNewPassword("");
      setResetCode("");
      setAuthMode("login");
    },
    onError: error =>
      setErrorMessage(error.message || "Could not reset your password."),
  });

  const handleLoginSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    if (!email.trim() || !password) {
      setErrorMessage("Please enter both email and password.");
      return;
    }
    loginMutation.mutate({ email: email.trim(), password });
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
    validateOrgDraftMutation.mutate({
      organizationName: orgName.trim(),
      organizationSlug: orgSlug.trim(),
      description: orgDesc.trim() || undefined,
      adminName: adminName.trim(),
      adminEmail: email.trim(),
      password,
    });
  };

  const handleEmployeeSignupSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    if (!employeeName.trim() || !email.trim() || !password) {
      setErrorMessage("Please enter your name, email, and password.");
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

  return (
    <div className="landing-container">
      {/* Top Navigation */}
      <header className="landing-header">
        <div className="landing-header-inner">
          <div className="landing-brand">
            <BrandMark className="brand-logo" />
            <div className="brand-titles">
              <span className="brand-name">{PRODUCT_NAME}</span>
              <span className="brand-tagline">
                Consultant Operations & Analytics
              </span>
            </div>
          </div>

          <nav className="landing-nav-actions">
            <Link
              href="/pricing"
              className="btn-ghost-cyan"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                textDecoration: "none",
              }}
            >
              <span>Pricing</span>
            </Link>
            {user ? (
              <Link href="/" className="btn-primary-glow">
                Go to Dashboard
                <ArrowRight size={16} />
              </Link>
            ) : (
              <>
                <button
                  onClick={() => {
                    setErrorMessage(null);
                    setAuthMode("registerOrg");
                  }}
                  className="btn-ghost-cyan"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                  }}
                >
                  <Building2 size={15} />
                  <span>Create Organization</span>
                </button>
                <button
                  onClick={() => {
                    setErrorMessage(null);
                    setAuthMode("employeeSignup");
                  }}
                  className="btn-ghost-cyan"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                  }}
                >
                  <Compass size={15} />
                  <span>Join as Employee</span>
                </button>
                <button
                  onClick={() => {
                    setErrorMessage(null);
                    setAuthMode("login");
                  }}
                  className="btn-primary-glow"
                >
                  <LogIn size={16} />
                  Log In
                </button>
              </>
            )}
          </nav>
        </div>
      </header>

      {/* Hero Section */}
      <section className="landing-hero">
        <div className="hero-content">
          <div className="hero-pill">
            <Building2 size={14} className="text-blue-600" />
            <span>Consultant Operations Platform</span>
          </div>

          <h1 className="hero-headline">
            Every Consultant. <br />
            <span className="headline-gradient">
              Every Project. Every Billable Hour.
            </span>
          </h1>

          <p
            className="hero-subtext"
            style={{
              textAlign: "center",
              marginLeft: "auto",
              marginRight: "auto",
            }}
          >
            Bring your consulting operations into one workspace. Manage your
            team, track utilization, streamline timesheets, and gain visibility
            into project delivery.
          </p>

          <div className="hero-cta-group">
            {user ? (
              <Link href="/" className="btn-hero-primary">
                Open your workspace
                <ArrowRight size={18} />
              </Link>
            ) : (
              <>
                <button
                  onClick={() => {
                    setErrorMessage(null);
                    setAuthMode("registerOrg");
                  }}
                  className="btn-hero-primary"
                >
                  Create an Organization
                  <ArrowRight size={18} />
                </button>
                <button
                  onClick={() => {
                    setErrorMessage(null);
                    setAuthMode("employeeSignup");
                  }}
                  className="btn-hero-secondary"
                >
                  <Compass size={18} />
                  Join a Team
                </button>
              </>
            )}
          </div>
        </div>

        {/* Illustrative dashboard preview with explicitly labeled sample values */}
        <div
          className="landing-preview"
          style={{
            width: "100%",
            maxWidth: "1060px",
            background: "#FFFFFF",
            border: "1px solid #E2E8F0",
            borderRadius: "20px",
            boxShadow:
              "0 20px 45px -10px rgba(15, 23, 42, 0.08), 0 1px 3px rgba(15, 23, 42, 0.05)",
            margin: "0 auto 36px",
            textAlign: "left",
          }}
        >
          {/* Header of preview card */}
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              borderBottom: "1px solid #F1F5F9",
              paddingBottom: "16px",
              marginBottom: "20px",
              flexWrap: "wrap",
              gap: "12px",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
              <div
                style={{
                  width: "36px",
                  height: "36px",
                  borderRadius: "10px",
                  background: "#EFF6FF",
                  border: "1px solid #DBEAFE",
                  display: "grid",
                  placeItems: "center",
                  color: "#2563EB",
                  fontWeight: 800,
                  fontSize: "14px",
                }}
              >
                UQ
              </div>
              <div>
                <h4
                  style={{
                    margin: 0,
                    fontSize: "15px",
                    fontWeight: 800,
                    color: "#0F172A",
                  }}
                >
                  Apex Horizon Practice • Executive Operations Console
                </h4>
                <span style={{ fontSize: "12px", color: "#64748B" }}>
                  Active reporting window:{" "}
                  <strong>Current Period (Q4 2026)</strong>
                </span>
              </div>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <span
                style={{
                  fontSize: "12px",
                  fontWeight: 650,
                  color: "#475569",
                  background: "#F1F5F9",
                  border: "1px solid #CBD5E1",
                  padding: "4px 10px",
                  borderRadius: "9999px",
                }}
              >
                Illustrative preview · sample data, not live
              </span>
            </div>
          </div>

          {/* Metric Chips Row */}
          <div
            className="landing-preview-metrics"
            style={{
              gap: "16px",
              marginBottom: "24px",
            }}
          >
            <div
              style={{
                background: "#F8FAFC",
                border: "1px solid #E2E8F0",
                borderRadius: "12px",
                padding: "14px 16px",
              }}
            >
              <span
                style={{
                  fontSize: "11px",
                  color: "#64748B",
                  fontWeight: 700,
                  textTransform: "uppercase",
                  letterSpacing: "0.05em",
                }}
              >
                Billable Utilization
              </span>
              <div
                style={{
                  display: "flex",
                  alignItems: "baseline",
                  gap: "8px",
                  marginTop: "4px",
                }}
              >
                <strong
                  style={{
                    fontSize: "22px",
                    fontWeight: 850,
                    color: "#0F172A",
                  }}
                >
                  94.2%
                </strong>
                <span
                  style={{
                    fontSize: "11px",
                    fontWeight: 700,
                    color: "#10B981",
                  }}
                >
                  +4.1% vs target
                </span>
              </div>
            </div>
            <div
              style={{
                background: "#F8FAFC",
                border: "1px solid #E2E8F0",
                borderRadius: "12px",
                padding: "14px 16px",
              }}
            >
              <span
                style={{
                  fontSize: "11px",
                  color: "#64748B",
                  fontWeight: 700,
                  textTransform: "uppercase",
                  letterSpacing: "0.05em",
                }}
              >
                Period Billable Hours
              </span>
              <div
                style={{
                  display: "flex",
                  alignItems: "baseline",
                  gap: "8px",
                  marginTop: "4px",
                }}
              >
                <strong
                  style={{
                    fontSize: "22px",
                    fontWeight: 850,
                    color: "#0F172A",
                  }}
                >
                  {previewBillableHours.toFixed(1)}h
                </strong>
                <span style={{ fontSize: "11px", color: "#64748B" }}>
                  of 510h capacity
                </span>
              </div>
              <span
                style={{
                  display: "block",
                  marginTop: "8px",
                  fontSize: "10px",
                  color: "#64748B",
                }}
              >
                Demo counter updates every 1–2 seconds
              </span>
            </div>
            <div
              style={{
                background: "#F8FAFC",
                border: "1px solid #E2E8F0",
                borderRadius: "12px",
                padding: "14px 16px",
              }}
            >
              <span
                style={{
                  fontSize: "11px",
                  color: "#64748B",
                  fontWeight: 700,
                  textTransform: "uppercase",
                  letterSpacing: "0.05em",
                }}
              >
                Estimated Revenue
              </span>
              <div
                style={{
                  display: "flex",
                  alignItems: "baseline",
                  gap: "8px",
                  marginTop: "4px",
                }}
              >
                <strong
                  style={{
                    fontSize: "22px",
                    fontWeight: 850,
                    color: "#2563EB",
                  }}
                >
                  $142,850
                </strong>
                <span style={{ fontSize: "11px", color: "#64748B" }}>
                  USD blended
                </span>
              </div>
            </div>
            <div
              style={{
                background: "#F8FAFC",
                border: "1px solid #E2E8F0",
                borderRadius: "12px",
                padding: "14px 16px",
              }}
            >
              <span
                style={{
                  fontSize: "11px",
                  color: "#64748B",
                  fontWeight: 700,
                  textTransform: "uppercase",
                  letterSpacing: "0.05em",
                }}
              >
                Approval Governance
              </span>
              <div
                style={{
                  display: "flex",
                  alignItems: "baseline",
                  gap: "8px",
                  marginTop: "4px",
                }}
              >
                <strong
                  style={{
                    fontSize: "22px",
                    fontWeight: 850,
                    color: "#10B981",
                  }}
                >
                  100%
                </strong>
                <span style={{ fontSize: "11px", color: "#64748B" }}>
                  0 unreviewed
                </span>
              </div>
            </div>
          </div>

          {/* Sample Active Consultants Table */}
          <div
            tabIndex={0}
            role="region"
            aria-label="Sample consultant table"
            className="landing-preview-table table-scroll"
            style={{
              border: "1px solid #E2E8F0",
              borderRadius: "12px",
            }}
          >
            <table
              style={{
                width: "100%",
                borderCollapse: "collapse",
                fontSize: "13px",
              }}
            >
              <thead>
                <tr
                  style={{
                    background: "#F8FAFC",
                    borderBottom: "1px solid #E2E8F0",
                    textAlign: "left",
                  }}
                >
                  <th
                    style={{
                      padding: "10px 14px",
                      fontWeight: 700,
                      color: "#475569",
                    }}
                  >
                    Consultant Practitioner
                  </th>
                  <th
                    style={{
                      padding: "10px 14px",
                      fontWeight: 700,
                      color: "#475569",
                    }}
                  >
                    Role & Practice
                  </th>
                  <th
                    style={{
                      padding: "10px 14px",
                      fontWeight: 700,
                      color: "#475569",
                    }}
                  >
                    Logged / Target
                  </th>
                  <th
                    style={{
                      padding: "10px 14px",
                      fontWeight: 700,
                      color: "#475569",
                    }}
                  >
                    Rate Lock
                  </th>
                  <th
                    style={{
                      padding: "10px 14px",
                      fontWeight: 700,
                      color: "#475569",
                    }}
                  >
                    Governance Status
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr style={{ borderBottom: "1px solid #F1F5F9" }}>
                  <td
                    style={{
                      padding: "12px 14px",
                      fontWeight: 700,
                      color: "#0F172A",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "8px",
                      }}
                    >
                      <div
                        style={{
                          width: "28px",
                          height: "28px",
                          borderRadius: "50%",
                          background: "#DBEAFE",
                          color: "#1D4ED8",
                          display: "grid",
                          placeItems: "center",
                          fontSize: "11px",
                          fontWeight: 800,
                        }}
                      >
                        MV
                      </div>
                      <span>Marcus Vance</span>
                    </div>
                  </td>
                  <td style={{ padding: "12px 14px", color: "#475569" }}>
                    Principal Cloud Architect
                  </td>
                  <td style={{ padding: "12px 14px" }}>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "8px",
                      }}
                    >
                      <span style={{ fontWeight: 700, color: "#0F172A" }}>
                        38.5h / 40.0h
                      </span>
                      <span
                        style={{
                          fontSize: "11px",
                          color: "#10B981",
                          fontWeight: 700,
                        }}
                      >
                        96%
                      </span>
                    </div>
                  </td>
                  <td
                    style={{
                      padding: "12px 14px",
                      fontWeight: 650,
                      color: "#0F172A",
                    }}
                  >
                    $185/hr <small style={{ color: "#64748B" }}>USD</small>
                  </td>
                  <td style={{ padding: "12px 14px" }}>
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "4px",
                        padding: "3px 8px",
                        borderRadius: "6px",
                        background: "#ECFDF5",
                        color: "#059669",
                        fontSize: "11px",
                        fontWeight: 700,
                      }}
                    >
                      <CheckCircle2 size={12} /> Approved
                    </span>
                  </td>
                </tr>
                <tr style={{ borderBottom: "1px solid #F1F5F9" }}>
                  <td
                    style={{
                      padding: "12px 14px",
                      fontWeight: 700,
                      color: "#0F172A",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "8px",
                      }}
                    >
                      <div
                        style={{
                          width: "28px",
                          height: "28px",
                          borderRadius: "50%",
                          background: "#F3E8FF",
                          color: "#7E22CE",
                          display: "grid",
                          placeItems: "center",
                          fontSize: "11px",
                          fontWeight: 800,
                        }}
                      >
                        ER
                      </div>
                      <span>Elena Rostova</span>
                    </div>
                  </td>
                  <td style={{ padding: "12px 14px", color: "#475569" }}>
                    Lead Strategy Director
                  </td>
                  <td style={{ padding: "12px 14px" }}>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "8px",
                      }}
                    >
                      <span style={{ fontWeight: 700, color: "#0F172A" }}>
                        40.0h / 40.0h
                      </span>
                      <span
                        style={{
                          fontSize: "11px",
                          color: "#10B981",
                          fontWeight: 700,
                        }}
                      >
                        100%
                      </span>
                    </div>
                  </td>
                  <td
                    style={{
                      padding: "12px 14px",
                      fontWeight: 650,
                      color: "#0F172A",
                    }}
                  >
                    €195/hr <small style={{ color: "#64748B" }}>EUR</small>
                  </td>
                  <td style={{ padding: "12px 14px" }}>
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "4px",
                        padding: "3px 8px",
                        borderRadius: "6px",
                        background: "#ECFDF5",
                        color: "#059669",
                        fontSize: "11px",
                        fontWeight: 700,
                      }}
                    >
                      <CheckCircle2 size={12} /> Approved
                    </span>
                  </td>
                </tr>
                <tr>
                  <td
                    style={{
                      padding: "12px 14px",
                      fontWeight: 700,
                      color: "#0F172A",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "8px",
                      }}
                    >
                      <div
                        style={{
                          width: "28px",
                          height: "28px",
                          borderRadius: "50%",
                          background: "#FEF3C7",
                          color: "#B45309",
                          display: "grid",
                          placeItems: "center",
                          fontSize: "11px",
                          fontWeight: 800,
                        }}
                      >
                        DC
                      </div>
                      <span>David Cho</span>
                    </div>
                  </td>
                  <td style={{ padding: "12px 14px", color: "#475569" }}>
                    Data Systems Consultant
                  </td>
                  <td style={{ padding: "12px 14px" }}>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "8px",
                      }}
                    >
                      <span style={{ fontWeight: 700, color: "#0F172A" }}>
                        32.0h / 36.0h
                      </span>
                      <span
                        style={{
                          fontSize: "11px",
                          color: "#3B82F6",
                          fontWeight: 700,
                        }}
                      >
                        89%
                      </span>
                    </div>
                  </td>
                  <td
                    style={{
                      padding: "12px 14px",
                      fontWeight: 650,
                      color: "#0F172A",
                    }}
                  >
                    $160/hr <small style={{ color: "#64748B" }}>USD</small>
                  </td>
                  <td style={{ padding: "12px 14px" }}>
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "4px",
                        padding: "3px 8px",
                        borderRadius: "6px",
                        background: "#EFF6FF",
                        color: "#2563EB",
                        fontSize: "11px",
                        fontWeight: 700,
                      }}
                    >
                      <Clock size={12} /> In Review
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* Hero Architectural Highlights (Secondary Pure White Cards) */}
        <div className="hero-stats-grid">
          <div className="stat-card">
            <div className="stat-icon-wrap">
              <Users size={22} />
            </div>
            <div className="stat-info">
              <h3>Capacity Planning</h3>
              <p>
                Dynamic business-day calendar calculations & workload
                forecasting
              </p>
            </div>
          </div>
          <div className="stat-card">
            <div className="stat-icon-wrap">
              <Clock size={22} />
            </div>
            <div className="stat-info">
              <h3>Precision Tracking</h3>
              <p>
                Granular project tracking with strict self-approval prevention
              </p>
            </div>
          </div>
          <div className="stat-card">
            <div className="stat-icon-wrap">
              <Gauge size={22} />
            </div>
            <div className="stat-info">
              <h3>Utilization Insights</h3>
              <p>
                Target vs. billable variance monitoring across practice
                departments
              </p>
            </div>
          </div>
          <div className="stat-card">
            <div className="stat-icon-wrap">
              <FileBarChart2 size={22} />
            </div>
            <div className="stat-info">
              <h3>Multi-Currency Billing</h3>
              <p>
                Historical rate snapshots in USD, EUR, GBP, and INR with zero
                drift
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Enterprise Core Capabilities */}
      <section className="landing-features" id="enterprise-capabilities">
        <div className="section-head">
          <span className="section-eyebrow">Enterprise Core Capabilities</span>
          <h2>Engineered for High-Performance Consulting Operations</h2>
          <p>
            Built from the ground up for strict financial integrity and
            organizational accountability.
          </p>
        </div>

        {/* Feature Pillars */}
        <div className="features-grid">
          <div className="feature-box">
            <div className="feature-icon">
              <Building2 size={24} />
            </div>
            <h3>Multi-Tenant Architecture</h3>
            <p>
              Organization-scoped records keep client, project, consultant, and
              financial operations within the correct workspace.
            </p>
            <ul className="feature-list">
              <li>
                <CheckCircle2 size={16} /> Safe organization discovery search
              </li>
              <li>
                <CheckCircle2 size={16} /> Admin join request review & approval
              </li>
              <li>
                <CheckCircle2 size={16} /> Persistent in-app notifications
              </li>
            </ul>
          </div>

          <div className="feature-box">
            <div className="feature-icon">
              <Users size={24} />
            </div>
            <h3>Consultant Management</h3>
            <p>
              Maintain accurate practitioner profiles, departmental assignments,
              weekly capacity hours, and base billing rates with complete
              revision history.
            </p>
            <ul className="feature-list">
              <li>
                <CheckCircle2 size={16} /> Departmental capacity mapping
              </li>
              <li>
                <CheckCircle2 size={16} /> Active and leave status tracking
              </li>
              <li>
                <CheckCircle2 size={16} /> Scoped consultant portal views
              </li>
            </ul>
          </div>

          <div className="feature-box">
            <div className="feature-icon">
              <Clock size={24} />
            </div>
            <h3>Time Tracking & Workflow</h3>
            <p>
              Complete draft-to-approval lifecycle with optimistic concurrency,
              audit logging, and independent verification.
            </p>
            <ul className="feature-list">
              <li>
                <CheckCircle2 size={16} /> Strict self-approval prevention
              </li>
              <li>
                <CheckCircle2 size={16} /> Duplicate entry defense
              </li>
              <li>
                <CheckCircle2 size={16} /> Rejection audit trail & reasons
              </li>
            </ul>
          </div>
        </div>
      </section>

      {/* Enterprise Footer matching reference design */}
      <footer className="landing-footer">
        <div className="landing-footer-inner">
          <div className="landing-footer-grid">
            {/* Column 1: Brand & Compliance */}
            <div className="footer-col-brand">
              <div
                className="landing-brand footer-brand"
                style={{
                  marginBottom: "16px",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "10px",
                }}
              >
                <BrandMark className="brand-logo" />
                <div className="brand-titles">
                  <span
                    className="brand-name"
                    style={{
                      fontSize: "20px",
                      fontWeight: 900,
                      color: "#0F172A",
                      letterSpacing: "-0.02em",
                    }}
                  >
                    UtilityQ
                  </span>
                  <span
                    className="brand-tagline"
                    style={{
                      display: "block",
                      fontSize: "11px",
                      color: "#64748B",
                      fontWeight: 600,
                    }}
                  >
                    Consultant Operations & Analytics
                  </span>
                </div>
              </div>
              <p className="footer-desc">
                UtilityQ provides tools for consultant operations, with
                organization scoping and role-based access controls. Review your
                organization’s requirements before storing sensitive data.
              </p>
              <div className="footer-social-row">
                <a
                  href="#facebook"
                  className="footer-social-btn"
                  aria-label="Facebook"
                  onClick={e => e.preventDefault()}
                >
                  <Facebook size={16} />
                </a>
                <a
                  href="#twitter"
                  className="footer-social-btn"
                  aria-label="X (Twitter)"
                  onClick={e => e.preventDefault()}
                >
                  <Twitter size={16} />
                </a>
                <a
                  href="#linkedin"
                  className="footer-social-btn"
                  aria-label="LinkedIn"
                  onClick={e => e.preventDefault()}
                >
                  <Linkedin size={16} />
                </a>
              </div>
              <div className="footer-badges-row">
                <span className="footer-badge-seal footer-badge-gdpr">
                  <Shield size={13} />
                  Organization Scoped
                </span>
                <span className="footer-badge-seal footer-badge-iso">
                  <Award size={13} />
                  Role Based Access
                </span>
              </div>
            </div>

            {/* Column 2: Services / Capabilities */}
            <div className="footer-col">
              <h4 className="footer-col-title">Services</h4>
              <div className="footer-title-bar" />
              <ul className="footer-link-list">
                <li>
                  <Link href="/services/workspace-portal">
                    Enterprise Workspace Portal
                  </Link>
                </li>
                <li>
                  <Link href="/services/consultant-directory">
                    Consultant Directory & Capacity
                  </Link>
                </li>
                <li>
                  <Link href="/services/multi-currency-billing">
                    Multi-Currency Billing
                  </Link>
                </li>
                <li>
                  <Link href="/services/time-tracking">
                    Time Tracking & Strict Audit
                  </Link>
                </li>
                <li>
                  <Link href="/services/utilization-analytics">
                    Utilization Analytics
                  </Link>
                </li>
              </ul>
            </div>

            {/* Column 3: Resources */}
            <div className="footer-col">
              <h4 className="footer-col-title">Resources</h4>
              <div className="footer-title-bar" />
              <ul className="footer-link-list">
                <li>
                  <Link href="/resources/documentation">
                    Documentation & Guides
                  </Link>
                </li>
                <li>
                  <Link href="/resources/success-stories">Success Stories</Link>
                </li>
                <li>
                  <Link href="/pricing">Pricing & INR Plans</Link>
                </li>
                <li>
                  <Link href="/resources/security-privacy">
                    Security & Privacy Policy
                  </Link>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => setAuthMode("registerOrg")}
                  >
                    Register New Organization
                  </button>
                </li>
              </ul>
            </div>

            {/* Column 4: Contact & Sign Up */}
            <div className="footer-col">
              <h4 className="footer-col-title">Sign Up</h4>
              <div className="footer-title-bar" />
              <div className="footer-contact-info">
                <p>
                  For account support, contact your organization administrator.
                </p>
              </div>

              {/* Highlighted Emerald Subscribe Box */}
              <div className="footer-subscribe-card">
                {subscribed ? (
                  <div className="footer-subscribe-success">
                    <Check size={16} /> Subscribed for latest updates!
                  </div>
                ) : (
                  <form onSubmit={handleSubscribe} style={{ margin: 0 }}>
                    <div
                      className="footer-subscribe-btn"
                      style={{ marginBottom: "8px" }}
                    >
                      <span>
                        Subscribe for <br />
                        latest updates
                      </span>
                      <Mail size={22} />
                    </div>
                    <div className="footer-subscribe-input-row">
                      <input
                        type="email"
                        aria-label="Email address for product updates"
                        placeholder="Enter your email"
                        value={newsletterEmail}
                        onChange={e => setNewsletterEmail(e.target.value)}
                        required
                      />
                      <button
                        type="submit"
                        disabled={subscribeMutation.isPending}
                      >
                        {subscribeMutation.isPending ? "Joining..." : "Join"}
                      </button>
                    </div>
                    {subscribeError && (
                      <p
                        role="alert"
                        style={{
                          margin: "6px 0 0",
                          fontSize: "12px",
                          color: "#FCA5A5",
                        }}
                      >
                        {subscribeError}
                      </p>
                    )}
                  </form>
                )}
              </div>
            </div>
          </div>

          {/* Bottom Copyright Row */}
          <div className="footer-bottom-bar">
            <span>
              © 2026 UtilityQ All rights reserved. Built for strict financial
              integrity.
            </span>
            <span>Version 1.0.0 · Preview</span>
          </div>
        </div>
      </footer>

      {/* Floating Scroll-to-Top Button */}
      {showScrollTop && (
        <button
          className="footer-scroll-top-btn"
          onClick={scrollToTop}
          aria-label="Scroll to top"
          title="Scroll to top"
        >
          <ArrowUp size={18} />
        </button>
      )}

      {/* Auth Modal Overlay */}
      {authMode !== "none" && (
        <div className="auth-modal-overlay">
          <div
            className="auth-modal-card"
            style={{ maxWidth: authMode === "registerOrg" ? "520px" : "480px" }}
          >
            <div className="auth-modal-head">
              <div className="auth-modal-title">
                {authMode === "login" && (
                  <>
                    <Lock size={20} className="text-blue-600" />
                    <h3>UtilityQ Log In</h3>
                  </>
                )}
                {authMode === "forgotPassword" && (
                  <>
                    <KeyRound size={20} className="text-blue-600" />
                    <h3>Reset your password</h3>
                  </>
                )}
                {authMode === "verifyResetCode" && (
                  <>
                    <KeyRound size={20} className="text-blue-600" />
                    <h3>Enter your reset code</h3>
                  </>
                )}
                {authMode === "resetPassword" && (
                  <>
                    <KeyRound size={20} className="text-blue-600" />
                    <h3>Choose a new password</h3>
                  </>
                )}
                {authMode === "registerOrg" && (
                  <>
                    <Building2 size={20} className="text-blue-600" />
                    <h3>Create Organization & Admin</h3>
                  </>
                )}
                {authMode === "employeeSignup" && (
                  <>
                    <Compass size={20} className="text-blue-600" />
                    <h3>Employee Account & Join Request</h3>
                  </>
                )}
                {authMode === "setup" && (
                  <>
                    <ShieldCheck size={20} className="text-blue-600" />
                    <h3>System Bootstrap Admin</h3>
                  </>
                )}
              </div>
              <button
                type="button"
                className="auth-modal-close"
                onClick={() => setAuthMode("none")}
                aria-label="Close modal"
              >
                &times;
              </button>
            </div>

            {errorMessage && (
              <div className="auth-error-banner">
                <AlertCircle size={16} />
                <span>{errorMessage}</span>
              </div>
            )}
            {resetNotice && (
              <div className="auth-success-banner" role="status">
                {resetNotice}
              </div>
            )}

            {/* LOGIN FORM */}
            {authMode === "login" && (
              <form onSubmit={handleLoginSubmit} className="auth-form">
                <div className="form-field">
                  <label htmlFor="login-email">Work Email</label>
                  <input
                    id="login-email"
                    type="email"
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    placeholder="name@company.com"
                    autoComplete="email"
                    required
                    disabled={loginMutation.isPending}
                  />
                </div>

                <div className="form-field">
                  <label htmlFor="login-password">Password</label>
                  <input
                    id="login-password"
                    type="password"
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    placeholder="••••••••••••"
                    autoComplete="current-password"
                    required
                    disabled={loginMutation.isPending}
                  />
                </div>

                <button
                  type="submit"
                  className="btn-auth-submit"
                  disabled={loginMutation.isPending}
                >
                  {loginMutation.isPending ? (
                    <>
                      <Loader2 size={16} className="spin" />
                      Authenticating...
                    </>
                  ) : (
                    <>
                      <LogIn size={16} />
                      Log In
                    </>
                  )}
                </button>

                <div
                  className="auth-switch-note"
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    gap: "8px",
                    flexWrap: "wrap",
                  }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMessage(null);
                      setAuthMode("registerOrg");
                    }}
                  >
                    Create Organization
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMessage(null);
                      setResetNotice(null);
                      setAuthMode("forgotPassword");
                    }}
                  >
                    Forgot password?
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMessage(null);
                      setAuthMode("employeeSignup");
                    }}
                  >
                    Join as Employee
                  </button>
                </div>
              </form>
            )}

            {authMode === "forgotPassword" && (
              <form
                className="auth-form"
                onSubmit={e => {
                  e.preventDefault();
                  setErrorMessage(null);
                  setResetNotice(null);
                  requestResetMutation.mutate({ email: email.trim() });
                }}
              >
                <p>
                  Enter the email address on your account and we’ll send you a
                  reset link.
                </p>
                <div className="form-field">
                  <label htmlFor="reset-email">Work Email</label>
                  <input
                    id="reset-email"
                    type="email"
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    autoComplete="email"
                    required
                  />
                </div>
                <button
                  className="btn-auth-submit"
                  type="submit"
                  disabled={requestResetMutation.isPending}
                >
                  {requestResetMutation.isPending ? (
                    <>
                      <Loader2 size={16} className="spin" />
                      Sending...
                    </>
                  ) : (
                    "Send reset link"
                  )}
                </button>
                <div className="auth-switch-note">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode("login");
                      setErrorMessage(null);
                      setResetNotice(null);
                    }}
                  >
                    Back to sign in
                  </button>
                </div>
              </form>
            )}

            {authMode === "resetPassword" && (
              <form
                className="auth-form"
                onSubmit={e => {
                  e.preventDefault();
                  setErrorMessage(null);
                  resetPasswordMutation.mutate({
                    token: resetToken,
                    password: newPassword,
                  });
                }}
              >
                <p>Your new password must be at least 8 characters.</p>
                <div className="form-field">
                  <label htmlFor="new-password">New Password</label>
                  <input
                    id="new-password"
                    type="password"
                    value={newPassword}
                    onChange={e => setNewPassword(e.target.value)}
                    autoComplete="new-password"
                    minLength={8}
                    maxLength={128}
                    required
                  />
                </div>
                <button
                  className="btn-auth-submit"
                  type="submit"
                  disabled={resetPasswordMutation.isPending}
                >
                  {resetPasswordMutation.isPending ? (
                    <>
                      <Loader2 size={16} className="spin" />
                      Updating...
                    </>
                  ) : (
                    "Update password"
                  )}
                </button>
                <div className="auth-switch-note">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode("forgotPassword");
                      setErrorMessage(null);
                    }}
                  >
                    Request a new link
                  </button>
                </div>
              </form>
            )}

            {authMode === "verifyResetCode" && (
              <form
                className="auth-form"
                onSubmit={e => {
                  e.preventDefault();
                  setErrorMessage(null);
                  resetPasswordMutation.mutate({
                    code: resetCode,
                    password: newPassword,
                  });
                }}
              >
                <p>
                  Enter the six-digit code printed in the backend terminal, then
                  choose a new password. The code expires in 15 minutes.
                </p>
                <div className="form-field">
                  <label htmlFor="reset-code">One-time code</label>
                  <input
                    id="reset-code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="[0-9]{6}"
                    maxLength={6}
                    value={resetCode}
                    onChange={e =>
                      setResetCode(
                        e.target.value.replace(/\D/g, "").slice(0, 6)
                      )
                    }
                    required
                  />
                </div>
                <div className="form-field">
                  <label htmlFor="otp-new-password">New Password</label>
                  <input
                    id="otp-new-password"
                    type="password"
                    value={newPassword}
                    onChange={e => setNewPassword(e.target.value)}
                    autoComplete="new-password"
                    minLength={8}
                    maxLength={128}
                    required
                  />
                </div>
                <button
                  className="btn-auth-submit"
                  type="submit"
                  disabled={resetPasswordMutation.isPending}
                >
                  {resetPasswordMutation.isPending ? (
                    <>
                      <Loader2 size={16} className="spin" />
                      Updating...
                    </>
                  ) : (
                    "Update password"
                  )}
                </button>
                <div className="auth-switch-note">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode("forgotPassword");
                      setErrorMessage(null);
                      setResetNotice(null);
                    }}
                  >
                    Request a new code
                  </button>
                </div>
              </form>
            )}

            {/* REGISTER ORGANIZATION FORM */}
            {authMode === "registerOrg" && (
              <form onSubmit={handleRegisterOrgSubmit} className="auth-form">
                <div className="form-field">
                  <label>Company / Organization Name</label>
                  <input
                    type="text"
                    value={orgName}
                    onChange={e => {
                      setOrgName(e.target.value);
                      setOrgSlug(
                        e.target.value
                          .toLowerCase()
                          .replace(/[^a-z0-9]+/g, "-")
                          .replace(/^-+|-+$/g, "")
                      );
                    }}
                    placeholder="e.g. Acme Advisory Corp"
                    required
                    disabled={validateOrgDraftMutation.isPending}
                  />
                </div>

                <div className="form-field">
                  <label>Organization Identifier (Slug)</label>
                  <input
                    type="text"
                    value={orgSlug}
                    onChange={e =>
                      setOrgSlug(
                        e.target.value.toLowerCase().replace(/[^a-z0-9-]+/g, "")
                      )
                    }
                    placeholder="acme-advisory-corp"
                    required
                    disabled={validateOrgDraftMutation.isPending}
                  />
                </div>

                <div className="form-field">
                  <label>Administrator Full Name</label>
                  <input
                    type="text"
                    value={adminName}
                    onChange={e => setAdminName(e.target.value)}
                    placeholder="Alice Administrator"
                    required
                    disabled={validateOrgDraftMutation.isPending}
                  />
                </div>

                <div className="form-field">
                  <label>Administrator Work Email</label>
                  <input
                    type="email"
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    placeholder="alice@acme.com"
                    required
                    disabled={validateOrgDraftMutation.isPending}
                  />
                </div>

                <div className="form-field">
                  <label>Secure Password (min 8 chars)</label>
                  <input
                    type="password"
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    placeholder="••••••••••••"
                    required
                    minLength={8}
                    disabled={validateOrgDraftMutation.isPending}
                  />
                </div>

                <button
                  type="submit"
                  className="btn-auth-submit"
                  disabled={validateOrgDraftMutation.isPending}
                >
                  {validateOrgDraftMutation.isPending ? (
                    <>
                      <Loader2 size={16} className="spin" />
                      Validating Details...
                    </>
                  ) : (
                    <>
                      <Building2 size={16} />
                      Continue to Plan &amp; Payment
                    </>
                  )}
                </button>

                <div className="auth-switch-note">
                  <span>Already have an account?</span>
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMessage(null);
                      setAuthMode("login");
                    }}
                  >
                    Sign In
                  </button>
                </div>
              </form>
            )}

            {/* EMPLOYEE SIGNUP FORM */}
            {authMode === "employeeSignup" && (
              <form onSubmit={handleEmployeeSignupSubmit} className="auth-form">
                <div className="form-field">
                  <label>Employee Full Name</label>
                  <input
                    type="text"
                    value={employeeName}
                    onChange={e => setEmployeeName(e.target.value)}
                    placeholder="Edward Employee"
                    required
                    disabled={employeeSignupMutation.isPending}
                  />
                </div>

                <div className="form-field">
                  <label>Work Email</label>
                  <input
                    type="email"
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    placeholder="edward@company.com"
                    required
                    disabled={employeeSignupMutation.isPending}
                  />
                </div>

                <div className="form-field">
                  <label>Password (min 8 chars)</label>
                  <input
                    type="password"
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    placeholder="••••••••••••"
                    required
                    minLength={8}
                    disabled={employeeSignupMutation.isPending}
                  />
                </div>

                {/* Organization Discovery Search */}
                <div className="form-field">
                  <label>Organization to Join (Optional)</label>
                  <input
                    type="text"
                    value={searchOrgQuery}
                    onChange={e => setSearchOrgQuery(e.target.value)}
                    placeholder="Search organization name..."
                    disabled={employeeSignupMutation.isPending}
                  />

                  {searchOrgs.length > 0 && !selectedOrg && (
                    <div
                      style={{
                        marginTop: "6px",
                        background: "#FFFFFF",
                        border: "1px solid #CBD5E1",
                        borderRadius: "10px",
                        boxShadow: "0 10px 25px -5px rgba(15, 23, 42, 0.1)",
                        overflow: "hidden",
                      }}
                    >
                      {searchOrgs.map(org => (
                        <div
                          key={org.id}
                          onClick={() => setSelectedOrg(org)}
                          style={{
                            padding: "10px 14px",
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            cursor: "pointer",
                            borderBottom: "1px solid #F1F5F9",
                            transition: "background 0.15s ease",
                          }}
                          onMouseEnter={e =>
                            (e.currentTarget.style.background = "#F8FAFC")
                          }
                          onMouseLeave={e =>
                            (e.currentTarget.style.background = "#FFFFFF")
                          }
                        >
                          <div>
                            <strong
                              style={{
                                fontSize: "14px",
                                color: "#0F172A",
                                display: "block",
                              }}
                            >
                              {org.name}
                            </strong>
                            <span
                              style={{ fontSize: "12px", color: "#64748B" }}
                            >
                              {org.slug}
                            </span>
                          </div>
                          <span
                            style={{
                              fontSize: "12px",
                              color: "#2563EB",
                              fontWeight: 700,
                              padding: "3px 8px",
                              borderRadius: "6px",
                              background: "#EFF6FF",
                            }}
                          >
                            Select
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {selectedOrg && (
                    <div
                      style={{
                        marginTop: "8px",
                        padding: "10px 14px",
                        borderRadius: "8px",
                        background: "#EFF6FF",
                        border: "1px solid #BFDBFE",
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                      }}
                    >
                      <div>
                        <span
                          style={{
                            fontSize: "12px",
                            color: "#1D4ED8",
                            fontWeight: 700,
                          }}
                        >
                          Selected: {selectedOrg.name}
                        </span>
                        <small
                          style={{
                            display: "block",
                            color: "#3B82F6",
                            fontSize: "11px",
                          }}
                        >
                          {selectedOrg.slug}
                        </small>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedOrg(null)}
                        style={{
                          background: "#FFFFFF",
                          border: "1px solid #BFDBFE",
                          borderRadius: "6px",
                          color: "#64748B",
                          cursor: "pointer",
                          fontSize: "11px",
                          fontWeight: 600,
                          padding: "4px 8px",
                        }}
                      >
                        Change
                      </button>
                    </div>
                  )}
                </div>

                {selectedOrg && (
                  <div className="form-field">
                    <label>Requested Role</label>
                    <select
                      value={requestedRole}
                      onChange={e =>
                        setRequestedRole(
                          e.target.value as "consultant" | "manager" | "finance"
                        )
                      }
                      style={{
                        width: "100%",
                        height: "44px",
                        padding: "0 14px",
                        background: "#F8FAFC",
                        color: "#0F172A",
                        border: "1px solid #CBD5E1",
                        borderRadius: "8px",
                        fontSize: "14px",
                      }}
                    >
                      <option value="consultant">Consultant</option>
                      <option value="manager">Manager</option>
                      <option value="finance">Finance</option>
                    </select>
                  </div>
                )}

                <button
                  type="submit"
                  className="btn-auth-submit"
                  disabled={employeeSignupMutation.isPending}
                >
                  {employeeSignupMutation.isPending ? (
                    <>
                      <Loader2 size={16} className="spin" />
                      Creating Account...
                    </>
                  ) : (
                    <>
                      <Compass size={16} />
                      Sign Up & Submit Join Request
                    </>
                  )}
                </button>

                <div className="auth-switch-note">
                  <span>Already registered?</span>
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMessage(null);
                      setAuthMode("login");
                    }}
                  >
                    Sign In
                  </button>
                </div>
              </form>
            )}

            {/* SETUP ADMIN FALLBACK */}
            {authMode === "setup" && (
              <form onSubmit={handleSetupSubmit} className="auth-form">
                <div className="form-field">
                  <label htmlFor="admin-name">Administrator Name</label>
                  <input
                    id="admin-name"
                    type="text"
                    value={adminName}
                    onChange={e => setAdminName(e.target.value)}
                    placeholder="Lead Administrator"
                    required
                    disabled={setupAdminMutation.isPending}
                  />
                </div>

                <div className="form-field">
                  <label htmlFor="admin-email">Work Email</label>
                  <input
                    id="admin-email"
                    type="email"
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    placeholder="admin@company.com"
                    autoComplete="email"
                    required
                    disabled={setupAdminMutation.isPending}
                  />
                </div>

                <div className="form-field">
                  <label htmlFor="admin-password">Password (min 8 chars)</label>
                  <input
                    id="admin-password"
                    type="password"
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    placeholder="••••••••••••"
                    required
                    minLength={8}
                    disabled={setupAdminMutation.isPending}
                  />
                </div>

                <button
                  type="submit"
                  className="btn-auth-submit"
                  disabled={setupAdminMutation.isPending}
                >
                  {setupAdminMutation.isPending ? (
                    <>
                      <Loader2 size={16} className="spin" />
                      Creating Account...
                    </>
                  ) : (
                    <>
                      <UserCheck size={16} />
                      Complete Admin Setup
                    </>
                  )}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
