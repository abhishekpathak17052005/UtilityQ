import { useMemo, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ExternalLink,
  Filter,
  Info,
  RefreshCw,
  Search,
  Briefcase,
  Clock,
  Users,
  ShieldAlert,
} from "lucide-react";
import { Link } from "wouter";
import { AppShell } from "@/components/AppShell";
import {
  EmptyState,
  PageHeader,
  PanelHeader,
  StatusBadge,
} from "@/components/DashboardPrimitives";
import { useAuth } from "@/contexts/AuthContext";
import type { ReportingPeriod } from "@/types";
import { backendErrorMessage } from "@/lib/backendService";
import { trpc } from "@/lib/trpc";

interface AlertsProps {
  period: ReportingPeriod;
  onPeriodChange: (period: ReportingPeriod) => void;
}

type AlertSeverity = "all" | "critical" | "warning" | "info";
type AlertCategory = "ALL" | "BUDGET" | "APPROVAL" | "RETAINER" | "CAPACITY";

export default function Alerts({ period, onPeriodChange }: AlertsProps) {
  const { can } = useAuth();
  const [query, setQuery] = useState("");
  const [severity, setSeverity] = useState<AlertSeverity>("all");
  const [category, setCategory] = useState<AlertCategory>("ALL");

  const alertsQuery = trpc.alerts.operational.useQuery(undefined, {
    enabled: can("clients.read"),
    refetchInterval: 60_000,
  });
  const alerts = alertsQuery.data ?? [];

  const filtered = useMemo(
    () =>
      alerts.filter(alert => {
        const matchesCategory =
          category === "ALL" || alert.category === category;
        const matchesSeverity =
          severity === "all" || alert.severity === severity;
        const matchesText =
          !query.trim() ||
          `${alert.title} ${alert.message} ${alert.category}`
            .toLowerCase()
            .includes(query.trim().toLowerCase());
        return matchesCategory && matchesSeverity && matchesText;
      }),
    [alerts, category, severity, query]
  );

  const criticalCount = alerts.filter(
    alert => alert.severity === "critical"
  ).length;
  const warningCount = alerts.filter(
    alert => alert.severity === "warning"
  ).length;
  const infoCount = alerts.filter(alert => alert.severity === "info").length;

  const categoryCounts = useMemo(
    () => ({
      ALL: alerts.length,
      BUDGET: alerts.filter(a => a.category === "BUDGET").length,
      APPROVAL: alerts.filter(a => a.category === "APPROVAL").length,
      RETAINER: alerts.filter(a => a.category === "RETAINER").length,
      CAPACITY: alerts.filter(a => a.category === "CAPACITY").length,
    }),
    [alerts]
  );

  const getCategoryIcon = (cat: string) => {
    switch (cat) {
      case "BUDGET":
        return <Briefcase size={16} />;
      case "APPROVAL":
        return <Clock size={16} />;
      case "CAPACITY":
        return <Users size={16} />;
      case "RETAINER":
        return <ShieldAlert size={16} />;
      default:
        return <AlertTriangle size={16} />;
    }
  };

  const getActionLabel = (cat: string) => {
    switch (cat) {
      case "BUDGET":
        return "Review Project Budget";
      case "APPROVAL":
        return "Open Approval Queue";
      case "CAPACITY":
        return "Inspect Capacity";
      case "RETAINER":
        return "Open Retainer Contract";
      default:
        return "Inspect Item";
    }
  };

  return (
    <AppShell
      period={period}
      onPeriodChange={onPeriodChange}
      alertCount={alerts.length}
    >
      <div className="dashboard-page">
        <PageHeader
          eyebrow="Operational governance"
          title="Operational Alert Center"
          description="Consolidated intelligence across project budget caps, stalled timesheet review queues, retainer utilization, and consultant capacity overruns."
          actions={
            can("clients.read") ? (
              <button
                type="button"
                className="button button-quiet"
                onClick={() => void alertsQuery.refetch()}
                disabled={alertsQuery.isFetching}
              >
                <RefreshCw size={15} /> Refresh
              </button>
            ) : undefined
          }
        />

        {!can("clients.read") ? (
          <EmptyState
            title="Operational alerts are not available"
            description="Your role does not have access to the operational alert governance center."
          />
        ) : (
          <>
            <section
              className="alert-summary-grid"
              aria-label="Operational alert counts"
            >
              <div className="panel alert-summary-card critical">
                <span>
                  <AlertCircle size={17} /> Critical
                </span>
                <strong>{alertsQuery.isLoading ? "—" : criticalCount}</strong>
                <small>Budget caps exceeded & expired retainers</small>
              </div>
              <div className="panel alert-summary-card warning">
                <span>
                  <AlertTriangle size={17} /> Warnings
                </span>
                <strong>{alertsQuery.isLoading ? "—" : warningCount}</strong>
                <small>Threshold warnings & stale approvals (&gt;48h)</small>
              </div>
              <div
                className="panel alert-summary-card"
                style={{ borderColor: "#0284C7" }}
              >
                <span style={{ color: "#0284C7" }}>
                  <Info size={17} /> Capacity & Info
                </span>
                <strong style={{ color: "#0284C7" }}>
                  {alertsQuery.isLoading ? "—" : infoCount}
                </strong>
                <small>Capacity surges & resource alerts</small>
              </div>
              <div className="panel alert-summary-card total">
                <span>Total Active Alerts</span>
                <strong>{alertsQuery.isLoading ? "—" : alerts.length}</strong>
                <small>Live organizational governance issues</small>
              </div>
            </section>

            {/* Category Filter Tabs */}
            <div
              style={{
                display: "flex",
                gap: "8px",
                flexWrap: "wrap",
                marginBottom: "16px",
              }}
            >
              {(
                [
                  "ALL",
                  "BUDGET",
                  "APPROVAL",
                  "RETAINER",
                  "CAPACITY",
                ] as AlertCategory[]
              ).map(cat => {
                const count = categoryCounts[cat];
                const active = category === cat;
                const labels: Record<AlertCategory, string> = {
                  ALL: "All Active",
                  BUDGET: "Project Budgets",
                  APPROVAL: "Timesheet Backlog",
                  RETAINER: "Retainer Thresholds",
                  CAPACITY: "Capacity Overruns",
                };
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategory(cat)}
                    style={{
                      padding: "8px 14px",
                      borderRadius: "6px",
                      border: active
                        ? "1px solid #059669"
                        : "1px solid #E2E8F0",
                      background: active ? "#ECFDF5" : "#FFFFFF",
                      color: active ? "#065F46" : "#475569",
                      fontWeight: active ? 650 : 500,
                      fontSize: "13px",
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "center",
                      gap: "6px",
                      transition: "all 0.15s ease",
                    }}
                  >
                    <span>{labels[cat]}</span>
                    <span
                      style={{
                        padding: "2px 7px",
                        borderRadius: "999px",
                        fontSize: "11px",
                        background: active ? "#059669" : "#F1F5F9",
                        color: active ? "#FFFFFF" : "#64748B",
                        fontWeight: 700,
                      }}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            <article className="panel alert-center-panel">
              <PanelHeader
                eyebrow="Live Operations Feed"
                title={`${category === "ALL" ? "All Operational Alerts" : category === "BUDGET" ? "Project Budget Cap Warnings" : category === "APPROVAL" ? "Timesheet Approvals Queue" : category === "RETAINER" ? "Retainer Contract Health" : "Consultant Capacity Workload"}`}
                detail={`Showing ${filtered.length} of ${alerts.length} total operational alerts`}
              />
              <div className="alert-center-toolbar">
                <label className="table-search">
                  <Search size={15} />
                  <span className="sr-only">Search operational alerts</span>
                  <input
                    value={query}
                    onChange={event => setQuery(event.target.value)}
                    placeholder="Search by title, project, or description"
                  />
                </label>
                <label className="select-control">
                  <Filter size={14} />
                  <span className="sr-only">Filter alerts by severity</span>
                  <select
                    value={severity}
                    onChange={event =>
                      setSeverity(event.target.value as AlertSeverity)
                    }
                  >
                    <option value="all">All Severities</option>
                    <option value="critical">Critical Only</option>
                    <option value="warning">Warnings Only</option>
                    <option value="info">Info / Capacity Only</option>
                  </select>
                </label>
              </div>

              {alertsQuery.isLoading && (
                <div
                  className="alert-center-loading"
                  role="status"
                  aria-label="Loading operational alerts"
                >
                  <div className="overview-skeleton-block" />
                  <div className="overview-skeleton-block" />
                  <span className="sr-only">Loading operational alerts…</span>
                </div>
              )}
              {alertsQuery.error && (
                <div className="error-panel alert-center-error" role="alert">
                  <p>{backendErrorMessage(alertsQuery.error)}</p>
                  <button
                    type="button"
                    className="button button-primary"
                    onClick={() => void alertsQuery.refetch()}
                  >
                    <RefreshCw size={14} /> Retry
                  </button>
                </div>
              )}
              {!alertsQuery.isLoading &&
                !alertsQuery.error &&
                filtered.length === 0 && (
                  <EmptyState
                    title={
                      alerts.length
                        ? "No alerts match these filters"
                        : "All operations running normally"
                    }
                    description={
                      alerts.length
                        ? "Try clearing search or changing the severity filter."
                        : "No project budget overages, stalled approvals, or contract warnings detected."
                    }
                  />
                )}

              {!!filtered.length && (
                <ul className="alert-center-list">
                  {filtered.map(alert => (
                    <li
                      className={`alert-center-item ${alert.severity}`}
                      key={alert.id}
                      style={{
                        display: "flex",
                        alignItems: "flex-start",
                        justifyContent: "space-between",
                        gap: "16px",
                        padding: "16px 20px",
                        borderBottom: "1px solid #F1F5F9",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          gap: "14px",
                          alignItems: "flex-start",
                          flex: 1,
                        }}
                      >
                        <div
                          className="alert-center-icon"
                          style={{
                            color:
                              alert.severity === "critical"
                                ? "#EF4444"
                                : alert.severity === "warning"
                                  ? "#F59E0B"
                                  : "#0284C7",
                            marginTop: "2px",
                          }}
                        >
                          {alert.severity === "critical" ? (
                            <AlertCircle size={20} />
                          ) : alert.severity === "warning" ? (
                            <AlertTriangle size={20} />
                          ) : (
                            <Info size={20} />
                          )}
                        </div>
                        <div className="alert-center-copy" style={{ flex: 1 }}>
                          <div
                            className="alert-center-title"
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: "10px",
                              marginBottom: "4px",
                            }}
                          >
                            <span
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: "4px",
                                padding: "2px 8px",
                                borderRadius: "4px",
                                fontSize: "11px",
                                fontWeight: 650,
                                background: "#F1F5F9",
                                color: "#334155",
                              }}
                            >
                              {getCategoryIcon(alert.category)}
                              {alert.category}
                            </span>
                            <strong
                              style={{ fontSize: "15px", color: "#0F172A" }}
                            >
                              {alert.title}
                            </strong>
                            <StatusBadge
                              tone={
                                alert.severity === "critical"
                                  ? "danger"
                                  : alert.severity === "warning"
                                    ? "warning"
                                    : "info"
                              }
                            >
                              {alert.severity}
                            </StatusBadge>
                          </div>
                          <p
                            style={{
                              margin: "4px 0 0",
                              color: "#475569",
                              fontSize: "13.5px",
                              lineHeight: "1.5",
                            }}
                          >
                            {alert.message}
                          </p>
                        </div>
                      </div>
                      {alert.targetRoute ? (
                        <Link
                          className="button button-quiet alert-center-link"
                          href={alert.targetRoute}
                          style={{ whiteSpace: "nowrap" }}
                        >
                          {getActionLabel(alert.category)}{" "}
                          <ExternalLink size={14} />
                        </Link>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </article>
          </>
        )}
      </div>
    </AppShell>
  );
}
