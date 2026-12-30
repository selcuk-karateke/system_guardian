import { CollapsibleCard } from "@/components/ui/collapsible-card";
import type {
  DfMount,
  DiskPathUsage,
  DiskUsageSnapshot,
} from "@/lib/checks/disk-storage";
import { formatGb, formatGbDelta } from "@/lib/checks/disk-storage";
import { cn } from "@/lib/utils";
import { HudRing, toneFromPct } from "./hud-ring";

type Props = {
  mounts: DfMount[] | null;
  diskUsage?: DiskUsageSnapshot | null;
  checkedAt?: Date | null;
};

function barTone(pct: number): string {
  if (pct >= 90) return "bg-rose-400 shadow-[0_0_12px_rgba(251,113,133,0.35)]";
  if (pct >= 80) return "bg-amber-400 shadow-[0_0_12px_rgba(251,191,36,0.3)]";
  return "bg-cyan-400 shadow-[0_0_12px_rgba(34,211,238,0.35)]";
}

function mountGb(m: DfMount): { used: string; size: string; free: string } {
  if (m.usedBytes != null && m.sizeBytes != null && m.availBytes != null) {
    return {
      used: formatGb(m.usedBytes),
      size: formatGb(m.sizeBytes),
      free: formatGb(m.availBytes),
    };
  }
  return { used: m.used, size: m.size, free: m.avail };
}

function PathList({
  title,
  rows,
}: {
  title: string;
  rows: DiskPathUsage[];
}) {
  if (!rows.length) return null;
  return (
    <div className="space-y-2">
      <p className="text-xs uppercase tracking-wide text-zinc-500">{title}</p>
      <ul className="space-y-1.5">
        {rows.map((p) => (
          <li
            key={`${title}:${p.path}`}
            className="flex flex-wrap items-baseline justify-between gap-2 font-mono text-xs"
          >
            <span className="text-zinc-200">{p.path}</span>
            <span className="text-zinc-400">
              {formatGb(p.bytes)}
              {formatGbDelta(p.deltaBytes) ? (
                <span className="ml-2 text-cyan-400/80">
                  {formatGbDelta(p.deltaBytes)}
                </span>
              ) : null}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function FilesystemsPanel({ mounts, diskUsage, checkedAt }: Props) {
  const topBySize = diskUsage?.topBySize?.slice(0, 8) ?? [];
  const topByGrowth = diskUsage?.topByGrowth?.slice(0, 8) ?? [];
  const root = mounts?.find((m) => m.mountedOn === "/");
  const summary = mounts?.length
    ? root?.availBytes != null
      ? `${formatGb(root.availBytes)} frei auf /`
      : `${mounts.length} Mounts`
    : "—";

  return (
    <CollapsibleCard
      id="filesystems"
      title="Mounts"
      titleClassName="tracking-wide"
      summary={summary}
      description={
        checkedAt ? (
          <span className="font-mono">{checkedAt.toLocaleString("de-DE")}</span>
        ) : undefined
      }
    >
      {!mounts?.length ? (
        <p className="text-sm text-zinc-500">
          Noch kein Server-Health-Check — Mounts erscheinen nach dem nächsten
          Lauf.
        </p>
      ) : (
        <div className="space-y-6">
          <ul className="space-y-5">
            {mounts.map((m) => {
              const tone = toneFromPct(m.usePercent, 80, 90);
              const gb = mountGb(m);
              const growth = formatGbDelta(m.usedDeltaBytes);
              return (
                <li
                  key={`${m.filesystem}:${m.mountedOn}`}
                  className="flex items-center gap-4"
                >
                  <HudRing
                    pct={m.usePercent}
                    tone={tone}
                    className="w-14 h-14"
                  />
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="font-mono text-sm text-zinc-100">
                        {m.filesystem}
                      </span>
                      <span className="font-mono text-xs text-cyan-400/80 tracking-wide">
                        {m.usePercent}%
                      </span>
                    </div>
                    <p className="text-xs text-zinc-500 font-mono">
                      {m.mountedOn} · {gb.used} / {gb.size} · frei {gb.free}
                      {growth ? ` · ${growth} seit letztem Check` : ""}
                    </p>
                    <div className="h-1.5 rounded-full bg-zinc-800/90 overflow-hidden">
                      <div
                        className={cn(
                          "h-full rounded-full transition-all",
                          barTone(m.usePercent),
                        )}
                        style={{
                          width: `${Math.min(100, Math.max(0, m.usePercent))}%`,
                        }}
                      />
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
          {(topBySize.length > 0 || topByGrowth.length > 0) && (
            <div className="grid gap-4 sm:grid-cols-2 border-t border-zinc-800/80 pt-4">
              <PathList title="Größte Pfade" rows={topBySize} />
              <PathList title="Wachstum seit letztem Check" rows={topByGrowth} />
            </div>
          )}
        </div>
      )}
    </CollapsibleCard>
  );
}
