import { PublicHeader } from "@/components/PublicControls";
import { BrandMark } from "@/components/BrandMark";
import { useState, useEffect } from "react";
import { Link, useRoute } from "wouter";
import {
  Building2,
  Users,
  Coins,
  Clock,
  TrendingUp,
  FileCode,
  Trophy,
  ShieldCheck,
  CheckCircle2,
  ArrowRight,
  Calendar,
  Lock,
  Globe,
  Award,
  Shield,
  Zap,
  Layers,
  ChevronRight,
  ExternalLink,
  DollarSign,
  IndianRupee,
  Briefcase,
  UserCheck,
  Menu,
  X,
} from "lucide-react";

export type PublicInfoCategory = "services" | "resources";

interface PageContent {
  id: string;
  category: PublicInfoCategory;
  title: string;
  eyebrow: string;
  tagline: string;
  overview: string;
  features: { title: string; description: string; icon: any }[];
  highlights: string[];
}

const PAGES_DATA: Record<string, PageContent> = {
  // SERVICES
  "workspace-portal": {
    id: "workspace-portal",
    category: "services",
    title: "Organization workspace",
    eyebrow: "Multi-Tenant Architecture",
    tagline:
      "Manage your workspace, review membership requests and assign roles within your organization.",
    overview:
      "Keep client records, projects and invoices in one workspace. Administrators review requests from people who want to join.",
    features: [
      {
        title: "Organization search",
        description:
          "Find an existing workspace by name or identifier and request access.",
        icon: Globe,
      },
      {
        title: "Role permissions",
        description:
          "Assign roles to control who can manage projects, approve time or view billing details.",
        icon: ShieldCheck,
      },
      {
        title: "Real-Time In-App Notifications",
        description:
          "Administrators receive immediate approval requests when new consultants or managers request to join the workspace.",
        icon: Zap,
      },
    ],
    highlights: [
      "Strict multi-tenant MongoDB query scoping across all collections",
      "Anti-lockout rules ensuring organization administrators maintain system access",
      "Comprehensive session versioning with instant remote credential revocation",
      "Seamless employee onboarding and join request review queue",
    ],
  },
  "consultant-directory": {
    id: "consultant-directory",
    category: "services",
    title: "Consultant Directory & Capacity",
    eyebrow: "People Operations & Planning",
    tagline:
      "Comprehensive practitioner profiles, contracted capacity tracking, departmental rosters, and live availability forecasting.",
    overview:
      "Maintain an accurate directory of full-time consultants and contractors. Manage weekly capacity hours, role allocations, start dates, and base client billing rates while factoring in active and on-leave statuses across all departments.",
    features: [
      {
        title: "Contracted Capacity Mapping",
        description:
          "Calculates available working hours based on actual business days in the reporting period rather than static 40-hour assumptions.",
        icon: Calendar,
      },
      {
        title: "Departmental Allocation",
        description:
          "Group consultants into Cloud, Strategy, Data & AI, and Operations practices to balance billable supply with project demand.",
        icon: Layers,
      },
      {
        title: "Scoped Portal Views",
        description:
          "Consultants view their personal timesheets and assigned projects, while practice leaders oversee organization-wide rosters.",
        icon: Users,
      },
    ],
    highlights: [
      "Unique employee codes and verified work email addressing",
      "Confidential billing rates hidden from non-financial team members",
      "One-click CSV directory export with filtered parameters",
      "Live attendance and sign-in status indicators",
    ],
  },
  "multi-currency-billing": {
    id: "multi-currency-billing",
    category: "services",
    title: "Multi-currency billing",
    eyebrow: "Global Financial Governance",
    tagline:
      "Historical rate snapshots in USD ($), EUR (€), GBP (£), and INR (₹) with zero exchange-rate drift across international accounts.",
    overview:
      "UtilityQ supports cross-border enterprise consulting firms operating across North America, Europe, the United Kingdom, and India. Every time entry permanently locks the prevailing consultant billing rate and project billing currency, eliminating retro-active rate drift.",
    features: [
      {
        title: "Snapshot Rate Lock",
        description:
          "Hourly billing rates are snapshotted onto each time entry at creation, protecting invoice calculations from consultant rate changes.",
        icon: Lock,
      },
      {
        title: "Indian Rupee (INR ₹) Support",
        description:
          "Native formatting and distinct currency buckets for Indian practice offices and offshore delivery centers.",
        icon: IndianRupee,
      },
      {
        title: "Project Currency Alignment",
        description:
          "Guarantees timesheets logged to a project match the client's agreed billing currency with strict validation.",
        icon: Coins,
      },
    ],
    highlights: [
      "Distinct KPI aggregations for USD, EUR, GBP, and INR without blending currencies",
      "Multi-currency retainer contract limits with automated exhaustion alerts",
      "Currency-specific formatting adhering to regional numerical conventions (e.g. Lakhs in INR)",
      "Financial access redaction automatically protecting client billing rates from unprivileged users",
    ],
  },
  "time-tracking": {
    id: "time-tracking",
    category: "services",
    title: "Time tracking and approvals",
    eyebrow: "Workflow & Compliance",
    tagline:
      "Audited timesheet lifecycle with billable approvals restricted to Finance and Admin, plus duplicate-entry protection.",
    overview:
      "Consultants draft and submit hours. Finance and Admin review billable time, while Admin can also review non-billable time. Rejection reasons and every transition are recorded in the audit history.",
    features: [
      {
        title: "Anti-Self-Approval Defense",
        description:
          "Finance and administrators cannot approve their own entries; another authorized Finance or Admin user must review them.",
        icon: UserCheck,
      },
      {
        title: "Optimistic Concurrency & Audit",
        description:
          "Every state transition (Draft -> Submitted -> Approved/Rejected) records who acted, the timestamp, and mandatory rejection notes.",
        icon: Clock,
      },
      {
        title: "Duplicate Entry Prevention",
        description:
          "Prevents accidental double-billing of hours for the same consultant, client, project, and work date.",
        icon: ShieldCheck,
      },
    ],
    highlights: [
      "Flexible Draft phase allowing consultants to accumulate weekly tasks before final submission",
      "Approval queue with bulk review, selective rejection, and required justification feedback",
      "Clear distinction between billable client delivery and non-billable practice development",
      "Exportable timesheet audit records for external billing and accounting integration",
    ],
  },
  "utilization-analytics": {
    id: "utilization-analytics",
    category: "services",
    title: "Practice Utilization Analytics",
    eyebrow: "Business Intelligence",
    tagline:
      "Real-time billable utilization tracking, target variance heatmaps, department benchmarks, and retainer burn rates.",
    overview:
      "Empower practice leaders to monitor practitioner utilization, spot under-utilized consultants, and forecast capacity bottlenecks before they impact delivery margins and practice profitability.",
    features: [
      {
        title: "Practice Utilization Heatmaps",
        description:
          "Color-coded utilization matrices highlighting over-capacity risks (burnout) and under-allocated consultants.",
        icon: TrendingUp,
      },
      {
        title: "Retainer Burn & Run-Rate",
        description:
          "Real-time tracking of contracted hours and fixed fees against consumed timesheets with 80% threshold alerts.",
        icon: Briefcase,
      },
      {
        title: "Target Variance Analysis",
        description:
          "Measure actual billed hours against contracted availability to keep the practice performing at peak profitability.",
        icon: Zap,
      },
    ],
    highlights: [
      "Customizable reporting periods: This Week, This Month, Last Month, This Quarter, or Custom Range",
      "Interactive 3D consultant utilization visualization",
      "Instant executive summaries with online presence and consultant distribution",
      "Revenue variance and billing realization projections",
    ],
  },

  // RESOURCES
  documentation: {
    id: "documentation",
    category: "resources",
    title: "Documentation & Architecture",
    eyebrow: "Developer & System Docs",
    tagline: "Explore the frontend, backend and data store behind UtilityQ.",
    overview:
      "UtilityQ uses Next.js for the frontend and an Express server for the API. The server handles permissions and business rules before reading or updating MongoDB.",
    features: [
      {
        title: "tRPC API Router Architecture",
        description:
          "Complete TypeScript RPC definitions for attendance, consultants, time entries, retainers, and multi-tenant auth.",
        icon: FileCode,
      },
      {
        title: "MongoDB Indexing Strategy",
        description:
          "Compound multi-tenant indices on (organizationId, workDate), (organizationId, consultantId), and email lookups.",
        icon: Layers,
      },
      {
        title: "Docker & Container Deployment",
        description:
          "Production-ready multi-stage Dockerfiles for frontend standalone output and containerized microservices.",
        icon: Globe,
      },
    ],
    highlights: [
      "Comprehensive docs/ directory detailing security policies, database seeding, and multi-tenant migrations",
      "Zero-dependency deployment with standalone static build and Node backend",
      "Built-in seed scripts for test accounts, sample organizations, and simulated consultant engagements",
      "Automated Vitest test suites covering authentication, calculations, and financial access redaction",
    ],
  },
  "success-stories": {
    id: "success-stories",
    category: "resources",
    title: "Example consulting workflows",
    eyebrow: "Illustrative examples",
    tagline:
      "See how three example teams manage client work, timesheets and billing.",
    overview:
      "These fictional scenarios show how a team can use project records, approvals and billing tools together.",
    features: [
      {
        title: "Apex Cloud Solutions",
        description:
          "A distributed cloud team tracks retainer hours for UK clients and invoices each engagement in its agreed currency.",
        icon: Trophy,
      },
      {
        title: "Novus Strategy Partners",
        description:
          "Consultants submit their weekly hours for a manager to review before finance prepares invoices.",
        icon: Award,
      },
      {
        title: "Vanguard Tech Advisory",
        description:
          "A delivery lead compares billable hours with team capacity before taking on another project.",
        icon: TrendingUp,
      },
    ],
    highlights: [
      "Check the remaining hours on each retainer.",
      "Review submitted time before billing.",
      "Compare available capacity across consultants.",
    ],
  },
  "security-privacy": {
    id: "security-privacy",
    category: "resources",
    title: "Security & Privacy Overview",
    eyebrow: "Security Practices",
    tagline:
      "An overview of application security controls and organization data scoping.",
    overview:
      "UtilityQ implements application controls such as organization-scoped data access, password hashing, secure session cookies, and role-based financial data access. These controls do not constitute a certification or compliance attestation.",
    features: [
      {
        title: "Application Access Controls",
        description:
          "Role-based access controls are implemented in the application. This page makes no claim of independent certification or penetration testing.",
        icon: ShieldCheck,
      },
      {
        title: "Privacy Considerations",
        description:
          "Review applicable privacy obligations and the product’s data handling before entering personal information.",
        icon: Shield,
      },
      {
        title: "Anti-CSRF & Session Nonces",
        description:
          "Host-only cookie scopes, cryptographic nonce generation, and session versioning to prevent token reuse.",
        icon: Lock,
      },
    ],
    highlights: [
      "PBKDF2 key derivation with unique cryptographic salts for all stored credentials",
      "Financial data redaction stripping hourly rates and billing totals from unauthorized user tiers",
      "Strict CORS policy restricting cross-origin requests to trusted production origins",
      "Comprehensive audit trail of every timesheet submission, review, approval, and rejection",
    ],
  },
};

