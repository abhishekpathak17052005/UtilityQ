import { useState, useMemo, useEffect } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Calendar,
  Plus,
  Trash2,
  Save,
  Send,
  CheckCircle2,
  Clock,
  AlertCircle,
  Info,
  Check,
  ChevronDown,
} from "lucide-react";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/contexts/AuthContext";
import { formatCurrency, formatNumber } from "@/lib/calculations";
import type {
  Client,
  Consultant,
  Project,
  TimeEntryStatus,
  BillingClassification,
} from "@/types";

interface WeeklyTimesheetGridProps {
  consultants: Consultant[];
  clients: Client[];
  projects: Project[];
  canViewFinancials: boolean;
  onRefreshList?: () => void;
}

interface GridDayCell {
  id?: string;
  hours: number | "";
  description: string;
  status?: TimeEntryStatus;
}

interface GridRow {
  rowId: string;
  clientId: string;
  projectId: string;
  billingClassification: BillingClassification;
  description: string;
  days: Record<string, GridDayCell>; // keyed by ISO date YYYY-MM-DD
}

function getMonday(d: Date): Date {
  const date = new Date(d);
  const day = date.getDay();
  const diff = date.getDate() - day + (day === 0 ? -6 : 1);
  date.setDate(diff);
  date.setHours(0, 0, 0, 0);
  return date;
}

