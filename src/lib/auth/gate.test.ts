import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  decideRequestGate,
  totpUsernameFromPending,
} from "./gate";

describe("decideRequestGate", () => {
  it("fails closed in production when auth is not configured", () => {
    const denied = decideRequestGate({
      pathname: "/",
      hasNextAction: false,
      hasSession: false,
      authEnabled: false,
      production: true,
    });
    assert.equal(denied.type, "misconfigured");

    const health = decideRequestGate({
      pathname: "/api/health",
      hasNextAction: false,
      hasSession: false,
      authEnabled: false,
      production: true,
    });
    assert.equal(health.type, "allow");
  });

  it("rejects server actions on /login without a session", () => {
    const denied = decideRequestGate({
      pathname: "/login",
      hasNextAction: true,
      hasSession: false,
      authEnabled: true,
      production: true,
    });
    assert.equal(denied.type, "unauthorized");
  });

  it("allows GET /login without a session", () => {
    const allowed = decideRequestGate({
      pathname: "/login",
      hasNextAction: false,
      hasSession: false,
      authEnabled: true,
      production: true,
    });
    assert.equal(allowed.type, "allow");
  });

  it("allows login API without a session", () => {
    const allowed = decideRequestGate({
      pathname: "/api/auth/login",
      hasNextAction: false,
      hasSession: false,
      authEnabled: true,
      production: true,
    });
    assert.equal(allowed.type, "allow");
  });

  it("allows admin machine API without a session", () => {
    const allowed = decideRequestGate({
      pathname: "/api/v1/status",
      hasNextAction: false,
      hasSession: false,
      authEnabled: true,
      production: true,
    });
    assert.equal(allowed.type, "allow");
  });

  it("requires a session for dashboard pages", () => {
    const denied = decideRequestGate({
      pathname: "/settings",
      hasNextAction: false,
      hasSession: false,
      authEnabled: true,
      production: false,
    });
    assert.equal(denied.type, "login");
  });
});

describe("totpUsernameFromPending", () => {
  it("uses only the pending cookie username", () => {
    assert.equal(totpUsernameFromPending("admin"), "admin");
    assert.equal(totpUsernameFromPending(null), null);
    assert.equal(totpUsernameFromPending("  "), null);
  });
});
