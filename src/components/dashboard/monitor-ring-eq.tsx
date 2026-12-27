"use client";

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
} from "react";
import {
  applyCanvasBox,
  eqPadFor,
  measureSquareLayout,
} from "@/lib/geo/globe-overlay-layout";

export type MonitorRingEqHandle = {
  /** Draw radial EQ bars; values are 0..1 per band. */
  draw: (spectrum: Float32Array) => void;
  clear: () => void;
};

type AmpelStatus = "healthy" | "warning" | "critical";

type Props = {
  /** Match monitor wall Ampel — cyan / amber / red. */
  status?: AmpelStatus;
};

/** Same tokens as monitor.css --hud-cyan / --warn / --crit */
const AMPEL_RGB: Record<AmpelStatus, string> = {
  healthy: "34 211 238",
  warning: "251 191 36",
  critical: "248 113 113",
};

/** Soft max stretch outside the globe rim. */
const MAX_LEN_FRAC = 0.16;
/** Quiet bands still show a hairline stub. */
const FLOOR_FRAC = 0.12;
/** Push mid levels so the EQ kicks harder. */
const GAIN = 1.55;

/**
 * Subtle circular EQ — marker-like rays, Ampel-colored.
 * Same square+px layout helper as globe rays (DPR-safe).
 */
export const MonitorRingEq = forwardRef<MonitorRingEqHandle, Props>(
  function MonitorRingEq({ status = "healthy" }, ref) {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const statusRef = useRef(status);
    const lastCssRef = useRef(0);
    statusRef.current = status;

    useImperativeHandle(ref, () => ({
      draw(spectrum: Float32Array) {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const parent = canvas.parentElement;
        if (!parent) return;

        const layout = measureSquareLayout(parent, lastCssRef.current);
        lastCssRef.current = layout.css;
        const { css: rings, ox, oy, dpr } = layout;
        const pad = eqPadFor(rings);
        const full = rings + pad * 2;
        const px = Math.max(1, Math.round(full * dpr));

        if (canvas.width !== px || canvas.height !== px) {
          canvas.width = px;
          canvas.height = px;
        }
        applyCanvasBox(canvas, ox - pad, oy - pad, full, full);

        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, px, px);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        const half = spectrum.length;
        if (half < 2) return;
        const bars = half * 2;
        const rgb = AMPEL_RGB[statusRef.current] ?? AMPEL_RGB.healthy;
        const cx = pad + rings / 2;
        const cy = pad + rings / 2;
        const rInner = rings * 0.42;
        const maxLen = rings * MAX_LEN_FRAC;
        const step = (Math.PI * 2) / bars;
        const lineW = Math.max(1.1, (rings / 520) * 1.6);

        const sample = (si: number) => {
          const i = Math.max(0, Math.min(half - 1, si));
          const a = spectrum[Math.max(0, i - 1)] ?? 0;
          const b = spectrum[i] ?? 0;
          const c = spectrum[Math.min(half - 1, i + 1)] ?? 0;
          return Math.min(1, a * 0.15 + b * 0.7 + c * 0.15);
        };

        ctx.lineCap = "round";

        for (let i = 0; i < bars; i++) {
          const si = Math.min(i, bars - i);
          const raw = sample(si);
          const v = Math.min(1, Math.max(FLOOR_FRAC, raw * GAIN));

          const ang = -Math.PI / 2 + i * step;
          const cos = Math.cos(ang);
          const sin = Math.sin(ang);
          const len = v * maxLen;
          if (len < 0.8) continue;

          const x0 = cx + cos * rInner;
          const y0 = cy + sin * rInner;
          const x1 = cx + cos * (rInner + len);
          const y1 = cy + sin * (rInner + len);
          const alpha = 0.14 + v * 0.28;

          ctx.strokeStyle = `rgb(${rgb} / ${alpha * 0.28})`;
          ctx.lineWidth = lineW * 2.2;
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
          ctx.stroke();

          const grad = ctx.createLinearGradient(x0, y0, x1, y1);
          grad.addColorStop(0, `rgb(${rgb} / ${alpha * 0.7})`);
          grad.addColorStop(0.35, `rgb(${rgb} / ${alpha * 0.38})`);
          grad.addColorStop(0.7, `rgb(${rgb} / ${alpha * 0.12})`);
          grad.addColorStop(1, `rgb(${rgb} / 0)`);
          ctx.strokeStyle = grad;
          ctx.lineWidth = lineW;
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
          ctx.stroke();
        }
      },
      clear() {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      },
    }));

    useEffect(() => {
      return () => {
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext("2d");
        if (canvas && ctx) {
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.clearRect(0, 0, canvas.width, canvas.height);
        }
      };
    }, []);

    return (
      <canvas ref={canvasRef} className="monitor-hud-ring-eq" aria-hidden />
    );
  },
);
