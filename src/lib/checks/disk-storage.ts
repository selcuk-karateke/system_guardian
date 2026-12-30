/** Filesystem mounts + per-disk SMART / sysfs temperatures (Cockpit-style). */

export type DfMount = {
  filesystem: string;
  size: string;
  used: string;
  avail: string;
  usePercent: number;
  mountedOn: string;
  sizeBytes?: number;
  usedBytes?: number;
  availBytes?: number;
  usedDeltaBytes?: number | null;
  availDeltaBytes?: number | null;
};

export type DiskTemp = {
  /** Kernel name, e.g. sda / nvme0n1 */
  device: string;
  path: string;
  celsius: number | null;
};

/**
 * Marker so mock + logs can identify the probe.
 * NVMe: sysfs is under /sys/class/nvme/nvmeN (not /sys/block/nvmeNn1);
 * smartctl/nvme-cli often want the controller node (/dev/nvme0).
 */
export const DISK_TEMP_CMD = `echo SG_DISK_TEMP
read_milli() {
  f="$1"; [ -r "$f" ] || return 1
  v=$(cat "$f" 2>/dev/null || true)
  [ -n "$v" ] && [ "$v" -gt 0 ] 2>/dev/null || return 1
  echo $((v / 1000))
}
parse_smart_temp() {
  printf '%s\\n' "$1" | awk '
    /Temperature_Celsius|Airflow_Temperature_Cel/ {print $10; exit}
    /Current Drive Temperature/ {print $4; exit}
    /Temperature:/ && !/Comp\\. Temperature|Sensor/ {
      for (i = 1; i <= NF; i++) if ($i ~ /^[0-9]+(\\.[0-9]+)?$/) { print $i; exit }
    }
  '
}
for d in $(lsblk -dn -o NAME,TYPE 2>/dev/null | awk '$2=="disk"{print $1}'); do
  t=""
  ctrl=""
  case "$d" in
    nvme*n*) ctrl=$(printf '%s' "$d" | sed -E 's/n[0-9]+$//') ;;
  esac

  # 1) NVMe hwmon (Composite preferred) — works without smartctl, often without root
  if [ -z "$t" ] && [ -n "$ctrl" ]; then
    for hm in /sys/class/nvme/$ctrl/device/hwmon/hwmon*; do
      [ -d "$hm" ] || continue
      if [ -r "$hm/temp1_label" ] && grep -qi composite "$hm/temp1_label" 2>/dev/null; then
        t=$(read_milli "$hm/temp1_input") && break
      fi
      for lab in "$hm"/temp*_label; do
        [ -r "$lab" ] || continue
        grep -qi composite "$lab" 2>/dev/null || continue
        inp=$(printf '%s' "$lab" | sed 's/_label$/_input/')
        t=$(read_milli "$inp") && break 2
      done
      t=$(read_milli "$hm/temp1_input") && break
    done
  fi

  # 2) Block-device / drivetemp hwmon
  if [ -z "$t" ]; then
    for f in /sys/block/$d/device/hwmon/hwmon*/temp1_input \\
             /sys/block/$d/device/hwmon/hwmon*/temp*_input; do
      t=$(read_milli "$f") && break
    done
  fi

  # 3) smartctl on namespace + NVMe controller
  if [ -z "$t" ] && command -v smartctl >/dev/null 2>&1; then
    for dev in "/dev/$d" \${ctrl:+"/dev/$ctrl"}; do
      raw=$(smartctl -A "$dev" 2>/dev/null || true)
      t=$(parse_smart_temp "$raw")
      [ -n "$t" ] && break
    done
  fi

  # 4) nvme-cli smart-log
  if [ -z "$t" ] && command -v nvme >/dev/null 2>&1; then
    for dev in \${ctrl:+"/dev/$ctrl"} "/dev/$d"; do
      raw=$(nvme smart-log "$dev" 2>/dev/null || true)
      t=$(printf '%s\\n' "$raw" | awk '
        /^[Tt]emperature[ ]*:/ {
          for (i = 1; i <= NF; i++) if ($i ~ /^[0-9]+/) { print $i+0; exit }
        }
      ')
      [ -n "$t" ] && break
    done
  fi

  printf 'DISK\\t%s\\t%s\\n' "$d" "$t"
done`;

