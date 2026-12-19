import { useMemo, useState } from "react";
import { Calendar, ChevronLeft, ChevronRight } from "lucide-react";
import { BackendState } from "@/components/BackendState";
import { trpc } from "@/lib/trpc";
import { formatNumber } from "@/lib/calculations";

function getMonday(date: Date) {
  const monday = new Date(date);
  const day = monday.getDay() || 7;
  monday.setDate(monday.getDate() - day + 1);
  monday.setHours(0, 0, 0, 0);
  return monday;
}

function formatDateISO(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function formatHours(minutes: number) {
  return `${formatNumber(Math.round((minutes / 60) * 100) / 100)}h`;
}

function formatRangeLabel(monday: Date, sunday: Date) {
  const start = monday.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
  const end = sunday.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  return `${start} – ${end}`;
}

export function AttendanceHoursGrid({
  weeklyCapacityHours,
}: {
  weeklyCapacityHours?: number;
}) {
  const [currentMonday, setCurrentMonday] = useState(() =>
    getMonday(new Date())
  );
  const days = useMemo(
    () =>
      Array.from({ length: 7 }, (_, index) => {
        const date = new Date(currentMonday);
        date.setDate(currentMonday.getDate() + index);
        const iso = formatDateISO(date);
        return {
          iso,
          dayName: date.toLocaleDateString("en-US", { weekday: "short" }),
          dayNum: date.toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
          }),
          isToday: iso === formatDateISO(new Date()),
          isWeekend: index >= 5,
        };
      }),
    [currentMonday]
  );
  const range = { from: days[0]!.iso, to: days[6]!.iso };
  const summaryQuery = trpc.attendance.billableSummary.useQuery(range, {
    retry: false,
    refetchInterval: 60_000,
  });
  const minutesByDate = useMemo(
    () =>
      new Map(
        (summaryQuery.data?.dailyBillableMinutes ?? []).map(day => [
          day.workDate,
          day.minutes,
        ])
      ),
    [summaryQuery.data?.dailyBillableMinutes]
  );
  const totalMinutes = summaryQuery.data?.totalBillableMinutes ?? 0;
  const weeklyCapacity = weeklyCapacityHours ?? 0;
  const totalHours = totalMinutes / 60;
  const capacityPercent =
    weeklyCapacity > 0
      ? Math.min(150, Math.round((totalHours / weeklyCapacity) * 100))
      : 0;
  const sunday = new Date(currentMonday);
  sunday.setDate(currentMonday.getDate() + 6);
  const isCurrentWeek = formatDateISO(getMonday(new Date())) === range.from;

  const shiftWeek = (amount: number) => {
    setCurrentMonday(current => {
      const next = new Date(current);
      next.setDate(current.getDate() + amount * 7);
      return next;
    });
  };
  const resetWeek = () => setCurrentMonday(getMonday(new Date()));

  return (
    <div className="weekly-grid-container">
      <div className="weekly-grid-toolbar">
        <div className="weekly-nav-controls">
          <div className="weekly-nav-segmented">
            <button
              type="button"
              className="weekly-nav-icon-btn"
              onClick={() => shiftWeek(-1)}
              aria-label="Previous week"
            >
              <ChevronLeft size={16} />
            </button>
            <div className="weekly-date-display">
              <Calendar size={15} className="weekly-calendar-icon" />
              <span className="weekly-range-text">
                {formatRangeLabel(currentMonday, sunday)}
              </span>
              {isCurrentWeek && (
                <span className="weekly-today-pill">Current week</span>
              )}
            </div>
            <button
              type="button"
              className="weekly-nav-icon-btn"
              onClick={() => shiftWeek(1)}
              aria-label="Next week"
            >
              <ChevronRight size={16} />
            </button>
          </div>
          {!isCurrentWeek && (
            <button
              type="button"
              className="weekly-today-btn"
              onClick={resetWeek}
            >
              Jump to current week
            </button>
          )}
        </div>

        <div className="weekly-toolbar-right">
          <span className="weekly-split-chip is-billable">
            Billable <b>{formatHours(totalMinutes)}</b>
          </span>
          {summaryQuery.data?.isSignedIn && (
            <span className="status-badge tone-success">Timer running</span>
          )}
          {weeklyCapacity > 0 && (
            <div className="weekly-capacity-badge">
              <span className="weekly-capacity-label">Capacity</span>
              <strong>{formatHours(totalMinutes)}</strong>
              <span className="weekly-capacity-target">
                / {formatNumber(weeklyCapacity)}h
              </span>
              <div className="weekly-capacity-mini-track">
                <div
                  className={`weekly-capacity-mini-fill ${capacityPercent >= 100 ? "is-complete" : ""}`}
                  style={{ width: `${Math.min(100, capacityPercent)}%` }}
                />
              </div>
              <span className="weekly-capacity-pct">{capacityPercent}%</span>
            </div>
          )}
        </div>
      </div>

      {summaryQuery.isLoading ? (
        <BackendState loading title="Loading tracked hours" />
      ) : summaryQuery.error ? (
        <BackendState
          error={summaryQuery.error}
          onRetry={() => {
            void summaryQuery.refetch();
          }}
          title="Tracked hours unavailable"
        />
      ) : (
        <>
          <div className="weekly-grid-table-wrap">
            <table
              className="weekly-grid-table"
              aria-label="Automatically tracked billable hours by day"
            >
              <thead>
                <tr>
                  <th className="col-project">Attendance</th>
                  {days.map(day => (
                    <th
                      key={day.iso}
                      className={`col-day ${day.isWeekend ? "is-weekend-col" : ""} ${day.isToday ? "is-today-header" : ""}`}
                    >
                      <span className="day-name">{day.dayName}</span>
                      <span className="day-num">{day.dayNum}</span>
                    </th>
                  ))}
                  <th className="col-total">Total</th>
                </tr>
              </thead>
              <tbody>
                <tr className="weekly-row">
                  <td className="col-project">
                    <div className="weekly-project-cell">
                      <strong>Billable time</strong>
                      <small>Calculated from sign in/out</small>
                    </div>
                  </td>
                  {days.map(day => (
                    <td
                      key={day.iso}
                      className={`col-day ${day.isWeekend ? "is-weekend-col" : ""}`}
                    >
                      <strong>
                        {formatHours(minutesByDate.get(day.iso) ?? 0)}
                      </strong>
                    </td>
                  ))}
                  <td className="col-total">
                    <strong>{formatHours(totalMinutes)}</strong>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="weekly-grid-hint">
            All time between sign in and sign out is counted as billable. Hours
            update automatically from attendance records.
          </p>
        </>
      )}
    </div>
  );
}
