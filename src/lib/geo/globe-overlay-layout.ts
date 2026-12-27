/**
 * Shared layout for Globus land / rays / EQ overlays.
 * High DPR (e.g. 1280×720 @3×) must never rely on canvas intrinsic size
 * or %-inset — set bitmap + CSS box from the same rounded numbers.
 */

import { GLOBE_RAY_PAD_FRAC } from "@/lib/geo/globe-altitude";

export const GLOBE_EQ_PAD_FRAC = 0.22;

/** Cap fill-rate; keep CSS-px math identical across overlays. */
export function globeOverlayDpr(): number {
  return Math.min(window.devicePixelRatio || 1, 1.5);
}

export function globeOverlayPad(css: number, frac: number): number {
  return Math.max(1, Math.round(css * frac));
}

export type GlobeSquareLayout = {
  /** Square edge in CSS px (min of box). */
  css: number;
  /** Offset inside parent to center the square. */
  ox: number;
  oy: number;
  dpr: number;
  /** Land bitmap edge. */
  landPx: number;
};

/** Measure a square working area inside `el` (globe wrap or rings). */
export function measureSquareLayout(
  el: HTMLElement,
  prevCss = 0,
): GlobeSquareLayout {
  const dpr = globeOverlayDpr();
  const rawW = el.clientWidth || el.offsetWidth || 1;
  const rawH = el.clientHeight || el.offsetHeight || 1;
  const raw = Math.min(rawW, rawH);
  const css =
    prevCss > 0 && Math.abs(raw - prevCss) < 1.5 ? prevCss : Math.round(raw);
  const ox = Math.round(((el.clientWidth || css) - css) / 2);
  const oy = Math.round(((el.clientHeight || css) - css) / 2);
  const landPx = Math.max(1, Math.round(css * dpr));
  return { css, ox, oy, dpr, landPx };
}

/** Pin an absolutely positioned canvas to a CSS-px box (after bitmap resize). */
export function applyCanvasBox(
  el: HTMLCanvasElement,
  left: number,
  top: number,
  width: number,
  height: number,
): void {
  el.style.left = `${left}px`;
  el.style.top = `${top}px`;
  el.style.width = `${width}px`;
  el.style.height = `${height}px`;
}

export function rayPadFor(css: number): number {
  return globeOverlayPad(css, GLOBE_RAY_PAD_FRAC);
}

export function eqPadFor(css: number): number {
  return globeOverlayPad(css, GLOBE_EQ_PAD_FRAC);
}
