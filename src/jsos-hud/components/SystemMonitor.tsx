import type { ReactNode } from 'react';
import { useState } from 'react';
import { useApi } from '../data/api';
import type { SystemStats, Tone } from '../data/types';
import { num } from '../ui/format';
import { Popover } from '../ui/Popover';
import { tr, useT } from '../ui/settings';

type Part = 'cpu' | 'ram' | 'disk';
type Point = { at: number; value: number };

interface Proc {
  name: string;
  user: string;
  cpu?: number;
  bytes?: number;
}

/** Totals and curves for the rings and cards (GET api/system/summary). */
interface SystemSummary {
  cores: number;
  memory: { total?: number; used?: number };
  disk: { mount: string; total: number; free: number; used: number; usedDeltaBytes?: number | null } | null;
  uptimeSec?: number;
  cpu: Point[];
  ram: Point[];
  diskUsed: Point[];
}

/** One part in detail (GET api/system?part=). */
interface SystemPart {
  host: string;
  uptimeSec: number;
  cpu?: { pct?: number; cores: number; model?: string; load: number[] };
  memory?: { total?: number; used?: number; available?: number; cache?: number; free?: number; swapTotal?: number; swapUsed?: number };
  disks?: { mount: string; fs: string; total: number; free: number; used: number; usedDeltaBytes?: number | null }[];
  diskHistory?: { at: number; used: Record<string, number> }[];
  topPaths?: { path: string; bytes: number; deltaBytes: number | null }[];
  byCpu?: Proc[];
  byMemory?: Proc[];
}

const gb = (bytes?: number) => (bytes === undefined ? '—' : bytes >= 1e12 ? `${num(bytes / 1e12, 1)} TB` : `${num(bytes / 1e9, bytes >= 1e11 ? 0 : 1)} GB`);
const diskGb = (bytes?: number) => (bytes === undefined ? '—' : bytes >= 1024 ** 4 ? `${num(bytes / 1024 ** 4, 1)} TB` : `${num(bytes / 1024 ** 3, bytes >= 100 * 1024 ** 3 ? 0 : 1)} GB`);

function upFor(sec: number) {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  return d ? tr(`${d} Tagen ${h} Std`, `${d} days ${h} h`) : tr(`${h} Std`, `${h} h`);
}

/** Points of a 0–100 curve for an SVG of the given size (at most `max` points, evenly thinned). */
function curvePoints(points: Point[], w: number, h: number, max = 60): string {
  const step = Math.max(1, Math.ceil(points.length / max));
  const list = points.filter((_, i) => i % step === 0 || i === points.length - 1);
  const flat = list.length === 1 ? [list[0], list[0]] : list;
  return flat.map((p, i) => `${((i / (flat.length - 1)) * w).toFixed(1)},${(h - (Math.min(100, Math.max(0, p.value)) / 100) * h).toFixed(1)}`).join(' ');
}

/** The curve as a filled area with a line on top. */
function Spark({ points, w, h, className = '' }: { points: Point[]; w: number; h: number; className?: string }) {
  if (!points.length) return null;
  const line = curvePoints(points, w, h);
  return (
    <svg className={`spark ${className}`} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true">
      <polygon points={`0,${h} ${line} ${w},${h}`} className="spark-fill" />
      <polyline points={line} className="spark-line" />
    </svg>
  );
}

function Programs({ title, list, value }: { title: string; list?: Proc[]; value: (p: Proc) => string }) {
  const t = useT();
  return (
    <div>
      <div className="pop-title">{title}</div>
      {list?.map((p, i) => (
        <div key={i} className="sys-proc">
          <strong>{p.name}</strong>
          <span>{p.user}</span>
          <em>{value(p)}</em>
        </div>
      ))}
      {list && !list.length && <p className="env-foot">{t('Gerade alles ruhig.', 'All quiet right now.')}</p>}
    </div>
  );
}