/** Parse `df -hP` rows (portable columns: FS Size Used Avail Use% Mounted). */
export function parseDfMounts(dfOut: string): DfMount[] {
  const rows: DfMount[] = [];
  for (const line of dfOut.split("\n").slice(1)) {
    const parts = line.trim().split(/\s+/);
    if (parts.length < 6) continue;
    const use = parts[4]?.match(/^(\d+)%$/);
    if (!use) continue;
    rows.push({
      filesystem: parts[0]!,
      size: parts[1]!,
      used: parts[2]!,
      avail: parts[3]!,
      usePercent: parseInt(use[1]!, 10),
      mountedOn: parts.slice(5).join(" "),
    });
  }
  return rows;
}

function isRealBlockFs(filesystem: string): boolean {
  return (
    filesystem.startsWith("/dev/") ||
    filesystem.startsWith("/dev/mapper/") ||
    filesystem.startsWith("UUID=")
  );
}

function isVirtualFs(filesystem: string): boolean {
  return /^(tmpfs|devtmpfs|overlay|squashfs|efivarfs|udev)$/i.test(filesystem);
}

/** Real block mounts for UI (skip tmpfs/overlay). */
export function listBlockFilesystems(dfOut: string): DfMount[] {
  return parseDfMounts(dfOut).filter(
    (r) => !isVirtualFs(r.filesystem) && isRealBlockFs(r.filesystem),
  );
}

/** Max use% on real disks only — ignore tmpfs/overlay. */
export function parseDiskMax(dfOut: string): {
  percent: number;
  mount: string | null;
} {
  let max = 0;
  let mount: string | null = null;
  for (const row of listBlockFilesystems(dfOut)) {
    if (row.usePercent >= max) {
      max = row.usePercent;
      mount = row.mountedOn;
    }
  }
  return { percent: max, mount };
}

const WATCHED_TMPFS = new Set(["/tmp", "/var/tmp", "/dev/shm"]);

/** Watched tmpfs mounts at/over threshold. */
export function parseTmpfsAlerts(
  dfOut: string,
  warnAt = 90,
): { mount: string; percent: number }[] {
  return parseDfMounts(dfOut)
    .filter(
      (r) =>
        /^tmpfs$/i.test(r.filesystem) &&
        WATCHED_TMPFS.has(r.mountedOn) &&
        r.usePercent >= warnAt,
    )
    .map((r) => ({ mount: r.mountedOn, percent: r.usePercent }));
}

/** Parse `SG_DISK_TEMP` probe lines: DISK\\tname\\ttemp|. */
export function parseDiskTemps(out: string): DiskTemp[] {
  const rows: DiskTemp[] = [];
  for (const line of out.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("DISK")) continue;
    const parts = trimmed.split(/\t/);
    if (parts.length < 2) continue;
    const device = (parts[1] ?? "").trim();
    if (!device) continue;
    const raw = (parts[2] ?? "").trim();
    let celsius: number | null = null;
    if (raw && raw !== "na" && raw !== "-") {
      const n = parseFloat(raw);
      if (Number.isFinite(n) && n > 0 && n < 200) celsius = Math.round(n);
    }
    rows.push({ device, path: `/dev/${device}`, celsius });
  }
  return rows;
}

export const DISK_TEMP_WARN_C = 50;
export const DISK_TEMP_CRIT_C = 60;

/** Fixed parent paths for `du`. Children are not listed (hardlinks inflate sums). */
export const DISK_USAGE_PATHS = [
  "/",
  "/backups",
  "/backups/daily",
  "/backups/.staging",
  "/var/lib/containerd",
  "/var/lib/docker",
  "/root",
  "/data",
] as const;

export const DISK_USAGE_DU_TIMEOUT_SEC = 4;
export const DISK_USAGE_SSH_TIMEOUT_MS = 25_000;

export type DfMountBytes = {
  filesystem: string;
  sizeBytes: number;
  usedBytes: number;
  availBytes: number;
  usePercent: number;
  mountedOn: string;
};

export type DuPathStatus = "ok" | "missing" | "timeout" | "error";

