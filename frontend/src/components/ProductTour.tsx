import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  CirclePlay,
  Pause,
  Play,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import "./ProductTour.css";

const scenes = [
  {
    screen: 6,
    focus: [59, 14, 39, 28],
    label: "Onboarding",
    title: "Add a new hire",
    copy: "After hiring Maya Chen, add her employee code, name and work email to the consultant directory.",
  },
  {
    screen: 6,
    focus: [59, 42, 39, 27],
    label: "Rate and hours",
    title: "Set capacity and billing rate",
    copy: "Maya starts on 14 December. Set her weekly capacity to 40 hours and her client billing rate to $150 per hour.",
  },
  {
    screen: 1,
    focus: [22, 88, 75, 7],
    label: "Consultants",
    title: "Check the team directory",
    copy: "Find Maya in Consultants. Her profile shows her role, department and contracted hours per week.",
  },
  {
    screen: 9,
    focus: [22, 57, 75, 10],
    label: "Clients",
    title: "Set up the client",
    copy: "Add Atlas Digital to Clients and choose USD as its default billing currency.",
  },
  {
    screen: 0,
    focus: [22, 56, 75, 9],
    label: "Projects",
    title: "Start a client project",
    copy: "Create the Transformation program under Atlas Digital. Set the project to Active and confirm USD billing.",
  },
  {
    screen: 7,
    focus: [22, 87, 75, 9],
    label: "Project setup",
    title: "Assign work to Maya",
    copy: "In Maya's weekly grid, choose Add Project Row. Select Atlas Digital, the project and Billable, then add it to the grid.",
  },
  {
    screen: 8,
    focus: [22, 11, 75, 16],
    label: "Attendance",
    title: "Start the first shift",
    copy: "Maya selects Sign in to shift when work begins. Signing off at the end of the day completes her attendance record.",
  },
  {
    screen: 2,
    focus: [22, 56, 75, 17],
    label: "Weekly hours",
    title: "Submit 32 billable hours",
    copy: "The manager logs Maya's project hours across five days and submits the week. She used 32 of 40 hours, or 80% of capacity.",
  },
  {
    screen: 3,
    focus: [22, 69, 75, 30],
    label: "Review",
    title: "Approve the time entries",
    copy: "The reviewer checks each day's work and hours. All five entries are approved for billing.",
  },
  {
    screen: 4,
    focus: [22, 75, 75, 10],
    label: "Invoicing",
    title: "Send the $4,800 invoice",
    copy: "Finance generates an invoice from approved time. At $150 per hour, Maya's 32 hours total $4,800.",
  },
  {
    screen: 10,
    focus: [34, 26, 32, 47],
    label: "Payment",
    title: "Record the bank transfer",
    copy: "After verifying the transfer, enter the payment date, amount and bank reference. Check the details before confirming.",
  },
  {
    screen: 5,
    focus: [22, 38, 75, 14],
    label: "Reconciliation",
    title: "Confirm the balance is zero",
    copy: "The invoice now shows Paid. Finance can see $4,800 collected and no outstanding balance for Atlas Digital.",
  },
];
const duration = 90000;
const interval = duration / scenes.length;

