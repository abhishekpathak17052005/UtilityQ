import { useEffect, useRef, useState } from "react";
import {
  Users,
  Clock,
  FolderKanban,
  Receipt,
  FileText,
  Wallet,
  ChevronRight,
  Pause,
  Play,
} from "lucide-react";
import { BrandMark } from "./BrandMark";
import { PRODUCT_NAME } from "@/lib/brand";

const modules = [
  {
    title: "Consultants",
    label: "Team capacity",
    icon: Users,
    color: "#007c5f",
    detail:
      "Check available hours and utilization before assigning consultants to client work.",
  },
  {
    title: "Projects",
    label: "Clients & retainers",
    icon: FolderKanban,
    color: "#3863cb",
    detail:
      "Track project budgets and see how many hours remain on each client retainer.",
  },
  {
    title: "Timesheets",
    label: "Hours & approvals",
    icon: Clock,
    color: "#7951c6",
    detail:
      "Log billable and internal hours, then submit the week to a manager for review.",
  },
  {
    title: "Expenses",
    label: "Reimbursements",
    icon: Receipt,
    color: "#b66212",
    detail:
      "Submit project expenses for finance to review and track their approval status.",
  },
  {
    title: "Invoices",
    label: "Multi-currency billing",
    icon: FileText,
    color: "#087c96",
    detail:
      "Create client invoices in INR, USD, EUR or GBP and track the amount due in each currency.",
  },
  {
    title: "Payments",
    label: "Collections",
    icon: Wallet,
    color: "#007c50",
    detail:
      "Record each payment against its invoice and see the remaining balance after a partial payment.",
  },
];

// Render the complete wave on first paint, independently of motion or pointer input.
const strands = Array.from(
  { length: 72 },
  (_, i) =>
    `M-20 ${110 + i * 5} C220 ${112 + i * 6} 255 ${635 - i * 3} 705 558 S1120 ${75 + i * 7} 1460 ${175 + i * 3.8}`
);
const wave = strands.join(" ");

export function FlowLines() {
  const waves = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const layer = waves.current;
    const hero = layer?.parentElement;
    if (!layer || !hero) return;
    const motion = window.matchMedia(
      "(pointer: fine) and (prefers-reduced-motion: no-preference)"
    );
    let frame = 0,
      x = 0,
      y = 0,
      targetX = 0,
      targetY = 0;
    const move = () => {
      x += (targetX - x) * 0.14;
      y += (targetY - y) * 0.14;
      const settled = Math.abs(x - targetX) + Math.abs(y - targetY) < 0.05;
      layer.style.transform = `translate3d(${settled ? targetX : x}px,${settled ? targetY : y}px,0)`;
      frame = settled ? 0 : requestAnimationFrame(move);
    };
    const follow = (event: PointerEvent) => {
      if (!motion.matches || event.pointerType !== "mouse") return;
      targetX = (event.clientX / window.innerWidth - 0.5) * 24;
      targetY = (event.clientY / window.innerHeight - 0.5) * 30;
      if (!frame) frame = requestAnimationFrame(move);
    };
    const reset = () => {
      targetX = targetY = 0;
      if (motion.matches) {
        if (!frame) frame = requestAnimationFrame(move);
      } else {
        cancelAnimationFrame(frame);
        frame = x = y = 0;
        layer.style.removeProperty("transform");
      }
    };
    hero.addEventListener("pointermove", follow, { passive: true });
    hero.addEventListener("pointerleave", reset);
    motion.addEventListener("change", reset);
    return () => {
      cancelAnimationFrame(frame);
      hero.removeEventListener("pointermove", follow);
      hero.removeEventListener("pointerleave", reset);
      motion.removeEventListener("change", reset);
    };
  }, []);
  return (
    <div ref={waves} className="uq-flow" aria-hidden="true">
      <svg
        viewBox="0 0 1440 680"
        preserveAspectRatio="none"
        width="100%"
        height="100%"
      >
        <path
          d={wave}
          fill="none"
          stroke="#079c78"
          strokeWidth="1"
          opacity=".5"
        />
      </svg>
      <svg
        className="uq-lights"
        viewBox="0 0 1440 680"
        preserveAspectRatio="none"
        width="100%"
        height="100%"
        fill="white"
        stroke="#009672"
        strokeWidth="1.6"
      >
        {[3, 12, 21, 30, 39, 48, 57, 66].map((line, i) => (
          <circle key={line} r="3">
            <animateMotion
              path={strands[line]}
              begin={`-${i * 1.75}s`}
              dur="14s"
              repeatCount="indefinite"
            />
          </circle>
        ))}
      </svg>
    </div>
  );
}

