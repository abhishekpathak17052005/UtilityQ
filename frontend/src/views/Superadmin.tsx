import { useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Check,
  CheckCircle2,
  Copy,
  Database,
  Download,
  ExternalLink,
  Globe,
  HardDrive,
  Loader2,
  MessageSquare,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  Star,
  TrendingUp,
  UserPlus,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { PanelHeader, StatusBadge } from "@/components/DashboardPrimitives";
import { trpc } from "@/lib/trpc";
import type { ReportingPeriod } from "@/types";

interface SuperadminProps {
  period: ReportingPeriod;
  onPeriodChange: (period: ReportingPeriod) => void;
}

type SuperadminTab =
  | "reports"
  | "traffic"
  | "conversions"
  | "reliability"
  | "integrations"
  | "feedback";

type IntegrationState =
  | "not_configured"
  | "configured"
  | "verification_pending"
  | "connected"
  | "error";

const INTEGRATION_STATE_META: Record<
  IntegrationState,
  { label: string; tone: "success" | "warning" | "danger" | "neutral"; dot: string }
> = {
  not_configured: { label: "Not configured", tone: "neutral", dot: "is-warn" },
  configured: { label: "Configured", tone: "neutral", dot: "is-warn" },
  verification_pending: {
    label: "Verification pending",
    tone: "warning",
    dot: "is-warn",
  },
  connected: { label: "Connected", tone: "success", dot: "is-ok" },
  error: { label: "Error", tone: "danger", dot: "is-err" },
};

const DEFAULT_CANONICAL_SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL || "https://utilityq.cv"
).replace(/\/+$/, "");

function formatInr(amount: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(amount);
}

function formatUptime(seconds: number): string {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m ${seconds % 60}s`;
}

function formatDateTime(value: string | Date | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatShortDate(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function downloadCsv(filename: string, headers: string[], rows: unknown[][]) {
  const escape = (val: unknown) => {
    const str = String(val ?? "");
    return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
  };
  const csv = [
    headers.map(escape).join(","),
    ...rows.map(row => row.map(escape).join(",")),
  ].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

interface TooltipPayloadEntry {
  name?: string;
  value?: number;
  color?: string;
}

function ChartTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: TooltipPayloadEntry[];
  label?: string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="sa-tooltip">
      {label && <div className="sa-tooltip-title">{label}</div>}
      {payload.map((entry, idx) => (
        <div key={`${entry.name}-${idx}`} className="sa-tooltip-row">
          <span className="sa-tooltip-label">
            <span
              className="sa-tooltip-swatch"
              style={{ background: entry.color || "#10b981" }}
            />
            {entry.name}
          </span>
          <strong>{Number(entry.value ?? 0).toLocaleString("en-IN")}</strong>
        </div>
      ))}
    </div>
  );
}

function StarRating({ rating }: { rating: number }) {
  return (
    <div className="sa-stars" aria-label={`${rating} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map(idx => (
        <Star
          key={idx}
          size={14}
          fill={idx <= rating ? "#f59e0b" : "transparent"}
          color={idx <= rating ? "#f59e0b" : "#cbd5e1"}
        />
      ))}
      <span
        style={{
          marginLeft: "5px",
          fontSize: "12px",
          fontWeight: 700,
          color: "#334155",
          fontVariantNumeric: "tabular-nums",
        }}
      >
        {rating}.0
      </span>
    </div>
  );
}

function MetricCard({
  label,
  value,
  detail,
  icon: Icon,
  tone,
}: {
  label: string;
  value: string;
  detail: string;
  icon: typeof Globe;
  tone: "emerald" | "blue" | "teal" | "rose" | "amber";
}) {
  return (
    <article className={`sa-kpi-card is-${tone}`}>
      <div className="sa-kpi-head">
        <span className="sa-kpi-label">{label}</span>
        <span className="sa-kpi-icon">
          <Icon size={17} />
        </span>
      </div>
      <div className="sa-kpi-value">{value}</div>
      <div className="sa-kpi-foot">{detail}</div>
    </article>
  );
}