export default function PublicInfoPage({
  defaultSlug,
  category,
}: {
  defaultSlug?: string;
  category?: PublicInfoCategory;
}) {
  const [, params] = useRoute("/:category/:slug");
  const activeCategory =
    category || (params?.category as PublicInfoCategory) || "services";
  const initialSlug =
    defaultSlug ||
    params?.slug ||
    (activeCategory === "resources" ? "documentation" : "workspace-portal");

  const currentSlug = initialSlug;
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [currentSlug]);

  const page = PAGES_DATA[currentSlug] || PAGES_DATA["workspace-portal"];

  const servicesList = Object.values(PAGES_DATA).filter(
    p => p.category === "services"
  );
  const resourcesList = Object.values(PAGES_DATA).filter(
    p => p.category === "resources"
  );

  const renderNavContent = () => (
    <div className="floating-nav-card-inner">
      <div style={{ marginBottom: "22px" }}>
        <span className="floating-nav-section-title">
          Services & Capabilities
        </span>
        <div className="floating-nav-list">
          {servicesList.map(item => (
            <Link
              key={item.id}
              href={"/" + item.category + "/" + item.id}
              onClick={() => setMobileMenuOpen(false)}
              aria-current={currentSlug === item.id ? "page" : undefined}
              className={`floating-nav-item ${currentSlug === item.id ? "is-active" : ""}`}
            >
              <span>{item.title}</span>
              {currentSlug === item.id && (
                <ChevronRight size={15} strokeWidth={2.5} />
              )}
            </Link>
          ))}
        </div>
      </div>

      <div>
        <span className="floating-nav-section-title">
          Resources & Compliance
        </span>
        <div className="floating-nav-list">
          {resourcesList.map(item => (
            <Link
              key={item.id}
              href={"/" + item.category + "/" + item.id}
              onClick={() => setMobileMenuOpen(false)}
              aria-current={currentSlug === item.id ? "page" : undefined}
              className={`floating-nav-item ${currentSlug === item.id ? "is-active" : ""}`}
            >
              <span>{item.title}</span>
              {currentSlug === item.id && (
                <ChevronRight size={15} strokeWidth={2.5} />
              )}
            </Link>
          ))}
        </div>
      </div>

      <div className="floating-nav-divider" />

      <Link href="/landing?auth=registerOrg" className="floating-nav-cta">
        Create Organization <ArrowRight size={15} strokeWidth={2.5} />
      </Link>
    </div>
  );

  return (
    <div
      className="landing-container uq-public uq-info"
      style={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}
    >
      <PublicHeader />
      <section className="uq-page-intro">
        <span>{page.eyebrow}</span>
        <h1>{page.title}</h1>
        <p>{page.tagline}</p>
      </section>

      {/* Main Content Area with Floating Navigation Sidebar + Feature Details */}
      <section
        style={{
          maxWidth: "1240px",
          margin: "0 auto",
          padding: "48px 24px 64px",
          width: "100%",
          flex: 1,
        }}
      >
        <div className="public-info-layout">
          {/* Floating Desktop Sidebar Card */}
          <aside className="floating-nav-card public-info-desktop-aside">
            {renderNavContent()}
          </aside>

          {/* Right Main Content */}
          <main
            style={{ display: "flex", flexDirection: "column", gap: "36px" }}
          >
            {/* In-Depth Overview Panel */}
            <article
              className="panel"
              style={{
                padding: "clamp(18px, 3vw, 32px)",
                borderRadius: "16px",
                background: "#FFFFFF",
                border: "1px solid #E2E8F0",
              }}
            >
              <h2
                style={{
                  fontSize: "22px",
                  fontWeight: 800,
                  color: "#0F172A",
                  marginBottom: "14px",
                  letterSpacing: "-0.02em",
                }}
              >
                Overview
              </h2>
              <p
                style={{
                  fontSize: "15.5px",
                  lineHeight: 1.7,
                  color: "#475569",
                  margin: "0 0 28px",
                }}
              >
                {page.overview}
              </p>

              <h3
                style={{
                  fontSize: "17px",
                  fontWeight: 700,
                  color: "#0F172A",
                  marginBottom: "16px",
                }}
              >
                How it works
              </h3>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns:
                    "repeat(auto-fit, minmax(min(260px,100%), 1fr))",
                  gap: "20px",
                }}
              >
                {page.features.map(feat => {
                  const Icon = feat.icon;
                  return (
                    <div
                      key={feat.title}
                      style={{
                        background: "#F8FAFC",
                        border: "1px solid #E2E8F0",
                        borderRadius: "12px",
                        padding: "20px",
                      }}
                    >
                      <div
                        style={{
                          width: "40px",
                          height: "40px",
                          borderRadius: "10px",
                          background: "#ECFDF5",
                          color: "#047857",
                          border: "1px solid #D1FAE5",
                          display: "grid",
                          placeItems: "center",
                          marginBottom: "14px",
                        }}
                      >
                        <Icon size={20} />
                      </div>
                      <h4
                        style={{
                          fontSize: "15px",
                          fontWeight: 750,
                          color: "#0F172A",
                          margin: "0 0 8px",
                        }}
                      >
                        {feat.title}
                      </h4>
                      <p
                        style={{
                          fontSize: "13px",
                          lineHeight: 1.6,
                          color: "#64748B",
                          margin: 0,
                        }}
                      >
                        {feat.description}
                      </p>
                    </div>
                  );
                })}
              </div>
            </article>

            {/* Architecture & Compliance Checklist */}
            <article
              className="panel"
              style={{
                padding: "28px 32px",
                borderRadius: "16px",
                background: "linear-gradient(135deg, #F0FDF4 0%, #FFFFFF 100%)",
                border: "1px solid #B7E4CE",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "10px",
                  marginBottom: "16px",
                }}
              >
                <ShieldCheck size={22} color="#047857" />
                <h3
                  style={{
                    fontSize: "18px",
                    fontWeight: 800,
                    color: "#065F46",
                    margin: 0,
                  }}
                >
                  Verification & Audit Standards
                </h3>
              </div>
              <ul
                style={{
                  listStyle: "none",
                  padding: 0,
                  margin: 0,
                  display: "grid",
                  gridTemplateColumns:
                    "repeat(auto-fit, minmax(min(280px,100%), 1fr))",
                  gap: "12px",
                }}
              >
                {page.highlights.map(item => (
                  <li
                    key={item}
                    style={{
                      display: "flex",
                      alignItems: "flex-start",
                      gap: "10px",
                      fontSize: "13.5px",
                      color: "#1F2937",
                      lineHeight: 1.5,
                    }}
                  >
                    <CheckCircle2
                      size={16}
                      color="#047857"
                      style={{ flexShrink: 0, marginTop: "2px" }}
                    />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </article>

            {/* Action Callout Box */}
            <div
              style={{
                background:
                  "linear-gradient(120deg, #059669 0%, #047857 58%, #065F46 100%)",
                borderRadius: "16px",
                padding: "clamp(18px, 3vw, 32px)",
                color: "#FFFFFF",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: "20px",
                boxShadow: "0 8px 24px -4px rgba(4, 120, 87, 0.3)",
              }}
            >
              <div style={{ maxWidth: "540px" }}>
                <h3
                  style={{
                    fontSize: "20px",
                    fontWeight: 850,
                    margin: "0 0 6px",
                    color: "#FFFFFF",
                  }}
                >
                  Ready to set up your workspace?
                </h3>
                <p
                  style={{
                    fontSize: "13.5px",
                    color: "#D1FAE5",
                    margin: 0,
                    lineHeight: 1.5,
                  }}
                >
                  Create an organization or sign in to your existing workspace.
                </p>
              </div>
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  gap: "12px",
                }}
              >
                <Link
                  href="/landing?auth=registerOrg"
                  style={{
                    background: "#FFFFFF",
                    color: "#065F46",
                    padding: "10px 20px",
                    borderRadius: "8px",
                    fontSize: "13px",
                    fontWeight: 800,
                    textDecoration: "none",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    boxShadow: "0 2px 8px rgba(0,0,0,0.1)",
                  }}
                >
                  Create Organization <ArrowRight size={14} />
                </Link>
                <Link
                  href="/landing?auth=login"
                  style={{
                    background: "rgba(255, 255, 255, 0.15)",
                    color: "#FFFFFF",
                    border: "1px solid rgba(255, 255, 255, 0.3)",
                    padding: "10px 18px",
                    borderRadius: "8px",
                    fontSize: "13px",
                    fontWeight: 700,
                    textDecoration: "none",
                  }}
                >
                  Sign In
                </Link>
              </div>
            </div>
          </main>
        </div>
      </section>

      {/* Footer (Same Emerald Enterprise Design) */}
      <footer className="landing-footer" style={{ marginTop: "auto" }}>
        <div
          className="landing-footer-inner"
          style={{ maxWidth: "1240px", margin: "0 auto" }}
        >
          <div className="landing-footer-grid">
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
                UtilityQ provides consultant operations tools with
                organization-scoped data access and role-based controls. Review
                your organization’s requirements before storing sensitive data.
              </p>
              <div className="footer-badges-row">
                <span className="footer-badge-seal footer-badge-gdpr">
                  <Shield size={13} /> Organization Scoped
                </span>
                <span className="footer-badge-seal footer-badge-iso">
                  <Award size={13} /> Role Based Access
                </span>
              </div>
            </div>

            <div className="footer-col">
              <h4 className="footer-col-title">Services</h4>
              <div className="footer-title-bar" />
              <ul className="footer-link-list">
                <li>
                  <Link href="/services/workspace-portal">
                    Organization workspace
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
                    Time tracking and approvals
                  </Link>
                </li>
                <li>
                  <Link href="/services/utilization-analytics">
                    Utilization Analytics
                  </Link>
                </li>
              </ul>
            </div>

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
                  <Link href="/resources/success-stories">
                    Example workflows
                  </Link>
                </li>
                <li>
                  <Link href="/resources/security-privacy">
                    Security & Privacy Policy
                  </Link>
                </li>
                <li>
                  <Link href="/landing?auth=registerOrg">
                    Register New Organization
                  </Link>
                </li>
              </ul>
            </div>

            <div className="footer-col">
              <h4 className="footer-col-title">Sign Up</h4>
              <div className="footer-title-bar" />
              <div className="footer-contact-info">
                <p>
                  For account support, contact your organization administrator.
                </p>
              </div>
            </div>
          </div>

          <div className="footer-bottom-bar">
            <span>
              © 2026 UtilityQ All rights reserved. Built for strict financial
              integrity.
            </span>
            <span>Version 1.0.0 · Preview</span>
          </div>
        </div>
      </footer>

      {/* Floating Trigger Pill for Mobile / Smaller Viewports */}
      <button
        type="button"
        className="floating-quick-pill public-info-mobile-trigger"
        onClick={() => setMobileMenuOpen(true)}
        aria-label="Open Services & Resources Menu"
      >
        <Menu size={16} />
        <span>Services & Resources</span>
      </button>

      {/* Mobile Floating Drawer Modal */}
      {mobileMenuOpen && (
        <div
          className="floating-drawer-backdrop"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div
            className="floating-drawer-card floating-nav-card"
            onClick={e => e.stopPropagation()}
            style={{ position: "relative" }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "flex-end",
                marginBottom: "8px",
              }}
            >
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                style={{
                  background: "transparent",
                  border: "none",
                  cursor: "pointer",
                  color: "#64748B",
                  padding: "6px",
                }}
                aria-label="Close menu"
              >
                <X size={20} />
              </button>
            </div>
            {renderNavContent()}
          </div>
        </div>
      )}
    </div>
  );
}