export function ProductTour() {
  const [zoom, setZoom] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const [playing, setPlaying] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const index = Math.min(scenes.length - 1, Math.floor(elapsed / interval));
  const scene = scenes[index];
  const [opened, setOpened] = useState(false);
  const [readyScreen, setReadyScreen] = useState<number | null>(null);
  const loaded = useRef(new Map<number, Promise<void>>());
  function preload(screen: number) {
    let pending = loaded.current.get(screen);
    if (!pending) {
      pending = new Promise<void>((resolve, reject) => {
        const image = new Image();
        image.onload = () => image.decode().then(resolve, resolve);
        image.onerror = () => {
          loaded.current.delete(screen);
          reject(new Error("Tour image could not load"));
        };
        image.src = `/tour/${screen}.webp`;
      });
      loaded.current.set(screen, pending);
    }
    return pending;
  }
  useEffect(() => {
    const start = () => {
      void preload(scenes[0].screen).catch(() => {});
      if (scenes[1]) void preload(scenes[1].screen).catch(() => {});
    };
    const idle = (
      window as Window & {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
        cancelIdleCallback?: (id: number) => void;
      }
    );
    if (idle.requestIdleCallback) {
      const id = idle.requestIdleCallback(start, { timeout: 600 });
      return () => idle.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(start, 200);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (!opened) return;
    let cancelled = false;
    void preload(scene.screen)
      .then(() => {
        if (cancelled) return;
        setReadyScreen(scene.screen);
        // Preload all remaining unique tour screenshots in background for instant stepping
        const seen = new Set<number>([scene.screen]);
        for (const item of scenes) {
          if (!seen.has(item.screen)) {
            seen.add(item.screen);
            void preload(item.screen).catch(() => {});
          }
        }
      })
      .catch(() => {
        if (!cancelled) setPlaying(false);
      });
    return () => {
      cancelled = true;
    };
  }, [opened, index, scene.screen]);
  function jump(step: number) {
    setElapsed(step * interval);
  }
  useEffect(() => {
    if (!playing || readyScreen !== scene.screen) return;
    let last = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      const delta = now - last;
      last = now;
      setElapsed(t => Math.min(duration, t + delta));
    }, 100);
    const pause = () => {
      if (document.hidden) setPlaying(false);
    };
    document.addEventListener("visibilitychange", pause);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", pause);
    };
  }, [playing, readyScreen, scene.screen]);
  useEffect(() => {
    if (elapsed >= duration) setPlaying(false);
  }, [elapsed]);
  const finished = elapsed >= duration;
  return (
    <>
      <button
        type="button"
        className="uq-tag ut-start"
        aria-haspopup="dialog"
        onPointerEnter={() => void preload(scenes[0].screen).catch(() => {})}
        onFocus={() => void preload(scenes[0].screen).catch(() => {})}
        onClick={() => {
          jump(0);
          setOpened(true);
          dialog.current?.showModal();
          setPlaying(true);
        }}
      >
        <CirclePlay size={17} />
        Take a 90-second tour
      </button>
      <dialog
        ref={dialog}
        className="ut-dialog"
        aria-label="UtilityQ product tour"
        onClose={() => {
          setPlaying(false);
          setOpened(false);
          setZoom(false);
        }}
        onKeyDown={e => {
          if (zoom) return;
          if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
            e.preventDefault();
            jump(
              Math.max(
                0,
                Math.min(
                  scenes.length - 1,
                  index + (e.key === "ArrowRight" ? 1 : -1)
                )
              )
            );
          }
        }}
      >
        <div className="ut-layout" data-zoom={zoom}>
          <div className="ut-screen">
            <div className="ut-caption">
              Sample data &middot; {scene.label}
              <button
                onClick={() => {
                  setZoom(!zoom);
                  setPlaying(false);
                }}
              >
                {zoom ? <ZoomOut size={17} /> : <ZoomIn size={17} />}
                {zoom ? "Back to tour" : "Zoom in"}
              </button>
            </div>
            <div
              className="ut-scroll"
              tabIndex={zoom ? 0 : -1}
              ref={node => {
                if (node && zoom) {
                  node.scrollLeft =
                    (scene.focus[0] + scene.focus[2] / 2) * 13.6 -
                    node.clientWidth / 2;
                  node.scrollTop =
                    (scene.focus[1] + scene.focus[3] / 2) * 9 -
                    node.clientHeight / 2;
                }
              }}
            >
              <div className="ut-frame">
                <img
                  src={`/tour/${scene.screen}.webp`}
                  width={1360}
                  height={900}
                  decoding="async"
                  fetchPriority="high"
                  onLoad={() => setReadyScreen(scene.screen)}
                  alt={`UtilityQ ${scene.label} screen with sample records for Atlas Digital`}
                />
                {!zoom && (
                  <span
                    aria-hidden="true"
                    style={{
                      left: scene.focus[0] + "%",
                      top: scene.focus[1] + "%",
                      width: scene.focus[2] + "%",
                      height: scene.focus[3] + "%",
                    }}
                  />
                )}
              </div>
            </div>
          </div>
          <div className="ut-guide">
            <div className="ut-top">
              Step {index + 1} of {scenes.length}
              <button
                aria-label="Close tour"
                onClick={() => dialog.current?.close()}
              >
                <X size={20} />
              </button>
            </div>
            <div aria-live="polite" aria-atomic="true">
              <h2>{scene.title}</h2>
              <p>{scene.copy}</p>
            </div>
            <div className="ut-time">
              <button
                aria-label={
                  finished
                    ? "Replay tour"
                    : playing
                      ? "Pause tour"
                      : "Resume tour"
                }
                onClick={() => {
                  if (finished) jump(0);
                  setPlaying(!playing);
                }}
              >
                {playing ? <Pause size={16} /> : <Play size={16} />}
              </button>
              <progress
                max={duration}
                value={elapsed}
                aria-label="Tour progress"
              />
              {Math.floor(elapsed / 1000)} / 90 s
            </div>
            <div className="ut-actions">
              <button disabled={!index} onClick={() => jump(index - 1)}>
                Back
              </button>
              <button
                className="ut-next"
                onClick={() =>
                  index === scenes.length - 1
                    ? dialog.current?.close()
                    : jump(index + 1)
                }
              >
                {index === scenes.length - 1 ? "Finish" : "Next"}{" "}
                <ArrowRight size={16} />
              </button>
            </div>
            <small>
              Use arrow keys to move between steps. Esc closes the tour.
            </small>
          </div>
        </div>
      </dialog>
    </>
  );
}