export default function Superadmin({
  period,
  onPeriodChange,
}: SuperadminProps) {
  const utils = trpc.useUtils();
  const [activeTab, setActiveTab] = useState<SuperadminTab>("reports");
  const [days, setDays] = useState<14 | 30>(14);
  const [feedbackFilter, setFeedbackFilter] = useState<
    "all" | "open" | "reviewed" | "resolved"
  >("all");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // GA4 & Search Console form state
  const [ga4MeasurementId, setGa4MeasurementId] = useState("");
  const [ga4PropertyId, setGa4PropertyId] = useState("");
  const [gtmContainerId, setGtmContainerId] = useState("GTM-5JMQDPS6");
  const [gscVerificationToken, setGscVerificationToken] = useState("");
  const [gscSiteUrl, setGscSiteUrl] = useState(DEFAULT_CANONICAL_SITE_URL);
  const [configLoaded, setConfigLoaded] = useState(false);

  const dashboardQuery = trpc.platform.telemetryDashboard.useQuery(
    { days },
    { staleTime: 30_000, refetchInterval: 60_000 }
  );

  const data = dashboardQuery.data;

  useEffect(() => {
    if (data?.config && !configLoaded) {
      setGa4MeasurementId(data.config.ga4MeasurementId);
      setGa4PropertyId(data.config.ga4PropertyId);
      setGtmContainerId(data.config.gtmContainerId);
      setGscVerificationToken(data.config.gscVerificationToken);
      setGscSiteUrl(data.config.gscSiteUrl);
      setConfigLoaded(true);
    }
  }, [data?.config, configLoaded]);

  const updateConfigMutation = trpc.platform.updateAnalyticsConfig.useMutation({
    onSuccess: async updated => {
      setGa4MeasurementId(updated.ga4MeasurementId);
      setGa4PropertyId(updated.ga4PropertyId);
      setGtmContainerId(updated.gtmContainerId);
      setGscVerificationToken(updated.gscVerificationToken);
      setGscSiteUrl(updated.gscSiteUrl);
      toast.success(
        "Integration settings saved to database. Run Test Connection to verify live status."
      );
      await Promise.all([
        utils.platform.telemetryDashboard.invalidate(),
        utils.telemetry.publicConfig.invalidate(),
      ]);
    },
    onError: err => {
      toast.error(err.message || "Failed to save integration settings.");
    },
  });

  const testIntegrationsMutation = trpc.platform.testIntegrations.useMutation({
    onSuccess: async updated => {
      await utils.platform.telemetryDashboard.invalidate();
      if (updated.gscStatus.state === "connected") {
        toast.success("Live site verification passed for Google Search Console.");
      } else if (
        updated.gscStatus.state === "error" ||
        updated.ga4Status.state === "error"
      ) {
        toast.error("One or more integration checks reported errors.");
      } else {
        toast.info(
          "Integration check completed. Review status notes for any pending steps."
        );
      }
    },
    onError: err => {
      toast.error(err.message || "Failed to test integration connectivity.");
    },
  });

  const resolveErrorMutation = trpc.platform.resolveError.useMutation({
    onSuccess: async () => {
      toast.success("Error marked as resolved.");
      await utils.platform.telemetryDashboard.invalidate();
    },
    onError: err => toast.error(err.message || "Failed to resolve error."),
  });

  const updateFeedbackMutation = trpc.platform.updateFeedbackStatus.useMutation(
    {
      onSuccess: async () => {
        toast.success("Feedback status updated.");
        await utils.platform.telemetryDashboard.invalidate();
      },
      onError: err =>
        toast.error(err.message || "Failed to update feedback status."),
    }
  );

  const canonicalSiteUrl = (
    data?.config.gscSiteUrl ||
    gscSiteUrl ||
    DEFAULT_CANONICAL_SITE_URL
  ).replace(/\/+$/, "");

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      toast.success("Copied to clipboard.");
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      toast.error("Unable to copy. Please copy manually.");
    }
  };

  const handleSaveConfig = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedGa4 = ga4MeasurementId.trim();
    const trimmedProp = ga4PropertyId.trim();
    const trimmedGtm = gtmContainerId.trim();
    if (trimmedGa4 && !/^G-[A-Z0-9]+$/i.test(trimmedGa4)) {
      toast.error("GA4 Measurement ID must match format G-XXXXXXXXXX.");
      return;
    }
    if (trimmedProp && !/^\d{6,15}$/.test(trimmedProp)) {
      toast.error("GA4 Property ID must contain only numeric digits.");
      return;
    }
    if (trimmedGtm && !/^GTM-[A-Z0-9]+$/i.test(trimmedGtm)) {
      toast.error("GTM Container ID must match format GTM-XXXXXXX.");
      return;
    }
    updateConfigMutation.mutate({
      ga4MeasurementId: trimmedGa4,
      ga4PropertyId: trimmedProp,
      gtmContainerId: trimmedGtm,
      gscVerificationToken: gscVerificationToken.trim(),
      gscSiteUrl: gscSiteUrl.trim(),
    });
  };

  const handleExportExecutiveCsv = () => {
    if (!data) return;
    downloadCsv(
      `utilityq-admin-report-${days}d.csv`,
      ["Metric", "Value"],
      [
        ["Window (Days)", days],
        ["Total Page Views (All Time)", data.traffic.totalPageViewsAllTime],
        ["Window Page Views", data.traffic.windowPageViews],
        ["Unique Visitors (Window)", data.traffic.uniqueVisitorsWindow],
        ["Today Page Views", data.traffic.todayPageViews],
        ["Total Registered Users", data.registrations.totalUsers],
        ["New Users (7d)", data.registrations.newUsers7d],
        ["Paid Organizations", data.conversions.paidOrganizations],
        ["Paid Transactions", data.conversions.paidTransactions],
        ["Total Revenue (INR incl. GST)", data.conversions.totalRevenueInr],
        ["Total GST (INR)", data.conversions.totalGstInr],
        ["Visitor → Signup Rate (%)", data.conversions.visitorToSignupRate],
        ["Signup → Paid Rate (%)", data.conversions.signupToPaidRate],
        ["Errors (24h)", data.reliability.errors24h],
        ["Unresolved Errors", data.reliability.unresolvedErrors],
        ["Database Connected", data.reliability.database.connected],
        ["DB Latency (ms)", data.reliability.database.latencyMs],
        ["Feedback Count", data.feedback.total],
        ["Average Rating", data.feedback.averageRating],
      ]
    );
  };

  const handleExportDailyAcquisitionCsv = () => {
    if (!data) return;
    downloadCsv(
      `utilityq-daily-acquisition-${days}d.csv`,
      [
        "Date",
        "Unique Visitors",
        "Page Views",
        "User Registrations",
        "Paid Conversions",
        "Revenue (INR)",
      ],
      data.dailyAcquisition.map(row => [
        row.date,
        row.visitors,
        row.pageViews,
        row.registrations,
        row.conversions,
        row.revenueInr,
      ])
    );
  };

  const handleExportPaymentsCsv = () => {
    if (!data) return;
    downloadCsv(
      "utilityq-conversions-report.csv",
      [
        "Receipt",
        "Plan",
        "Cycle",
        "Subtotal (INR)",
        "GST (INR)",
        "Total (INR)",
        "Razorpay Payment ID",
        "Paid At",
      ],
      data.conversions.recentPayments.map(p => [
        p.receipt,
        p.planId,
        p.billingCycle,
        p.subtotalInr,
        p.gstInr,
        p.totalInr,
        p.razorpayPaymentId ?? "",
        formatDateTime(p.paidAt),
      ])
    );
  };

  const handleExportErrorsCsv = () => {
    if (!data) return;
    downloadCsv(
      "utilityq-error-logs.csv",
      ["Time", "Source", "Path", "Status", "Message", "Resolved"],
      data.reliability.recentErrors.map(e => [
        formatDateTime(e.createdAt),
        e.source,
        e.path ?? "",
        e.statusCode ?? "",
        e.message,
        e.resolved ? "Yes" : "No",
      ])
    );
  };

  const filteredFeedback = (data?.feedback.items ?? []).filter(item =>
    feedbackFilter === "all" ? true : item.status === feedbackFilter
  );

  const funnelStages = data
    ? [
        {
          stage: "Unique Visitors",
          count: data.traffic.uniqueVisitorsWindow,
          color: "#2563eb",
        },
        {
          stage: "Registered Users",
          count: data.registrations.totalUsers,
          color: "#0d9488",
        },
        {
          stage: "Organizations",
          count: data.conversions.totalOrganizations,
          color: "#059669",
        },
        {
          stage: "Paid Customers",
          count: data.conversions.paidOrganizations,
          color: "#047857",
        },
      ]
    : [];

  const maxFunnelCount = Math.max(
    1,
    ...funnelStages.map(item => item.count)
  );

  const chartSeries = (data?.dailyAcquisition ?? []).map(row => ({
    ...row,
    label: formatShortDate(row.date),
  }));

  const maxPageViews = Math.max(
    1,
    ...(data?.traffic.topPages.map(p => p.views) ?? [1])
  );

  const tabs: Array<{
    id: SuperadminTab;
    label: string;
    icon: typeof BarChart3;
    badge?: number;
    badgeTone?: "danger" | "amber";
  }> = [
    { id: "reports", label: "Reports", icon: BarChart3 },
    { id: "traffic", label: "Traffic & Daily", icon: Globe },
    { id: "conversions", label: "Signups & Sales", icon: TrendingUp },
    {
      id: "reliability",
      label: "Errors & Uptime",
      icon: Activity,
      badge: data?.reliability.unresolvedErrors || undefined,
      badgeTone: "danger",
    },
    { id: "integrations", label: "GA4 & GSC", icon: Search },
    {
      id: "feedback",
      label: "Feedback",
      icon: MessageSquare,
      badge: data?.feedback.openCount || undefined,
      badgeTone: "amber",
    },
  ];

  const dbConnected = data?.reliability.database.connected ?? true;
  const heapPct =
    data && data.reliability.memoryRssMb > 0
      ? Math.min(
          100,
          Math.round(
            (data.reliability.heapUsedMb / data.reliability.memoryRssMb) * 100
          )
        )
      : 0;
  const latencyPct = data
    ? Math.min(100, Math.max(8, Math.round((data.reliability.database.latencyMs / 250) * 100)))
    : 0;

  return (
    <AppShell
      period={period}
      onPeriodChange={onPeriodChange}
      showPeriod={false}
    >
      <div className="sa-shell">
        {/* Executive Hero Header */}
        <header className="sa-hero">
          <div className="sa-hero-main">
            <div className="sa-hero-eyebrow">
              <ShieldCheck size={12} />
              UtilityQ Superadmin
            </div>
            <h1 className="sa-hero-title">
              Analytics, Monitoring &amp; Feedback Console
            </h1>
            <p className="sa-hero-subtitle">
              Real-time acquisition, conversions, runtime reliability, Google
              integrations, and customer feedback across UtilityQ.
            </p>
          </div>

          <div className="sa-hero-controls">
            {data && (
              <span
                className={`sa-status-pill ${
                  dbConnected ? "is-online" : "is-offline"
                }`}
              >
                <span
                  className={`sa-pulse-dot ${
                    dbConnected ? "is-online" : "is-offline"
                  }`}
                />
                {dbConnected
                  ? `Online · DB ${data.reliability.database.latencyMs}ms`
                  : "Database Offline"}
              </span>
            )}

            <div className="sa-window-toggle" role="group" aria-label="Reporting window">
              <button
                type="button"
                className={`sa-window-btn ${days === 14 ? "is-active" : ""}`}
                onClick={() => setDays(14)}
              >
                14D
              </button>
              <button
                type="button"
                className={`sa-window-btn ${days === 30 ? "is-active" : ""}`}
                onClick={() => setDays(30)}
              >
                30D
              </button>
            </div>

            <button
              type="button"
              onClick={() => void dashboardQuery.refetch()}
              className="sa-hero-btn is-ghost"
            >
              <RefreshCw
                size={14}
                className={dashboardQuery.isFetching ? "animate-spin" : ""}
              />
              Refresh
            </button>

            <button
              type="button"
              onClick={handleExportExecutiveCsv}
              disabled={!data}
              className="sa-hero-btn is-solid"
            >
              <Download size={14} />
              Export CSV
            </button>
          </div>
        </header>

        {/* Single-Row Segmented Tabs */}
        <nav aria-label="Superadmin sections" className="sa-tabs">
          {tabs.map(tab => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`sa-tab ${active ? "is-active" : ""}`}
              >
                <Icon size={15} />
                <span>{tab.label}</span>
                {tab.badge && tab.badge > 0 ? (
                  <span
                    className={`sa-tab-badge is-${tab.badgeTone ?? "amber"}`}
                  >
                    {tab.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>

        {dashboardQuery.isLoading || !data ? (
          <div className="sa-card">
            <div className="sa-empty" style={{ padding: "56px 24px" }}>
              <Loader2 size={28} className="animate-spin" color="#059669" />
              <strong>Loading live platform telemetry</strong>
              <span>
                Fetching traffic, registrations, billing conversions, uptime,
                and feedback…
              </span>
            </div>
          </div>
        ) : (
          <>
            {/* 5-Column Balanced KPI Row */}
            <section className="sa-kpi-grid" aria-label="Key platform metrics">
              <MetricCard
                label={`Page Views (${days}d)`}
                value={data.traffic.windowPageViews.toLocaleString("en-IN")}
                detail={`${data.traffic.todayPageViews} today · ${data.traffic.uniqueVisitorsWindow} unique visitors`}
                icon={Globe}
                tone="blue"
              />
              <MetricCard
                label="Registered Users"
                value={data.registrations.totalUsers.toLocaleString("en-IN")}
                detail={`+${data.registrations.newUsers7d} in 7d · +${data.registrations.newUsersToday} today`}
                icon={UserPlus}
                tone="teal"
              />
              <MetricCard
                label="Verified Paid Orgs"
                value={data.conversions.paidOrganizations.toLocaleString(
                  "en-IN"
                )}
                detail={
                  data.conversions.legacyActiveOrgsWithoutPayment > 0
                    ? `${formatInr(data.conversions.totalRevenueInr)} · ${data.conversions.legacyActiveOrgsWithoutPayment} legacy active (unbilled)`
                    : `${formatInr(data.conversions.totalRevenueInr)} · ${data.conversions.signupToPaidRate}% signup→paid`
                }
                icon={TrendingUp}
                tone="emerald"
              />
              <MetricCard
                label="Unresolved Errors"
                value={String(data.reliability.unresolvedErrors)}
                detail={`${data.reliability.errors24h} in 24h · Uptime ${formatUptime(data.reliability.uptimeSeconds)}`}
                icon={AlertTriangle}
                tone="rose"
              />
              <MetricCard
                label="Customer Feedback"
                value={
                  data.feedback.averageRating > 0
                    ? `${data.feedback.averageRating} / 5`
                    : "—"
                }
                detail={`${data.feedback.openCount} open · ${data.feedback.total} total`}
                icon={Star}
                tone="amber"
              />
            </section>

            {/* Animated Tab Stage */}
            <div key={`${activeTab}-${days}`} className="sa-tab-stage">
            {/* Tab 1: Admin Reports */}
            {activeTab === "reports" && (
              <>
                {/* Clickable Integration & Health Summary Tiles */}
                <section className="sa-card">
                  <div className="sa-card-head">
                    <div>
                      <div className="sa-eyebrow">Executive overview</div>
                      <h2 className="sa-card-title">Admin Dashboard Reports</h2>
                      <p className="sa-card-subtitle">
                        Live platform status and one-click CSV report exports.
                      </p>
                    </div>
                    <div className="sa-export-bar">
                      <button
                        type="button"
                        onClick={handleExportExecutiveCsv}
                        className="sa-btn sa-btn-primary"
                      >
                        <Download size={14} /> Executive Report
                      </button>
                      <button
                        type="button"
                        onClick={handleExportDailyAcquisitionCsv}
                        className="sa-btn sa-btn-outline"
                      >
                        <Download size={14} /> Daily Acquisition
                      </button>
                      <button
                        type="button"
                        onClick={handleExportPaymentsCsv}
                        className="sa-btn sa-btn-outline"
                      >
                        <Download size={14} /> Conversions
                      </button>
                      <button
                        type="button"
                        onClick={handleExportErrorsCsv}
                        className="sa-btn sa-btn-outline"
                      >
                        <Download size={14} /> Errors
                      </button>
                    </div>
                  </div>

                  <div className="sa-summary-grid">
                    <button
                      type="button"
                      className="sa-summary-tile"
                      onClick={() => setActiveTab("integrations")}
                    >
                      <div className="sa-summary-top">
                        <span>Google Analytics 4</span>
                        <span
                          className={`sa-summary-dot ${
                            INTEGRATION_STATE_META[data.config.ga4Status.state]
                              .dot
                          }`}
                        />
                      </div>
                      <div className="sa-summary-value">
                        {data.config.ga4MeasurementId || "Not Configured"}
                      </div>
                      <div className="sa-summary-meta">
                        <span>
                          {
                            INTEGRATION_STATE_META[data.config.ga4Status.state]
                              .label
                          }
                        </span>
                        <ArrowUpRight size={14} color="#047857" />
                      </div>
                    </button>

                    <button
                      type="button"
                      className="sa-summary-tile"
                      onClick={() => setActiveTab("integrations")}
                    >
                      <div className="sa-summary-top">
                        <span>Google Search Console</span>
                        <span
                          className={`sa-summary-dot ${
                            INTEGRATION_STATE_META[data.config.gscStatus.state]
                              .dot
                          }`}
                        />
                      </div>
                      <div className="sa-summary-value">
                        {
                          INTEGRATION_STATE_META[data.config.gscStatus.state]
                            .label
                        }
                      </div>
                      <div className="sa-summary-meta">
                        <span>{data.config.gscSiteUrl}</span>
                        <ArrowUpRight size={14} color="#047857" />
                      </div>
                    </button>

                    <button
                      type="button"
                      className="sa-summary-tile"
                      onClick={() => setActiveTab("conversions")}
                    >
                      <div className="sa-summary-top">
                        <span>Verified GST Collected</span>
                        <span className="sa-summary-dot is-ok" />
                      </div>
                      <div
                        className="sa-summary-value"
                        style={{ color: "#047857" }}
                      >
                        {formatInr(data.conversions.totalGstInr)}
                      </div>
                      <div className="sa-summary-meta">
                        <span>
                          {data.conversions.paidTransactions} verified orders
                        </span>
                        <ArrowUpRight size={14} color="#047857" />
                      </div>
                    </button>

                    <button
                      type="button"
                      className="sa-summary-tile"
                      onClick={() => setActiveTab("reliability")}
                    >
                      <div className="sa-summary-top">
                        <span>Uptime &amp; Memory</span>
                        <span
                          className={`sa-summary-dot ${
                            data.reliability.database.connected
                              ? "is-ok"
                              : "is-err"
                          }`}
                        />
                      </div>
                      <div className="sa-summary-value">
                        {formatUptime(data.reliability.uptimeSeconds)} ·{" "}
                        {data.reliability.memoryRssMb} MB
                      </div>
                      <div className="sa-summary-meta">
                        <span>
                          DB {data.reliability.database.latencyMs}ms ·{" "}
                          {data.reliability.errors24h} errors/24h
                        </span>
                        <ArrowUpRight size={14} color="#047857" />
                      </div>
                    </button>
                  </div>
                </section>

                {/* 2-Column Visual Overview */}
                <div className="sa-two-col">
                  <section className="sa-card">
                    <div className="sa-card-head">
                      <div>
                        <div className="sa-eyebrow">Acquisition trend</div>
                        <h3 className="sa-card-title">
                          Daily Activity ({days} Days)
                        </h3>
                        <p className="sa-card-subtitle">
                          Page views, new user signups, and paid conversions.
                        </p>
                      </div>
                      <button
                        type="button"
                        className="sa-btn sa-btn-outline"
                        onClick={() => setActiveTab("traffic")}
                      >
                        Full Report <ArrowUpRight size={13} />
                      </button>
                    </div>
                    <div style={{ width: "100%", height: 260 }}>
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart
                          data={chartSeries}
                          margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
                        >
                          <defs>
                            <linearGradient
                              id="saViewsFill"
                              x1="0"
                              y1="0"
                              x2="0"
                              y2="1"
                            >
                              <stop
                                offset="5%"
                                stopColor="#059669"
                                stopOpacity={0.28}
                              />
                              <stop
                                offset="95%"
                                stopColor="#059669"
                                stopOpacity={0.01}
                              />
                            </linearGradient>
                            <linearGradient
                              id="saSignupsFill"
                              x1="0"
                              y1="0"
                              x2="0"
                              y2="1"
                            >
                              <stop
                                offset="5%"
                                stopColor="#2563eb"
                                stopOpacity={0.22}
                              />
                              <stop
                                offset="95%"
                                stopColor="#2563eb"
                                stopOpacity={0.01}
                              />
                            </linearGradient>
                          </defs>
                          <CartesianGrid
                            vertical={false}
                            stroke="#e2e8f0"
                            strokeDasharray="4 4"
                          />
                          <XAxis
                            dataKey="label"
                            tick={{ fontSize: 11, fill: "#64748b" }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <YAxis
                            allowDecimals={false}
                            tick={{ fontSize: 11, fill: "#64748b" }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <Tooltip content={<ChartTooltip />} />
                          <Area
                            type="monotone"
                            dataKey="pageViews"
                            name="Page Views"
                            stroke="#059669"
                            strokeWidth={2.2}
                            fill="url(#saViewsFill)"
                          />
                          <Area
                            type="monotone"
                            dataKey="registrations"
                            name="Signups"
                            stroke="#2563eb"
                            strokeWidth={2}
                            fill="url(#saSignupsFill)"
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                    <div className="sa-legend">
                      <span className="sa-legend-item">
                        <span
                          className="sa-tooltip-swatch"
                          style={{ background: "#059669" }}
                        />
                        Page Views
                      </span>
                      <span className="sa-legend-item">
                        <span
                          className="sa-tooltip-swatch"
                          style={{ background: "#2563eb" }}
                        />
                        User Registrations
                      </span>
                    </div>
                  </section>

                  <section className="sa-card">
                    <div className="sa-card-head">
                      <div>
                        <div className="sa-eyebrow">Conversion funnel</div>
                        <h3 className="sa-card-title">
                          Visitor → Paid Progress
                        </h3>
                        <p className="sa-card-subtitle">
                          Signup→paid rate:{" "}
                          <strong style={{ color: "#047857" }}>
                            {data.conversions.signupToPaidRate}%
                          </strong>
                        </p>
                      </div>
                    </div>
                    <div className="sa-funnel-list">
                      {funnelStages.map(item => {
                        const pct = Math.max(
                          item.count > 0 ? 6 : 0,
                          Math.round((item.count / maxFunnelCount) * 100)
                        );
                        return (
                          <div key={item.stage} className="sa-funnel-step">
                            <div className="sa-funnel-row">
                              <span className="sa-funnel-name">
                                {item.stage}
                              </span>
                              <span className="sa-funnel-stats">
                                <span className="sa-funnel-count">
                                  {item.count.toLocaleString("en-IN")}
                                </span>
                                <span className="sa-funnel-pct">{pct}%</span>
                              </span>
                            </div>
                            <div className="sa-funnel-track">
                              <div
                                className="sa-funnel-fill"
                                style={{
                                  width: `${pct}%`,
                                  background: item.color,
                                }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                </div>
              </>
            )}

            {/* Tab 2: Website Traffic & Daily User Acquisition */}
            {activeTab === "traffic" && (
              <>
                <section className="sa-card">
                  <div className="sa-card-head">
                    <div>
                      <div className="sa-eyebrow">Website traffic monitoring</div>
                      <h2 className="sa-card-title">
                        Traffic &amp; Acquisition Trend ({days}d)
                      </h2>
                      <p className="sa-card-subtitle">
                        All-time views:{" "}
                        <strong>
                          {data.traffic.totalPageViewsAllTime.toLocaleString(
                            "en-IN"
                          )}
                        </strong>{" "}
                        · Today:{" "}
                        <strong>
                          {data.traffic.todayPageViews} views /{" "}
                          {data.traffic.todayVisitors} visitors
                        </strong>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleExportDailyAcquisitionCsv}
                      className="sa-btn sa-btn-outline"
                    >
                      <Download size={14} /> Export CSV
                    </button>
                  </div>
                  <div style={{ width: "100%", height: 290 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart
                        data={chartSeries}
                        margin={{ top: 10, right: 16, left: -12, bottom: 0 }}
                      >
                        <defs>
                          <linearGradient
                            id="saTrafficViews"
                            x1="0"
                            y1="0"
                            x2="0"
                            y2="1"
                          >
                            <stop
                              offset="5%"
                              stopColor="#059669"
                              stopOpacity={0.3}
                            />
                            <stop
                              offset="95%"
                              stopColor="#059669"
                              stopOpacity={0.01}
                            />
                          </linearGradient>
                          <linearGradient
                            id="saTrafficVisitors"
                            x1="0"
                            y1="0"
                            x2="0"
                            y2="1"
                          >
                            <stop
                              offset="5%"
                              stopColor="#2563eb"
                              stopOpacity={0.22}
                            />
                            <stop
                              offset="95%"
                              stopColor="#2563eb"
                              stopOpacity={0.01}
                            />
                          </linearGradient>
                        </defs>
                        <CartesianGrid
                          vertical={false}
                          stroke="#e2e8f0"
                          strokeDasharray="4 4"
                        />
                        <XAxis
                          dataKey="label"
                          tick={{ fontSize: 11, fill: "#64748b" }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
                          allowDecimals={false}
                          tick={{ fontSize: 11, fill: "#64748b" }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <Tooltip content={<ChartTooltip />} />
                        <Area
                          type="monotone"
                          dataKey="pageViews"
                          name="Page Views"
                          stroke="#059669"
                          strokeWidth={2.4}
                          fill="url(#saTrafficViews)"
                        />
                        <Area
                          type="monotone"
                          dataKey="visitors"
                          name="Unique Visitors"
                          stroke="#2563eb"
                          strokeWidth={2}
                          fill="url(#saTrafficVisitors)"
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </section>

                <div className="sa-two-col">
                  <section className="sa-table-panel">
                    <PanelHeader
                      eyebrow="Daily user acquisition"
                      title={`Daily Breakdown (${days}d)`}
                      detail="Visitors, views, signups, conversions & revenue."
                    />
                    <div style={{ overflowX: "auto" }}>
                      <table className="data-table" style={{ width: "100%" }}>
                        <thead>
                          <tr>
                            <th>Date (UTC)</th>
                            <th style={{ textAlign: "right" }}>Visitors</th>
                            <th style={{ textAlign: "right" }}>Views</th>
                            <th style={{ textAlign: "right" }}>Signups</th>
                            <th style={{ textAlign: "right" }}>Paid</th>
                            <th style={{ textAlign: "right" }}>Revenue</th>
                          </tr>
                        </thead>
                        <tbody>
                          {[...data.dailyAcquisition].reverse().map(row => (
                            <tr key={row.date}>
                              <td style={{ fontWeight: 600 }}>
                                {formatShortDate(row.date)}
                              </td>
                              <td style={{ textAlign: "right" }}>
                                {row.visitors}
                              </td>
                              <td style={{ textAlign: "right" }}>
                                {row.pageViews}
                              </td>
                              <td
                                style={{
                                  textAlign: "right",
                                  fontWeight: row.registrations > 0 ? 700 : 400,
                                }}
                              >
                                {row.registrations}
                              </td>
                              <td
                                style={{
                                  textAlign: "right",
                                  color: "#047857",
                                  fontWeight: row.conversions > 0 ? 700 : 400,
                                }}
                              >
                                {row.conversions}
                              </td>
                              <td
                                style={{ textAlign: "right", fontWeight: 600 }}
                              >
                                {row.revenueInr > 0
                                  ? formatInr(row.revenueInr)
                                  : "—"}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>

                  <section className="sa-table-panel">
                    <PanelHeader
                      eyebrow="Top routes"
                      title="Most Visited Pages"
                      detail={`Tracked during the last ${days} days`}
                    />
                    <div style={{ overflowX: "auto" }}>
                      <table className="data-table" style={{ width: "100%" }}>
                        <thead>
                          <tr>
                            <th>Page Path</th>
                            <th style={{ textAlign: "right" }}>Views</th>
                            <th style={{ textAlign: "right" }}>Unique</th>
                          </tr>
                        </thead>
                        <tbody>
                          {data.traffic.topPages.length === 0 ? (
                            <tr>
                              <td colSpan={3}>
                                <div className="sa-empty">
                                  <div className="sa-empty-icon">
                                    <Globe size={20} />
                                  </div>
                                  <strong>No page views tracked yet</strong>
                                  <span>
                                    Browse pages on UtilityQ to start populating
                                    route analytics.
                                  </span>
                                </div>
                              </td>
                            </tr>
                          ) : (
                            data.traffic.topPages.map(page => (
                              <tr key={page.path}>
                                <td>
                                  <span className="sa-path-chip">
                                    {page.path}
                                  </span>
                                </td>
                                <td style={{ textAlign: "right" }}>
                                  <div className="sa-inline-bar-wrap">
                                    <span className="sa-inline-bar">
                                      <span
                                        style={{
                                          width: `${Math.round(
                                            (page.views / maxPageViews) * 100
                                          )}%`,
                                        }}
                                      />
                                    </span>
                                    <strong>
                                      {page.views.toLocaleString("en-IN")}
                                    </strong>
                                  </div>
                                </td>
                                <td style={{ textAlign: "right" }}>
                                  {page.uniqueVisitors.toLocaleString("en-IN")}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </section>
                </div>
              </>
            )}

            {/* Tab 3: User Registration & Customer Conversion Tracking */}
            {activeTab === "conversions" && (
              <>
                <div className="sa-two-col">
                  <section className="sa-card">
                    <div className="sa-card-head">
                      <div>
                        <div className="sa-eyebrow">
                          Customer conversion tracking
                        </div>
                        <h2 className="sa-card-title">
                          Conversion Funnel Chart
                        </h2>
                        <p className="sa-card-subtitle">
                          {data.conversions.paidTransactions} paid Razorpay
                          orders · {formatInr(data.conversions.totalRevenueInr)}{" "}
                          total
                        </p>
                      </div>
                    </div>
                    <div style={{ width: "100%", height: 240 }}>
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={funnelStages}
                          margin={{ top: 8, right: 12, left: -12, bottom: 0 }}
                        >
                          <CartesianGrid
                            vertical={false}
                            stroke="#e2e8f0"
                            strokeDasharray="4 4"
                          />
                          <XAxis
                            dataKey="stage"
                            tick={{ fontSize: 11, fill: "#64748b" }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <YAxis
                            allowDecimals={false}
                            tick={{ fontSize: 11, fill: "#64748b" }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <Tooltip content={<ChartTooltip />} />
                          <Bar dataKey="count" name="Count" radius={[8, 8, 0, 0]}>
                            {funnelStages.map(entry => (
                              <Cell key={entry.stage} fill={entry.color} />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </section>

                  <section className="sa-card">
                    <div className="sa-card-head">
                      <div>
                        <div className="sa-eyebrow">Rate breakdown</div>
                        <h3 className="sa-card-title">Conversion Efficiency</h3>
                        <p className="sa-card-subtitle">
                          Real ratios computed from live users and payments.
                        </p>
                      </div>
                    </div>
                    <div className="sa-funnel-list">
                      <div className="sa-summary-tile" style={{ cursor: "default" }}>
                        <div className="sa-summary-top">
                          <span>Visitor → Signup Rate</span>
                          <span className="sa-pill is-blue">Acquisition</span>
                        </div>
                        <div className="sa-health-value">
                          {data.conversions.visitorToSignupRate}%
                        </div>
                      </div>
                      <div className="sa-summary-tile" style={{ cursor: "default" }}>
                        <div className="sa-summary-top">
                          <span>Signup → Paid Rate</span>
                          <span className="sa-pill is-emerald">Monetization</span>
                        </div>
                        <div
                          className="sa-health-value"
                          style={{ color: "#047857" }}
                        >
                          {data.conversions.signupToPaidRate}%
                        </div>
                      </div>
                      <div className="sa-summary-tile" style={{ cursor: "default" }}>
                        <div className="sa-summary-top">
                          <span>Total Verified Revenue (incl. GST)</span>
                          <span className="sa-pill is-emerald">INR</span>
                        </div>
                        <div className="sa-health-value">
                          {formatInr(data.conversions.totalRevenueInr)}
                        </div>
                      </div>
                    </div>
                  </section>
                </div>

                <section className="sa-table-panel">
                  <PanelHeader
                    eyebrow="Verified Razorpay payments"
                    title="Paid Conversions"
                    detail={`${data.conversions.paidTransactions} transactions · ${formatInr(data.conversions.totalGstInr)} GST collected`}
                    action={
                      <button
                        type="button"
                        onClick={handleExportPaymentsCsv}
                        className="sa-btn sa-btn-outline"
                      >
                        <Download size={14} /> CSV
                      </button>
                    }
                  />
                  <div style={{ overflowX: "auto" }}>
                    <table className="data-table" style={{ width: "100%" }}>
                      <thead>
                        <tr>
                          <th>Receipt</th>
                          <th>Plan</th>
                          <th>Cycle</th>
                          <th style={{ textAlign: "right" }}>Subtotal</th>
                          <th style={{ textAlign: "right" }}>GST</th>
                          <th style={{ textAlign: "right" }}>Total</th>
                          <th>Paid At</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.conversions.recentPayments.length === 0 ? (
                          <tr>
                            <td colSpan={7}>
                              <div className="sa-empty">
                                <div className="sa-empty-icon">
                                  <TrendingUp size={20} />
                                </div>
                                <strong>No verified paid conversions yet</strong>
                                <span>
                                  Completed Razorpay checkout payments will
                                  appear here automatically.
                                </span>
                              </div>
                            </td>
                          </tr>
                        ) : (
                          data.conversions.recentPayments.map(p => (
                            <tr key={p.id}>
                              <td>
                                <span className="sa-path-chip">{p.receipt}</span>
                              </td>
                              <td>
                                <span className="sa-pill is-emerald">
                                  {p.planId}
                                </span>
                              </td>
                              <td style={{ textTransform: "capitalize" }}>
                                {p.billingCycle}
                              </td>
                              <td style={{ textAlign: "right" }}>
                                {formatInr(p.subtotalInr)}
                              </td>
                              <td style={{ textAlign: "right" }}>
                                {formatInr(p.gstInr)}
                              </td>
                              <td
                                style={{
                                  textAlign: "right",
                                  fontWeight: 800,
                                  color: "#047857",
                                }}
                              >
                                {formatInr(p.totalInr)}
                              </td>
                              <td>{formatDateTime(p.paidAt)}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </section>

                <section className="sa-table-panel">
                  <PanelHeader
                    eyebrow="User registration tracking"
                    title="Recent User Registrations"
                    detail={`${data.registrations.totalUsers} total users · +${data.registrations.newUsers7d} in the last 7 days`}
                  />
                  <div style={{ overflowX: "auto" }}>
                    <table className="data-table" style={{ width: "100%" }}>
                      <thead>
                        <tr>
                          <th>User</th>
                          <th>Role</th>
                          <th>Status</th>
                          <th>Registered</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.registrations.recent.map(u => (
                          <tr key={u.id}>
                            <td>
                              <div className="sa-user-cell">
                                <span className="sa-avatar">
                                  {getInitials(u.name)}
                                </span>
                                <div className="sa-user-meta">
                                  <strong>{u.name}</strong>
                                  <small>{u.email}</small>
                                </div>
                              </div>
                            </td>
                            <td>
                              <span className="sa-pill">{u.role}</span>
                            </td>
                            <td>
                              <StatusBadge
                                tone={
                                  u.membershipStatus === "active"
                                    ? "success"
                                    : "neutral"
                                }
                              >
                                {u.membershipStatus}
                              </StatusBadge>
                            </td>
                            <td>{formatDateTime(u.createdAt)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              </>
            )}

            {/* Tab 4: Error and Uptime Monitoring */}
            {activeTab === "reliability" && (
              <>
                <section className="sa-health-grid">
                  <div className="sa-health-card">
                    <div className="sa-health-label">
                      <span>Server Uptime</span>
                      <Server size={15} color="#059669" />
                    </div>
                    <div className="sa-health-value">
                      {formatUptime(data.reliability.uptimeSeconds)}
                    </div>
                    <div className="sa-kpi-foot">
                      Started {formatDateTime(data.reliability.serverStartedAt)}
                    </div>
                  </div>

                  <div className="sa-health-card">
                    <div className="sa-health-label">
                      <span>MongoDB Health</span>
                      <Database
                        size={15}
                        color={dbConnected ? "#059669" : "#e11d48"}
                      />
                    </div>
                    <div
                      className="sa-health-value"
                      style={{
                        color: dbConnected ? "#047857" : "#be123c",
                      }}
                    >
                      {dbConnected ? "Connected" : "Down"}
                    </div>
                    <div className="sa-meter">
                      <div
                        className={`sa-meter-fill ${
                          !dbConnected
                            ? "is-danger"
                            : data.reliability.database.latencyMs > 120
                            ? "is-warn"
                            : ""
                        }`}
                        style={{ width: `${dbConnected ? latencyPct : 100}%` }}
                      />
                    </div>
                    <div className="sa-kpi-foot">
                      Latency {data.reliability.database.latencyMs}ms ·{" "}
                      {data.reliability.database.topology}
                    </div>
                  </div>

                  <div className="sa-health-card">
                    <div className="sa-health-label">
                      <span>Memory Usage</span>
                      <HardDrive size={15} color="#2563eb" />
                    </div>
                    <div className="sa-health-value">
                      {data.reliability.memoryRssMb} MB
                    </div>
                    <div className="sa-meter">
                      <div
                        className={`sa-meter-fill ${
                          heapPct > 85 ? "is-warn" : ""
                        }`}
                        style={{ width: `${heapPct}%` }}
                      />
                    </div>
                    <div className="sa-kpi-foot">
                      Heap used: {data.reliability.heapUsedMb} MB ({heapPct}%)
                    </div>
                  </div>

                  <div className="sa-health-card">
                    <div className="sa-health-label">
                      <span>Error Volume</span>
                      <AlertTriangle
                        size={15}
                        color={
                          data.reliability.unresolvedErrors > 0
                            ? "#e11d48"
                            : "#059669"
                        }
                      />
                    </div>
                    <div
                      className="sa-health-value"
                      style={{
                        color:
                          data.reliability.unresolvedErrors > 0
                            ? "#be123c"
                            : "#047857",
                      }}
                    >
                      {data.reliability.errors24h} / 24h
                    </div>
                    <div className="sa-kpi-foot">
                      {data.reliability.errors7d} in 7d ·{" "}
                      {data.reliability.unresolvedErrors} unresolved
                    </div>
                  </div>
                </section>

                <section className="sa-table-panel">
                  <PanelHeader
                    eyebrow="Error monitoring"
                    title="Recent Runtime Errors"
                    detail="Captured automatically from backend tRPC errors."
                    action={
                      <button
                        type="button"
                        onClick={handleExportErrorsCsv}
                        className="sa-btn sa-btn-outline"
                      >
                        <Download size={14} /> Export CSV
                      </button>
                    }
                  />
                  <div style={{ overflowX: "auto" }}>
                    <table className="data-table" style={{ width: "100%" }}>
                      <thead>
                        <tr>
                          <th>Time</th>
                          <th>Source</th>
                          <th>Path</th>
                          <th>Message</th>
                          <th>Status</th>
                          <th style={{ textAlign: "right" }}>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.reliability.recentErrors.length === 0 ? (
                          <tr>
                            <td colSpan={6}>
                              <div className="sa-empty">
                                <div className="sa-empty-icon">
                                  <CheckCircle2 size={22} />
                                </div>
                                <strong>All systems operating smoothly</strong>
                                <span>
                                  Zero runtime errors have been logged.
                                </span>
                              </div>
                            </td>
                          </tr>
                        ) : (
                          data.reliability.recentErrors.map(err => (
                            <tr key={err.id}>
                              <td style={{ whiteSpace: "nowrap" }}>
                                {formatDateTime(err.createdAt)}
                              </td>
                              <td>
                                <span className="sa-pill is-rose">
                                  {err.source}
                                </span>
                              </td>
                              <td>
                                <span className="sa-path-chip">
                                  {err.path ?? "—"}
                                </span>
                              </td>
                              <td
                                style={{
                                  maxWidth: "340px",
                                  wordBreak: "break-word",
                                }}
                              >
                                {err.message}
                              </td>
                              <td>
                                <StatusBadge
                                  tone={err.resolved ? "success" : "danger"}
                                >
                                  {err.resolved ? "Resolved" : "Open"}
                                </StatusBadge>
                              </td>
                              <td style={{ textAlign: "right" }}>
                                {!err.resolved ? (
                                  <button
                                    type="button"
                                    disabled={resolveErrorMutation.isPending}
                                    onClick={() =>
                                      resolveErrorMutation.mutate({
                                        id: err.id,
                                      })
                                    }
                                    className="sa-btn sa-btn-outline"
                                    style={{ padding: "5px 10px" }}
                                  >
                                    Resolve
                                  </button>
                                ) : (
                                  <span style={{ color: "#94a3b8" }}>—</span>
                                )}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </section>
              </>
            )}

            {/* Tab 5: Google Analytics 4 & Google Search Console */}
            {activeTab === "integrations" && (
              <form
                onSubmit={handleSaveConfig}
                className="sa-integration-grid"
              >
                <section className="sa-card">
                  <div className="sa-card-head">
                    <div>
                      <div className="sa-eyebrow">
                        Web analytics · via Google Tag Manager
                      </div>
                      <h2 className="sa-card-title">Google Analytics 4</h2>
                      <p className="sa-card-subtitle">
                        Loaded exclusively through GTM (
                        <code>{gtmContainerId || "GTM-5JMQDPS6"}</code>) to
                        prevent duplicate tags.
                      </p>
                    </div>
                    <StatusBadge
                      tone={
                        INTEGRATION_STATE_META[data.config.ga4Status.state].tone
                      }
                    >
                      {
                        INTEGRATION_STATE_META[data.config.ga4Status.state]
                          .label
                      }
                    </StatusBadge>
                  </div>

                  <div
                    style={{
                      padding: "10px 12px",
                      borderRadius: "10px",
                      background: "#f8fafc",
                      border: "1px solid #e2e8f0",
                      fontSize: "12px",
                      color: "#334155",
                      lineHeight: 1.5,
                      marginBottom: "14px",
                    }}
                  >
                    {data.config.ga4Status.message}
                    {data.config.ga4LastCheck?.checkedAt && (
                      <div style={{ marginTop: "4px", color: "#64748b" }}>
                        Last checked:{" "}
                        {formatDateTime(data.config.ga4LastCheck.checkedAt)}
                      </div>
                    )}
                  </div>

                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: "14px",
                    }}
                  >
                    <label className="sa-field">
                      GA4 Measurement ID
                      <input
                        className="sa-input is-mono"
                        value={ga4MeasurementId}
                        onChange={e => setGa4MeasurementId(e.target.value)}
                        placeholder="G-VZ4875PS6N"
                      />
                    </label>
                    <label className="sa-field">
                      GA4 Property ID
                      <input
                        className="sa-input is-mono"
                        value={ga4PropertyId}
                        onChange={e => setGa4PropertyId(e.target.value)}
                        placeholder="571070046"
                      />
                    </label>
                    <label className="sa-field">
                      GTM Container ID
                      <input
                        className="sa-input is-mono"
                        value={gtmContainerId}
                        onChange={e => setGtmContainerId(e.target.value)}
                        placeholder="GTM-5JMQDPS6"
                      />
                    </label>
                    <a
                      href="https://analytics.google.com/"
                      target="_blank"
                      rel="noreferrer"
                      style={{
                        fontSize: "12.5px",
                        fontWeight: 700,
                        color: "#047857",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "5px",
                      }}
                    >
                      Open Google Analytics Console <ExternalLink size={13} />
                    </a>
                  </div>
                </section>

                <section className="sa-card">
                  <div className="sa-card-head">
                    <div>
                      <div className="sa-eyebrow">Search indexing · SEO</div>
                      <h2 className="sa-card-title">Google Search Console</h2>
                      <p className="sa-card-subtitle">
                        Server-rendered verification meta tag with canonical
                        production sitemap &amp; robots.txt.
                      </p>
                    </div>
                    <StatusBadge
                      tone={
                        INTEGRATION_STATE_META[data.config.gscStatus.state].tone
                      }
                    >
                      {
                        INTEGRATION_STATE_META[data.config.gscStatus.state]
                          .label
                      }
                    </StatusBadge>
                  </div>

                  <div
                    style={{
                      padding: "10px 12px",
                      borderRadius: "10px",
                      background: "#f8fafc",
                      border: "1px solid #e2e8f0",
                      fontSize: "12px",
                      color: "#334155",
                      lineHeight: 1.5,
                      marginBottom: "14px",
                    }}
                  >
                    {data.config.gscStatus.message}
                    {data.config.gscLastCheck && (
                      <div
                        style={{
                          marginTop: "6px",
                          display: "flex",
                          flexWrap: "wrap",
                          gap: "8px",
                          fontSize: "11px",
                          fontWeight: 700,
                        }}
                      >
                        <span
                          className={`sa-pill ${
                            data.config.gscLastCheck.metaTagFound
                              ? "is-emerald"
                              : "is-amber"
                          }`}
                        >
                          Meta tag:{" "}
                          {data.config.gscLastCheck.metaTagFound
                            ? "Found"
                            : "Missing"}
                        </span>
                        <span
                          className={`sa-pill ${
                            data.config.gscLastCheck.sitemapOk
                              ? "is-emerald"
                              : "is-rose"
                          }`}
                        >
                          Sitemap:{" "}
                          {data.config.gscLastCheck.sitemapOk ? "OK" : "Error"}
                        </span>
                        <span
                          className={`sa-pill ${
                            data.config.gscLastCheck.robotsOk
                              ? "is-emerald"
                              : "is-rose"
                          }`}
                        >
                          Robots:{" "}
                          {data.config.gscLastCheck.robotsOk ? "OK" : "Error"}
                        </span>
                      </div>
                    )}
                    {data.config.lastVerifiedAt && (
                      <div style={{ marginTop: "4px", color: "#64748b" }}>
                        Last checked:{" "}
                        {formatDateTime(data.config.lastVerifiedAt)}
                      </div>
                    )}
                  </div>

                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: "14px",
                    }}
                  >
                    <label className="sa-field">
                      Verification Meta Token
                      <input
                        className="sa-input is-mono"
                        value={gscVerificationToken}
                        onChange={e => setGscVerificationToken(e.target.value)}
                        placeholder="Paste token from Google Search Console"
                      />
                    </label>
                    <label className="sa-field">
                      Canonical Production Site URL
                      <input
                        className="sa-input"
                        value={gscSiteUrl}
                        onChange={e => setGscSiteUrl(e.target.value)}
                        placeholder={DEFAULT_CANONICAL_SITE_URL}
                      />
                    </label>

                    <div
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: "8px",
                      }}
                    >
                      <div className="sa-copy-box">
                        <code>{canonicalSiteUrl}/sitemap.xml</code>
                        <button
                          type="button"
                          className="sa-copy-btn"
                          onClick={() =>
                            void handleCopy(
                              "sitemap",
                              `${canonicalSiteUrl}/sitemap.xml`
                            )
                          }
                        >
                          {copiedKey === "sitemap" ? (
                            <Check size={12} />
                          ) : (
                            <Copy size={12} />
                          )}
                          {copiedKey === "sitemap" ? "Copied" : "Copy"}
                        </button>
                      </div>
                      <div className="sa-copy-box">
                        <code>{canonicalSiteUrl}/robots.txt</code>
                        <button
                          type="button"
                          className="sa-copy-btn"
                          onClick={() =>
                            void handleCopy(
                              "robots",
                              `${canonicalSiteUrl}/robots.txt`
                            )
                          }
                        >
                          {copiedKey === "robots" ? (
                            <Check size={12} />
                          ) : (
                            <Copy size={12} />
                          )}
                          {copiedKey === "robots" ? "Copied" : "Copy"}
                        </button>
                      </div>
                    </div>

                    <a
                      href="https://search.google.com/search-console"
                      target="_blank"
                      rel="noreferrer"
                      style={{
                        fontSize: "12.5px",
                        fontWeight: 700,
                        color: "#047857",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "5px",
                      }}
                    >
                      Open Google Search Console <ExternalLink size={13} />
                    </a>
                  </div>
                </section>

                <div
                  style={{
                    gridColumn: "1 / -1",
                    display: "flex",
                    justifyContent: "flex-end",
                    gap: "10px",
                    flexWrap: "wrap",
                  }}
                >
                  <button
                    type="button"
                    disabled={testIntegrationsMutation.isPending}
                    onClick={() => testIntegrationsMutation.mutate()}
                    className="sa-btn sa-btn-outline"
                    style={{ padding: "11px 18px" }}
                  >
                    {testIntegrationsMutation.isPending ? (
                      <Loader2 size={15} className="animate-spin" />
                    ) : (
                      <RefreshCw size={15} />
                    )}
                    Test Connection
                  </button>
                  <button
                    type="submit"
                    disabled={updateConfigMutation.isPending}
                    className="sa-btn sa-btn-primary"
                    style={{ padding: "11px 22px" }}
                  >
                    {updateConfigMutation.isPending ? (
                      <Loader2 size={15} className="animate-spin" />
                    ) : (
                      <CheckCircle2 size={15} />
                    )}
                    Save Integration Settings
                  </button>
                </div>
              </form>
            )}

            {/* Tab 6: Customer Feedback Collection */}
            {activeTab === "feedback" && (
              <section className="sa-table-panel">
                <PanelHeader
                  eyebrow="Customer feedback collection"
                  title="Feedback Inbox"
                  detail={`${data.feedback.total} submissions · Average rating ${data.feedback.averageRating || "—"}/5`}
                  action={
                    <div
                      className="sa-filter-group"
                      role="group"
                      aria-label="Filter feedback by status"
                    >
                      {(["all", "open", "reviewed", "resolved"] as const).map(
                        status => (
                          <button
                            key={status}
                            type="button"
                            className={`sa-filter-btn ${
                              feedbackFilter === status ? "is-active" : ""
                            }`}
                            onClick={() => setFeedbackFilter(status)}
                            style={{ textTransform: "capitalize" }}
                          >
                            {status}
                          </button>
                        )
                      )}
                    </div>
                  }
                />
                <div style={{ overflowX: "auto" }}>
                  <table className="data-table" style={{ width: "100%" }}>
                    <thead>
                      <tr>
                        <th>Customer</th>
                        <th>Category</th>
                        <th>Rating</th>
                        <th>Message</th>
                        <th>Page</th>
                        <th>Status</th>
                        <th>Date</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredFeedback.length === 0 ? (
                        <tr>
                          <td colSpan={7}>
                            <div className="sa-empty">
                              <div className="sa-empty-icon">
                                <MessageSquare size={20} />
                              </div>
                              <strong>No feedback matching this filter</strong>
                              <span>
                                Customer submissions from the floating Feedback
                                button appear here immediately.
                              </span>
                            </div>
                          </td>
                        </tr>
                      ) : (
                        filteredFeedback.map(item => (
                          <tr key={item.id}>
                            <td>
                              <div className="sa-user-cell">
                                <span className="sa-avatar">
                                  {getInitials(item.name)}
                                </span>
                                <div className="sa-user-meta">
                                  <strong>{item.name}</strong>
                                  <small>{item.email}</small>
                                </div>
                              </div>
                            </td>
                            <td>
                              <span className="sa-pill is-blue">
                                {item.category}
                              </span>
                            </td>
                            <td>
                              <StarRating rating={item.rating} />
                            </td>
                            <td
                              style={{
                                maxWidth: "320px",
                                wordBreak: "break-word",
                              }}
                            >
                              {item.message}
                            </td>
                            <td>
                              {item.pagePath ? (
                                <span className="sa-path-chip">
                                  {item.pagePath}
                                </span>
                              ) : (
                                "—"
                              )}
                            </td>
                            <td>
                              <select
                                className="sa-select"
                                aria-label={`Status for feedback from ${item.name}`}
                                value={item.status}
                                onChange={e =>
                                  updateFeedbackMutation.mutate({
                                    id: item.id,
                                    status: e.target.value as
                                      | "open"
                                      | "reviewed"
                                      | "resolved",
                                  })
                                }
                              >
                                <option value="open">Open</option>
                                <option value="reviewed">Reviewed</option>
                                <option value="resolved">Resolved</option>
                              </select>
                            </td>
                            <td style={{ whiteSpace: "nowrap" }}>
                              {formatDateTime(item.createdAt)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}
