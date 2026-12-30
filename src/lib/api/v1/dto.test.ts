import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  jsonContainsServerSecrets,
  toPublicAlert,
  toPublicCheck,
  toPublicServerIdentity,
} from "./dto";
import { parseFlag, parseLimit, parseModuleId, parseUuid } from "./ids";

const serverRow = {
  id: "5937d21b-7785-495e-bb1a-aced9bfe40ef",
  name: "Primary",
  host: "kawai",
  ipv4: "49.12.80.47",
  ipv6: null,
  monitorProfile: "full",
  sshUser: "root",
  sshPort: 22,
  sshPrivateKeyEnc: "enc-key",
  sshPasswordEnc: "enc-pass",
  coolifyApiUrl: "https://coolify.example",
  coolifyApiTokenEnc: "enc-token",
  backupPaths: "/backups/daily",
  backupMonitoringDir: "/backups/monitoring",
  backupTriggerCommand: "/usr/local/bin/hetzner_backup.sh",
  agentTokenHash: "hash",
  agentLastSeenAt: new Date("2026-12-28T20:00:00.000Z"),
  agentVersion: "0.2.2",
  isActive: true,
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
};

describe("machine API DTOs", () => {
  it("strips server secrets and keeps config flags", () => {
    const dto = toPublicServerIdentity(serverRow);
    assert.equal(dto.sshConfigured, true);
    assert.equal(dto.coolifyConfigured, true);
    assert.equal(dto.backupConfigured, true);
    assert.equal(dto.hasAgentToken, true);
    assert.equal(jsonContainsServerSecrets(dto), false);
    assert.equal("sshPrivateKeyEnc" in dto, false);
    assert.equal("backupTriggerCommand" in dto, false);
  });

  it("maps alerts with crisis stage and ISO dates", () => {
    const dto = toPublicAlert({
      id: "11111111-1111-4111-8111-111111111111",
      serverId: serverRow.id,
      module: "raid",
      level: "critical",
      message: "RAID degraded",
      recommendation: "Check mdstat",
      lastSeenAt: new Date("2026-12-28T21:00:00.000Z"),
      createdAt: new Date("2026-12-28T20:00:00.000Z"),
      resolvedAt: null,
    });
    assert.equal(dto.crisisStage >= 1 && dto.crisisStage <= 4, true);
    assert.equal(dto.resolvedAt, null);
    assert.equal(dto.lastSeenAt, "2026-12-28T21:00:00.000Z");
  });

  it("omits check payload unless full", () => {
    const row = {
      id: "22222222-2222-4222-8222-222222222222",
      serverId: serverRow.id,
      module: "docker",
      status: "healthy",
      durationMs: 12,
      createdAt: new Date("2026-12-28T20:00:00.000Z"),
      data: { containers: [] },
    };
    assert.equal(toPublicCheck(row, false).data, undefined);
    assert.deepEqual(toPublicCheck(row, true).data, { containers: [] });
  });
});

describe("machine API query parsing", () => {
  it("accepts uuid and module ids", () => {
    assert.equal(
      parseUuid("5937d21b-7785-495e-bb1a-aced9bfe40ef"),
      "5937d21b-7785-495e-bb1a-aced9bfe40ef",
    );
    assert.equal(parseUuid("nope"), null);
    assert.equal(parseModuleId("server_health"), "server_health");
    assert.equal(parseModuleId("DROP TABLE"), null);
  });

  it("clamps limits and flags", () => {
    assert.equal(parseLimit("999", 50, 100), 100);
    assert.equal(parseLimit(null, 50, 100), 50);
    assert.equal(parseFlag("1"), true);
    assert.equal(parseFlag(null, true), true);
  });
});
