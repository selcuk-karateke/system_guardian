import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applyDiskUsageDelta,
  formatGb,
  formatGbDelta,
  listBlockFilesystems,
  parseDfBytes,
  parseDfMounts,
  parseDiskMax,
  parseDiskTemps,
  parseDiskUsageProbe,
  parseDuLines,
  parseTmpfsAlerts,
  DISK_USAGE_CMD,
} from "./disk-storage";

const REAL_DF = `Filesystem      Size  Used Avail Use% Mounted on
udev             32G     0   32G   0% /dev
tmpfs           6.3G  4.8M  6.3G   1% /run
/dev/md2        906G  533G  328G  62% /
tmpfs            32G   32G  1.8M 100% /tmp
/dev/md1        989M  149M  789M  16% /boot
overlay         906G  533G  328G  62% /var/lib/docker/rootfs/overlayfs/abc
/dev/dm-0       9.1T  1.1T  8.0T  12% /mnt/storage
`;

describe("parseDiskMax", () => {
  it("ignores full tmpfs and reports real root use%", () => {
    assert.deepEqual(parseDiskMax(REAL_DF), { percent: 62, mount: "/" });
  });

  it("returns 0 when only virtual mounts exist", () => {
    assert.deepEqual(
      parseDiskMax(`Filesystem Size Used Avail Use% Mounted on
tmpfs 1G 1G 0 100% /tmp
`),
      { percent: 0, mount: null },
    );
  });
});

describe("parseTmpfsAlerts", () => {
  it("flags /tmp at 100% without treating it as disk", () => {
    assert.deepEqual(parseTmpfsAlerts(REAL_DF), [
      { mount: "/tmp", percent: 100 },
    ]);
  });

  it("ignores tiny /run tmpfs", () => {
    assert.equal(
      parseTmpfsAlerts(REAL_DF).some((t) => t.mount === "/run"),
      false,
    );
  });
});

describe("parseDfMounts / listBlockFilesystems", () => {
  it("parses size/used/avail columns", () => {
    const rows = parseDfMounts(REAL_DF);
    const root = rows.find((r) => r.mountedOn === "/");
    assert.equal(root?.usePercent, 62);
    assert.equal(root?.size, "906G");
    assert.equal(root?.used, "533G");
    assert.equal(root?.avail, "328G");
  });

  it("lists only real block mounts", () => {
    const blocks = listBlockFilesystems(REAL_DF);
    assert.deepEqual(
      blocks.map((b) => b.filesystem),
      ["/dev/md2", "/dev/md1", "/dev/dm-0"],
    );
  });
});

describe("parseDiskTemps", () => {
  it("parses SMART probe lines and k. A.", () => {
    const rows = parseDiskTemps(`SG_DISK_TEMP
DISK	sda	36
DISK	sdb	34
DISK	sdc	
DISK	nvme0n1	42.5
DISK	nvme1n1	38
`);
    assert.deepEqual(rows, [
      { device: "sda", path: "/dev/sda", celsius: 36 },
      { device: "sdb", path: "/dev/sdb", celsius: 34 },
      { device: "sdc", path: "/dev/sdc", celsius: null },
      { device: "nvme0n1", path: "/dev/nvme0n1", celsius: 43 },
      { device: "nvme1n1", path: "/dev/nvme1n1", celsius: 38 },
    ]);
  });
});

const DF_BYTES = `SG_DISK_USAGE
Filesystem       1B-blocks         Used    Available Use% Mounted on
udev             33285996544            0  33285996544   0% /dev
tmpfs             6754992128      5033164   6749958964   1% /run
/dev/md2        972944875520 572247510220 352187318272  62% /
tmpfs            34359738368  34342961152      1887436 100% /tmp
/dev/md1          1031798784    156237824    827326464  16% /boot
overlay         972944875520 572247510220 352187318272  62% /var/lib/docker/rootfs/overlayfs/abc
/dev/dm-0     10000831348736 1200099761848 8800731586888  12% /mnt/storage
SG_DU
DU	/	572247510220
DU	/backups	85899345920
DU	/backups/daily	53687091200
DU	/backups/.staging	missing
DU	/var/lib/containerd	timeout
DU	/var/lib/docker	32212254720
DU	/root	12884901888
DU	/data	1385384650998
`;

