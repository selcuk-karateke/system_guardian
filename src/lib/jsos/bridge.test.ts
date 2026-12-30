import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { jsosPathFromSegments } from "./path";

describe("jsos bridge path", () => {
  it("joins catch-all segments", () => {
    assert.equal(jsosPathFromSegments(["chat", "send"]), "chat/send");
    assert.equal(jsosPathFromSegments(["snapshot"]), "snapshot");
    assert.equal(jsosPathFromSegments(undefined), "");
  });
});
