import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolveGlobeHudState } from "./globe-state";

describe("resolveGlobeHudState", () => {
  it("is idle with no crisis and no job", () => {
    assert.equal(
      resolveGlobeHudState({ crisisStage: null, jobActive: false }),
      "idle",
    );
  });

  it("is incident for any open crisis stage", () => {
    assert.equal(
      resolveGlobeHudState({ crisisStage: 2, jobActive: false }),
      "incident",
    );
    assert.equal(
      resolveGlobeHudState({ crisisStage: 4, jobActive: false }),
      "incident",
    );
  });

  it("is checking while a job is active, even during an incident", () => {
    assert.equal(
      resolveGlobeHudState({ crisisStage: 1, jobActive: true }),
      "checking",
    );
    assert.equal(
      resolveGlobeHudState({ crisisStage: null, jobActive: true }),
      "checking",
    );
  });
});
