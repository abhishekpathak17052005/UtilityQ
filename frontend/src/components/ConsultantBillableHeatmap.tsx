import { useMemo, useState } from "react";
import { Calendar, ChevronLeft, ChevronRight } from "lucide-react";
import { BackendState } from "@/components/BackendState";
import { trpc } from "@/lib/trpc";
import { formatNumber } from "@/lib/calculations";
import type { Consultant } from "@/types";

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

function getHeatLevel(minutes: number) {
  if (minutes < 240) return "is-low";
  if (minutes < 480) return "is-medium";
  return "is-high";
}

export function ConsultantBillableHeatmap({
  consultants,
}: {
  consultants: Consultant[];
}) {
  const [currentMonday, setCurrentMonday] = useState(() =>
    getMonday(new Date())
  );
  const [selectedConsultantId, setSelectedConsultantId] = useState("");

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
          isWeekend: index >= 5,
        };
      }),
    [currentMonday]
  );
  const range = useMemo(
    () => ({ from: days[0]!.iso, to: days[6]!.iso }),
    [days]
  );
  const summaryQuery = trpc.attendance.organizationBillableSummary.useQuery(
    range,
    {
      retry: false,
      refetchInterval: 60_000,
    }
  );
  const summariesByConsultant = useMemo(
    () =>
      new Map(
        (summaryQuery.data ?? []).map(summary => [
          summary.consultantId,
          summary,
        ])
      ),
    [summaryQuery.data]
  );
  const visibleConsultants = selectedConsultantId
    ? consultants.filter(consultant => consultant.id === selectedConsultantId)
    : consultants;
  const rows = visibleConsultants.map(consultant => {
    const summary = summariesByConsultant.get(consultant.id);
    const minutesByDate = new Map(
      (summary?.dailyBillableMinutes ?? []).map(day => [
        day.workDate,
        day.minutes,
      ])
    );
    return {
      consultant,
      minutesByDate,
      totalMinutes: summary?.totalBillableMinutes ?? 0,
    };
  });
  const totalsByDate = days.map(day =>
    rows.reduce(
      (total, row) => total + (row.minutesByDate.get(day.iso) ?? 0),
      0
    )
  );
  const teamTotalMinutes = rows.reduce(
    (total, row) => total + row.totalMinutes,
    0
  );
  const sunday = new Date(currentMonday);
  sunday.setDate(currentMonday.getDate() + 6);
  const rangeLabel = `${currentMonday.toLocaleDateString("en-US", { month: "short", day: "numeric" })} – ${sunday.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`;
  const currentWeek = formatDateISO(getMonday(new Date())) === range.from;

  const shiftWeek = (amount: number) => {
    setCurrentMonday(current => {
      const next = new Date(current);
      next.setDate(current.getDate() + amount * 7);
      return next;
    });
  };
  const resetWeek = () => setCurrentMonday(getMonday(new Date()));

  return (
    <section
      className="panel consultant-billable-heatmap"
      aria-label="Consultant billable hours heatmap"
    >
      <div className="consultant-heatmap-header">
        <div>
          <span className="panel-eyebrow">Team attendance overview</span>
          <h2>Consultant billable hours</h2>
          <p>Daily totals calculated from sign-in and sign-out records.</p>
        </div>
        <label className="consultant-heatmap-filter">
          <span>Consultant</span>
          <select
            value={selectedConsultantId}
            onChange={event => setSelectedConsultantId(event.target.value)}
          >
            <option value="">All consultants</option>
            {consultants.map(consultant => (
              <option key={consultant.id} value={consultant.id}>
                {consultant.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="consultant-heatmap-toolbar">
        <div className="weekly-nav-segmented">
          <button
            type="button"
            className="weekly-nav-icon-btn"
            onClick={() => shiftWeek(-1)}
            aria-label="Previous heatmap week"
          >
            <ChevronLeft size={16} />
          </button>
          <div className="weekly-date-display">
            <Calendar size={15} className="weekly-calendar-icon" />
            <span className="weekly-range-text">{rangeLabel}</span>
            {currentWeek && (
              <span className="weekly-today-pill">Current week</span>
            )}
          </div>
          <button
            type="button"
            className="weekly-nav-icon-btn"
            onClick={() => shiftWeek(1)}
            aria-label="Next heatmap week"
          >
            <ChevronRight size={16} />
          </button>
        </div>
        {!currentWeek && (
          <button
            type="button"
            className="weekly-today-btn"
            onClick={resetWeek}
          >
            Jump to current week
          </button>
        )}
        <div className="consultant-heatmap-legend" aria-label="Heatmap legend">
          <span>
            <i className="is-low" />
            Under 4h
          </span>
          <span>
            <i className="is-medium" />
            4–&lt;8h
          </span>
          <span>
            <i className="is-high" />
            8h+
          </span>
        </div>
      </div>

      {summaryQuery.isLoading ? (
        <BackendState loading title="Loading consultant billable hours" />
      ) : summaryQuery.error ? (
        <BackendState
          error={summaryQuery.error}
          onRetry={() => {
            void summaryQuery.refetch();
          }}
          title="Consultant billable hours unavailable"
        />
      ) : rows.length === 0 ? (
        <div className="consultant-heatmap-empty">
          No consultant records are available for this organization.
        </div>
      ) : (
        <div
          className="consultant-heatmap-table-wrap table-scroll"
          role="region"
          aria-label="Daily consultant billable hours"
          tabIndex={0}
        >
          <table className="consultant-heatmap-table">
            <thead>
              <tr>
                <th scope="col">Consultant</th>
                {days.map(day => (
                  <th
                    key={day.iso}
                    scope="col"
                    className={day.isWeekend ? "is-weekend" : ""}
                  >
                    <span>{day.dayName}</span>
                    <small>{day.dayNum}</small>
                  </th>
                ))}
                <th scope="col" className="consultant-heatmap-total-heading">
                  Week total
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ consultant, minutesByDate, totalMinutes }) => (
                <tr key={consultant.id}>
                  <th scope="row">
                    <strong>{consultant.name}</strong>
                    <small>{consultant.employeeCode}</small>
                  </th>
                  {days.map(day => {
                    const minutes = minutesByDate.get(day.iso) ?? 0;
                    return (
                      <td
                        key={day.iso}
                        className={day.isWeekend ? "is-weekend" : ""}
                      >
                        <div
                          className={`consultant-heatmap-cell ${getHeatLevel(minutes)}`}
                          title={`${consultant.name}: ${formatHours(minutes)} on ${day.iso}`}
                        >
                          {formatHours(minutes)}
                        </div>
                      </td>
                    );
                  })}
                  <td className="consultant-heatmap-total">
                    {formatHours(totalMinutes)}
                  </td>
                </tr>
              ))}
              {!selectedConsultantId && rows.length > 1 && (
                <tr className="consultant-heatmap-team-total">
                  <th scope="row">All consultants</th>
                  {days.map((day, index) => (
                    <td
                      key={day.iso}
                      className={day.isWeekend ? "is-weekend" : ""}
                    >
                      <div
                        className={`consultant-heatmap-cell ${getHeatLevel(totalsByDate[index]!)}`}
                      >
                        {formatHours(totalsByDate[index]!)}
                      </div>
                    </td>
                  ))}
                  <td className="consultant-heatmap-total">
                    {formatHours(teamTotalMinutes)}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      <p className="consultant-heatmap-note">
        Cells show total tracked hours per day. The colors indicate low
        (&lt;4h), moderate (4–&lt;8h), and high (8h+) hours.
      </p>
    </section>
  );
}