const branches = [
  "M500 134 H439 Q411 134 411 106 V72 Q411 44 383 44 H305",
  "M500 156 H240",
  "M500 178 H439 Q411 178 411 206 V240 Q411 268 383 268 H305",
];

export function WorkspacePreview() {
  const section = useRef<HTMLElement>(null);
  const [selected, setSelected] = useState(0);
  const [visible, setVisible] = useState(false);
  const [paused, setPaused] = useState(true);
  const [hovering, setHovering] = useState(false);
  const running = visible && !paused && !hovering;
  const active = modules[selected];

  useEffect(() => {
    const preview = section.current;
    if (!preview) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    setPaused(motion.matches);
    const stop = () => setPaused(true);
    let inView = false;
    const update = () => setVisible(inView && !document.hidden);
    const observer = new IntersectionObserver(
      ([entry]) => {
        inView = entry.intersectionRatio >= 0.5;
        update();
      },
      { threshold: 0.5 }
    );
    observer.observe(preview);
    document.addEventListener("visibilitychange", update);
    motion.addEventListener("change", stop);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", update);
      motion.removeEventListener("change", stop);
    };
  }, []);

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => {
      setSelected(index => (index + 1) % modules.length);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [running]);

  return (
    <section
      ref={section}
      className="uq-network"
      aria-labelledby="uq-modules-title"
      data-running={running}
    >
      <h2 id="uq-modules-title">
        One platform. <em>Six connected modules.</em>
      </h2>
      <div className="uq-map">
        <svg
          aria-hidden="true"
          className="uq-wires"
          viewBox="0 0 1000 312"
          preserveAspectRatio="none"
        >
          {modules.map(({ title }, index) => (
            <g
              key={title}
              transform={
                index >= 3 ? "translate(1000 0) scale(-1 1)" : undefined
              }
              className={selected === index ? "is-current" : undefined}
            >
              <path d={branches[index % 3]} />
              {selected === index && (
                <path
                  className="uq-pulse"
                  d={branches[index % 3]}
                  pathLength="100"
                />
              )}
            </g>
          ))}
        </svg>
        <div className="uq-hub" aria-hidden="true">
          <div>
            <BrandMark />
            <strong>{PRODUCT_NAME}</strong>
          </div>
        </div>
        {modules.map(({ title, label, icon: Icon, color }, index) => (
          <button
            type="button"
            key={title}
            aria-pressed={selected === index}
            aria-controls="uq-description"
            className="uq-node"
            onPointerEnter={event => {
              if (event.pointerType === "mouse") setHovering(true);
            }}
            onPointerLeave={() => setHovering(false)}
            onFocus={() => setPaused(true)}
            onClick={() => {
              setPaused(true);
              setSelected(index);
            }}
          >
            <span style={{ color }}>
              <Icon size={23} strokeWidth={1.8} />
            </span>
            <span>
              <strong>{title}</strong>
              <small>{label}</small>
            </span>
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        ))}
      </div>
      <p
        id="uq-description"
        aria-live={paused ? "polite" : "off"}
        aria-atomic="true"
      >
        <span key={active.title}>
          <strong>{active.title}</strong>
          {active.detail}
        </span>
      </p>
      <div className="uq-tour">
        {modules.map(({ title }, i) => (
          <span key={title} aria-hidden="true" data-current={i === selected} />
        ))}
        <button
          type="button"
          onClick={() => setPaused(value => !value)}
          aria-label={paused ? "Play module tour" : "Pause module tour"}
        >
          {paused ? <Play size={15} /> : <Pause size={15} />}
        </button>
      </div>
    </section>
  );
}
