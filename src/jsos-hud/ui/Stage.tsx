import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';

export const DESIGN_W = 1920;
export const DESIGN_H = 1080;
const compactViewport = window.matchMedia('(max-width: 900px)');
const observeWidth = (notify: () => void) => {
  compactViewport.addEventListener('change', notify);
  return () => compactViewport.removeEventListener('change', notify);
};

export function useCompactViewport() {
  return useSyncExternalStore(observeWidth, () => compactViewport.matches);
}

interface Box {
  scale: number;
  w: number;
  h: number;
}

/**
 * Scales the HUD so the 1920×1080 design always fits, then stretches the stage to
 * fill the rest of the window, so wider or taller screens grow the panels instead
 * of showing empty borders.
 */
export function Stage({ children, compact }: { children: ReactNode; compact: boolean }) {
  const [box, setBox] = useState<Box>({ scale: 1, w: DESIGN_W, h: DESIGN_H });

  useEffect(() => {
    if (compact) return;
    const fit = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const scale = Math.min(vw / DESIGN_W, vh / DESIGN_H);
      setBox({ scale, w: vw / scale, h: vh / scale });
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [compact]);

  return (
    <div className="stage-wrap">
      <div className={compact ? 'stage compact' : 'stage'} style={compact ? undefined : { width: box.w, height: box.h, transform: `scale(${box.scale})` }}>
        {children}
      </div>
    </div>
  );
}