describe("parseDfBytes", () => {
  it("parses df -B1 byte columns and skips virtual mounts for block list", () => {
    const rows = parseDfBytes(DF_BYTES);
    const root = rows.find((r) => r.mountedOn === "/");
    assert.equal(root?.sizeBytes, 972944875520);
    assert.equal(root?.usedBytes, 572247510220);
    assert.equal(root?.availBytes, 352187318272);
    assert.equal(root?.usePercent, 62);
    const probe = parseDiskUsageProbe(DF_BYTES);
    assert.deepEqual(
      probe.mounts.map((m) => m.mountedOn),
      ["/", "/boot", "/mnt/storage"],
    );
  });
});

describe("parseDuLines", () => {
  it("parses parent du bytes, missing paths, and timeouts", () => {
    const rows = parseDuLines(DF_BYTES);
    assert.equal(rows.find((r) => r.path === "/")?.bytes, 572247510220);
    assert.equal(rows.find((r) => r.path === "/backups")?.status, "ok");
    assert.deepEqual(rows.find((r) => r.path === "/backups/.staging"), {
      path: "/backups/.staging",
      bytes: null,
      status: "missing",
    });
    assert.equal(rows.find((r) => r.path === "/var/lib/containerd")?.status, "timeout");
    assert.equal(parseDuLines("DU\t/root\terror\n")[0]?.status, "error");
  });
});

describe("applyDiskUsageDelta", () => {
  it("computes growth versus the previous run and ranks by size", () => {
    const current = parseDiskUsageProbe(DF_BYTES);
    const snap = applyDiskUsageDelta(
      current,
      {
        mounts: [{ mountedOn: "/", usedBytes: 570000000000, availBytes: 354434828492 }],
        paths: [{ path: "/backups", bytes: 80000000000 }],
      },
      "2026-12-30T18:00:00.000Z",
    );
    assert.equal(snap.mounts.find((m) => m.mountedOn === "/")?.usedDeltaBytes, 2247510220);
    assert.equal(snap.paths.find((p) => p.path === "/backups")?.deltaBytes, 5899345920);
    assert.equal(snap.topBySize[0]?.path, "/data");
    assert.equal(snap.topBySize.some((p) => p.path === "/"), false);
    assert.equal(snap.topByGrowth[0]?.path, "/backups");
    assert.equal(formatGb(972944875520), "906 GB");
    assert.equal(formatGbDelta(2147483648), "+2.0 GB");
  });

  it("ranks growth by positive delta and ignores shrinking paths", () => {
    const current = parseDiskUsageProbe(DF_BYTES);
    const snap = applyDiskUsageDelta(
      current,
      {
        paths: [
          { path: "/backups", bytes: 80000000000 },
          { path: "/data", bytes: 1485384650998 },
        ],
      },
      "2026-12-30T18:00:00.000Z",
    );
    assert.equal(snap.topByGrowth[0]?.path, "/backups");
    assert.equal(snap.topByGrowth.some((p) => p.path === "/data"), false);
  });
});

describe("DISK_USAGE_CMD", () => {
  it("requires mktemp and records du failure instead of a partial total", () => {
    assert.equal(DISK_USAGE_CMD.includes("/tmp/sg-du-"), false);
    assert.equal(DISK_USAGE_CMD.includes("mktemp -d"), true);
    assert.equal(DISK_USAGE_CMD.includes("df -B1 -P"), true);
    assert.equal(DISK_USAGE_CMD.includes('"$rc" -eq 0'), true);
  });
});

