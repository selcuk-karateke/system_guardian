import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseMonitorPowerSave } from "./power-save";
import {
  clampLiveStreamIntervalMs,
  encodeSseData,
  liveStreamIntervalForClient,
} from "./live-stream";

describe("monitor power save", () => {
  it("parses stored flags", () => {
    assert.equal(parseMonitorPowerSave("1"), true);
    assert.equal(parseMonitorPowerSave("true"), true);
    assert.equal(parseMonitorPowerSave("0"), false);
    assert.equal(parseMonitorPowerSave(null), false);
  });
});

describe("monitor live stream interval", () => {
  it("clamps poll windows", () => {
    assert.equal(clampLiveStreamIntervalMs("5000"), 5000);
    assert.equal(clampLiveStreamIntervalMs("100"), 2000);
    assert.equal(clampLiveStreamIntervalMs("999999"), 300000);
    assert.equal(clampLiveStreamIntervalMs("nope"), 5000);
  });

  it("slows live mode while power save is on", () => {
    assert.equal(liveStreamIntervalForClient(5000, false), 5000);
    assert.equal(liveStreamIntervalForClient(5000, true), 15000);
    assert.equal(liveStreamIntervalForClient(30000, true), 30000);
  });

  it("encodes SSE data frames", () => {
    assert.equal(encodeSseData({ ok: true }), 'data: {"ok":true}\n\n');
  });
});