function formatDateISO(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatRangeLabel(monday: Date, sunday: Date): string {
  const mStr = monday.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
  const sStr = sunday.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  return `${mStr} – ${sStr}`;
}

export function WeeklyTimesheetGrid({
  consultants,
  clients,
  projects,
  canViewFinancials,
  onRefreshList,
}: WeeklyTimesheetGridProps) {
  const { user, can } = useAuth();
  const canEditTimesheets = can("time.write");

  // Selected week (defaults to Monday of current week)
  const [currentMonday, setCurrentMonday] = useState<Date>(() =>
    getMonday(new Date())
  );

  // Active consultant selection
  const defaultConsultantId = useMemo(() => {
    if (user?.consultantId) return user.consultantId;
    return consultants[0]?.id ?? "";
  }, [user, consultants]);

  const [selectedConsultantId, setSelectedConsultantId] =
    useState<string>(defaultConsultantId);

  useEffect(() => {
    if (!selectedConsultantId && defaultConsultantId) {
      setSelectedConsultantId(defaultConsultantId);
    }
  }, [defaultConsultantId, selectedConsultantId]);

  // Compute week dates: Monday to Sunday
  const weekDays = useMemo(() => {
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(currentMonday);
      d.setDate(currentMonday.getDate() + i);
      const iso = formatDateISO(d);
      const isToday = iso === formatDateISO(new Date());
      const dayNames = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
      const dayName = dayNames[i];
      const dayNum = d.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
      });
      return { date: d, iso, dayName, dayNum, isToday };
    });
  }, [currentMonday]);

  const weekStartISO = weekDays[0].iso;
  const weekEndISO = weekDays[6].iso;
  const isCurrentWeek = useMemo(() => {
    const nowMonday = getMonday(new Date());
    return formatDateISO(nowMonday) === weekStartISO;
  }, [weekStartISO]);

  // Selected consultant profile
  const activeConsultant = useMemo(() => {
    return consultants.find(c => c.id === selectedConsultantId);
  }, [consultants, selectedConsultantId]);

  // Fetch entries for this consultant and week range
  const entriesQuery = trpc.timeEntries.list.useQuery(
    {
      consultantId: selectedConsultantId || undefined,
      from: weekStartISO,
      to: weekEndISO,
      page: 1,
      pageSize: 100,
    },
    {
      enabled: Boolean(selectedConsultantId),
      refetchOnWindowFocus: false,
    }
  );

  // Rows state for grid
  const [rows, setRows] = useState<GridRow[]>([]);
  const [isDirty, setIsDirty] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // New Project Row Selector
  const [addingRow, setAddingRow] = useState(false);
  const [newClientId, setNewClientId] = useState("");
  const [newProjectId, setNewProjectId] = useState("");
  const [newClassification, setNewClassification] =
    useState<BillingClassification>("Billable");

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3000);
  };

  // Populate grid rows from query data when entries query resolves or week changes
  useEffect(() => {
    if (!entriesQuery.data?.items) return;
    const items = entriesQuery.data.items;

    // Group items by unique projectId + billingClassification
    const rowMap = new Map<string, GridRow>();

    for (const item of items) {
      const rowKey = `${item.clientId}_${item.projectId}_${item.billingClassification}`;
      if (!rowMap.has(rowKey)) {
        const initialDays: Record<string, GridDayCell> = {};
        for (const wd of weekDays) {
          initialDays[wd.iso] = { hours: "", description: "" };
        }
        rowMap.set(rowKey, {
          rowId: rowKey,
          clientId: item.clientId,
          projectId: item.projectId,
          billingClassification: item.billingClassification,
          description: item.description || "",
          days: initialDays,
        });
      }

      const row = rowMap.get(rowKey)!;
      if (row.days[item.workDate]) {
        row.days[item.workDate] = {
          id: item.id,
          hours: item.hours,
          description: item.description,
          status: item.status,
        };
      }
    }

    // If consultant has assigned projects and rowMap is empty, prefill rows for their assigned projects
    if (rowMap.size === 0 && activeConsultant?.assignedProjects?.length) {
      for (const projId of activeConsultant.assignedProjects) {
        const proj = projects.find(p => p.id === projId);
        if (proj) {
          const rowKey = `${proj.clientId}_${proj.id}_Billable`;
          const initialDays: Record<string, GridDayCell> = {};
          for (const wd of weekDays) {
            initialDays[wd.iso] = { hours: "", description: "" };
          }
          rowMap.set(rowKey, {
            rowId: rowKey,
            clientId: proj.clientId,
            projectId: proj.id,
            billingClassification: "Billable",
            description: "",
            days: initialDays,
          });
        }
      }
    }

    setRows(Array.from(rowMap.values()));
    setIsDirty(false);
  }, [
    entriesQuery.data?.items,
    weekStartISO,
    activeConsultant,
    projects,
    weekDays,
  ]);

  // Navigation handlers
  const handlePrevWeek = () => {
    const prev = new Date(currentMonday);
    prev.setDate(currentMonday.getDate() - 7);
    setCurrentMonday(prev);
  };

  const handleNextWeek = () => {
    const next = new Date(currentMonday);
    next.setDate(currentMonday.getDate() + 7);
    setCurrentMonday(next);
  };

  const handleCurrentWeek = () => {
    setCurrentMonday(getMonday(new Date()));
  };

  // Cell changes
  const handleCellChange = (rowId: string, isoDate: string, val: string) => {
    let parsed: number | "" = "";
    if (val.trim() !== "") {
      const num = parseFloat(val);
      if (!isNaN(num)) {
        parsed = Math.min(24, Math.max(0, Math.round(num * 100) / 100));
      }
    }

    setRows(prev =>
      prev.map(row => {
        if (row.rowId !== rowId) return row;
        const currentCell = row.days[isoDate] || { hours: "", description: "" };
        return {
          ...row,
          days: {
            ...row.days,
            [isoDate]: {
              ...currentCell,
              hours: parsed,
            },
          },
        };
      })
    );
    setIsDirty(true);
  };

  const handleDescriptionChange = (rowId: string, desc: string) => {
    setRows(prev =>
      prev.map(row =>
        row.rowId === rowId ? { ...row, description: desc } : row
      )
    );
    setIsDirty(true);
  };

  const handleAddProjectRow = () => {
    if (!newClientId || !newProjectId) return;
    const rowKey = `${newClientId}_${newProjectId}_${newClassification}`;
    if (rows.some(r => r.rowId === rowKey)) {
      showToast("That project row is already in your weekly matrix.");
      return;
    }

    const initialDays: Record<string, GridDayCell> = {};
    for (const wd of weekDays) {
      initialDays[wd.iso] = { hours: "", description: "" };
    }

    const newRow: GridRow = {
      rowId: rowKey,
      clientId: newClientId,
      projectId: newProjectId,
      billingClassification: newClassification,
      description: "",
      days: initialDays,
    };

    setRows(prev => [...prev, newRow]);
    setAddingRow(false);
    setNewClientId("");
    setNewProjectId("");
    setIsDirty(true);
  };

  const handleDeleteRow = (rowId: string) => {
    setRows(prev => prev.filter(r => r.rowId !== rowId));
    setIsDirty(true);
  };

  // Mutations
  const saveWeeklyMutation = trpc.timeEntries.saveWeekly.useMutation({
    onSuccess: data => {
      void entriesQuery.refetch();
      if (onRefreshList) onRefreshList();
      setIsDirty(false);
    },
    onError: err => {
      showToast(`Error: ${err.message}`);
    },
  });

  const handleSaveDraft = async () => {
    if (!selectedConsultantId) return;

    // Collect all entries from rows
    const payloadEntries: {
      id?: string;
      clientId: string;
      projectId: string;
      workDate: string;
      hours: number;
      description?: string;
      billingClassification?: BillingClassification;
    }[] = [];

    for (const row of rows) {
      for (const wd of weekDays) {
        const cell = row.days[wd.iso];
        const hoursNum = typeof cell?.hours === "number" ? cell.hours : 0;
        if (cell?.id || hoursNum > 0) {
          payloadEntries.push({
            id: cell?.id,
            clientId: row.clientId,
            projectId: row.projectId,
            workDate: wd.iso,
            hours: hoursNum,
            description:
              cell?.description || row.description || "Weekly timesheet log",
            billingClassification: row.billingClassification,
          });
        }
      }
    }

    try {
      const res = await saveWeeklyMutation.mutateAsync({
        consultantId: selectedConsultantId,
        weekStartDate: weekStartISO,
        weekEndDate: weekEndISO,
        entries: payloadEntries,
        submitAll: false,
      });
      showToast(`Saved draft: ${res.savedCount} entries updated.`);
    } catch (e) {
      // Handled in onError
    }
  };

  const handleSubmitWeek = async () => {
    if (!selectedConsultantId) return;

    const payloadEntries: {
      id?: string;
      clientId: string;
      projectId: string;
      workDate: string;
      hours: number;
      description?: string;
      billingClassification?: BillingClassification;
    }[] = [];

    let totalWeekHours = 0;

    for (const row of rows) {
      for (const wd of weekDays) {
        const cell = row.days[wd.iso];
        const hoursNum = typeof cell?.hours === "number" ? cell.hours : 0;
        totalWeekHours += hoursNum;
        if (cell?.id || hoursNum > 0) {
          payloadEntries.push({
            id: cell?.id,
            clientId: row.clientId,
            projectId: row.projectId,
            workDate: wd.iso,
            hours: hoursNum,
            description:
              cell?.description || row.description || "Weekly timesheet log",
            billingClassification: row.billingClassification,
          });
        }
      }
    }

    if (totalWeekHours <= 0) {
      showToast(
        "Cannot submit empty timesheet. Please enter hours before submitting."
      );
      return;
    }

    try {
      const res = await saveWeeklyMutation.mutateAsync({
        consultantId: selectedConsultantId,
        weekStartDate: weekStartISO,
        weekEndDate: weekEndISO,
        entries: payloadEntries,
        submitAll: true,
      });
      showToast(
        `Submitted ${res.submittedCount} entries for approval! Practice managers notified.`
      );
    } catch (e) {
      // Handled in onError
    }
  };

  // Calculations for Column and Row Totals
  const rowTotals = useMemo(() => {
    return rows.map(row => {
      let sum = 0;
      for (const wd of weekDays) {
        const h = row.days[wd.iso]?.hours;
        if (typeof h === "number") sum += h;
      }
      return Math.round(sum * 100) / 100;
    });
  }, [rows, weekDays]);

  const columnTotals = useMemo(() => {
    return weekDays.map(wd => {
      let sum = 0;
      for (const row of rows) {
        const h = row.days[wd.iso]?.hours;
        if (typeof h === "number") sum += h;
      }
      return Math.round(sum * 100) / 100;
    });
  }, [rows, weekDays]);

  const grandTotalHours = useMemo(() => {
    return Math.round(columnTotals.reduce((a, b) => a + b, 0) * 100) / 100;
  }, [columnTotals]);

  const { billableHours, nonBillableHours } = useMemo(() => {
    let billable = 0;
    let nonBillable = 0;
    rows.forEach((row, idx) => {
      const sum = rowTotals[idx] || 0;
      if (row.billingClassification === "Billable") billable += sum;
      else nonBillable += sum;
    });
    return {
      billableHours: Math.round(billable * 100) / 100,
      nonBillableHours: Math.round(nonBillable * 100) / 100,
    };
  }, [rows, rowTotals]);

  const capacityHours = activeConsultant?.weeklyCapacityHours ?? 40;
  const capacityPercent = Math.min(
    150,
    Math.round((grandTotalHours / capacityHours) * 100)
  );

  // Projects filtered by new client selection
  const availableProjectsForNewRow = useMemo(() => {
    if (!newClientId) return [];
    return projects.filter(
      p => p.clientId === newClientId && p.status !== "Closed"
    );
  }, [newClientId, projects]);

  const openAddRowBar = () => {
    const firstClient = clients.find(c => c.status === "Active") ?? clients[0];
    const firstProject = firstClient
      ? projects.find(
          p => p.clientId === firstClient.id && p.status !== "Closed"
        )
      : undefined;
    setNewClientId(firstClient?.id ?? "");
    setNewProjectId(firstProject?.id ?? "");
    setAddingRow(true);
  };

  return (
    <div className="weekly-grid-container">
      {/* Top Header / Navigation Bar */}
      <div className="weekly-grid-toolbar">
        {/* Segmented Week Navigator */}
        <div className="weekly-nav-controls">
          <div className="weekly-nav-segmented">
            <button
              type="button"
              className="weekly-nav-icon-btn"
              onClick={handlePrevWeek}
              aria-label="Previous Week"
              title="Previous Week"
            >
              <ChevronLeft size={16} strokeWidth={2.3} />
            </button>

            <div className="weekly-date-display">
              <Calendar size={15} className="weekly-calendar-icon" />
              <span className="weekly-range-text">
                {formatRangeLabel(weekDays[0].date, weekDays[6].date)}
              </span>
              {isCurrentWeek && (
                <span className="weekly-today-pill">Current Week</span>
              )}
            </div>

            <button
              type="button"
              className="weekly-nav-icon-btn"
              onClick={handleNextWeek}
              aria-label="Next Week"
              title="Next Week"
            >
              <ChevronRight size={16} strokeWidth={2.3} />
            </button>
          </div>

          {!isCurrentWeek && (
            <button
              type="button"
              className="weekly-today-btn"
              onClick={handleCurrentWeek}
            >
              Jump to Current Week
            </button>
          )}
        </div>

        {/* Consultant Selector & Capacity Summary */}
        <div className="weekly-toolbar-right">
          {can("time.read") && consultants.length > 1 && (
            <label className="select-control weekly-consultant-select">
              <span className="sr-only">Select Consultant</span>
              <select
                value={selectedConsultantId}
                onChange={e => setSelectedConsultantId(e.target.value)}
              >
                {consultants.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.name} · {c.role}
                  </option>
                ))}
              </select>
              <ChevronDown size={13} />
            </label>
          )}

          <div className="weekly-split-pills">
            <span className="weekly-split-chip is-billable">
              Billable <b>{formatNumber(billableHours)}h</b>
            </span>
            <span className="weekly-split-chip is-non-billable">
              Non-billable <b>{formatNumber(nonBillableHours)}h</b>
            </span>
          </div>

          {/* Capacity Progress Pill */}
          <div className="weekly-capacity-badge">
            <span className="weekly-capacity-label">Capacity</span>
            <strong>{formatNumber(grandTotalHours)}h</strong>
            <span className="weekly-capacity-target">
              / {formatNumber(capacityHours)}h
            </span>
            <div className="weekly-capacity-mini-track">
              <div
                className={`weekly-capacity-mini-fill ${
                  capacityPercent >= 100
                    ? "is-complete"
                    : capacityPercent >= 80
                      ? "is-good"
                      : ""
                }`}
                style={{ width: `${Math.min(100, capacityPercent)}%` }}
              />
            </div>
            <span className="weekly-capacity-pct">{capacityPercent}%</span>
          </div>

          {isDirty && (
            <span className="weekly-unsaved-badge">
              <span className="pulse-dot-amber" /> Unsaved
            </span>
          )}
        </div>
      </div>

      {/* Main Weekly Spreadsheet Matrix */}
      <div
        className="weekly-grid-table-wrap"
        role="region"
        aria-label="Weekly timesheet entries"
        tabIndex={0}
      >
        <table className="weekly-grid-table">
          <thead>
            <tr>
              <th className="col-project">Project &amp; Workstream</th>
              <th className="col-type">Billing</th>
              {weekDays.map((wd, idx) => {
                const isWeekend = idx >= 5;
                return (
                  <th
                    key={wd.iso}
                    className={`col-day ${wd.isToday ? "is-today-header" : ""} ${isWeekend ? "is-weekend-col" : ""}`}
                  >
                    <span className="day-name">{wd.dayName}</span>
                    <span className="day-num">{wd.dayNum}</span>
                  </th>
                );
              })}
              <th className="col-total">Total</th>
              <th className="col-actions">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>

          <tbody>
            {rows.map((row, rIdx) => {
              const client = clients.find(c => c.id === row.clientId);
              const project = projects.find(p => p.id === row.projectId);
              const totalRowHours = rowTotals[rIdx] || 0;
              const hasApproved = weekDays.some(
                wd => row.days[wd.iso]?.status === "Approved"
              );

              return (
                <tr key={row.rowId} className="weekly-row">
                  {/* Project Info & Description */}
                  <td className="col-project">
                    <div className="weekly-project-cell">
                      <div className="weekly-project-titles">
                        <span className="weekly-client-name">
                          {client?.name || "Client"}
                        </span>
                        <strong className="weekly-project-name">
                          {project?.name || "Project"}
                        </strong>
                      </div>
                      <input
                        type="text"
                        placeholder="Add task or deliverable note..."
                        value={row.description}
                        onChange={e =>
                          handleDescriptionChange(row.rowId, e.target.value)
                        }
                        readOnly={!canEditTimesheets}
                        className="weekly-task-input"
                      />
                    </div>
                  </td>

                  {/* Classification */}
                  <td className="col-type">
                    <span
                      className={`weekly-type-pill ${
                        row.billingClassification === "Billable"
                          ? "is-billable"
                          : "is-non-billable"
                      }`}
                    >
                      {row.billingClassification}
                    </span>
                  </td>

                  {/* 7 Daily Input Cells */}
                  {weekDays.map((wd, idx) => {
                    const isWeekend = idx >= 5;
                    const cell = row.days[wd.iso] || {
                      hours: "",
                      description: "",
                    };
                    const isApproved = cell.status === "Approved";
                    const isSubmitted = cell.status === "Submitted";
                    const isRejected = cell.status === "Rejected";

                    return (
                      <td
                        key={wd.iso}
                        className={`col-day-cell ${wd.isToday ? "is-today-cell" : ""} ${
                          isWeekend ? "is-weekend-col" : ""
                        } ${
                          isApproved
                            ? "is-approved-cell"
                            : isSubmitted
                              ? "is-submitted-cell"
                              : ""
                        }`}
                      >
                        <div className="weekly-input-wrap">
                          <input
                            type="number"
                            step="0.25"
                            min="0"
                            max="24"
                            readOnly={!canEditTimesheets}
                            disabled={isApproved}
                            placeholder="0"
                            value={cell.hours === "" ? "" : cell.hours}
                            onChange={e =>
                              handleCellChange(
                                row.rowId,
                                wd.iso,
                                e.target.value
                              )
                            }
                            className={`weekly-hours-input ${
                              typeof cell.hours === "number" && cell.hours > 0
                                ? "has-hours"
                                : ""
                            } ${isApproved ? "is-disabled" : ""}`}
                          />
                          {isApproved && (
                            <span
                              className="status-indicator approved"
                              title="Approved (Locked)"
                            >
                              <Check size={10} strokeWidth={3} />
                            </span>
                          )}
                          {isSubmitted && (
                            <span
                              className="status-indicator submitted"
                              title="Pending Approval"
                            >
                              <Clock size={10} strokeWidth={2.5} />
                            </span>
                          )}
                          {isRejected && (
                            <span
                              className="status-indicator rejected"
                              title="Rejected (Edit to revise)"
                            >
                              <AlertCircle size={10} strokeWidth={2.5} />
                            </span>
                          )}
                        </div>
                      </td>
                    );
                  })}

                  {/* Row Total */}
                  <td className="col-total">
                    <span
                      className={`weekly-row-total ${totalRowHours > 0 ? "has-value" : ""}`}
                    >
                      {totalRowHours > 0
                        ? `${formatNumber(totalRowHours)}h`
                        : "0h"}
                    </span>
                  </td>

                  {/* Row Actions */}
                  <td className="col-actions">
                    {canEditTimesheets && (
                      <button
                        type="button"
                        className="weekly-row-delete-btn"
                        onClick={() => handleDeleteRow(row.rowId)}
                        disabled={hasApproved}
                        title={
                          hasApproved
                            ? "Rows with approved entries cannot be removed"
                            : "Remove project row"
                        }
                        aria-label="Remove project row"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}

            {rows.length === 0 && (
              <tr>
                <td colSpan={11} className="weekly-empty-matrix">
                  <div className="weekly-empty-content">
                    <div className="weekly-empty-icon-wrap">
                      <Calendar size={24} />
                    </div>
                    <strong>
                      {canEditTimesheets
                        ? "No project rows added for this week"
                        : "No timesheet entries for this week"}
                    </strong>
                    <p>
                      {canEditTimesheets
                        ? "Select a client and project workstream to start logging your Monday–Sunday hours."
                        : "Timesheet entries will appear here when they are recorded."}
                    </p>
                    {canEditTimesheets && (
                      <button
                        type="button"
                        className="button button-primary"
                        onClick={openAddRowBar}
                        style={{ marginTop: "6px" }}
                      >
                        <Plus size={15} /> Add Project Row
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            )}
          </tbody>

          {/* Matrix Footers with Column Totals & Weekly Sum */}
          <tfoot>
            <tr className="weekly-footer-row">
              <td className="col-project" colSpan={2}>
                <div className="weekly-footer-label">
                  <strong>Daily Total Hours</strong>
                  <span>Target: 8.0h / weekday (Mon–Fri)</span>
                </div>
              </td>
              {weekDays.map((wd, idx) => {
                const isWeekend = idx >= 5;
                const dayTotal = columnTotals[idx] || 0;
                return (
                  <td
                    key={wd.iso}
                    className={`col-day-total ${wd.isToday ? "is-today-total" : ""} ${isWeekend ? "is-weekend-col" : ""}`}
                  >
                    <span
                      className={`weekly-day-total-pill ${dayTotal > 0 ? "has-hours" : ""}`}
                    >
                      {dayTotal > 0 ? `${formatNumber(dayTotal)}h` : "—"}
                    </span>
                  </td>
                );
              })}
              <td className="col-grand-total" colSpan={2}>
                <div className="grand-total-wrap">
                  <span className="grand-total-title">Week Total</span>
                  <strong className="grand-total-val">
                    {formatNumber(grandTotalHours)}h
                  </strong>
                </div>
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      {/* Adding a New Project Row Bar */}
      {addingRow && canEditTimesheets ? (
        <div className="weekly-add-bar">
          <div className="weekly-add-bar-fields">
            <label className="select-control">
              <span className="sr-only">Select Client</span>
              <select
                value={newClientId}
                onChange={e => {
                  const cid = e.target.value;
                  setNewClientId(cid);
                  const firstP = projects.find(
                    p => p.clientId === cid && p.status !== "Closed"
                  );
                  setNewProjectId(firstP?.id ?? "");
                }}
              >
                <option value="">1. Choose Client…</option>
                {clients.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <ChevronDown size={13} />
            </label>

            <label className="select-control">
              <span className="sr-only">Select Project</span>
              <select
                value={newProjectId}
                disabled={!newClientId}
                onChange={e => setNewProjectId(e.target.value)}
              >
                <option value="">2. Choose Project…</option>
                {availableProjectsForNewRow.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <ChevronDown size={13} />
            </label>

            <label className="select-control">
              <span className="sr-only">Type</span>
              <select
                value={newClassification}
                onChange={e =>
                  setNewClassification(e.target.value as BillingClassification)
                }
              >
                <option value="Billable">Billable</option>
                <option value="Non-billable">Non-billable</option>
              </select>
              <ChevronDown size={13} />
            </label>
          </div>

          <div className="weekly-add-bar-actions">
            <button
              type="button"
              className="button button-quiet"
              onClick={() => setAddingRow(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="button button-primary"
              disabled={!newClientId || !newProjectId}
              onClick={handleAddProjectRow}
            >
              <Plus size={15} /> Add to Matrix
            </button>
          </div>
        </div>
      ) : (
        <div className="weekly-grid-bottom-actions">
          <div className="weekly-bottom-left">
            {canEditTimesheets && (
              <button
                type="button"
                className="weekly-add-row-trigger"
                onClick={openAddRowBar}
              >
                <Plus size={15} /> Add Project Row
              </button>
            )}

            <div className="weekly-status-legend">
              <span>
                <i className="legend-dot approved" /> Approved
              </span>
              <span>
                <i className="legend-dot submitted" /> Submitted
              </span>
              <span>
                <i className="legend-dot rejected" /> Rejected
              </span>
            </div>
          </div>

          {canEditTimesheets && (
            <div className="weekly-save-group">
              <button
                type="button"
                className="button button-quiet"
                onClick={handleSaveDraft}
                disabled={saveWeeklyMutation.isPending || rows.length === 0}
              >
                <Save size={15} /> Save Draft
              </button>

              <button
                type="button"
                className="button button-primary"
                onClick={handleSubmitWeek}
                disabled={saveWeeklyMutation.isPending || grandTotalHours <= 0}
              >
                <Send size={15} /> Submit Week
                {grandTotalHours > 0
                  ? ` (${formatNumber(grandTotalHours)}h)`
                  : " for Approval"}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Toast Feedback */}
      {toast && (
        <div className="toast">
          <CheckCircle2 size={16} />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
