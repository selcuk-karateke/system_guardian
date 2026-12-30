import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { gatewayHttpToWs } from "./config";
import { callOpenClawRpc, buildGatewayUpgradeHeaders } from "./gateway";
import { normalizeHudMessages, normalizeHudSessions } from "./messages";

describe("OpenClaw HUD helpers", () => {
  it("converts the gateway URL to WebSocket", () => {
    assert.equal(
      gatewayHttpToWs("http://127.0.0.1:18789"),
      "ws://127.0.0.1:18789",
    );
    assert.equal(
      gatewayHttpToWs("https://gateway.example"),
      "wss://gateway.example",
    );
  });

  it("forwards the verified person and never a shared token", () => {
    const headers = buildGatewayUpgradeHeaders({
      identity: {
        email: "ada@example.com",
        assertion: "jwt-value",
      },
      clientAddress: "203.0.113.10",
      origin: "https://guardian.example",
      forwardedHost: "guardian.example",
      forwardedProto: "https",
    });
    assert.equal(headers["cf-access-authenticated-user-email"], "ada@example.com");
    assert.equal(headers["cf-access-jwt-assertion"], "jwt-value");
    assert.equal(headers["x-forwarded-user"], "ada@example.com");
    assert.equal(headers.Authorization, undefined);
    assert.equal(
      Object.values(headers).some((value) => value.includes("API_SECRET")),
      false,
    );
  });

  it("does not open the gateway without an identity", async () => {
    await assert.rejects(
      () =>
        callOpenClawRpc({
          identity: { email: "", assertion: "" },
          clientAddress: "203.0.113.10",
          method: "sessions.list",
          params: {},
        }),
      /Access-Identität fehlt/,
    );
  });

  it("normalizes sessions and history for the HUD", () => {
    assert.deepEqual(
      normalizeHudSessions({
        sessions: [{ key: "agent:main:default", displayName: "Main" }],
      }),
      [{ key: "agent:main:default", label: "Main" }],
    );
    assert.deepEqual(
      normalizeHudMessages({
        messages: [
          {
            role: "assistant",
            content: [{ type: "text", text: "Hallo" }],
            __openclaw: { id: "m1" },
          },
        ],
      }),
      [{ id: "m1", role: "assistant", text: "Hallo" }],
    );
  });
});
