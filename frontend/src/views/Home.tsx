import { useMemo, useRef, useState, type CSSProperties } from "react";
import { Link } from "wouter";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlertTriangle,
  Clock3,
  RefreshCw,
  Timer,
  UserCheck,
  UsersRound,
  WalletCards,
  ArrowRight,
  CheckCircle2,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { BackendState } from "@/components/BackendState";
import {
  DataTable,
  EmptyState,
  KpiCard,
  PageHeader,
  PanelHeader,
  StatusBadge,
} from "@/components/DashboardPrimitives";
import { useAuth } from "@/contexts/AuthContext";
import {
  availableWorkingHours,
  formatCurrency,
  formatNumber,
  periodDateRange,
  periodLabel,
  previousPeriodDateRange,
  utilizationFormula,
} from "@/lib/calculations";
import { trpc } from "@/lib/trpc";
import type { Consultant, ReportingPeriod, TimeEntryDateRange } from "@/types";
import type { BackendStatus } from "@/lib/backendService";

interface HomeProps {
  period: ReportingPeriod;
  onPeriodChange: (period: ReportingPeriod) => void;
  consultants: Consultant[];
  backendStatus: BackendStatus;
  onRetry: () => void;
}

const currencyOrder = ["USD", "EUR", "GBP", "INR"] as const;

