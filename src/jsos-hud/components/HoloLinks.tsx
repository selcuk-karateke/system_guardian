import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { DashboardState } from '../data/types';

/**
 * One floating panel of the hologram view: its place in the arc (.holo-card, set per position in
 * CSS), the projection from the ring at start (.holo-in) and the gentle floating (.holo-float).
 */
export function HoloCard({ children }: { children: ReactNode }) {
  return (
    <div className="holo-card">
      <div className="holo-in">
        <div className="holo-float">{children}</div>
      </div>
    </div>
  );
}

/**
 * What changes on each panel, in the panels' order (left: agents, devices; right: feed, timeline;
 * below: memory, LLMs, commands). A change sends light along that trace.
 */
export function holoSignals(s: DashboardState): string[] {
  return [
    `${s.lanesRunning}`,
    s.nodes.map((n) => n.status).join('|'),
    s.feed[0]?.id ?? '',
    s.timeline.map((t) => `${t.id}:${t.status}`).join('|'),
    `${s.memory.memories}|${s.memory.activeSessions}`,
    s.llms.map((l) => l.status).join('|'),
    '',
  ];
}

interface Trace {
  d: string;
  x1: number;
  y1: number;
  ex: number;
  ey: number;
}

/** The ring's outer edge as a share of the core panel's height (see .core-hit). */
const RING = 0.37;
/** Now and then a trace lights up on its own, so the view never looks frozen. */
const IDLE_MS = 6500;

/**
 * Hologram view: traces of light from each floating panel to the KIBO ring (a straight run out
 * of the panel, then a bend towards the ring), with a light running along a trace whenever that
 * panel's data changes. Positions follow the panels as they move or resize.
 */
export function HoloLinks({ host, signals }: { host: React.RefObject<HTMLElement | null>; signals: string[] }) {
  const [traces, setTraces] = useState<Trace[]>([]);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [pulses, setPulses] = useState<number[]>([]);
  const prev = useRef<string[] | null>(null);
  const raf = useRef(0);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const measure = () => {
      const box = el.getBoundingClientRect();
      const core = el.querySelector<HTMLElement>('.core-panel')?.getBoundingClientRect();
      if (!core || !box.width) return;
      // Everything in the element's own (unscaled) pixels.
      const k = el.offsetWidth / box.width;
      const cx = (core.left + core.width / 2 - box.left) * k;
      const cy = (core.top + core.height / 2 - box.top) * k;
      const r = core.height * RING * k;
      // Traces from the bottom row pass beside the side panels, not through them.
      const edge = (side: string, pick: (b: DOMRect) => number, fallback: number) => {
        const xs = [...el.querySelectorAll<HTMLElement>(`.holo-col.${side} .holo-card`)].map((c) => pick(c.getBoundingClientRect()));
        return xs.length ? xs.reduce((a, b) => (side === 'is-left' ? Math.max(a, b) : Math.min(a, b))) : fallback;
      };
      const leftEdge = (edge('is-left', (b) => b.right, box.left) - box.left) * k + 18;
      const rightEdge = (edge('is-right', (b) => b.left, box.right) - box.left) * k - 18;
      const next: Trace[] = [];
      el.querySelectorAll<HTMLElement>('.holo-card').forEach((card) => {
        const b = card.getBoundingClientRect();
        const below = card.closest('.holo-row') !== null;
        const left = !below && card.closest('.is-left') !== null;
        const x1 = (below ? b.left + b.width / 2 - box.left : left ? b.right - box.left : b.left - box.left) * k;
        const y1 = (below ? b.top - box.top : b.top + b.height / 2 - box.top) * k;
        // A bottom panel under a side panel first runs sideways through the gap above the row.
        const xg = below ? Math.min(Math.max(x1, leftEdge), rightEdge) : x1;
        const yg = y1 - 14;
        const dx = xg - cx;
        const dy = (xg !== x1 ? yg : y1) - cy;
        const dist = Math.hypot(dx, dy) || 1;
        const x2 = cx + (dx / dist) * r;
        const y2 = cy + (dy / dist) * r;
        const f = (n: number) => n.toFixed(1);
        if (xg !== x1) {
          next.push({ d: `M${f(x1)} ${f(y1)} L${f(x1)} ${f(yg)} L${f(xg)} ${f(yg)} L${f(x2)} ${f(y2)}`, x1, y1, ex: xg, ey: yg });
          return;
        }
        // A straight run out of the panel, then the bend towards the ring.
        const ex = below ? x1 : x1 + (x2 - x1) * 0.4;
        const ey = below ? y1 + (y2 - y1) * 0.4 : y1;
        next.push({ d: `M${f(x1)} ${f(y1)} L${f(ex)} ${f(ey)} L${f(x2)} ${f(y2)}`, x1, y1, ex, ey });
      });
      setSize({ w: el.offsetWidth, h: el.offsetHeight });
      setTraces(next);
    };
    const schedule = () => {
      cancelAnimationFrame(raf.current);
      raf.current = requestAnimationFrame(measure);
    };
    schedule();
    const ro = new ResizeObserver(schedule);
    ro.observe(el);
    el.querySelectorAll('.holo-card, .core-panel').forEach((c) => ro.observe(c));
    // Panels float and fly in at start; follow them.
    const t = window.setInterval(schedule, 1200);
    return () => {
      cancelAnimationFrame(raf.current);
      ro.disconnect();
      window.clearInterval(t);
    };
  }, [host]);

  // Light runs along the trace of a panel whose data just changed.
  const key = signals.join('\u0001');
  useEffect(() => {
    const before = prev.current;
    prev.current = signals;
    if (!before) return;
    setPulses((p) => signals.map((s, i) => (s !== before[i] ? (p[i] ?? 0) + 1 : (p[i] ?? 0))));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    const t = window.setInterval(() => {
      setPulses((p) => {
        const i = Math.floor(Math.random() * Math.max(1, signals.length));
        const next = [...p];
        next[i] = (next[i] ?? 0) + 1;
        return next;
      });
    }, IDLE_MS);
    return () => window.clearInterval(t);
  }, [signals.length]);

  return (
    <svg className="holo-links" viewBox={`0 0 ${size.w || 1} ${size.h || 1}`} aria-hidden="true">
      {traces.map((t, i) => (
        <g key={i}>
          <path d={t.d} className="holo-line" />
          {(pulses[i] ?? 0) > 0 && <path key={`p${pulses[i]}`} d={t.d} pathLength={100} className="holo-pulse" />}
          <circle cx={t.ex} cy={t.ey} r={1.8} className="holo-joint" />
          <circle cx={t.x1} cy={t.y1} r={2.6} className="holo-node" />
        </g>
      ))}
    </svg>
  );
}
