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
  ArrowLeft,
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
  imageUrl: string;
  imageAlt: string;
  badge: string;
  overview: string;
  keyMetrics: { label: string; value: string; detail: string }[];
  features: { title: string; description: string; icon: any }[];
  highlights: string[];
}

const PAGES_DATA: Record<string, PageContent> = {
  // SERVICES
  "workspace-portal": {
    id: "workspace-portal",
    category: "services",
    title: "Enterprise Workspace Portal",
    eyebrow: "Multi-Tenant Architecture",
    tagline:
      "Dedicated organization tenancy with cryptographic isolation, customizable workspace settings, and role-based access control.",
    imageUrl:
      "https://images.unsplash.com/photo-1497366216548-37526070297c?auto=format&fit=crop&w=1200&q=80",
    imageAlt: "Modern executive office space with collaborative workspace",
    badge: "Enterprise Security",
    overview:
      "UtilityQ's Multi-Tenant Architecture keeps client, project, consultant, and financial records safely scoped to your organization. Teams can discover organizations through safe domain matching, request access, and receive instant in-app alerts upon administrator approval.",
    keyMetrics: [
      {
        label: "Data Isolation",
        value: "100%",
        detail: "Tenant-level schema boundary",
      },
      {
        label: "Role Precision",
        value: "5 Roles",
        detail: "Admin, Manager, Finance, Consultant, User",
      },
      {
        label: "Join SLA",
        value: "< 2 min",
        detail: "Streamlined employee join requests",
      },
    ],
    features: [
      {
        title: "Safe Domain Matching",
        description:
          "New team members automatically find their organization by work email domain without leaking confidential tenant lists.",
        icon: Globe,
      },
      {
        title: "Role-Based Access Governance",
        description:
          "Strict permission matrices guarantee that only finance and administrator roles access billing rates and margins.",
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
    imageUrl:
      "https://images.unsplash.com/photo-1522071820081-009f0129c71c?auto=format&fit=crop&w=1200&q=80",
    imageAlt: "Consulting team collaborating around modern conference table",
    badge: "Practice Management",
    overview:
      "Maintain an accurate directory of full-time consultants and contractors. Manage weekly capacity hours, role allocations, start dates, and base client billing rates while factoring in active and on-leave statuses across all departments.",
    keyMetrics: [
      {
        label: "Capacity Precision",
        value: "0.5h",
        detail: "Granular weekly hour increments",
      },
      {
        label: "Calendar Sync",
        value: "Monday-Friday",
        detail: "Dynamic business day calculation",
      },
      {
        label: "Status Tracking",
        value: "Real-time",
        detail: "Active, On leave, & Inactive",
      },
    ],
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
    title: "Multi-Currency Financial Billing",
    eyebrow: "Global Financial Governance",
    tagline:
      "Historical rate snapshots in USD ($), EUR (€), GBP (£), and INR (₹) with zero exchange-rate drift across international accounts.",
    imageUrl:
      "https://images.unsplash.com/photo-1559526324-4b87b5e36e44?auto=format&fit=crop&w=1200&q=80",
    imageAlt: "Global financial trading and multi-currency reporting screens",
    badge: "Multi-Currency Engine",
    overview:
      "UtilityQ supports cross-border enterprise consulting firms operating across North America, Europe, the United Kingdom, and India. Every time entry permanently locks the prevailing consultant billing rate and project billing currency, eliminating retro-active rate drift.",
    keyMetrics: [
      {
        label: "Currencies",
        value: "USD, EUR, GBP, INR",
        detail: "Full international support",
      },
      {
        label: "Rate Drift",
        value: "0.00%",
        detail: "Immutable rate snapshots",
      },
      {
        label: "Rounding Mode",
        value: "Exact 2-Dec",
        detail: "Audited financial precision",
      },
    ],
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
    title: "Time Tracking & Strict Audit",
    eyebrow: "Workflow & Compliance",
    tagline:
      "Audited timesheet lifecycle with billable approvals restricted to Finance and Admin, plus duplicate-entry protection.",
    imageUrl:
      "https://images.unsplash.com/photo-1551836022-d5d88e9218df?auto=format&fit=crop&w=1200&q=80",
    imageAlt:
      "Professional consultant reviewing project timesheet and audit reports",
    badge: "Strict Audit Trail",
    overview:
      "Consultants draft and submit hours. Finance and Admin review billable time, while Admin can also review non-billable time. Rejection reasons and every transition are recorded in the audit history.",
    keyMetrics: [
      {
        label: "Self-Approval",
        value: "0 Allowed",
        detail: "Strict anti-self-approval rule",
      },
      {
        label: "Duplicate Defense",
        value: "100%",
        detail: "Date, consultant & project checks",
      },
      {
        label: "Max Hours/Day",
        value: "24.0h",
        detail: "Strict boundary limits",
      },
    ],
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
    imageUrl:
      "https://images.unsplash.com/photo-1460925895917-afdab827c52f?auto=format&fit=crop&w=1200&q=80",
    imageAlt:
      "Analytics dashboard displaying performance metrics, graphs, and utilization heatmaps",
    badge: "Executive Insights",
    overview:
      "Empower practice leaders to monitor practitioner utilization, spot under-utilized consultants, and forecast capacity bottlenecks before they impact delivery margins and practice profitability.",
    keyMetrics: [
      {
        label: "Target Benchmark",
        value: "75-85%",
        detail: "Configurable firm-wide targets",
      },
      {
        label: "Formula",
        value: "Billable / Available",
        detail: "Mathematical standard",
      },
      {
        label: "Reporting Windows",
        value: "Week / Month / Qtr",
        detail: "Dynamic date ranges",
      },
    ],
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
    tagline:
      "Comprehensive technical guides, tRPC API specifications, MongoDB schema indices, and enterprise deployment blueprints.",
    imageUrl:
      "https://images.unsplash.com/photo-1555066931-4365d14bab8c?auto=format&fit=crop&w=1200&q=80",
    imageAlt:
      "Developer coding workstation with system architecture specifications",
    badge: "Technical Blueprint",
    overview:
      "UtilityQ is engineered with clean separation of concerns: an express + tRPC backend running Node.js and TypeScript, paired with Next.js and Tailwind for client delivery. Full schema specifications and architecture blueprints are packaged with the platform.",
    keyMetrics: [
      {
        label: "API Protocol",
        value: "Type-Safe tRPC",
        detail: "End-to-end typed contract",
      },
      {
        label: "Database",
        value: "MongoDB 7.x",
        detail: "Multi-tenant replica sets",
      },
      {
        label: "Build Engine",
        value: "Turbopack",
        detail: "Instant compilation",
      },
    ],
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
    title: "Enterprise Success Stories",
    eyebrow: "Customer Case Studies",
    tagline:
      "How high-growth management, cloud, and engineering consultancies eliminate billing leakage and streamline operations.",
    imageUrl:
      "https://images.unsplash.com/photo-1557804506-669a67965ba0?auto=format&fit=crop&w=1200&q=80",
    imageAlt:
      "Enterprise executive team collaborating in high-rise corporate office",
    badge: "Client Proof",
    overview:
      "Leading professional service organizations rely on UtilityQ to unify client rosters, prevent self-approved timesheet errors, track retainer margins in multiple currencies, and ensure compliance with strict international audit standards.",
    keyMetrics: [
      {
        label: "Revenue Recovery",
        value: "+14.2%",
        detail: "Eliminated unbilled consultant hours",
      },
      {
        label: "Approval Cycle",
        value: "-68%",
        detail: "Accelerated timesheet sign-offs",
      },
      {
        label: "Retainer Overruns",
        value: "Zero",
        detail: "Automated burn-rate threshold alerts",
      },
    ],
    features: [
      {
        title: "Apex Cloud Solutions",
        description:
          "Scaled from 45 to 300+ consultants across the US and UK while automating retainer budgets and multi-currency billing.",
        icon: Trophy,
      },
      {
        title: "Novus Strategy Partners",
        description:
          "Eliminated billing leakage by implementing strict anti-self-approval rules and immutable snapshot rates.",
        icon: Award,
      },
      {
        title: "Vanguard Tech Advisory",
        description:
          "Maintained 84% billable practice utilization across 12 distributed practice teams using real-time heatmaps.",
        icon: TrendingUp,
      },
    ],
    highlights: [
      "99.98% operational billing accuracy reported across enterprise customers",
      "Over 40,000 monthly consulting hours tracked without audit discrepancies",
      "Seamless consolidation of offshore and onshore delivery rates in USD, EUR, GBP, and INR",
      "Rapid deployment: organizations launch in less than 24 hours with existing client imports",
    ],
  },
  "security-privacy": {
    id: "security-privacy",
    category: "resources",
    title: "Security, ISO 27001 & GDPR Policy",
    eyebrow: "Enterprise Compliance",
    tagline:
      "Rigorous ISO/IEC 27001 certified practices, GDPR privacy compliance, data isolation, and cryptographic defense.",
    imageUrl:
      "https://images.unsplash.com/photo-1563986768609-322da13575f3?auto=format&fit=crop&w=1200&q=80",
    imageAlt:
      "Secure data center servers and cryptographic shield visualization",
    badge: "ISO 27001 & GDPR",
    overview:
      "At UtilityQ, security is foundational. From tenant-isolated MongoDB queries and PBKDF2 password salting to SameSite CSRF cookies and financial rate redaction, our architecture adheres to enterprise data protection mandates.",
    keyMetrics: [
      {
        label: "Certifications",
        value: "ISO 27001",
        detail: "Information security management",
      },
      {
        label: "Privacy Status",
        value: "GDPR Ready",
        detail: "European data protection standard",
      },
      {
        label: "Encryption",
        value: "TLS 1.3 / AES-256",
        detail: "In-transit and at-rest protection",
      },
    ],
    features: [
      {
        title: "ISO 27001 Certified Controls",
        description:
          "Strict access control, annual penetration testing, least-privilege role matrices, and comprehensive audit logs.",
        icon: ShieldCheck,
      },
      {
        title: "GDPR Data Subject Rights",
        description:
          "Comprehensive data portability, privacy-by-design architecture, and strict tenant confidentiality guarantees.",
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

  const [currentSlug, setCurrentSlug] = useState<string>(initialSlug);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    if (params?.slug && PAGES_DATA[params.slug]) {
      setCurrentSlug(params.slug);
    }
  }, [params?.slug]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "smooth" });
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
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setCurrentSlug(item.id);
                setMobileMenuOpen(false);
              }}
              className={`floating-nav-item ${currentSlug === item.id ? "is-active" : ""}`}
            >
              <span>{item.title}</span>
              {currentSlug === item.id && (
                <ChevronRight size={15} strokeWidth={2.5} />
              )}
            </button>
          ))}
        </div>
      </div>

      <div>
        <span className="floating-nav-section-title">
          Resources & Compliance
        </span>
        <div className="floating-nav-list">
          {resourcesList.map(item => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setCurrentSlug(item.id);
                setMobileMenuOpen(false);
              }}
              className={`floating-nav-item ${currentSlug === item.id ? "is-active" : ""}`}
            >
              <span>{item.title}</span>
              {currentSlug === item.id && (
                <ChevronRight size={15} strokeWidth={2.5} />
              )}
            </button>
          ))}
        </div>
      </div>

      <div className="floating-nav-divider" />

      <Link href="/?auth=registerOrg" className="floating-nav-cta">
        Create Organization <ArrowRight size={15} strokeWidth={2.5} />
      </Link>
    </div>
  );

  return (
    <div
      className="landing-container"
      style={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}
    >
      {/* Top Header */}
      <header
        className="landing-header"
        style={{
          position: "sticky",
          top: 0,
          zIndex: 30,
          background: "rgba(255, 255, 255, 0.96)",
          backdropFilter: "blur(12px)",
          borderBottom: "1px solid #E2E8F0",
        }}
      >
        <div
          className="landing-header-inner"
          style={{
            maxWidth: "1240px",
            margin: "0 auto",
            padding: "14px 24px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <Link
            href="/"
            className="landing-brand"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "10px",
              textDecoration: "none",
            }}
          >
            <BrandMark className="brand-logo" />
            <div className="brand-titles">
              <span
                className="brand-name"
                style={{
                  fontSize: "19px",
                  fontWeight: 900,
                  color: "#0F172A",
                  letterSpacing: "-0.02em",
                }}
              >
                UtilityQ
              </span>
              <span
                className="brand-tagline"
                style={{ fontSize: "11px", color: "#64748B", fontWeight: 600 }}
              >
                Consultant Operations & Analytics
              </span>
            </div>
          </Link>

          <nav style={{ display: "flex", alignItems: "center", gap: "18px" }}>
            <Link
              href="/"
              className="button button-quiet"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                fontSize: "13px",
                fontWeight: 600,
              }}
            >
              <ArrowLeft size={14} /> Back to Home
            </Link>
            <Link
              href="/?auth=login"
              className="btn-primary-glow"
              style={{
                padding: "8px 18px",
                fontSize: "13px",
                fontWeight: 700,
                borderRadius: "8px",
              }}
            >
              Log In
            </Link>
          </nav>
        </div>
      </header>

      {/* Hero Banner Section with Emerald Theme */}
      <section
        style={{
          background:
            "linear-gradient(145deg, #052F27 0%, #064E3B 55%, #0A5A43 100%)",
          color: "#FFFFFF",
          padding: "64px 24px 56px",
          position: "relative",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            position: "absolute",
            top: "-20%",
            right: "-10%",
            width: "500px",
            height: "500px",
            borderRadius: "50%",
            background:
              "radial-gradient(circle, rgba(16, 185, 129, 0.18) 0%, transparent 70%)",
            pointerEvents: "none",
          }}
        />
        <div
          style={{
            position: "absolute",
            bottom: "-30%",
            left: "-5%",
            width: "450px",
            height: "450px",
            borderRadius: "50%",
            background:
              "radial-gradient(circle, rgba(52, 211, 153, 0.12) 0%, transparent 70%)",
            pointerEvents: "none",
          }}
        />

        <div
          style={{
            maxWidth: "1240px",
            margin: "0 auto",
            position: "relative",
            zIndex: 1,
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
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "4px 12px",
                borderRadius: "20px",
                background: "rgba(16, 185, 129, 0.2)",
                border: "1px solid rgba(52, 211, 153, 0.35)",
                color: "#A7F3D0",
                fontSize: "12px",
                fontWeight: 700,
                letterSpacing: "0.04em",
                textTransform: "uppercase",
              }}
            >
              <ShieldCheck size={14} /> {page.badge}
            </span>
            <span
              style={{ color: "#A7F3D0", fontSize: "13px", fontWeight: 600 }}
            >
              •
            </span>
            <span
              style={{ color: "#D1FAE5", fontSize: "13px", fontWeight: 600 }}
            >
              {page.eyebrow}
            </span>
          </div>

          <h1
            style={{
              fontSize: "clamp(32px, 4vw, 48px)",
              fontWeight: 900,
              letterSpacing: "-0.03em",
              lineHeight: 1.15,
              marginBottom: "18px",
              color: "#FFFFFF",
            }}
          >
            {page.title}
          </h1>

          <p
            style={{
              fontSize: "17px",
              lineHeight: 1.6,
              color: "#D1FAE5",
              maxWidth: "800px",
              margin: "0 0 32px",
            }}
          >
            {page.tagline}
          </p>

          {/* Quick Metrics Bar */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
              gap: "16px",
              maxWidth: "880px",
            }}
          >
            {page.keyMetrics.map(m => (
              <div
                key={m.label}
                style={{
                  background: "rgba(255, 255, 255, 0.08)",
                  border: "1px solid rgba(255, 255, 255, 0.15)",
                  borderRadius: "12px",
                  padding: "16px 20px",
                  backdropFilter: "blur(8px)",
                }}
              >
                <span
                  style={{
                    display: "block",
                    fontSize: "11.5px",
                    color: "#A7F3D0",
                    fontWeight: 700,
                    textTransform: "uppercase",
                    letterSpacing: "0.05em",
                    marginBottom: "4px",
                  }}
                >
                  {m.label}
                </span>
                <strong
                  style={{
                    display: "block",
                    fontSize: "24px",
                    fontWeight: 850,
                    color: "#FFFFFF",
                    letterSpacing: "-0.02em",
                  }}
                >
                  {m.value}
                </strong>
                <span style={{ fontSize: "12px", color: "#E2E8F0" }}>
                  {m.detail}
                </span>
              </div>
            ))}
          </div>
        </div>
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
            {/* Visual Photo Card with Emerald Styling */}
            <div
              style={{
                position: "relative",
                borderRadius: "18px",
                overflow: "hidden",
                border: "1px solid #E2E8F0",
                boxShadow: "0 10px 30px rgba(0, 0, 0, 0.08)",
                background: "#0F172A",
                maxHeight: "420px",
              }}
            >
              <img
                src={page.imageUrl}
                alt={page.imageAlt}
                style={{
                  width: "100%",
                  height: "420px",
                  objectFit: "cover",
                  display: "block",
                  opacity: 0.92,
                }}
                loading="lazy"
              />
              <div
                style={{
                  position: "absolute",
                  inset: 0,
                  background:
                    "linear-gradient(to top, rgba(5, 47, 39, 0.85) 0%, rgba(5, 47, 39, 0.2) 60%, transparent 100%)",
                }}
              />
              <div
                style={{
                  position: "absolute",
                  bottom: "24px",
                  left: "28px",
                  right: "28px",
                  color: "#FFFFFF",
                }}
              >
                <span
                  style={{
                    display: "inline-block",
                    background: "rgba(16, 185, 129, 0.9)",
                    padding: "4px 10px",
                    borderRadius: "6px",
                    fontSize: "11px",
                    fontWeight: 800,
                    textTransform: "uppercase",
                    letterSpacing: "0.05em",
                    marginBottom: "8px",
                    color: "#FFFFFF",
                  }}
                >
                  Live Practice Infrastructure
                </span>
                <h3
                  style={{
                    fontSize: "22px",
                    fontWeight: 800,
                    margin: 0,
                    textShadow: "0 2px 8px rgba(0,0,0,0.4)",
                  }}
                >
                  {page.title} in Production
                </h3>
              </div>
            </div>

            {/* In-Depth Overview Panel */}
            <article
              className="panel"
              style={{
                padding: "32px",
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
                Executive Overview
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
                Core System Capabilities
              </h3>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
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
                  gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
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
                padding: "32px 36px",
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
                  Ready to deploy UtilityQ for your practice?
                </h3>
                <p
                  style={{
                    fontSize: "13.5px",
                    color: "#D1FAE5",
                    margin: 0,
                    lineHeight: 1.5,
                  }}
                >
                  Launch a dedicated multi-tenant workspace with full currency
                  support in minutes.
                </p>
              </div>
              <div
                style={{ display: "flex", alignItems: "center", gap: "12px" }}
              >
                <Link
                  href="/?auth=registerOrg"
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
                  href="/?auth=login"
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
                UtilityQ is an ISO 27001 certified and GDPR compliant enterprise
                operations platform adhering to the highest standards of data
                security, multi-tenant isolation, and financial governance.
              </p>
              <div className="footer-badges-row">
                <span className="footer-badge-seal footer-badge-gdpr">
                  <Shield size={13} /> GDPR Compliant
                </span>
                <span className="footer-badge-seal footer-badge-iso">
                  <Award size={13} /> ISO 27001 Certified
                </span>
              </div>
            </div>

            <div className="footer-col">
              <h4 className="footer-col-title">Services</h4>
              <div className="footer-title-bar" />
              <ul className="footer-link-list">
                <li>
                  <button
                    type="button"
                    onClick={() => setCurrentSlug("workspace-portal")}
                  >
                    Enterprise Workspace Portal
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => setCurrentSlug("consultant-directory")}
                  >
                    Consultant Directory & Capacity
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => setCurrentSlug("multi-currency-billing")}
                  >
                    Multi-Currency Billing
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => setCurrentSlug("time-tracking")}
                  >
                    Time Tracking & Strict Audit
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => setCurrentSlug("utilization-analytics")}
                  >
                    Utilization Analytics
                  </button>
                </li>
              </ul>
            </div>

            <div className="footer-col">
              <h4 className="footer-col-title">Resources</h4>
              <div className="footer-title-bar" />
              <ul className="footer-link-list">
                <li>
                  <button
                    type="button"
                    onClick={() => setCurrentSlug("documentation")}
                  >
                    Documentation & Guides
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => setCurrentSlug("success-stories")}
                  >
                    Success Stories
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => setCurrentSlug("security-privacy")}
                  >
                    Security & Privacy Policy
                  </button>
                </li>
                <li>
                  <Link href="/?auth=registerOrg">
                    Register New Organization
                  </Link>
                </li>
              </ul>
            </div>

            <div className="footer-col">
              <h4 className="footer-col-title">Sign Up</h4>
              <div className="footer-title-bar" />
              <div className="footer-contact-info">
                <address>
                  UtilityQ Global HQ
                  <br />
                  5273 Prospect Rd #305
                  <br />
                  San Jose, CA 95129
                </address>
                <div>
                  <a
                    href="mailto:info@nexcore.io"
                    className="footer-contact-link"
                  >
                    info@nexcore.io
                  </a>
                </div>
                <div>
                  <a href="tel:+14083421700" className="footer-contact-link">
                    +1 (408) 342-1700
                  </a>
                </div>
              </div>
            </div>
          </div>

          <div className="footer-bottom-bar">
            <span>
              © 2026 UtilityQ All rights reserved. Built for
              strict financial integrity.
            </span>
            <span>Version 1.0.0 · Production Ready</span>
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
