import { useEffect, useMemo, useState } from "react";
import {
  DollarSign,
  IndianRupee,
  ShieldAlert,
  AlertCircle,
  Filter,
  Search,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { BackendState } from "@/components/BackendState";
import { trpc } from "@/lib/trpc";
import type { BackendStatus } from "@/lib/backendService";
import {
  EmptyState,
  KpiCard,
  PanelHeader,
} from "@/components/DashboardPrimitives";
import { useAuth } from "@/contexts/AuthContext";
import type {
  Client,
  Consultant,
  CurrencyCode,
  Project,
  ReportingPeriod,
} from "@/types";
import { formatCurrency, formatNumber } from "@/lib/calculations";
import { periodDateRange } from "@/lib/timeEntryService";

interface RevenueAnalyticsProps {
  period: ReportingPeriod;
  onPeriodChange: (period: ReportingPeriod) => void;
  consultants: Consultant[];
  clients: Client[];
  projects: Project[];
  backendStatus: BackendStatus;
  onRetry: () => void;
}

export default function RevenueAnalytics({
  period,
  onPeriodChange,
  consultants,
  clients,
  projects,
  backendStatus,
  onRetry,
}: RevenueAnalyticsProps) {
  const { user, can } = useAuth();
  const [selectedCurrency, setSelectedCurrency] = useState<
    CurrencyCode | "All"
  >("All");
  const [query, setQuery] = useState("");

  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const hasFinancialPermission = can("metrics.financial");
  const dateRange = periodDateRange(period);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setPage(1);
      setSearch(query.trim());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  const summary = trpc.revenue.summary.useQuery(dateRange, {
    enabled: hasFinancialPermission,
    retry: false,
    staleTime: 30_000,
  });
  const entries = trpc.revenue.entries.useQuery(
    {
      ...dateRange,
      page,
      currency: selectedCurrency === "All" ? undefined : selectedCurrency,
      search: search || undefined,
    },
    { enabled: hasFinancialPermission, retry: false }
  );

  const consultantById = useMemo(
    () => new Map(consultants.map(row => [row.id, row])),
    [consultants]
  );
  const clientById = useMemo(
    () => new Map(clients.map(row => [row.id, row])),
    [clients]
  );
  const projectById = useMemo(
    () => new Map(projects.map(row => [row.id, row])),
    [projects]
  );
  const empty = { billableHours: 0, estimatedRevenue: 0, count: 0 };
  const revenueByCurrency = {
    USD: empty,
    EUR: empty,
    GBP: empty,
    INR: empty,
    ...Object.fromEntries(
      (summary.data?.currencies ?? []).map(row => [row.currency, row])
    ),
  };
  const revenueByClient = (summary.data?.clients ?? [])
    .flatMap(row => {
      const client = row.id && clientById.get(row.id);
      return client ? [{ ...client, ...row, id: client.id }] : [];
    })
    .sort(
      (a, b) =>
        a.name.localeCompare(b.name) || a.currency.localeCompare(b.currency)
    );
  const revenueByConsultant = (summary.data?.consultants ?? [])
    .flatMap(row => {
      const consultant = row.id && consultantById.get(row.id);
      return consultant ? [{ ...consultant, ...row, id: consultant.id }] : [];
    })
    .sort(
      (a, b) =>
        a.name.localeCompare(b.name) || a.currency.localeCompare(b.currency)
    );
  const availableCurrencies = (summary.data?.currencies ?? [])
    .map(row => row.currency)
    .sort();
  const filteredRecords = entries.data?.items ?? [];
  const lastPage = Math.max(
    1,
    Math.ceil((entries.data?.total ?? 0) / (entries.data?.pageSize ?? 25))
  );

  useEffect(() => {
    if (entries.data && page > lastPage) setPage(lastPage);
  }, [entries.data, page, lastPage]);

  if (!hasFinancialPermission) {
    return (
      <AppShell period={period} onPeriodChange={onPeriodChange}>
        <div className="dashboard-page">
          <div
            className="panel error-panel"
            style={{
              padding: "40px",
              textAlign: "center",
              margin: "40px auto",
              maxWidth: "600px",
            }}
          >
            <ShieldAlert
              size={48}
              style={{ color: "#E53E3E", margin: "0 auto 16px auto" }}
            />
            <h2
              style={{ fontSize: "20px", fontWeight: 700, marginBottom: "8px" }}
            >
              Financial Access Restricted
            </h2>
            <p style={{ color: "#4A5568", lineHeight: 1.6 }}>
              Revenue Analytics is reserved for <strong>Administrator</strong>{" "}
              and <strong>Finance</strong> roles. Your current role (
              <strong>{user?.role ?? "unassigned"}</strong>) does not have the{" "}
              <code>metrics.financial</code> permission.
            </p>
          </div>
        </div>
      </AppShell>
    );
  }

  if (!backendStatus.ready || !summary.data) {
    return (
      <AppShell period={period} onPeriodChange={onPeriodChange}>
        <div className="dashboard-page">
          <h1>Revenue Analytics</h1>
          <BackendState
            loading={backendStatus.loading || summary.isLoading}
            error={backendStatus.error ?? summary.error}
            onRetry={() => {
              onRetry();
              void summary.refetch();
            }}
            title="Revenue data unavailable"
          />
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell period={period} onPeriodChange={onPeriodChange}>
      <div className="dashboard-page revenue-analytics-page">
        <div className="page-heading-row revenue-heading">
          <div>
            <p className="eyebrow">
              Financial intelligence <span className="eyebrow-dot" />
            </p>
            <h1>Revenue Analytics</h1>
            <p className="page-subtitle">
              Estimated billable revenue calculated from frozen rate snapshots
              on eligible time entries.
            </p>
          </div>
        </div>

        {/* Currency Distinct KPI Cards */}
        <section
          className="kpi-grid revenue-kpi-grid"
          aria-label="Estimated revenue by currency"
        >
          <KpiCard
            label="USD Estimated Revenue"
            value={formatCurrency(
              revenueByCurrency.USD.estimatedRevenue,
              true,
              "USD"
            )}
            detail={`${revenueByCurrency.USD.billableHours} billable hours in period`}
            icon={<DollarSign size={17} />}
            accent="teal"
          >
            <div className="kpi-footnote">
              {revenueByCurrency.USD.count} billable time entries
            </div>
          </KpiCard>

          <KpiCard
            label="EUR Estimated Revenue"
            value={formatCurrency(
              revenueByCurrency.EUR.estimatedRevenue,
              true,
              "EUR"
            )}
            detail={`${revenueByCurrency.EUR.billableHours} billable hours in period`}
            icon={<DollarSign size={17} />}
            accent="blue"
          >
            <div className="kpi-footnote">
              {revenueByCurrency.EUR.count} billable time entries
            </div>
          </KpiCard>

          <KpiCard
            label="GBP Estimated Revenue"
            value={formatCurrency(
              revenueByCurrency.GBP.estimatedRevenue,
              true,
              "GBP"
            )}
            detail={`${revenueByCurrency.GBP.billableHours} billable hours in period`}
            icon={<DollarSign size={17} />}
            accent="navy"
          >
            <div className="kpi-footnote">
              {revenueByCurrency.GBP.count} billable time entries
            </div>
          </KpiCard>

          <KpiCard
            label="INR Estimated Revenue"
            value={formatCurrency(
              revenueByCurrency.INR.estimatedRevenue,
              true,
              "INR"
            )}
            detail={`${revenueByCurrency.INR.billableHours} billable hours in period`}
            icon={<IndianRupee size={17} />}
            accent="teal"
          >
            <div className="kpi-footnote">
              {revenueByCurrency.INR.count} billable time entries
            </div>
          </KpiCard>
        </section>

        {/* Financial Accounting Integrity Notice */}
        <div className="panel revenue-disclosure-panel">
          <div className="revenue-disclosure-content">
            <AlertCircle size={19} className="revenue-disclosure-icon" />
            <div className="revenue-disclosure-copy">
              <strong>Revenue note:</strong> Estimates use billable hours and
              saved rates. Manage issued invoices and payments in Invoices.
            </div>
          </div>
        </div>

        {/* Breakdown Panels */}
        <div className="revenue-breakdown-grid">
          {/* Revenue by Client */}
          <article className="panel revenue-breakdown-panel">
            <PanelHeader
              eyebrow="Account Distribution"
              title="Revenue by Client"
              detail="Total estimated earnings grouped by client"
            />
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Client</th>
                    <th>Currency</th>
                    <th>Hours</th>
                    <th>Estimated Revenue</th>
                  </tr>
                </thead>
                <tbody>
                  {revenueByClient.map(cl => (
                    <tr key={`${cl.id}-${cl.currency}`}>
                      <td>
                        <strong>{cl.name}</strong>
                        <div style={{ fontSize: "11px", color: "#718096" }}>
                          {cl.clientCode}
                        </div>
                      </td>
                      <td>
                        <span className="badge badge-currency">
                          {cl.currency}
                        </span>
                      </td>
                      <td className="number-cell">{cl.billableHours}h</td>
                      <td className="revenue-cell">
                        {formatCurrency(
                          cl.estimatedRevenue,
                          false,
                          cl.currency
                        )}
                      </td>
                    </tr>
                  ))}
                  {revenueByClient.length === 0 && (
                    <tr>
                      <td
                        colSpan={4}
                        style={{
                          textAlign: "center",
                          color: "#A0AEC0",
                          padding: "20px",
                        }}
                      >
                        No billable client activity in this period.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </article>

          {/* Revenue by Consultant */}
          <article className="panel revenue-breakdown-panel">
            <PanelHeader
              eyebrow="Delivery Generation"
              title="Revenue by Consultant"
              detail="Estimated revenue contribution per consultant"
            />
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Consultant</th>
                    <th>Department</th>
                    <th>Hours</th>
                    <th>Estimated Revenue</th>
                  </tr>
                </thead>
                <tbody>
                  {revenueByConsultant.map(c => (
                    <tr key={`${c.id}-${c.currency}`}>
                      <td>
                        <strong>{c.name}</strong>
                        <div style={{ fontSize: "11px", color: "#718096" }}>
                          {c.employeeCode}
                        </div>
                      </td>
                      <td>{c.department}</td>
                      <td className="number-cell">{c.billableHours}h</td>
                      <td className="revenue-cell">
                        {formatCurrency(c.estimatedRevenue, false, c.currency)}
                      </td>
                    </tr>
                  ))}
                  {revenueByConsultant.length === 0 && (
                    <tr>
                      <td
                        colSpan={4}
                        style={{
                          textAlign: "center",
                          color: "#A0AEC0",
                          padding: "20px",
                        }}
                      >
                        No billable consultant time logged in this period.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </article>
        </div>

        {/* Transaction Level Audit Records */}
        <article className="panel revenue-audit-panel">
          <div className="revenue-audit-header">
            <div>
              <p className="eyebrow" style={{ margin: 0 }}>
                Transaction-Level Audit
              </p>
              <h2
                style={{
                  fontSize: "18px",
                  fontWeight: 700,
                  margin: "4px 0 0 0",
                }}
              >
                Supporting Time Entries
              </h2>
            </div>
            <div className="table-filters revenue-audit-filters">
              <label className="table-search">
                <Search size={14} />
                <input
                  value={query}
                  onChange={e => setQuery(e.target.value)}
                  placeholder="Filter entries by description, consultant..."
                />
              </label>
              <label className="select-control">
                <Filter size={14} />
                <select
                  value={selectedCurrency}
                  onChange={e => {
                    setSelectedCurrency(e.target.value as CurrencyCode | "All");
                    setPage(1);
                  }}
                >
                  <option value="All">All currencies</option>
                  {availableCurrencies.map(cur => (
                    <option key={cur} value={cur}>
                      {cur}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Work Date</th>
                  <th>Consultant</th>
                  <th>Client / Project</th>
                  <th>Hours</th>
                  <th>Rate Snapshot</th>
                  <th>Estimated Revenue</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {filteredRecords.map(entry => {
                  const consultant = consultantById.get(entry.consultantId);
                  const client = clientById.get(entry.clientId);
                  const project = projectById.get(entry.projectId);
                  const entryRev =
                    (entry.billingRateSnapshot ?? 0) * entry.hours;

                  return (
                    <tr key={entry.id}>
                      <td style={{ fontSize: "13px" }}>{entry.workDate}</td>
                      <td>
                        <strong>{consultant?.name ?? "Unknown"}</strong>
                      </td>
                      <td>
                        <div>
                          <strong>{client?.name ?? "Unknown"}</strong>
                        </div>
                        <div style={{ fontSize: "12px", color: "#718096" }}>
                          {project?.name ?? "Unknown"}
                        </div>
                      </td>
                      <td className="number-cell">{entry.hours}h</td>
                      <td className="number-cell" style={{ color: "#4A5568" }}>
                        {formatCurrency(
                          entry.billingRateSnapshot ?? 0,
                          false,
                          entry.currency ?? "USD"
                        )}
                        /h
                      </td>
                      <td className="revenue-cell" style={{ fontWeight: 600 }}>
                        {formatCurrency(
                          entryRev,
                          false,
                          entry.currency ?? "USD"
                        )}
                      </td>
                      <td>
                        <span
                          className="badge"
                          style={{
                            background:
                              entry.status === "Approved"
                                ? "#C6F6D5"
                                : "#FEFCBF",
                            color:
                              entry.status === "Approved"
                                ? "#22543D"
                                : "#744210",
                          }}
                        >
                          {entry.status}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {entries.isLoading ? (
            <BackendState loading />
          ) : entries.error ? (
            <BackendState
              error={entries.error}
              title="Supporting entries unavailable"
              onRetry={() => void entries.refetch()}
            />
          ) : (
            filteredRecords.length === 0 && (
              <EmptyState
                title="No supporting records found"
                description="No billable time entries match the selected filters."
              />
            )
          )}
          {lastPage > 1 && (
            <div className="table-footer">
              <span>
                Page {page} of {lastPage}
              </span>
              <div className="pagination-controls">
                <button
                  type="button"
                  className="button button-quiet"
                  onClick={() => setPage(current => current - 1)}
                  disabled={page <= 1}
                >
                  Previous
                </button>
                <button
                  type="button"
                  className="button button-quiet"
                  onClick={() => setPage(current => current + 1)}
                  disabled={page >= lastPage}
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </article>
      </div>
    </AppShell>
  );
}
