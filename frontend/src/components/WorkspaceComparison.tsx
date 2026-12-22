import { useState } from "react";
import {
  ArrowLeftRight,
  Files,
  Mails,
  FileSpreadsheet,
  HelpCircle,
  Layers,
  ClipboardCheck,
  Receipt,
  ChartNoAxesCombined,
} from "lucide-react";

const comparisons = [
  [
    {
      icon: Files,
      title: "Scattered spreadsheets",
      detail: "Project plans and hours live in different files.",
    },
    {
      icon: Layers,
      title: "One workspace",
      detail: "Keep projects, assignments and hours together.",
    },
  ],
  [
    {
      icon: Mails,
      title: "Approvals by email",
      detail: "Managers chase time entries across inboxes.",
    },
    {
      icon: ClipboardCheck,
      title: "Timesheet approvals",
      detail: "Review hours and request corrections in place.",
    },
  ],
  [
    {
      icon: FileSpreadsheet,
      title: "Manual invoicing",
      detail: "Finance copies hours into invoice templates.",
    },
    {
      icon: Receipt,
      title: "Connected billing",
      detail: "Turn approved hours into client invoices.",
    },
  ],
  [
    {
      icon: HelpCircle,
      title: "Unclear availability",
      detail: "Team leads piece together who has time.",
    },
    {
      icon: ChartNoAxesCombined,
      title: "Visible capacity",
      detail: "Compare billable hours with team capacity.",
    },
  ],
];

const modes = ["Without UtilityQ", "Side by side", "With UtilityQ"];
export function WorkspaceComparison() {
  const [position, setPosition] = useState(50);
  return (
    <section id="comparison" className="lq-section uq-compare">
      <span id="calculator" />
      <span id="currencies" />
      <div className="lq-container">
        <div className="lq-section-head is-center">
          <h2 className="lq-h2">
            Less chaos. <em>More control.</em>
          </h2>
          <p className="lq-lead">
            Drag the divider to see how daily work changes with UtilityQ.
          </p>
        </div>
        <div className="uq-split">
          {[0, 1].map(side => (
            <div
              key={side}
              className={side ? "uq-with" : "uq-without"}
              style={{
                clipPath: side
                  ? `inset(0 0 0 ${position}%)`
                  : `inset(0 ${100 - position}% 0 0)`,
              }}
            >
              <h3>{modes[side * 2]}</h3>
              {comparisons.map(pair => {
                const { title, detail, icon: Icon } = pair[side];
                return (
                  <div className="uq-pair" key={title}>
                    <strong>
                      <i>
                        <Icon size={21} aria-hidden="true" />
                      </i>
                      {title}
                    </strong>
                    <span>{detail}</span>
                  </div>
                );
              })}
            </div>
          ))}
          <div
            aria-hidden="true"
            className="uq-divider"
            style={{ left: `${position}%` }}
          >
            <ArrowLeftRight size={21} />
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={position}
            onChange={e => setPosition(e.target.valueAsNumber)}
            aria-label="Compare workflows"
            aria-valuetext={`${position}% without UtilityQ, ${100 - position}% with UtilityQ`}
          />
        </div>
        <div
          className="uq-compare-modes"
          role="group"
          aria-label="Comparison view"
        >
          {modes.map((mode, i) => (
            <button
              key={mode}
              type="button"
              aria-pressed={position === 100 - i * 50}
              onClick={() => setPosition(100 - i * 50)}
            >
              {mode}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
