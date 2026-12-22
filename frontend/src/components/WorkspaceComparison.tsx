import { useState } from "react";
import {
  ArrowLeftRight,
  FileSpreadsheet,
  Mail,
  FileText,
  CheckCircle2,
  FolderKanban,
  Clock3,
  Receipt,
  Users,
} from "lucide-react";
import { BrandMark } from "./BrandMark";

function Desk() {
  return (
    <div className="uq-desk">
      <div>
        <FileSpreadsheet />
        Hours.xlsx
      </div>
      <div>
        <Mail />
        Are the hours approved?
      </div>
      <div>Check Asha&apos;s availability!</div>
      <div>
        <FileText />
        Draft.pdf
      </div>
    </div>
  );
}
function Project() {
  return (
    <div className="uq-example">
      <strong>
        <FolderKanban />
        Atlas Digital
      </strong>
      <p>
        <Users />
        Asha Patel<b>32 / 40 h</b>
      </p>
      <div className="uq-allocation" />
      <p>
        <Clock3 />
        Timesheet
        <b>
          <CheckCircle2 />
          Approved
        </b>
      </p>
      <p>
        <Receipt />
        Invoice<b>&#8377;96,000</b>
      </p>
    </div>
  );
}
const modes = ["Without UtilityQ", "Side by side", "With UtilityQ"];
export function WorkspaceComparison() {
  const [position, setPosition] = useState(50);
  const [animate, setAnimate] = useState(false);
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
            Drag the divider to compare two ways of managing the same sample
            project.
          </p>
        </div>
        <div className="uq-split" data-animate={animate}>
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
              <div className="uq-scene">
                <h3>
                  {side === 1 && <BrandMark className="uq-mini-brand" />}
                  {modes[side * 2]}
                </h3>
                {side ? <Project /> : <Desk />}
              </div>
              <div className="uq-story">
                {side ? (
                  <>
                    <strong>One project, one record.</strong>See Asha&apos;s
                    workload, review her timesheet and bill 32 approved hours at
                    &#8377;3,000 per hour.
                  </>
                ) : (
                  <>
                    <strong>Which version is final?</strong>Check the
                    spreadsheet, find the approval email and copy the hours into
                    a separate invoice.
                  </>
                )}
              </div>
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
            onChange={e => {
              setAnimate(false);
              setPosition(e.target.valueAsNumber);
            }}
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
              onClick={() => {
                setAnimate(true);
                setPosition(100 - i * 50);
              }}
            >
              {mode}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
