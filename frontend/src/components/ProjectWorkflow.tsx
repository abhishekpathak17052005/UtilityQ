import {
  ArrowRight,
  Check,
  Clock,
  FolderKanban,
  Receipt,
  ClipboardCheck,
} from "lucide-react";

const week = [6, 8, 5, 7, 6];
const hours = week.reduce((sum, day) => sum + day, 0);
const rate = 3000;
const rupees = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
}).format;

const steps = [
  {
    title: "Plan client work",
    copy: "Check team capacity and assign hours to a client project.",
    preview: (
      <>
        <div className="uq-mini-label">
          <FolderKanban /> Atlas Digital
        </div>
        <div className="uq-assignment">
          <span>AP</span>
          <div>
            <b>Asha Patel</b>
            <small>{hours} of 40 h planned</small>
          </div>
        </div>
        <div className="uq-capacity">
          <span style={{ width: (hours / 40) * 100 + "%" }} />
        </div>
      </>
    ),
  },
  {
    title: "Log hours",
    copy: "Consultants log billable hours and submit a weekly timesheet.",
    preview: (
      <>
        <div className="uq-mini-label">
          <Clock /> Billable hours <b>{hours} h</b>
        </div>
        <div className="uq-week">
          {week.map((day, i) => (
            <div key={i}>
              <span style={{ height: day * 5 }} />
              {["M", "T", "W", "T", "F"][i]}
            </div>
          ))}
        </div>
      </>
    ),
  },
  {
    title: "Review timesheets",
    copy: "Managers check submitted hours and approve or return them for edits.",
    preview: (
      <>
        <div className="uq-mini-label">
          <ClipboardCheck /> Timesheet
        </div>
        <div className="uq-review">
          Asha Patel <b>{hours} h</b>
        </div>
        <div className="uq-approved">
          <Check /> Approved
        </div>
      </>
    ),
  },
  {
    title: "Collect payment",
    copy: "Finance sends the invoice and records payments against the balance.",
    preview: (
      <>
        <div className="uq-mini-label">
          <Receipt /> Atlas Digital <span className="uq-settled">Paid</span>
        </div>
        <div className="uq-invoice-total">{rupees(hours * rate)}</div>
        <small>
          {hours} h × {rupees(rate)} per hour
        </small>
      </>
    ),
  },
];

export function ProjectWorkflow() {
  return (
    <section
      id="platform"
      className="lq-section"
      aria-labelledby="uq-workflow-title"
    >
      <div className="lq-container">
        <div className="lq-section-head is-center">
          <h2 id="uq-workflow-title" className="lq-h2">
            From project planning <em>to payment.</em>
          </h2>
          <p className="lq-lead">
            Follow a sample project from {hours} planned hours to a paid{" "}
            {rupees(hours * rate)} invoice.
          </p>
        </div>
        <ol className="uq-steps">
          {steps.map(({ title, copy, preview }, index) => (
            <li key={title}>
              <div className="uq-step-art" aria-hidden="true">
                <div className="uq-step-sheet">{preview}</div>
              </div>
              {index < steps.length - 1 && (
                <span className="uq-step-arrow" aria-hidden="true">
                  <ArrowRight size={16} />
                </span>
              )}
              <h3>
                <span aria-hidden="true">0{index + 1}</span>
                {title}
              </h3>
              <p>{copy}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