export default function Home({
  period,
  onPeriodChange,
  consultants,
  backendStatus,
  onRetry,
}: HomeProps) {
  const { can, user } = useAuth();
  const [refreshing, setRefreshing] = useState(false);
  const now = new Date();
  const firstName = user?.name?.trim().split(/\s+/)[0] || "there";
  const greeting = `Good ${now.getHours() < 12 ? "morning" : now.getHours() < 18 ? "afternoon" : "evening"}, ${firstName}`;
  const range = useMemo(() => periodDateRange(period), [period]);
  const isAttendanceWorkspace = user?.role === "consultant";
  const canViewMetrics = !isAttendanceWorkspace && can("metrics.utilization");
  const canViewFinancials = can("metrics.financial");
  const canViewRetainers = can("clients.read");
  const canReviewExpenses = can("expenses.approve");
  const isAdmin =
    can("users.manage") &&
    (user?.role === "superadmin" || Boolean(user?.organizationId));
  const activeConsultants = useMemo(
    () =>
      consultants.filter(
        consultant => consultant.employmentStatus === "Active"
      ),
    [consultants]
  );

  const metricsQuery = trpc.timeEntries.groupedMetrics.useQuery(
    { ...range, groupBy: "consultantId" },
    { enabled: canViewMetrics, retry: false }
  );
  const metrics = metricsQuery.data?.total;
  const draftEntriesQuery = trpc.timeEntries.list.useQuery(
    { status: "Draft", page: 1, pageSize: 1 },
    {
      enabled: !isAttendanceWorkspace && can("time.read"),
      retry: false,
    }
  );
  const operationalAlertsQuery = trpc.alerts.operational.useQuery(undefined, {
    enabled: canViewRetainers,
    retry: false,
  });
  const expenseMetricsQuery = trpc.expenses.metrics.useQuery(undefined, {
    enabled: canReviewExpenses,
    retry: false,
  });
  const organizationAttendanceQuery =
    trpc.attendance.organizationStatus.useQuery(undefined, {
      enabled: isAdmin,
      retry: false,
      refetchInterval: 45_000,
    });

  const metricError =
    metricsQuery.error ??
    draftEntriesQuery.error ??
    (canReviewExpenses ? expenseMetricsQuery.error : undefined);
  const availableHours = useMemo(
    () =>
      activeConsultants.reduce(
        (total, consultant) =>
          total + availableWorkingHours(consultant, period, range),
        0
      ),
    [activeConsultants, period, range]
  );
  const utilization = utilizationFormula(
    metrics?.approvedBillableHours ?? 0,
    availableHours
  );
  const consultantUtilization = useMemo(
    () =>
      activeConsultants
        .map(consultant => {
          const approvedBillableHours =
            metricsQuery.data?.byId[consultant.id]?.approvedBillableHours ?? 0;
          const consultantAvailableHours = availableWorkingHours(
            consultant,
            period,
            range
          );
          return {
            id: consultant.id,
            name: consultant.name,
            utilization:
              utilizationFormula(
                approvedBillableHours,
                consultantAvailableHours
              ) ?? 0,
            billableHours: approvedBillableHours,
            availableHours: consultantAvailableHours,
          };
        })
        .sort((a, b) => b.utilization - a.utilization),
    [activeConsultants, metricsQuery.data?.byId, period, range]
  );

  const draftCount = draftEntriesQuery.data?.total ?? 0;

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.allSettled([
        onRetry(),
        metricsQuery.refetch(),
        draftEntriesQuery.refetch(),
        ...(canViewRetainers ? [operationalAlertsQuery.refetch()] : []),
        ...(canReviewExpenses ? [expenseMetricsQuery.refetch()] : []),
        ...(isAdmin ? [organizationAttendanceQuery.refetch()] : []),
      ]);
    } finally {
      setRefreshing(false);
    }
  };

  const loading =
    backendStatus.loading ||
    metricsQuery.isLoading ||
    draftEntriesQuery.isLoading ||
    (canReviewExpenses && expenseMetricsQuery.isLoading);

  if (isAttendanceWorkspace) {
    return (
      <MyWorkspace
        period={period}
        onPeriodChange={onPeriodChange}
        userName={user.name ?? "there"}
        consultant={consultants.find(item => item.id === user.consultantId)}
        dateRange={range}
      />
    );
  }

  return (
    <AppShell
      period={period}
      onPeriodChange={onPeriodChange}
      alertCount={
        canViewRetainers ? (operationalAlertsQuery.data?.length ?? 0) : 0
      }
    >
      <div className="dashboard-page overview-dashboard">
        <PageHeader
          eyebrow="Operations overview"
          title={greeting}
          description="Billable capacity and time-entry activity for the selected reporting period."
          actions={
            <button
              className="button button-quiet overview-refresh"
              onClick={handleRefresh}
              disabled={refreshing || loading}
            >
              <RefreshCw
                size={15}
                className={refreshing ? "overview-refresh-spin" : undefined}
              />
              {refreshing ? "Refreshing" : "Refresh"}
            </button>
          }
          meta={
            <span className="last-updated">
              {range.from} – {range.to}
            </span>
          }
        />

        {loading ? (
          <DashboardSkeleton />
        ) : backendStatus.error ? (
          <BackendState
            loading={false}
            error={backendStatus.error}
            onRetry={handleRefresh}
            title="Dashboard data unavailable"
          />
        ) : metricError ? (
          <BackendState
            loading={false}
            error={metricError}
            onRetry={handleRefresh}
            title="Dashboard metrics unavailable"
          />
        ) : !canViewMetrics ? (
          <div className="panel overview-access-state">
            <EmptyState
              title="Overview metrics are unavailable for this role"
              description="Your current permissions do not include utilization metrics."
            />
          </div>
        ) : (
          <>
            <section
              className={`kpi-grid overview-kpi-grid ${canViewFinancials ? "has-revenue" : ""}`}
              aria-label="Overview metrics"
            >
              <KpiCard
                label="Billable utilization"
                value={utilization == null ? "—" : `${utilization}%`}
                detail="Approved billable hours ÷ available hours"
                icon={<UsersRound size={17} />}
                accent="teal"
              >
                <div className="kpi-footnote">
                  Available capacity estimate for this period
                </div>
              </KpiCard>
              <KpiCard
                label="Billable hours"
                value={`${formatNumber(metrics?.approvedBillableHours ?? 0)} hrs`}
                detail="Approved time entries"
                icon={<Timer size={17} />}
                accent="blue"
              >
                <div className="kpi-footnote">
                  Submitted entries are excluded
                </div>
              </KpiCard>
              <KpiCard
                label="Available hours"
                value={`${formatNumber(availableHours)} hrs`}
                detail={`${activeConsultants.length} active consultants`}
                icon={<Clock3 size={17} />}
                accent="navy"
              >
                <div className="kpi-footnote">
                  Leave and holidays are not modeled
                </div>
              </KpiCard>
              {canViewFinancials && (
                <RevenueKpi
                  amounts={metrics?.estimatedRevenueByCurrency ?? {}}
                />
              )}
              {can("billing.approve") && (
                <KpiCard
                  label="Pending timesheets"
                  value={formatNumber(metrics?.pendingApproval ?? 0)}
                  detail="Submitted entries awaiting review"
                  icon={<AlertTriangle size={17} />}
                  accent={
                    (metrics?.pendingApproval ?? 0) > 0 ? "amber" : "teal"
                  }
                >
                  <div className="kpi-footnote">
                    <Link href="/approvals" className="overview-inline-link">
                      Open approvals
                    </Link>
                  </div>
                </KpiCard>
              )}
              {!can("billing.approve") && can("time.read") && (
                <KpiCard
                  label="Submitted timesheets"
                  value={formatNumber(metrics?.pendingApproval ?? 0)}
                  detail="Awaiting Finance/Admin review"
                  icon={<AlertTriangle size={17} />}
                  accent={
                    (metrics?.pendingApproval ?? 0) > 0 ? "amber" : "teal"
                  }
                >
                  <div className="kpi-footnote">
                    <Link
                      href="/time-tracking"
                      className="overview-inline-link"
                    >
                      View timesheets
                    </Link>
                  </div>
                </KpiCard>
              )}
              {can("time.write") && (
                <KpiCard
                  label="Draft timesheets"
                  value={formatNumber(draftCount)}
                  detail="Entries not yet submitted"
                  icon={<Clock3 size={17} />}
                  accent="navy"
                >
                  <div className="kpi-footnote">
                    <Link
                      href="/time-tracking"
                      className="overview-inline-link"
                    >
                      Review drafts
                    </Link>
                  </div>
                </KpiCard>
              )}
              {canReviewExpenses && (
                <KpiCard
                  label="Expense claims to review"
                  value={formatNumber(
                    expenseMetricsQuery.data?.pendingReview ?? 0
                  )}
                  detail="Submitted claims awaiting your decision"
                  icon={<WalletCards size={17} />}
                  accent={
                    (expenseMetricsQuery.data?.pendingReview ?? 0) > 0
                      ? "amber"
                      : "teal"
                  }
                >
                  <div className="kpi-footnote">
                    <Link href="/expenses" className="overview-inline-link">
                      Review expenses
                    </Link>
                  </div>
                </KpiCard>
              )}
              <KpiCard
                label="Non-billable hours"
                value={`${formatNumber(metrics?.approvedNonBillableHours ?? 0)} hrs`}
                detail="Approved non-billable time"
                icon={<Clock3 size={17} />}
                accent="navy"
              >
                <div className="kpi-footnote">
                  Excluded from billable utilization
                </div>
              </KpiCard>
            </section>

            {isAdmin && (
              <TeamAttendancePanel
                rows={organizationAttendanceQuery.data ?? []}
                loading={organizationAttendanceQuery.isLoading}
                error={organizationAttendanceQuery.error}
              />
            )}
            <section
              className="overview-analytics-grid"
              aria-label="Dashboard analytics"
            >
              <article className="panel chart-panel overview-chart-panel">
                <PanelHeader
                  eyebrow="Approved time"
                  title="Billable vs non-billable hours"
                  detail="Hours approved in the selected period"
                />
                {(metrics?.approvedBillableHours ?? 0) +
                  (metrics?.approvedNonBillableHours ?? 0) ===
                0 ? (
                  <EmptyState
                    title="No approved time entries"
                    description="Hours will appear here after time entries are approved."
                  />
                ) : (
                  <div
                    className="overview-chart"
                    role="img"
                    aria-label={`Approved billable hours: ${metrics?.approvedBillableHours ?? 0}; approved non-billable hours: ${metrics?.approvedNonBillableHours ?? 0}`}
                  >
                    <ResponsiveContainer width="100%" height={250}>
                      <BarChart
                        data={[
                          {
                            name: "Approved hours",
                            Billable: metrics?.approvedBillableHours ?? 0,
                            "Non-billable":
                              metrics?.approvedNonBillableHours ?? 0,
                          },
                        ]}
                        margin={{ top: 12, right: 12, bottom: 4, left: 0 }}
                      >
                        <CartesianGrid vertical={false} stroke="#E6EDF2" />
                        <XAxis
                          dataKey="name"
                          tickLine={false}
                          axisLine={false}
                          tick={{ fill: "#69798B", fontSize: 12 }}
                        />
                        <YAxis
                          tickLine={false}
                          axisLine={false}
                          tick={{ fill: "#69798B", fontSize: 11 }}
                        />
                        <Tooltip formatter={value => [`${value} hrs`]} />
                        <Bar
                          dataKey="Billable"
                          fill="#147D73"
                          radius={[4, 4, 0, 0]}
                          maxBarSize={64}
                        />
                        <Bar
                          dataKey="Non-billable"
                          fill="#AEBBC8"
                          radius={[4, 4, 0, 0]}
                          maxBarSize={64}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </article>

              <article className="panel chart-panel overview-chart-panel">
                <PanelHeader
                  eyebrow="Team capacity"
                  title="Utilization distribution"
                  detail="Approved billable hours as a share of available hours by consultant"
                />
                {consultantUtilization.length === 0 ? (
                  <EmptyState
                    title="No active consultants"
                    description="Active consultant records will appear here."
                  />
                ) : (
                  <div
                    className="utilization-heatmap"
                    role="list"
                    aria-label={`Consultant utilization heatmap for ${consultantUtilization.length} active consultants`}
                  >
                    {consultantUtilization.map(consultant => {
                      const intensity =
                        Math.min(100, Math.max(0, consultant.utilization)) /
                        100;
                      return (
                        <article
                          className={`utilization-heatmap-cell ${consultant.utilization > 100 ? "is-over-capacity" : ""}`}
                          role="listitem"
                          key={consultant.id}
                          style={
                            {
                              backgroundColor: `rgba(16, 185, 129, ${0.035 + intensity * 0.12})`,
                            } as CSSProperties
                          }
                        >
                          <div className="utilization-heatmap-heading">
                            <strong>{consultant.name}</strong>
                            <b>{consultant.utilization}%</b>
                          </div>
                          <div
                            className="utilization-heatmap-track"
                            aria-hidden="true"
                          >
                            <i style={{ width: `${intensity * 100}%` }} />
                          </div>
                          <div className="utilization-heatmap-meta">
                            <span>
                              {formatNumber(consultant.billableHours)} of{" "}
                              {formatNumber(consultant.availableHours)} hrs
                            </span>
                            {consultant.utilization > 100 && (
                              <em>Over capacity</em>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </article>
            </section>

            <section
              className="overview-operations"
              aria-label="Operational follow-up"
            >
              {can("billing.approve") && (
                <article className="panel overview-operation-panel">
                  <PanelHeader
                    eyebrow="Review queue"
                    title="Pending approvals"
                    action={
                      <Link href="/approvals" className="text-link">
                        Open approvals
                      </Link>
                    }
                  />
                  <OperationSummary
                    count={metrics?.pendingApproval ?? 0}
                    unit="submitted entries"
                    empty="No submitted time entries are awaiting review."
                  />
                </article>
              )}
              <article className="panel overview-operation-panel">
                <PanelHeader
                  eyebrow="Timesheet hygiene"
                  title="Draft timesheets"
                  action={
                    <Link href="/time-tracking" className="text-link">
                      Open timesheets
                    </Link>
                  }
                />
                <OperationSummary
                  count={draftCount}
                  unit="draft entries"
                  empty="No draft time entries are waiting to be submitted."
                />
              </article>
              {canViewRetainers && (
                <article className="panel overview-operation-panel">
                  <PanelHeader
                    eyebrow="Operational watch"
                    title="Active alerts"
                    action={
                      <Link href="/alerts" className="text-link">
                        View all alerts
                      </Link>
                    }
                  />
                  {operationalAlertsQuery.isLoading ? (
                    <InlineLoading />
                  ) : operationalAlertsQuery.error ? (
                    <InlineError message="Operational alerts could not be loaded." />
                  ) : (operationalAlertsQuery.data?.length ?? 0) === 0 ? (
                    <OperationSummary
                      count={0}
                      unit="active alerts"
                      empty="No operational alerts."
                    />
                  ) : (
                    <ul className="overview-alert-list">
                      {operationalAlertsQuery.data?.slice(0, 4).map(alert => (
                        <li key={alert.id}>
                          <span
                            className={`overview-alert-mark ${alert.severity}`}
                          />
                          <span>
                            <strong>{alert.title}</strong>
                            <small>{alert.message}</small>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </article>
              )}
            </section>

            <section className="panel overview-consultant-panel">
              <PanelHeader
                eyebrow="Team capacity"
                title="Consultant utilization"
                detail="Approved billable hours and available capacity for the selected period"
                action={
                  <Link href="/utilization" className="text-link">
                    Full utilization view
                  </Link>
                }
              />
              {consultantUtilization.length === 0 ? (
                <EmptyState
                  title="No active consultants"
                  description="Consultant utilization will appear after active consultant records are available."
                />
              ) : (
                <div className="overview-consultant-list">
                  {consultantUtilization.map(consultant => (
                    <div
                      className="overview-consultant-row"
                      key={consultant.id}
                    >
                      <strong>{consultant.name}</strong>
                      <span>
                        {formatNumber(consultant.billableHours)} /{" "}
                        {formatNumber(consultant.availableHours)} hrs
                      </span>
                      <div
                        className="overview-utilization-track"
                        aria-hidden="true"
                      >
                        <i
                          style={{
                            width: `${Math.min(consultant.utilization, 100)}%`,
                          }}
                        />
                      </div>
                      <b>{consultant.utilization}%</b>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </AppShell>
  );
}

function MyWorkspace({
  period,
  onPeriodChange,
  userName,
  consultant,
  dateRange,
}: {
  period: ReportingPeriod;
  onPeriodChange: (period: ReportingPeriod) => void;
  userName: string;
  consultant?: Consultant;
  dateRange: TimeEntryDateRange;
}) {
  const today = new Date();
  const todayDate = today.toISOString().slice(0, 10);
  const weekRange = useMemo(
    () => periodDateRange("this-week", todayDate),
    [todayDate]
  );
  const previousRange = useMemo(
    () => previousPeriodDateRange(period, todayDate),
    [period, todayDate]
  );
  const attendanceQuery = trpc.attendance.status.useQuery(undefined, {
    retry: false,
    refetchInterval: 60_000,
  });
  const billableSummaryQuery = trpc.attendance.billableSummary.useQuery(
    dateRange,
    { retry: false, refetchInterval: 30000 }
  );
  const weekSummaryQuery = trpc.attendance.billableSummary.useQuery(weekRange, {
    retry: false,
    refetchInterval: 60_000,
  });
  const previousSummaryQuery = trpc.attendance.billableSummary.useQuery(
    previousRange,
    { retry: false, refetchInterval: 30000 }
  );
  const utils = trpc.useUtils();
  const signInMutation = trpc.attendance.signIn.useMutation();
  const signOutMutation = trpc.attendance.signOut.useMutation();
  const [attendanceError, setAttendanceError] = useState<string | null>(null);
  const billable =
    Math.round(
      ((billableSummaryQuery.data?.totalBillableMinutes ?? 0) / 60) * 100
    ) / 100;
  const todayHours = (attendanceQuery.data?.todayMinutes ?? 0) / 60;
  const weekMinutes = weekSummaryQuery.data?.totalBillableMinutes ?? 0;
  const trackedDays = (
    billableSummaryQuery.data?.dailyBillableMinutes ?? []
  ).filter(day => day.minutes > 0).length;
  const averageHoursPerTrackedDay =
    trackedDays > 0
      ? (billableSummaryQuery.data?.totalBillableMinutes ?? 0) /
        60 /
        trackedDays
      : 0;
  const dailyTrend = useMemo(() => {
    const minutesByDate = new Map(
      (billableSummaryQuery.data?.dailyBillableMinutes ?? []).map(day => [
        day.workDate,
        day.minutes,
      ])
    );
    const from = new Date(`${dateRange.from}T00:00:00Z`);
    const to = new Date(`${dateRange.to}T00:00:00Z`);
    const days: { date: string; day: string; hours: number }[] = [];
    for (
      const cursor = new Date(from);
      cursor <= to;
      cursor.setUTCDate(cursor.getUTCDate() + 1)
    ) {
      const date = cursor.toISOString().slice(0, 10);
      days.push({
        date,
        day: cursor.toLocaleDateString(undefined, {
          month: "short",
          day: "numeric",
          timeZone: "UTC",
        }),
        hours: (minutesByDate.get(date) ?? 0) / 60,
      });
    }
    return days;
  }, [billableSummaryQuery.data?.dailyBillableMinutes, dateRange]);
  const capacity = consultant
    ? availableWorkingHours(consultant, period, dateRange)
    : 0;
  const utilization = utilizationFormula(billable, capacity);
  const completedSessions = (billableSummaryQuery.data?.recentSessions ?? [])
    .filter(session => session.signOutAt)
    .slice(0, 5);
  const previousMinutes = previousSummaryQuery.data?.totalBillableMinutes ?? 0;
  const periodComparison = getPeriodComparisonDetail(
    billableSummaryQuery.data?.totalBillableMinutes,
    previousMinutes
  );
  const attendanceInFlightRef = useRef(false);
  const toggleAttendance = async () => {
    if (attendanceInFlightRef.current) return;
    attendanceInFlightRef.current = true;
    setAttendanceError(null);
    const prevStatus = utils.attendance.status.getData();
    try {
      await utils.attendance.status.cancel();
      if (attendanceQuery.data?.isSignedIn) {
        await signOutMutation.mutateAsync();
        if (prevStatus) {
          utils.attendance.status.setData(undefined, {
            ...prevStatus,
            isSignedIn: false,
            openSession: null,
            openSessionMinutes: 0,
          });
        }
      } else {
        await signInMutation.mutateAsync();
      }
      await Promise.all([
        utils.attendance.status.invalidate(),
        billableSummaryQuery.refetch(),
        weekSummaryQuery.refetch(),
      ]);
    } catch (mutationError) {
      if (prevStatus !== undefined) {
        utils.attendance.status.setData(undefined, prevStatus);
      }
      setAttendanceError(
        mutationError instanceof Error
          ? mutationError.message
          : "Could not update attendance status."
      );
    } finally {
      attendanceInFlightRef.current = false;
    }
  };

  const isSignedIn = attendanceQuery.data?.isSignedIn ?? false;
  const dashboardError =
    billableSummaryQuery.error ??
    weekSummaryQuery.error ??
    previousSummaryQuery.error;
  const retryDashboard = () => {
    void Promise.all([
      billableSummaryQuery.refetch(),
      weekSummaryQuery.refetch(),
      previousSummaryQuery.refetch(),
    ]);
  };
  const dashboardLoading =
    billableSummaryQuery.isLoading ||
    weekSummaryQuery.isLoading ||
    previousSummaryQuery.isLoading ||
    attendanceQuery.isLoading;
  return (
    <AppShell period={period} onPeriodChange={onPeriodChange}>
      <section className="dashboard-page my-workspace">
        <PageHeader
          eyebrow="My workspace"
          title={`Good ${today.getHours() < 12 ? "morning" : today.getHours() < 18 ? "afternoon" : "evening"}, ${userName.split(" ")[0]}`}
          description={`Your attendance sessions and shift hours for ${periodLabel(period).toLowerCase()}.`}
          actions={
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                flexWrap: "wrap",
              }}
            >
              {attendanceError && (
                <span style={{ color: "#B42318", fontSize: "12px" }}>
                  {attendanceError}
                </span>
              )}
              <button
                className={`button ${isSignedIn ? "button-quiet" : "button-primary"}`}
                onClick={() => void toggleAttendance()}
                disabled={signInMutation.isPending || signOutMutation.isPending}
              >
                {signInMutation.isPending || signOutMutation.isPending
                  ? "Updating…"
                  : isSignedIn
                    ? "Sign off"
                    : "Sign in"}
              </button>
              <Link href="/time-tracking" className="button button-primary">
                <Timer size={15} /> View tracked hours
              </Link>
            </div>
          }
          meta={
            <span className="last-updated">
              {isSignedIn
                ? `Signed in since ${formatSessionTime(attendanceQuery.data?.openSession?.signInAt ?? null)}`
                : "Not signed in"}
            </span>
          }
        />
        {dashboardLoading ? (
          <DashboardSkeleton />
        ) : dashboardError ? (
          <BackendState
            error={dashboardError}
            onRetry={retryDashboard}
            title="Your tracked hours are unavailable"
          />
        ) : (
          <>
            <section
              className="kpi-grid workspace-kpis"
              aria-label={`${periodLabel(period)} summary`}
            >
              <KpiCard
                label="Attendance hours"
                value={`${formatNumber(billable)} hrs`}
                detail={periodComparison}
                icon={<Timer size={17} />}
                accent="blue"
              />
              <KpiCard
                label="Today"
                value={`${formatNumber(Math.round(todayHours * 100) / 100)} hrs`}
                detail={
                  isSignedIn
                    ? "Session currently running"
                    : "Today's attendance total"
                }
                icon={<Clock3 size={17} />}
                accent="teal"
              />
              <KpiCard
                label="This week"
                value={`${formatNumber(Math.round((weekMinutes / 60) * 100) / 100)} hrs`}
                detail="Monday through Sunday"
                icon={<RefreshCw size={17} />}
                accent="navy"
              />
              <KpiCard
                label="Tracked days"
                value={formatNumber(trackedDays)}
                detail={
                  trackedDays
                    ? `${formatNumber(Math.round(averageHoursPerTrackedDay * 100) / 100)} hrs average per tracked day`
                    : "No tracked days yet"
                }
                icon={<UserCheck size={17} />}
                accent="teal"
              />
              <KpiCard
                label="My utilization"
                value={utilization == null ? "—" : `${utilization}%`}
                detail={
                  capacity > 0
                    ? `${formatNumber(capacity)} hours available in selected period`
                    : "Capacity not available"
                }
                icon={<CheckCircle2 size={17} />}
                accent={
                  utilization != null && utilization >= 100 ? "amber" : "teal"
                }
              />
            </section>
            <section
              className="overview-analytics-grid workspace-analytics"
              aria-label="Consultant attendance analytics"
            >
              <article className="panel chart-panel overview-chart-panel">
                <PanelHeader
                  eyebrow="Daily hours"
                  title="Billable hours trend"
                  detail={`Attendance tracked during ${periodLabel(period).toLowerCase()}`}
                />
                {trackedDays === 0 ? (
                  <EmptyState
                    title="No tracked hours in this period"
                    description="Sign in to start automatically tracking billable hours."
                  />
                ) : (
                  <div
                    className="overview-chart workspace-trend-chart"
                    role="img"
                    aria-label="Daily billable hours trend for the selected period"
                  >
                    <ResponsiveContainer width="100%" height={230}>
                      <BarChart
                        data={dailyTrend}
                        margin={{ top: 12, right: 12, bottom: 4, left: 0 }}
                      >
                        <CartesianGrid vertical={false} stroke="#E6EDF2" />
                        <XAxis
                          dataKey="day"
                          interval="preserveStartEnd"
                          tickLine={false}
                          axisLine={false}
                          tick={{ fill: "#69798B", fontSize: 11 }}
                        />
                        <YAxis
                          tickLine={false}
                          axisLine={false}
                          tick={{ fill: "#69798B", fontSize: 11 }}
                          tickFormatter={value => `${value}h`}
                        />
                        <Tooltip
                          formatter={value => [
                            `${formatNumber(Number(value))} hrs`,
                            "Billable",
                          ]}
                        />
                        <Bar
                          dataKey="hours"
                          name="Billable"
                          fill="#147D73"
                          radius={[4, 4, 0, 0]}
                          maxBarSize={28}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </article>
              <article className="panel overview-operation-panel workspace-session-panel">
                <PanelHeader
                  eyebrow="Attendance"
                  title="Recent sessions"
                  detail="Sign-in and sign-out activity in this period"
                />
                {attendanceQuery.error ? (
                  <BackendState
                    error={attendanceQuery.error}
                    onRetry={() => {
                      void attendanceQuery.refetch();
                    }}
                    title="Session details unavailable"
                  />
                ) : (
                  <>
                    <div className="workspace-current-session">
                      <StatusBadge tone={isSignedIn ? "success" : "neutral"}>
                        {isSignedIn ? "Timer running" : "Not signed in"}
                      </StatusBadge>
                      {isSignedIn && (
                        <span>
                          Since{" "}
                          {formatSessionTime(
                            attendanceQuery.data?.openSession?.signInAt ?? null
                          )}{" "}
                          ·{" "}
                          {formatDurationMinutes(
                            attendanceQuery.data?.openSessionMinutes ?? 0
                          )}{" "}
                          elapsed
                        </span>
                      )}
                      {!isSignedIn && (
                        <span>Sign in to start tracking attendance hours.</span>
                      )}
                    </div>
                    {completedSessions.length ? (
                      <div className="workspace-session-list">
                        {completedSessions.map(session => (
                          <div
                            className="workspace-session-row"
                            key={session.id}
                          >
                            <span>
                              <strong>
                                {formatSessionDate(session.workDate)}
                              </strong>
                              <small>
                                {formatSessionTime(session.signInAt)} –{" "}
                                {formatSessionTime(session.signOutAt)}
                              </small>
                            </span>
                            <b>
                              {formatDurationMinutes(session.durationMinutes)}
                            </b>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <EmptyState
                        title="No completed sessions yet"
                        description="Completed attendance sessions for this period will appear here."
                      />
                    )}
                    <Link
                      href="/time-tracking"
                      className="button button-quiet workspace-secondary-action"
                    >
                      <Timer size={14} />
                      Open tracked hours
                    </Link>
                  </>
                )}
              </article>
            </section>
            <p className="workspace-tracking-note">
              Attendance hours track your sign-in and sign-out sessions. Project
              billable hours are recorded separately in Timesheets.
            </p>
          </>
        )}
      </section>
    </AppShell>
  );
}

function getPeriodComparisonDetail(
  currentMinutes: number | undefined,
  previousMinutes: number
) {
  if (currentMinutes == null) return "Comparing with the previous period…";
  if (previousMinutes === 0)
    return currentMinutes > 0
      ? "No tracked hours in the previous period"
      : "No hours in either period";
  const differenceHours =
    Math.round(((currentMinutes - previousMinutes) / 60) * 100) / 100;
  const percentage = Math.round(
    ((currentMinutes - previousMinutes) / previousMinutes) * 100
  );
  const signedDifference =
    differenceHours > 0
      ? `+${formatNumber(differenceHours)}`
      : `${formatNumber(differenceHours)}`;
  const signedPercentage = percentage > 0 ? `+${percentage}` : `${percentage}`;
  return `${signedDifference} hrs (${signedPercentage}%) vs previous period`;
}

function formatSessionDate(workDate: string) {
  const date = new Date(`${workDate}T00:00:00Z`);
  return Number.isNaN(date.getTime())
    ? workDate
    : date.toLocaleDateString([], {
        month: "short",
        day: "numeric",
        timeZone: "UTC",
      });
}

function formatSessionTime(iso: string | null) {
  if (!iso) return "—";
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function RevenueKpi({ amounts }: { amounts: Partial<Record<string, number>> }) {
  const nonZeroCurrencies = currencyOrder.filter(
    currency => amounts[currency] != null
  );
  return (
    <KpiCard
      label="Billable revenue"
      value={
        nonZeroCurrencies.length === 1
          ? formatCurrency(
              amounts[nonZeroCurrencies[0]!]!,
              true,
              nonZeroCurrencies[0]!
            )
          : nonZeroCurrencies.length
            ? `${nonZeroCurrencies.length} currencies`
            : "—"
      }
      detail="Estimated from approved and submitted entries"
      icon={<WalletCards size={17} />}
      accent="teal"
    >
      <div className="kpi-footnote overview-currency-list">
        {nonZeroCurrencies.length
          ? nonZeroCurrencies.map(currency => (
              <span key={currency}>
                {formatCurrency(amounts[currency]!, true, currency)}
              </span>
            ))
          : "No revenue entries for this period"}
        <small>
          Estimated from billable time; see Invoices for billed revenue
        </small>
      </div>
    </KpiCard>
  );
}
function OperationSummary({
  count,
  unit,
  empty,
}: {
  count: number;
  unit: string;
  empty: string;
}) {
  return (
    <div className="overview-operation-summary">
      <strong>{formatNumber(count)}</strong>
      <span>{unit}</span>
      {count === 0 && <small>{empty}</small>}
    </div>
  );
}

function InlineLoading({ message = "Loading alerts…" }: { message?: string }) {
  return (
    <div className="overview-inline-state" role="status">
      {message}
    </div>
  );
}

function InlineError({ message }: { message: string }) {
  return (
    <div className="overview-inline-error" role="alert">
      {message}
    </div>
  );
}

interface OrganizationAttendanceRow {
  userId: string;
  name: string | null;
  email: string | null;
  role: "superadmin" | "admin" | "manager" | "finance" | "consultant" | "user";
  status: "active" | "disabled";
  consultantId: string | null;
  isSignedIn: boolean;
  isOnline: boolean;
  lastSeenAt: string | null;
  signInAt: string | null;
  todayMinutes: number;
  billableHours: number;
}

function formatDurationMinutes(minutes: number) {
  if (minutes <= 0) return "0m";
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return hours > 0 ? `${hours}h ${mins}m` : `${mins}m`;
}

function formatClockIn(iso: string | null) {
  if (!iso) return "—";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "—";
  return parsed.toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function TeamAttendancePanel({
  rows,
  loading,
  error,
}: {
  rows: OrganizationAttendanceRow[];
  loading: boolean;
  error: unknown;
}) {
  const signedInCount = rows.filter(row => row.isSignedIn).length;
  const onlineOnlyCount = rows.filter(
    row => !row.isSignedIn && row.isOnline
  ).length;
  const memberCount = `${rows.length} team member${rows.length === 1 ? "" : "s"}`;
  const summary =
    onlineOnlyCount > 0
      ? `${memberCount} · ${onlineOnlyCount} online without an active timer`
      : memberCount;

  return (
    <section
      className="panel team-attendance-panel"
      aria-label="Live team attendance"
    >
      <PanelHeader
        eyebrow="Live attendance"
        title="Team working status"
        detail={loading ? "Checking active sessions…" : summary}
        action={
          <span className="status-badge tone-success">
            <UserCheck size={12} /> {signedInCount} working now
          </span>
        }
      />
      {loading ? (
        <InlineLoading message="Loading team attendance…" />
      ) : error ? (
        <InlineError message="Team attendance status could not be loaded." />
      ) : rows.length === 0 ? (
        <EmptyState
          title="No active team accounts"
          description="Team attendance appears here once organization users are active."
        />
      ) : (
        <DataTable className="data-table team-attendance-table">
          <thead>
            <tr>
              <th className="team-attendance-member">Team member</th>
              <th className="team-attendance-role">Role</th>
              <th className="team-attendance-status">Status</th>
              <th className="team-attendance-number">Today</th>
              <th className="team-attendance-clock">Signed in at</th>
              <th className="team-attendance-number">Month billable</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(member => (
              <tr key={member.userId}>
                <td className="team-attendance-member">
                  <strong>{member.name ?? "Team member"}</strong>
                  {member.email && (
                    <small className="team-attendance-email">
                      {member.email}
                    </small>
                  )}
                </td>
                <td className="team-attendance-role">{member.role}</td>
                <td className="team-attendance-status">
                  {member.isSignedIn ? (
                    <StatusBadge tone="success">
                      {member.isOnline ? "Working · Online" : "Working"}
                    </StatusBadge>
                  ) : member.isOnline ? (
                    <StatusBadge tone="info">Online</StatusBadge>
                  ) : (
                    <StatusBadge tone="neutral">Offline</StatusBadge>
                  )}
                </td>
                <td className="team-attendance-number">
                  {member.isSignedIn || member.todayMinutes > 0
                    ? formatDurationMinutes(member.todayMinutes)
                    : "—"}
                </td>
                <td className="team-attendance-clock">
                  {formatClockIn(member.signInAt)}
                </td>
                <td className="team-attendance-number">
                  {member.consultantId
                    ? `${formatNumber(member.billableHours)} hrs`
                    : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      )}
    </section>
  );
}

function DashboardSkeleton() {
  return (
    <div
      className="overview-skeleton"
      role="status"
      aria-label="Loading dashboard"
    >
      <div className="overview-skeleton-kpis">
        {Array.from({ length: 5 }, (_, index) => (
          <div className="overview-skeleton-block" key={index} />
        ))}
      </div>
      <div className="overview-skeleton-charts">
        <div className="overview-skeleton-block" />
        <div className="overview-skeleton-block" />
      </div>
      <span className="sr-only">Loading dashboard metrics…</span>
    </div>
  );
}
