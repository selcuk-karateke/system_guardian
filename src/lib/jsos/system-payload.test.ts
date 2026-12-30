import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyDiskUsageDelta, parseDiskUsageProbe } from "@/lib/checks/disk-storage";
import { buildHudSystemPayload } from "./system-payload";

const PROBE = `SG_DISK_USAGE
Filesystem       1B-blocks         Used    Available Use% Mounted on
/dev/md0      536870912000 214748364800 322122547200  42% /
/dev/md1     2199023255552 1385384650998 813638604554  63% /data
SG_DU
DU	/	214748364800
DU	/backups	85899345920
DU	/data	1385384650998
`;

describe("buildHudSystemPayload", () => {
  it("fills free GB, mounts, RAM, cores, uptime, and growth", () => {
    const current = parseDiskUsageProbe(PROBE);
    const diskUsage = applyDiskUsageDelta(
      current,
      {
        mounts: [
          { mountedOn: "/", usedBytes: 212600881152, availBytes: 324270030848 },
        ],
        paths: [{ path: "/backups", bytes: 83751862272 }],
      },
      "2026-12-30T18:00:00.000Z",
    );
    const { summary, part } = buildHudSystemPayload({
      host: "Primary Server",
      health: {
        cpuPercent: 13,
        cpuCores: 4,
        ramPercent: 50,
        ramTotalBytes: 16777216000,
        ramUsedBytes: 8388608000,
        ramAvailableBytes: 7549747200,
        diskPercent: 42,
        uptimeSeconds: 45 * 86400 + 3 * 3600,
        hostname: "terramaster",
        cpuModel: "Intel Celeron",
        loadAvg: ["0.52", "0.48", "0.45"],
        diskUsage,
      },
      metrics: {
        cpuPercent: 13,
        ramPercent: 50,
        diskPercent: 42,
        cpuCores: 4,
        uptimeSeconds: 100,
      },
      history: [
        {
          cpuPercent: 13,
          ramPercent: 50,
          diskPercent: 42,
          createdAt: "2026-12-30T19:00:00.000Z",
        },
      ],
    });

    assert.equal(summary.cores, 4);
    assert.equal(summary.memory.total, 16777216000);
    assert.equal(summary.memory.used, 8388608000);
    assert.equal(summary.disk?.mount, "/");
    assert.equal(summary.disk?.free, 322122547200);
    assert.equal(summary.disk?.usedDeltaBytes, 2147483648);
    assert.equal(summary.uptimeSec, 45 * 86400 + 3 * 3600);
    assert.equal(part.host, "terramaster");
    assert.equal(part.uptimeSec, 45 * 86400 + 3 * 3600);
    assert.equal(part.cpu.cores, 4);
    assert.equal(part.memory.available, 7549747200);
    assert.deepEqual(
      part.disks.map((d) => d.mount),
      ["/", "/data"],
    );
    assert.equal(part.disks[0]?.free, 322122547200);
    assert.equal(part.diskHistory[0]?.used["/"], 212600881152);
    assert.equal(part.topPaths[0]?.path, "/data");
    assert.equal(summary.cpu.length, 1);
  });

  it("returns empty disk when health has no mounts yet", () => {
    const { summary, part } = buildHudSystemPayload({
      host: "Guardian",
      health: null,
      metrics: { cpuCores: 2, uptimeSeconds: 60 },
    });
    assert.equal(summary.disk, null);
    assert.equal(summary.cores, 2);
    assert.equal(part.uptimeSec, 60);
    assert.deepEqual(part.disks, []);
  });
});