/** Below the cards: the details of the chosen part (busiest programs, or the drives and their growth). */
function PartDetails({ part }: { part: Part }) {
  const t = useT();
  const { data: d, error } = useApi<SystemPart>('system', { part }, part === 'disk' ? 30_000 : 5_000);
  let body: ReactNode = null;
  if (d && part === 'cpu' && d.cpu) {
    body = (
      <>
        <p className="sys-facts-line">
          {t(`Last ${d.cpu.load.map((v) => num(v, 2)).join(' / ')} (1, 5, 15 Min)`, `Load ${d.cpu.load.map((v) => num(v, 2)).join(' / ')} (1, 5, 15 min)`)} · {d.cpu.model}
        </p>
        <Programs title={t('Meiste CPU gerade', 'Most CPU right now')} list={d.byCpu} value={(p) => `${num(p.cpu ?? 0, 1)} %`} />
      </>
    );
  } else if (d && part === 'ram' && d.memory) {
    const m = d.memory;
    body = (
      <>
        <p className="sys-facts-line">
          {t(`${gb(m.available)} verfügbar · ${gb(m.cache)} Cache`, `${gb(m.available)} available · ${gb(m.cache)} cache`)}
          {m.swapTotal ? t(` · Swap ${gb(m.swapUsed)} von ${gb(m.swapTotal)}`, ` · swap ${gb(m.swapUsed)} of ${gb(m.swapTotal)}`) : ''}
        </p>
        <Programs title={t('Größte Speicherfresser', 'Biggest memory users')} list={d.byMemory} value={(p) => gb(p.bytes)} />
      </>
    );
  } else if (d && part === 'disk' && d.disks) {
    const past = d.diskHistory?.[0];
    body = (
      <div className="sys-disks">
        {d.disks.map((x) => {
          const before = past?.used[x.mount];
          const grew = x.usedDeltaBytes ?? (before !== undefined ? x.used - before : undefined);
          return (
            <div key={x.mount} className="sys-disk">
              <div>
                <strong>{x.mount}</strong>
                <span>{x.fs}</span>
                <em>{t(`${diskGb(x.used)} von ${diskGb(x.total)} · ${diskGb(x.free)} frei`, `${diskGb(x.used)} of ${diskGb(x.total)} · ${diskGb(x.free)} free`)}</em>
              </div>
              <i className="set-bar is-level">
                <i style={{ width: `${Math.min(100, (x.used / x.total) * 100)}%` }} />
              </i>
              <span className="sys-grow">
                {grew === undefined
                  ? t('Wachstum: nach dem nächsten Check.', 'Growth: after the next check.')
                  : t(
                      `${grew >= 0 ? '+' : '−'}${diskGb(Math.abs(grew))} seit letztem Check`,
                      `${grew >= 0 ? '+' : '−'}${diskGb(Math.abs(grew))} since last check`,
                    )}
              </span>
            </div>
          );
        })}
        {d.topPaths?.length ? (
          <div>
            <div className="pop-title">{t('Größte Pfade', 'Largest paths')}</div>
            {d.topPaths.map((p) => (
              <div key={p.path} className="sys-proc">
                <strong>{p.path}</strong>
                <span>{p.deltaBytes == null ? '' : `${p.deltaBytes >= 0 ? '+' : '−'}${diskGb(Math.abs(p.deltaBytes))}`}</span>
                <em>{diskGb(p.bytes)}</em>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    );
  }
  return (
    <>
      {body ?? <p className="env-foot">{error ?? t('Lade Werte…', 'Loading values…')}</p>}
      {d && <p className="env-foot">{t(`${d.host} · läuft seit ${upFor(d.uptimeSec)}`, `${d.host} · up for ${upFor(d.uptimeSec)}`)}</p>}
    </>
  );
}

/** The window of the rings: all three as cards (value, total, curve), the chosen one's details below. */
function SystemView({ first, system }: { first: Part; system: Exclude<SystemStats, { available: false }> }) {
  const t = useT();
  const [part, setPart] = useState<Part>(first);
  const { data: s } = useApi<SystemSummary>('system/summary', undefined, 5_000);
  const cards: { id: Part; label: string; total: string; value: string; points: Point[] }[] = [
    { id: 'cpu', label: 'CPU', total: s ? t(`${s.cores} Kerne${s.uptimeSec ? ` · ${upFor(s.uptimeSec)}` : ''}`, `${s.cores} cores${s.uptimeSec ? ` · ${upFor(s.uptimeSec)}` : ''}`) : '', value: `${Math.round(system.cpu)} %`, points: s?.cpu ?? [] },
    { id: 'ram', label: t('Arbeitsspeicher', 'Memory used'), total: s?.memory.total ? `/ ${gb(s.memory.total)}` : '', value: gb(s?.memory.used), points: s?.ram ?? [] },
    {
      id: 'disk',
      label: t('Platte frei', 'Disk free'),
      total: s?.disk
        ? `/ ${diskGb(s.disk.total)}${s.disk.usedDeltaBytes != null ? ` · ${s.disk.usedDeltaBytes >= 0 ? '+' : '−'}${diskGb(Math.abs(s.disk.usedDeltaBytes))}` : ''}`
        : '',
      value: s?.disk ? diskGb(s.disk.free) : `${Math.round(100 - system.disk)} %`,
      points: s?.diskUsed ?? [],
    },
  ];
  return (
    <div className="env-pop sys-pop">
      <div className="sys-cards">
        {cards.map((c) => (
          <button key={c.id} type="button" className={`sys-card ${c.id === part ? 'is-on' : ''}`} onClick={() => setPart(c.id)}>
            <span className="sys-card-head">
              <em>{c.label}</em>
              <span>{c.total}</span>
            </span>
            <strong>{c.value}</strong>
            <Spark points={c.points} w={240} h={34} />
          </button>
        ))}
      </div>
      <PartDetails part={part} />
    </div>
  );
}

/** CPU, RAM and disk of the VPS as three rings in the bottom bar; a click opens all three as cards above the input, with the clicked one's details. */
export function SystemMini({ system, alert }: { system: SystemStats; alert: boolean }) {
  const t = useT();
  if (system.available === false) {
    return <span className="sys-mini">{t('Host-Messwerte nicht verfügbar', 'Host metrics unavailable')}</span>;
  }
  const cpuTone: Tone = alert || system.cpu > 75 ? 'red' : system.cpu > 50 ? 'amber' : 'cyan';
  const r = 16;
  const round = 2 * Math.PI * r;
  const items: [Part, string, number, Tone][] = [
    ['cpu', 'CPU', system.cpu, cpuTone],
    ['ram', 'RAM', system.ram, system.ram > 90 ? 'amber' : 'cyan'],
    ['disk', t('Platte', 'Disk'), system.disk, system.disk > 90 ? 'amber' : 'cyan'],
  ];
  return (
    <div className="sys-mini">
      {items.map(([part, label, value, tone]) => (
        <Popover
          key={part}
          up
          align="right"
          buttonClass={`sys-mini-item tone-${tone}`}
          label={label}
          title={`${label} · ${system.node}`}
          trigger={
            <>
              <svg viewBox="0 0 36 36" aria-hidden="true">
                <circle cx="18" cy="18" r={r} className="sys-mini-track" />
                <circle cx="18" cy="18" r={r} className="sys-mini-value" strokeDasharray={`${(Math.min(100, value) / 100) * round} ${round}`} transform="rotate(-90 18 18)" />
              </svg>
              <span>
                <em>{label}</em>
                <strong>{Math.round(value)}%</strong>
              </span>
            </>
          }
        >
          {() => <SystemView first={part} system={system} />}
        </Popover>
      ))}
    </div>
  );
}