export type DuPathUsage = {
  path: string;
  bytes: number | null;
  status: DuPathStatus;
};

export type DiskMountUsage = DfMountBytes & {
  usedDeltaBytes: number | null;
  availDeltaBytes: number | null;
};

export type DiskPathUsage = DuPathUsage & {
  deltaBytes: number | null;
};

export type DiskUsageSnapshot = {
  mounts: DiskMountUsage[];
  paths: DiskPathUsage[];
  topBySize: DiskPathUsage[];
  topByGrowth: DiskPathUsage[];
  previousAt: string | null;
};

/**
 * Marker probe: `df -B1` plus parent `du -sb` on a few fixed paths.
 * Per-path `timeout` so a slow `/backups` walk cannot hang the 15-minute run.
 */
export const DISK_USAGE_CMD = `echo SG_DISK_USAGE
df -B1 -P 2>/dev/null || df -B1
echo SG_DU
tmpdir=$(mktemp -d 2>/dev/null) || exit 0
i=0
for p in ${DISK_USAGE_PATHS.map((p) => `'${p}'`).join(" ")}; do
  i=$((i+1))
  (
    if [ ! -e "$p" ]; then
      printf 'DU\\t%s\\tmissing\\n' "$p"
      exit 0
    fi
    run_du() {
      if command -v timeout >/dev/null 2>&1; then
        timeout ${DISK_USAGE_DU_TIMEOUT_SEC} du -xsb "$p" 2>/dev/null
        return $?
      fi
      du -xsb "$p" 2>/dev/null &
      du_pid=$!
      ( sleep ${DISK_USAGE_DU_TIMEOUT_SEC}; kill "$du_pid" 2>/dev/null ) &
      killer=$!
      wait "$du_pid"
      rc=$?
      kill "$killer" 2>/dev/null || true
      wait "$killer" 2>/dev/null || true
      return $rc
    }
    out=$(run_du)
    rc=$?
    bytes=$(printf '%s\\n' "$out" | awk 'NR==1{print $1}')
    if [ "$rc" -eq 0 ] && [ -n "$bytes" ]; then
      printf 'DU\\t%s\\t%s\\n' "$p" "$bytes"
    elif [ "$rc" -eq 124 ] || [ "$rc" -eq 137 ] || [ "$rc" -eq 143 ]; then
      printf 'DU\\t%s\\ttimeout\\n' "$p"
    else
      printf 'DU\\t%s\\terror\\n' "$p"
    fi
  ) > "$tmpdir/$i" &
done
wait
for f in "$tmpdir"/*; do
  [ -f "$f" ] && cat "$f"
done
rm -rf "$tmpdir"`;

/** Parse `df -B1` / `df -B1P` rows (byte columns). */
export function parseDfBytes(dfOut: string): DfMountBytes[] {
  const rows: DfMountBytes[] = [];
  for (const line of dfOut.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || /^Filesystem\b/i.test(trimmed)) continue;
    if (trimmed === "SG_DISK_USAGE" || trimmed === "SG_DU") continue;
    if (trimmed.startsWith("DU\t") || trimmed.startsWith("DU ")) continue;
    const parts = trimmed.split(/\s+/);
    if (parts.length < 6) continue;
    const use = parts[4]?.match(/^(\d+)%$/);
    if (!use) continue;
    const sizeBytes = parseInt(parts[1]!, 10);
    const usedBytes = parseInt(parts[2]!, 10);
    const availBytes = parseInt(parts[3]!, 10);
    if (![sizeBytes, usedBytes, availBytes].every((n) => Number.isFinite(n))) {
      continue;
    }
    rows.push({
      filesystem: parts[0]!,
      sizeBytes,
      usedBytes,
      availBytes,
      usePercent: parseInt(use[1]!, 10),
      mountedOn: parts.slice(5).join(" "),
    });
  }
  return rows;
}

export function listBlockFilesystemsBytes(dfOut: string): DfMountBytes[] {
  return parseDfBytes(dfOut).filter(
    (r) => !isVirtualFs(r.filesystem) && isRealBlockFs(r.filesystem),
  );
}

