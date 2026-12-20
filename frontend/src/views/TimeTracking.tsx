import { useEffect, useMemo, useRef, useState } from "react";
import {
  Calendar,
  Check,
  ChevronDown,
  Download,
  Edit3,
  ListFilter,
  Plus,
  Search,
  X,
} from "lucide-react";
import { Link } from "wouter";
import { AppShell } from "@/components/AppShell";
import { BackendState } from "@/components/BackendState";
import {
  DataTable,
  EmptyState,
  PageHeader,
  PanelHeader,
  StatusBadge,
} from "@/components/DashboardPrimitives";
import { CurrencyRepairPanel } from "@/components/CurrencyRepairPanel";
import { AttendanceHoursGrid } from "@/components/AttendanceHoursGrid";
import { ConsultantBillableHeatmap } from "@/components/ConsultantBillableHeatmap";
import { TimeEntryForm } from "@/components/TimeEntryForm";
import { WeeklyTimesheetGrid } from "@/components/WeeklyTimesheetGrid";
import { formatCurrency, formatNumber } from "@/lib/calculations";
import {
  periodDateRange,
  sortTimeEntries,
  type TimeEntryValidationErrors,
} from "@/lib/timeEntryService";
import type {
  BillingClassification,
  Client,
  Consultant,
  Project,
  ReportingPeriod,
  TimeEntry,
  TimeEntryDateRange,
  TimeEntryFormValues,
  TimeEntrySortKey,
  TimeEntryStatus,
} from "@/types";
import type { BackendStatus } from "@/lib/backendService";
import { useAuth } from "@/contexts/AuthContext";
import { trpc } from "@/lib/trpc";

interface TimeTrackingProps {
  view?: "timesheets" | "approvals";
  period: ReportingPeriod;
  onPeriodChange: (period: ReportingPeriod) => void;
  consultants: Consultant[];
  clients: Client[];
  projects: Project[];
  backendStatus: BackendStatus;
  onCreate: (values: TimeEntryFormValues) => Promise<TimeEntry>;
  onUpdate: (id: string, values: TimeEntryFormValues) => Promise<TimeEntry>;
  onTransition: (
    id: string,
    nextStatus: TimeEntryStatus,
    rejectionReason?: string
  ) => Promise<string | null>;
  onRetry: () => void;
}

const pageSize = 8;

