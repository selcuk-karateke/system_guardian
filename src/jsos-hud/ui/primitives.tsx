import { useMemo, type CSSProperties, type ReactNode } from 'react';
import type { Tone } from '../data/types';
import { pseudo } from './random';
import { useT } from './settings';

export function Panel({
  title,
  right,
  className = '',
  href,
  children,
}: {
  title?: string;
  right?: ReactNode;
  className?: string;
  /** The page behind this panel: the title becomes a link to it. */
  href?: string;
  children: ReactNode;
}) {
  const t = useT();
  return (
    <section className={`panel ${className}`}>
      <span className="corner tl" />
      <span className="corner tr" />
      <span className="corner bl" />
      <span className="corner br" />
      {title && (
        <header className="panel-head">
          {href ? (
            <a className="panel-title-link" href={href} title={t(`${title} öffnen`, `Open ${title}`)}>
              <h2>{title}</h2>
              <span aria-hidden="true">›</span>
            </a>
          ) : (
            <h2>{title}</h2>
          )}
          {right}
        </header>
      )}
      <div className="panel-body">{children}</div>
    </section>
  );
}

export function IconBox({ tone, children, size = 30 }: { tone: Tone; children: ReactNode; size?: number }) {
  return (
    <span className={`icon-box tone-${tone}`} style={{ width: size, height: size }}>
      {children}
    </span>
  );
}

/** Mirrored bar waveform, animated purely with CSS so dozens of them stay cheap. */
export function Waveform({
  bars = 28,
  active = true,
  tone = 'cyan',
  height = 28,
  seed = 1,
  className = '',
}: {
  bars?: number;
  active?: boolean;
  tone?: Tone;
  height?: number;
  seed?: number;
  className?: string;
}) {
  const items = useMemo(
    () =>
      Array.from({ length: bars }, (_, i) => ({
        dur: 0.45 + pseudo(seed * 97 + i * 13) * 0.75,
        delay: -pseudo(seed * 53 + i * 29) * 1.4,
        peak: 0.3 + pseudo(seed * 31 + i * 7) * 0.7,
      })),
    [bars, seed],
  );
  return (
    <div className={`wave tone-${tone} ${active ? 'on' : 'off'} ${className}`} style={{ height }}>
      {items.map((b, i) => (
        <span
          key={i}
          style={
            {
              animationDuration: `${b.dur}s`,
              animationDelay: `${b.delay}s`,
              '--peak': b.peak,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}

export function RingGauge({ label, value, tone }: { label: string; value: number; tone: Tone }) {
  const r = 38;
  const c = 2 * Math.PI * r;
  return (
    <div className={`gauge tone-${tone}`}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r="47" className="gauge-ticks" />
        <circle cx="50" cy="50" r={r} className="gauge-track" />
        <circle
          cx="50"
          cy="50"
          r={r}
          className="gauge-value"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - value / 100)}
          transform="rotate(-90 50 50)"
        />
      </svg>
      <div className="gauge-label">
        <span>{label}</span>
        <strong>{Math.round(value)}%</strong>
      </div>
    </div>
  );
}

export function StatusDot({ tone, pulse = false }: { tone: Tone; pulse?: boolean }) {
  return <span className={`dot tone-${tone} ${pulse ? 'pulse' : ''}`} />;
}