/** Parse `DU\\tpath\\tbytes|missing|timeout` lines from the SG_DISK_USAGE probe. */
export function parseDuLines(out: string): DuPathUsage[] {
  const rows: DuPathUsage[] = [];
  for (const line of out.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("DU")) continue;
    const parts = trimmed.split(/\t/);
    const path = (parts[1] ?? "").trim();
    if (!path) continue;
    const raw = (parts[2] ?? "").trim();
    if (!raw || raw === "missing") {
      rows.push({ path, bytes: null, status: "missing" });
      continue;
    }
    if (raw === "timeout" || raw === "na" || raw === "-") {
      rows.push({ path, bytes: null, status: "timeout" });
      continue;
    }
    if (raw === "error") {
      rows.push({ path, bytes: null, status: "error" });
      continue;
    }
    const bytes = parseInt(raw, 10);
    if (!Number.isFinite(bytes) || bytes < 0) {
      rows.push({ path, bytes: null, status: "timeout" });
      continue;
    }
    rows.push({ path, bytes, status: "ok" });
  }
  return rows;
}

export function parseDiskUsageProbe(out: string): {
  mounts: DfMountBytes[];
  paths: DuPathUsage[];
} {
  return {
    mounts: listBlockFilesystemsBytes(out),
    paths: parseDuLines(out),
  };
}

function deltaOrNull(
  current: number | null | undefined,
  previous: number | null | undefined,
): number | null {
  if (current == null || previous == null) return null;
  if (!Number.isFinite(current) || !Number.isFinite(previous)) return null;
  return current - previous;
}

export function applyDiskUsageDelta(
  current: { mounts: DfMountBytes[]; paths: DuPathUsage[] },
  previous: {
    mounts?: Array<{ mountedOn: string; usedBytes?: number; availBytes?: number }>;
    paths?: Array<{ path: string; bytes?: number | null }>;
  } | null,
  previousAt: string | null,
): DiskUsageSnapshot {
  const prevMounts = new Map(
    (previous?.mounts ?? []).map((m) => [m.mountedOn, m]),
  );
  const prevPaths = new Map((previous?.paths ?? []).map((p) => [p.path, p]));

  const mounts: DiskMountUsage[] = current.mounts.map((m) => {
    const prev = prevMounts.get(m.mountedOn);
    return {
      ...m,
      usedDeltaBytes: deltaOrNull(m.usedBytes, prev?.usedBytes),
      availDeltaBytes: deltaOrNull(m.availBytes, prev?.availBytes),
    };
  });

  const paths: DiskPathUsage[] = current.paths.map((p) => {
    const prev = prevPaths.get(p.path);
    return {
      ...p,
      deltaBytes: deltaOrNull(p.bytes, prev?.bytes ?? null),
    };
  });

  const ranked = paths.filter((p) => p.bytes != null && p.path !== "/");
  const topBySize = [...ranked].sort(
    (a, b) => (b.bytes ?? 0) - (a.bytes ?? 0),
  );
  const topByGrowth = [...ranked]
    .filter((p) => (p.deltaBytes ?? 0) > 0)
    .sort((a, b) => (b.deltaBytes ?? 0) - (a.deltaBytes ?? 0));

  return { mounts, paths, topBySize, topByGrowth, previousAt };
}

export function formatGb(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes)) return "—";
  const gb = bytes / 1024 ** 3;
  const digits = Math.abs(gb) >= 100 ? 0 : 1;
  return `${gb.toFixed(digits)} GB`;
}

export function formatGbDelta(bytes: number | null | undefined): string | null {
  if (bytes == null || !Number.isFinite(bytes)) return null;
  if (bytes === 0) return "±0 GB";
  const sign = bytes > 0 ? "+" : "−";
  return `${sign}${formatGb(Math.abs(bytes))}`;
}

export function rootMountUsage(
  mounts: Array<{ mountedOn: string; sizeBytes: number; usedBytes: number; availBytes: number }>,
): { mount: string; total: number; free: number; used: number } | null {
  const root = mounts.find((m) => m.mountedOn === "/") ?? mounts[0];
  if (!root) return null;
  return {
    mount: root.mountedOn,
    total: root.sizeBytes,
    free: root.availBytes,
    used: root.usedBytes,
  };
}
