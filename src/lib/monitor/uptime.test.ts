import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatMonitorUptime, interpolateUptimeSec } from "./uptime";

describe("interpolateUptimeSec", () => {
  it("adds elapsed wall time to the last sample", () => {
    assert.equal(interpolateUptimeSec(100, 1_000, 4_500), 103.5);
  });

  it("does not go backwards when clocks skew", () => {
    assert.equal(interpolateUptimeSec(100, 5_000, 4_000), 100);
  });
});

describe("formatMonitorUptime", () => {
  it("shows minutes on multi-day uptime so the wall can tick", () => {
    assert.equal(formatMonitorUptime(7 * 86400 + 20 * 3600 + 14 * 60), "7d 20h 14m");
  });

  it("shows seconds under one hour", () => {
    assert.equal(formatMonitorUptime(14 * 60 + 3), "14m 03s");
  });

  it("keeps hour+minute between one hour and one day", () => {
    assert.equal(formatMonitorUptime(5 * 3600 + 2 * 60 + 9), "5h 2m");
  });
});