export default function TimeTracking({
  view = "timesheets",
  period,
  onPeriodChange,
  consultants,
  clients,
  projects,
  backendStatus,
  onCreate,
  onUpdate,
  onTransition,
  onRetry,
}: TimeTrackingProps) {
  const { can, user } = useAuth();
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [consultantId, setConsultantId] = useState("");
  const [clientId, setClientId] = useState("");
  const [projectId, setProjectId] = useState("");
  const [classification, setClassification] = useState<
    "" | BillingClassification
  >("");
  const [status, setStatus] = useState<"" | TimeEntryStatus>(
    view === "approvals" ? "Submitted" : ""
  );
  const [dateRange, setDateRange] = useState<TimeEntryDateRange>(() =>
    view === "approvals" ? { from: "", to: "" } : periodDateRange(period)
  );
  const [sortKey, setSortKey] = useState<TimeEntrySortKey>("workDate");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const [formRecord, setFormRecord] = useState<TimeEntry | undefined>();
  const [formOpen, setFormOpen] = useState(false);
  const [rejecting, setRejecting] = useState<TimeEntry | null>(null);
  const [confirmingApproval, setConfirmingApproval] =
    useState<TimeEntry | null>(null);
  const [rejectionReason, setRejectionReason] = useState("");
  const [toast, setToast] = useState<string | null>(null);
  const [detailsEntry, setDetailsEntry] = useState<TimeEntry | null>(null);
  const [displayMode, setDisplayMode] = useState<"grid" | "list">(
    view === "timesheets" ? "grid" : "list"
  );
  const [transitionPending, setTransitionPending] = useState(false);
  const isConsultantUser = user?.role === "consultant";
  const isListView = view === "approvals" || displayMode === "list";

  const consultantAttendanceQuery = trpc.attendance.status.useQuery(undefined, {
    enabled: view === "timesheets" && isConsultantUser,
    retry: false,
    refetchInterval: 60_000,
  });
  const utils = trpc.useUtils();
  const consultantSignIn = trpc.attendance.signIn.useMutation();
  const consultantSignOut = trpc.attendance.signOut.useMutation();

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(query.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (view !== "approvals" && period !== "custom")
      setDateRange(periodDateRange(period));
    setPage(1);
  }, [period, view]);
  const effectiveStatus = view === "approvals" ? "Submitted" : status;
  const isFinanceApprovalQueue =
    view === "approvals" && user?.role === "finance";
  const effectiveClassification = isFinanceApprovalQueue
    ? "Billable"
    : classification;
  const entriesQuery = trpc.timeEntries.list.useQuery(
    {
      consultantId: consultantId || undefined,
      clientId: clientId || undefined,
      projectId: projectId || undefined,
      billingClassification: effectiveClassification || undefined,
      status: effectiveStatus || undefined,
      from: dateRange.from || undefined,
      to: dateRange.to || undefined,
      query: search || undefined,
      page,
      pageSize,
    },
    {
      enabled: isListView || (view === "timesheets" && isConsultantUser),
      retry: false,
    }
  );
  const sorted = useMemo(
    () =>
      sortTimeEntries(
        entriesQuery.data?.items ?? [],
        sortKey,
        sortDirection,
        consultants,
        clients,
        projects
      ),
    [
      entriesQuery.data?.items,
      sortKey,
      sortDirection,
      consultants,
      clients,
      projects,
    ]
  );
  const pageCount = Math.max(
    1,
    Math.ceil((entriesQuery.data?.total ?? 0) / pageSize)
  );
  const pageWindowStart = Math.max(1, Math.min(page - 2, pageCount - 4));
  const visiblePageNumbers = Array.from(
    { length: Math.min(pageCount, 5) },
    (_, index) => pageWindowStart + index
  );
  const rows = sorted;
  const totalEntries = entriesQuery.data?.total ?? 0;
  const visibleProjects = projects.filter(
    project => !clientId || project.clientId === clientId
  );

  const showToast = (message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(null), 2600);
  };
  const toggleSort = (key: TimeEntrySortKey) => {
    setPage(1);
    if (sortKey === key)
      setSortDirection(direction => (direction === "asc" ? "desc" : "asc"));
    else {
      setSortKey(key);
      setSortDirection(
        key === "workDate" || key === "consultant" ? "desc" : "asc"
      );
    }
  };
  const clearFilters = () => {
    setQuery("");
    setConsultantId("");
    setClientId("");
    setProjectId("");
    setClassification("");
    setStatus(view === "approvals" ? "Submitted" : "");
    setDateRange(
      view === "approvals" ? { from: "", to: "" } : periodDateRange(period)
    );
    setPage(1);
  };
  const updateRange = (key: keyof TimeEntryDateRange, value: string) => {
    setDateRange(current => ({ ...current, [key]: value }));
    setPage(1);
    if (period !== "custom") onPeriodChange("custom");
  };
  const canViewFinancials = can("metrics.financial");
  const exportCurrent = () => {
    const csv = toCsv(
      sorted,
      consultants,
      clients,
      projects,
      canViewFinancials
    );
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "time-entries-export.csv";
    anchor.click();
    URL.revokeObjectURL(url);
    showToast("CSV export started for this page of filtered entries.");
  };
  const openAdd = () => {
    setFormRecord(undefined);
    setFormOpen(true);
  };
  const openEdit = (entry: TimeEntry) => {
    setFormRecord(entry);
    setFormOpen(true);
  };
  const openReject = (entry: TimeEntry) => {
    setDetailsEntry(null);
    setRejectionReason("");
    setRejecting(entry);
  };
  const cancelReject = () => {
    setRejecting(null);
    setRejectionReason("");
  };
  const saveNew = async (
    values: TimeEntryFormValues,
    submitAfterSave = false
  ) => {
    try {
      const created = await onCreate(values);
      if (submitAfterSave) {
        const error = await onTransition(created.id, "Submitted");
        if (error) {
          await entriesQuery.refetch();
          setFormOpen(false);
          showToast(`Draft saved, but submission failed: ${error}`);
          return;
        }
      }
      await entriesQuery.refetch();
      setFormOpen(false);
      showToast(
        submitAfterSave
          ? "Time entry submitted for approval."
          : "Time entry saved as Draft."
      );
    } catch (error) {
      showToast(
        error instanceof Error
          ? error.message
          : "Time entry could not be saved."
      );
    }
  };
  const saveEdit = async (
    values: TimeEntryFormValues,
    submitAfterSave = false
  ) => {
    if (!formRecord) return;
    try {
      const updated = await onUpdate(formRecord.id, values);
      if (submitAfterSave) {
        const error = await onTransition(updated.id, "Submitted");
        if (error) {
          await entriesQuery.refetch();
          setFormOpen(false);
          showToast(`Draft saved, but submission failed: ${error}`);
          return;
        }
      }
      await entriesQuery.refetch();
      setFormOpen(false);
      showToast(
        submitAfterSave
          ? "Time entry submitted for approval."
          : formRecord.status === "Rejected"
            ? "Rejected entry updated. Return it to Draft before resubmitting."
            : "Draft time entry updated."
      );
    } catch (error) {
      showToast(
        error instanceof Error
          ? error.message
          : "Time entry could not be updated."
      );
    }
  };
  const transition = async (entry: TimeEntry, nextStatus: TimeEntryStatus) => {
    if (transitionPending) return;
    setTransitionPending(true);
    try {
      const error = await onTransition(entry.id, nextStatus);
      await entriesQuery.refetch();
      if (error) showToast(error);
      else showToast(`Entry moved to ${nextStatus} in persistent records.`);
    } finally {
      setTransitionPending(false);
    }
  };
  const requestApproval = (entry: TimeEntry) => {
    setDetailsEntry(null);
    setConfirmingApproval(entry);
  };
  const reject = async () => {
    if (!rejecting || transitionPending) return;
    setTransitionPending(true);
    try {
      const error = await onTransition(
        rejecting.id,
        "Rejected",
        rejectionReason
      );
      await entriesQuery.refetch();
      if (error) showToast(error);
      else {
        showToast("Entry rejected and recorded in approval history.");
        setRejecting(null);
        setRejectionReason("");
      }
    } finally {
      setTransitionPending(false);
    }
  };

  const attendanceInFlightRef = useRef(false);
  const toggleConsultantAttendance = async () => {
    if (
      attendanceInFlightRef.current ||
      consultantSignIn.isPending ||
      consultantSignOut.isPending
    )
      return;
    attendanceInFlightRef.current = true;
    const prevStatus = utils.attendance.status.getData();
    try {
      await utils.attendance.status.cancel();
      if (consultantAttendanceQuery.data?.isSignedIn) {
        await consultantSignOut.mutateAsync();
        if (prevStatus) {
          utils.attendance.status.setData(undefined, {
            ...prevStatus,
            isSignedIn: false,
            openSession: null,
            openSessionMinutes: 0,
          });
        }
        showToast("Signed out of shift attendance.");
      } else {
        await consultantSignIn.mutateAsync();
        showToast("Signed in for shift attendance.");
      }
      await utils.attendance.status.invalidate();
    } catch (err) {
      if (prevStatus !== undefined) {
        utils.attendance.status.setData(undefined, prevStatus);
      }
      showToast(
        err instanceof Error ? err.message : "Could not update attendance."
      );
    } finally {
      attendanceInFlightRef.current = false;
    }
  };

  if (backendStatus.enabled && !backendStatus.ready)
    return (
      <AppShell period={period} onPeriodChange={onPeriodChange} alertCount={0}>
        <div className="dashboard-page">
          <BackendState
            loading={backendStatus.loading}
            error={backendStatus.error}
            onRetry={onRetry}
            title="Time-entry records unavailable"
          />
        </div>
      </AppShell>
    );
  if (view === "timesheets" && user?.role === "consultant") {
    const consultant = consultants.find(
      record => record.id === user.consultantId
    );
    const isSignedIn = consultantAttendanceQuery.data?.isSignedIn ?? false;
    const togglingAttendance =
      consultantSignIn.isPending || consultantSignOut.isPending;
    return (
      <AppShell period={period} onPeriodChange={onPeriodChange}>
        <div className="dashboard-page time-tracking-page">
          <PageHeader
            eyebrow="My time & attendance"
            title="Attendance & Project Time"
            description="Track your daily shift attendance below and review your project time entries submitted for client delivery."
            actions={
              <button
                type="button"
                className={`button ${isSignedIn ? "button-quiet" : "button-primary"}`}
                disabled={
                  togglingAttendance || consultantAttendanceQuery.isLoading
                }
                onClick={() => void toggleConsultantAttendance()}
              >
                {togglingAttendance
                  ? "Updating…"
                  : isSignedIn
                    ? "Sign off shift"
                    : "Sign in to shift"}
              </button>
            }
          />
          <AttendanceHoursGrid
            weeklyCapacityHours={consultant?.weeklyCapacityHours}
          />
          <article
            className="panel directory-panel"
            style={{ marginTop: "20px" }}
          >
            <div className="directory-panel-header">
              <PanelHeader
                eyebrow="Project timesheets"
                title="My project time entries"
                detail="Approved and pending project hours logged under your consultant profile."
              />
            </div>
            {entriesQuery.isLoading ? (
              <BackendState loading />
            ) : entriesQuery.error ? (
              <BackendState
                error={entriesQuery.error}
                title="Project time entries unavailable"
                onRetry={() => void entriesQuery.refetch()}
              />
            ) : sorted.length === 0 ? (
              <EmptyState
                title="No project time entries recorded for this period"
                description="Project hours logged by your practice manager will appear here with approval status."
              />
            ) : (
              <DataTable
                className="time-entry-table"
                aria-label="My project time entries"
              >
                <thead>
                  <tr>
                    <th>Work date</th>
                    <th>Consultant</th>
                    <th>Client / project</th>
                    <th>Description</th>
                    <th>Hours</th>
                    <th>Type</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {sorted.map(entry => (
                    <TimeEntryRow
                      key={entry.id}
                      entry={entry}
                      consultants={consultants}
                      clients={clients}
                      projects={projects}
                      onEdit={() => {}}
                      onSubmit={() => {}}
                      onApprove={() => {}}
                      onReject={() => {}}
                      onDraft={() => {}}
                      onDetails={() => setDetailsEntry(entry)}
                      canWrite={false}
                      canSubmit={false}
                      canApprove={false}
                      isOwnEntry
                      canViewFinancials={false}
                    />
                  ))}
                </tbody>
              </DataTable>
            )}
          </article>
        </div>
      </AppShell>
    );
  }
  return (
    <AppShell period={period} onPeriodChange={onPeriodChange}>
      <div className="dashboard-page time-tracking-page">
        <div className="dev-banner">
          <span className="dev-banner-dot" />
          Live timesheet records
          <span className="dev-banner-separator">·</span>
          <span>Approvals are persisted with audit history</span>
        </div>
        <PageHeader
          eyebrow={
            view === "approvals" ? "Review queue" : "Delivery operations"
          }
          title={view === "approvals" ? "Approval Center" : "Timesheets"}
          description={
            view === "approvals"
              ? isFinanceApprovalQueue
                ? "Review submitted billable time and estimated billing, then record approval decisions."
                : "Review submitted consultant time, confirm delivery details, and record approval decisions."
              : "Capture work, preserve billing context, and move entries through review."
          }
          meta={
            isListView && entriesQuery.data ? (
              <span className="last-updated">
                <span className="pulse-dot" />
                {view === "approvals"
                  ? `${formatNumber(totalEntries)} awaiting review`
                  : `${formatNumber(totalEntries)} entries`}
              </span>
            ) : undefined
          }
          actions={
            view === "timesheets" ? (
              <div className="timesheet-view-actions">
                <div className="view-mode-toggle-pill">
                  <button
                    type="button"
                    className={`view-mode-btn ${displayMode === "grid" ? "is-active" : ""}`}
                    onClick={() => setDisplayMode("grid")}
                  >
                    <Calendar size={14} />
                    <span>Weekly Grid</span>
                  </button>
                  <button
                    type="button"
                    className={`view-mode-btn ${displayMode === "list" ? "is-active" : ""}`}
                    onClick={() => setDisplayMode("list")}
                  >
                    <ListFilter size={14} />
                    <span>List View</span>
                  </button>
                </div>
                {displayMode === "list" && can("time.write") && (
                  <button className="button button-primary" onClick={openAdd}>
                    <Plus size={16} />
                    Add time entry
                  </button>
                )}
              </div>
            ) : undefined
          }
        />
        {view === "timesheets" && displayMode === "grid" ? (
          <>
            {canViewFinancials && user?.organizationId && (
              <ConsultantBillableHeatmap consultants={consultants} />
            )}
            <WeeklyTimesheetGrid
              consultants={consultants}
              clients={clients}
              projects={projects}
              canViewFinancials={canViewFinancials}
              onRefreshList={() => {
                if (isListView) void entriesQuery.refetch();
              }}
            />
          </>
        ) : (
          <article className="panel directory-panel">
            <div className="directory-panel-header">
              <PanelHeader
                eyebrow={
                  view === "approvals"
                    ? "Approval queue"
                    : "Time-entry register"
                }
                title={
                  view === "approvals" ? "Submitted timesheets" : "Work entries"
                }
                detail={
                  view === "approvals"
                    ? "Submitted entries awaiting your review."
                    : "Draft and rejected entries stay out of operational metrics until resubmitted."
                }
                action={
                  <button
                    className="button button-quiet"
                    onClick={exportCurrent}
                  >
                    <Download size={14} />
                    Export CSV
                  </button>
                }
              />
            </div>
            <div className="time-toolbar">
              <label className="table-search directory-search">
                <Search size={15} />
                <span className="sr-only">Search time entries</span>
                <input
                  value={query}
                  onChange={event => {
                    setQuery(event.target.value);
                    setPage(1);
                  }}
                  placeholder="Search task description"
                  maxLength={200}
                />
              </label>
              <label className="date-range-control">
                <span>From</span>
                <input
                  type="date"
                  value={dateRange.from}
                  onChange={event => updateRange("from", event.target.value)}
                />
              </label>
              <label className="date-range-control">
                <span>To</span>
                <input
                  type="date"
                  value={dateRange.to}
                  onChange={event => updateRange("to", event.target.value)}
                />
              </label>
              <label className="select-control directory-select">
                <span className="sr-only">Filter by consultant</span>
                <select
                  value={consultantId}
                  onChange={event => {
                    setConsultantId(event.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">All consultants</option>
                  {consultants.map(consultant => (
                    <option key={consultant.id} value={consultant.id}>
                      {consultant.name}
                    </option>
                  ))}
                </select>
                <ChevronDown size={13} />
              </label>
              <label className="select-control directory-select">
                <span className="sr-only">Filter by client</span>
                <select
                  value={clientId}
                  onChange={event => {
                    setClientId(event.target.value);
                    setProjectId("");
                    setPage(1);
                  }}
                >
                  <option value="">All clients</option>
                  {clients.map(client => (
                    <option key={client.id} value={client.id}>
                      {client.name}
                    </option>
                  ))}
                </select>
                <ChevronDown size={13} />
              </label>
              <label className="select-control directory-select">
                <span className="sr-only">Filter by project</span>
                <select
                  value={projectId}
                  onChange={event => {
                    setProjectId(event.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">All projects</option>
                  {visibleProjects.map(project => (
                    <option key={project.id} value={project.id}>
                      {project.name}
                    </option>
                  ))}
                </select>
                <ChevronDown size={13} />
              </label>
              <label className="select-control directory-select">
                <span className="sr-only">Filter by classification</span>
                <select
                  value={isFinanceApprovalQueue ? "Billable" : classification}
                  disabled={isFinanceApprovalQueue}
                  onChange={event => {
                    setClassification(
                      event.target.value as "" | BillingClassification
                    );
                    setPage(1);
                  }}
                >
                  <option value="">All types</option>
                  <option>Billable</option>
                  <option>Non-billable</option>
                </select>
                <ChevronDown size={13} />
              </label>
              {isFinanceApprovalQueue && (
                <span
                  style={{
                    fontSize: "12px",
                    color: "#047857",
                    fontWeight: 600,
                  }}
                >
                  Finance reviews billable entries; managers review non-billable
                  work.
                </span>
              )}
              <label className="select-control directory-select">
                <span className="sr-only">Filter by approval status</span>
                <select
                  value={effectiveStatus}
                  disabled={view === "approvals"}
                  onChange={event => {
                    setStatus(event.target.value as "" | TimeEntryStatus);
                    setPage(1);
                  }}
                >
                  <option value="">All statuses</option>
                  <option>Draft</option>
                  <option>Submitted</option>
                  <option>Approved</option>
                  <option>Rejected</option>
                </select>
                <ChevronDown size={13} />
              </label>
              {(query ||
                consultantId ||
                clientId ||
                projectId ||
                classification ||
                (view !== "approvals" && status)) && (
                <button className="clear-filters" onClick={clearFilters}>
                  <X size={13} />
                  Clear
                </button>
              )}
            </div>
            {view === "approvals" && <CurrencyRepairPanel />}
            <DataTable
              className={`time-entry-table ${canViewFinancials ? "has-financials" : ""}`}
              aria-label={
                view === "approvals"
                  ? "Submitted timesheets awaiting approval"
                  : "Time entries"
              }
            >
              <thead>
                <tr>
                  <th>
                    <SortButton
                      label="Work date"
                      sortKey="workDate"
                      activeKey={sortKey}
                      direction={sortDirection}
                      onClick={toggleSort}
                    />
                  </th>
                  <th>
                    <SortButton
                      label="Consultant"
                      sortKey="consultant"
                      activeKey={sortKey}
                      direction={sortDirection}
                      onClick={toggleSort}
                    />
                  </th>
                  <th>Client / project</th>
                  <th>Description</th>
                  <th>
                    <SortButton
                      label="Hours"
                      sortKey="hours"
                      activeKey={sortKey}
                      direction={sortDirection}
                      onClick={toggleSort}
                    />
                  </th>
                  <th>
                    <SortButton
                      label="Type"
                      sortKey="billingClassification"
                      activeKey={sortKey}
                      direction={sortDirection}
                      onClick={toggleSort}
                    />
                  </th>
                  {canViewFinancials && <th>Rate / estimate</th>}
                  <th>
                    <SortButton
                      label="Status"
                      sortKey="status"
                      activeKey={sortKey}
                      direction={sortDirection}
                      onClick={toggleSort}
                    />
                  </th>
                  <th>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map(entry => (
                  <TimeEntryRow
                    key={entry.id}
                    entry={entry}
                    consultants={consultants}
                    clients={clients}
                    projects={projects}
                    onEdit={() => openEdit(entry)}
                    onDetails={() => setDetailsEntry(entry)}
                    onSubmit={() => transition(entry, "Submitted")}
                    onApprove={() => requestApproval(entry)}
                    onReject={() => openReject(entry)}
                    onDraft={() => transition(entry, "Draft")}
                    canWrite={can("time.write")}
                    canSubmit={can("time.submit")}
                    canApprove={
                      can("billing.approve") &&
                      (user?.role !== "finance" ||
                        entry.billingClassification === "Billable")
                    }
                    isOwnEntry={Boolean(
                      entry.createdByCurrentUser ??
                        user?.consultantId === entry.consultantId
                    )}
                    canViewFinancials={canViewFinancials}
                  />
                ))}
              </tbody>
            </DataTable>
            {entriesQuery.isLoading ? (
              <BackendState loading />
            ) : entriesQuery.error ? (
              <BackendState
                error={entriesQuery.error}
                title="Time entries unavailable"
                onRetry={() => void entriesQuery.refetch()}
              />
            ) : (
              rows.length === 0 && (
                <EmptyState
                  title={
                    view === "approvals"
                      ? "No submitted timesheets are awaiting approval"
                      : "No time entries match this view"
                  }
                  description={
                    view === "approvals"
                      ? "The approval queue is clear for the selected filters."
                      : "Try widening the date range or clearing a filter. No historical entries are fabricated when data is unavailable."
                  }
                />
              )
            )}
            <div className="table-footer">
              <span>
                Showing {rows.length} entries on this page ·{" "}
                {formatNumber(totalEntries)} matches
              </span>
              <div className="pagination-controls">
                <button
                  className="pagination-button"
                  disabled={page <= 1}
                  onClick={() => setPage(current => current - 1)}
                >
                  ‹
                </button>
                {visiblePageNumbers.map(pageNumber => (
                  <button
                    key={pageNumber}
                    className={`pagination-button ${pageNumber === page ? "is-current" : ""}`}
                    onClick={() => setPage(pageNumber)}
                  >
                    {pageNumber}
                  </button>
                ))}
              </div>
            </div>
          </article>
        )}
      </div>
      {detailsEntry && (
        <TimeEntryDetail
          entry={detailsEntry}
          consultants={consultants}
          clients={clients}
          projects={projects}
          canApprove={
            view === "approvals" &&
            can("billing.approve") &&
            (user?.role !== "finance" ||
              detailsEntry.billingClassification === "Billable")
          }
          onApprove={() => requestApproval(detailsEntry)}
          onReject={() => {
            const entry = detailsEntry;
            setDetailsEntry(null);
            openReject(entry);
          }}
          onClose={() => setDetailsEntry(null)}
        />
      )}
      {formOpen && (
        <div className="drawer-scrim" onClick={() => setFormOpen(false)}>
          <aside
            className="detail-drawer form-drawer"
            onClick={event => event.stopPropagation()}
          >
            <TimeEntryForm
              record={formRecord}
              records={entriesQuery.data?.items ?? []}
              consultants={consultants}
              clients={clients}
              projects={projects}
              referencesFromHistory={!can("clients.read")}
              canViewFinancials={canViewFinancials}
              canSubmitEntry={
                can("time.submit") &&
                (!formRecord || formRecord.status === "Draft")
              }
              onSubmit={formRecord ? saveEdit : saveNew}
              onCancel={() => setFormOpen(false)}
            />
          </aside>
        </div>
      )}
      {confirmingApproval && (
        <div
          className="drawer-scrim"
          onClick={() => setConfirmingApproval(null)}
        >
          <aside
            className="detail-drawer rejection-drawer"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="approve-confirm-title"
            onClick={event => event.stopPropagation()}
          >
            <div className="drawer-header">
              <div>
                <span className="panel-eyebrow">Approval confirmation</span>
                <h2 id="approve-confirm-title">Approve timesheet?</h2>
                <p>
                  This records the entry as approved. The existing workflow does
                  not allow an approved entry to be changed.
                </p>
              </div>
              <button
                className="icon-button"
                onClick={() => setConfirmingApproval(null)}
                aria-label="Cancel approval"
              >
                <X size={18} />
              </button>
            </div>
            <p>
              <strong>{confirmingApproval.workDate}</strong> ·{" "}
              {confirmingApproval.hours.toFixed(2)} hours ·{" "}
              {confirmingApproval.billingClassification}
            </p>
            <div className="drawer-form-actions">
              <button
                className="button button-quiet"
                onClick={() => setConfirmingApproval(null)}
              >
                Cancel
              </button>
              <button
                className="button button-primary"
                disabled={transitionPending}
                onClick={async () => {
                  const target = confirmingApproval;
                  await transition(target, "Approved");
                  setConfirmingApproval(null);
                }}
              >
                {transitionPending ? "Approving…" : "Confirm approval"}
              </button>
            </div>
          </aside>
        </div>
      )}
      {rejecting && (
        <div className="drawer-scrim" onClick={cancelReject}>
          <aside
            className="detail-drawer rejection-drawer"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="reject-entry-title"
            onClick={event => event.stopPropagation()}
          >
            <div className="drawer-header">
              <div>
                <span className="panel-eyebrow">Approval action</span>
                <h2 id="reject-entry-title">Reject time entry</h2>
                <p>
                  A reason is required so the consultant can correct and
                  resubmit this entry.
                </p>
              </div>
              <button
                className="icon-button"
                onClick={cancelReject}
                aria-label="Close rejection dialog"
              >
                <X size={18} />
              </button>
            </div>
            <label className="form-field">
              <span className="form-label">
                Rejection reason <b>*</b>
              </span>
              <textarea
                value={rejectionReason}
                onChange={event => setRejectionReason(event.target.value)}
                rows={5}
                maxLength={2000}
                placeholder="Explain what needs to be corrected."
              />
            </label>
            <div className="drawer-form-actions">
              <button className="button button-quiet" onClick={cancelReject}>
                Cancel
              </button>
              <button
                className="button button-danger"
                disabled={!rejectionReason.trim() || transitionPending}
                onClick={reject}
              >
                {transitionPending ? "Rejecting…" : "Reject entry"}
              </button>
            </div>
          </aside>
        </div>
      )}
      {toast && (
        <div className="toast">
          <Check size={15} />
          {toast}
        </div>
      )}
    </AppShell>
  );
}

function TimeEntryRow({
  entry,
  consultants,
  clients,
  projects,
  onEdit,
  onSubmit,
  onApprove,
  onReject,
  onDraft,
  onDetails,
  canWrite,
  canSubmit,
  canApprove,
  isOwnEntry,
  canViewFinancials,
}: {
  entry: TimeEntry;
  consultants: Consultant[];
  clients: Client[];
  projects: Project[];
  onEdit: () => void;
  onSubmit: () => void;
  onApprove: () => void;
  onReject: () => void;
  onDraft: () => void;
  onDetails: () => void;
  canWrite: boolean;
  canSubmit: boolean;
  canApprove: boolean;
  isOwnEntry: boolean;
  canViewFinancials: boolean;
}) {
  const consultant = consultants.find(
    record => record.id === entry.consultantId
  );
  const client = clients.find(record => record.id === entry.clientId);
  const project = projects.find(record => record.id === entry.projectId);
  const tone =
    entry.status === "Approved"
      ? "success"
      : entry.status === "Rejected"
        ? "danger"
        : entry.status === "Submitted"
          ? "warning"
          : "neutral";
  return (
    <tr>
      <td className="date-cell" data-label="Work date">
        {entry.workDate}
      </td>
      <td data-label="Consultant">
        <strong className="compact-strong">
          {consultant?.name ?? "Unknown consultant"}
        </strong>
        <span className="table-subline">
          {consultant?.employeeCode ?? entry.consultantId}
        </span>
      </td>
      <td data-label="Client / project">
        <strong className="compact-strong">
          {client?.name ?? "Unknown client"}
        </strong>
        <span className="table-subline">
          {project?.name ?? "Unknown project"}
        </span>
      </td>
      <td className="description-cell" data-label="Description">
        <span>{entry.description}</span>
        {entry.rejectionReason && (
          <small>Reason: {entry.rejectionReason}</small>
        )}
      </td>
      <td className="number-cell" data-label="Hours">
        <strong>{entry.hours.toFixed(2)}h</strong>
      </td>
      <td data-label="Type">
        <span
          className={`classification-pill ${entry.billingClassification === "Billable" ? "billable" : "non-billable"}`}
        >
          {entry.billingClassification}
        </span>
      </td>
      {canViewFinancials && (
        <td className="rate-cell" data-label="Rate / estimate">
          {entry.billingRateSnapshot == null ? (
            <span className="muted-cell">—</span>
          ) : (
            <>
              <strong>
                {formatCurrency(
                  entry.billingRateSnapshot,
                  false,
                  entry.currency ?? "USD"
                )}
              </strong>
              <span>
                {formatCurrency(
                  entry.hours * entry.billingRateSnapshot,
                  true,
                  entry.currency ?? "USD"
                )}{" "}
                est.
              </span>
            </>
          )}
        </td>
      )}
      <td data-label="Status">
        <StatusBadge tone={tone}>{entry.status}</StatusBadge>
      </td>
      <td data-label="Actions">
        <div className="entry-actions">
          <button className="row-action text-action" onClick={onDetails}>
            Details
          </button>
          {canWrite &&
            (entry.status === "Draft" || entry.status === "Rejected") && (
              <button
                className="row-action"
                onClick={onEdit}
                title="Edit entry"
              >
                <Edit3 size={14} />
              </button>
            )}
          {canSubmit && entry.status === "Draft" && (
            <button className="row-action text-action" onClick={onSubmit}>
              Submit
            </button>
          )}
          {canApprove && entry.status === "Submitted" && isOwnEntry && (
            <span className="approval-self-note">Self-approval is blocked</span>
          )}
          {canApprove && entry.status === "Submitted" && !isOwnEntry && (
            <>
              <button
                className="row-action text-action approve-action"
                onClick={onApprove}
              >
                Approve
              </button>
              <button
                className="row-action text-action reject-action"
                onClick={onReject}
              >
                Reject
              </button>
            </>
          )}
          {canApprove && entry.status === "Rejected" && (
            <button className="row-action text-action" onClick={onDraft}>
              To draft
            </button>
          )}
        </div>
      </td>
    </tr>
  );
}

function TimeEntryDetail({
  entry,
  consultants,
  clients,
  projects,
  canApprove,
  onApprove,
  onReject,
  onClose,
}: {
  entry: TimeEntry;
  consultants: Consultant[];
  clients: Client[];
  projects: Project[];
  canApprove: boolean;
  onApprove: () => void;
  onReject: () => void;
  onClose: () => void;
}) {
  const historyQuery = trpc.timeEntries.approvalHistory.useQuery(
    { id: entry.id },
    { retry: false }
  );
  const consultant = consultants.find(item => item.id === entry.consultantId);
  const client = clients.find(item => item.id === entry.clientId);
  const project = projects.find(item => item.id === entry.projectId);
  return (
    <div className="drawer-scrim" onClick={onClose}>
      <aside
        className="detail-drawer consultant-detail-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="time-entry-detail-title"
        onClick={event => event.stopPropagation()}
      >
        <div className="drawer-header">
          <div>
            <span className="panel-eyebrow">Time entry</span>
            <h2 id="time-entry-detail-title">{entry.workDate}</h2>
            <p>
              {consultant?.name ?? entry.consultantId} ·{" "}
              {entry.hours.toFixed(2)} hours · {entry.billingClassification}
            </p>
          </div>
          <button
            className="icon-button"
            onClick={onClose}
            aria-label="Close time-entry details"
          >
            <X size={18} />
          </button>
        </div>
        <div className="drawer-detail-section">
          <dl className="detail-list">
            <div>
              <dt>Status</dt>
              <dd>{entry.status}</dd>
            </div>
            <div>
              <dt>Description</dt>
              <dd>{entry.description}</dd>
            </div>
            <div>
              <dt>Client</dt>
              <dd>{client?.name ?? entry.clientId}</dd>
            </div>
            <div>
              <dt>Project</dt>
              <dd>{project?.name ?? entry.projectId}</dd>
            </div>
            {entry.rejectionReason && (
              <div>
                <dt>Rejection reason</dt>
                <dd>{entry.rejectionReason}</dd>
              </div>
            )}
          </dl>
        </div>
        <div className="drawer-detail-section">
          <span className="panel-eyebrow">Approval history</span>
          {historyQuery.isLoading ? (
            <div className="detail-empty" role="status">
              Loading approval history…
            </div>
          ) : historyQuery.error ? (
            <div className="detail-empty" role="alert">
              Approval history is unavailable.
            </div>
          ) : historyQuery.data?.length ? (
            <ul className="project-list time-entry-history">
              {historyQuery.data.map(event => (
                <li key={event.id}>
                  <span className="project-dot" />
                  <span>
                    <strong>
                      {event.previousStatus} → {event.newStatus}
                    </strong>
                    <small>
                      {new Date(event.createdAt).toLocaleString()} ·{" "}
                      {event.actedByName ?? `User ${event.actedBy.slice(0, 8)}`}
                    </small>
                    {event.rejectionReason && (
                      <small>Reason: {event.rejectionReason}</small>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <div className="detail-empty">
              <strong>No approval history yet</strong>
              <span>
                Workflow changes will appear here after submission or review.
              </span>
            </div>
          )}
        </div>
        <div className="drawer-form-actions">
          <button className="button button-quiet" onClick={onClose}>
            Close
          </button>
          {canApprove &&
            entry.status === "Submitted" &&
            entry.createdByCurrentUser && (
              <span className="approval-self-note">
                Another Finance or Admin user must review this entry.
              </span>
            )}
          {canApprove &&
            entry.status === "Submitted" &&
            !entry.createdByCurrentUser && (
              <>
                <button className="button button-danger" onClick={onReject}>
                  Reject
                </button>
                <button className="button button-primary" onClick={onApprove}>
                  Approve
                </button>
              </>
            )}
        </div>
      </aside>
    </div>
  );
}
function SortButton({
  label,
  sortKey,
  activeKey,
  direction,
  onClick,
}: {
  label: string;
  sortKey: TimeEntrySortKey;
  activeKey: TimeEntrySortKey;
  direction: "asc" | "desc";
  onClick: (key: TimeEntrySortKey) => void;
}) {
  return (
    <button onClick={() => onClick(sortKey)}>
      {label}
      <span
        className={`sort-indicator ${activeKey === sortKey ? "is-active" : ""}`}
      >
        {activeKey === sortKey ? (direction === "asc" ? "↑" : "↓") : "↕"}
      </span>
    </button>
  );
}

function toCsv(
  entries: TimeEntry[],
  consultants: Consultant[],
  clients: Client[],
  projects: Project[],
  includeFinancials: boolean
) {
  const header = [
    "Work date",
    "Consultant",
    "Client",
    "Project",
    "Description",
    "Hours",
    "Classification",
    "Status",
  ];
  if (includeFinancials)
    header.push("Billing rate", "Currency", "Estimated revenue");
  const rows = entries.map(entry => {
    const consultant = consultants.find(
      record => record.id === entry.consultantId
    );
    const client = clients.find(record => record.id === entry.clientId);
    const project = projects.find(record => record.id === entry.projectId);
    const row: (string | number)[] = [
      entry.workDate,
      consultant?.name ?? entry.consultantId,
      client?.name ?? entry.clientId,
      project?.name ?? entry.projectId,
      entry.description,
      entry.hours,
      entry.billingClassification,
      entry.status,
    ];
    if (includeFinancials)
      row.push(
        entry.billingRateSnapshot ?? "",
        entry.currency ?? "",
        entry.billingRateSnapshot == null
          ? ""
          : entry.hours * entry.billingRateSnapshot
      );
    return row;
  });
  return [header, ...rows]
    .map(row =>
      row.map(cell => `"${String(cell).replaceAll('"', '""')}"`).join(",")
    )
    .join("\n");
}
