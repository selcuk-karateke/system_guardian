import assert from "node:assert/strict";
import { createSign, generateKeyPairSync } from "node:crypto";
import { afterEach, describe, it } from "node:test";
import { isCloudflareAccessRequired } from "./config";
import { readAccessHeaders } from "./headers";
import { requireGatewayIdentity } from "./identity";
import { resetAccessJwksCache, verifyCloudflareAccessJwt } from "./jwt";

const ISSUER_HOST = "guardian-test.cloudflareaccess.com";
const AUDIENCE = "hud-aud";

function signJwt(
  privateKey: ReturnType<typeof generateKeyPairSync>["privateKey"],
  payload: Record<string, unknown>,
  kid = "test-key",
): string {
  const header = Buffer.from(
    JSON.stringify({ alg: "RS256", kid, typ: "JWT" }),
  ).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${body}`);
  signer.end();
  return `${header}.${body}.${signer.sign(privateKey).toString("base64url")}`;
}

describe("Cloudflare Access gating", () => {
  const originalFetch = globalThis.fetch;
  const originalEnv = {
    required: process.env.CF_ACCESS_REQUIRED,
    team: process.env.CF_ACCESS_TEAM_DOMAIN,
    aud: process.env.CF_ACCESS_AUD,
  };

  afterEach(() => {
    globalThis.fetch = originalFetch;
    resetAccessJwksCache();
    if (originalEnv.required === undefined) delete process.env.CF_ACCESS_REQUIRED;
    else process.env.CF_ACCESS_REQUIRED = originalEnv.required;
    if (originalEnv.team === undefined) delete process.env.CF_ACCESS_TEAM_DOMAIN;
    else process.env.CF_ACCESS_TEAM_DOMAIN = originalEnv.team;
    if (originalEnv.aud === undefined) delete process.env.CF_ACCESS_AUD;
    else process.env.CF_ACCESS_AUD = originalEnv.aud;
  });

  it("keeps Access optional by default", () => {
    delete process.env.CF_ACCESS_REQUIRED;
    assert.equal(isCloudflareAccessRequired(), false);
  });

  it("reads both Access headers", () => {
    const headers = new Headers({
      "cf-access-authenticated-user-email": "ada@example.com",
      "cf-access-jwt-assertion": "token",
    });
    assert.deepEqual(readAccessHeaders(headers), {
      email: "ada@example.com",
      assertion: "token",
    });
    assert.equal(readAccessHeaders(new Headers()), null);
  });

  it("refuses a gateway identity when Access headers are missing", async () => {
    process.env.CF_ACCESS_TEAM_DOMAIN = ISSUER_HOST;
    process.env.CF_ACCESS_AUD = AUDIENCE;
    const result = await requireGatewayIdentity(new Headers());
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.status, 401);
      assert.equal(result.error, "Access-Identität fehlt");
    }
  });

  it("verifies a matching Access JWT and email", async () => {
    process.env.CF_ACCESS_TEAM_DOMAIN = ISSUER_HOST;
    process.env.CF_ACCESS_AUD = AUDIENCE;
    const { privateKey, publicKey } = generateKeyPairSync("rsa", {
      modulusLength: 2048,
    });
    const jwk = publicKey.export({ format: "jwk" });
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ keys: [{ ...jwk, kid: "test-key" }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      })) as typeof fetch;

    const assertion = signJwt(privateKey, {
      email: "ada@example.com",
      aud: AUDIENCE,
      iss: `https://${ISSUER_HOST}`,
      exp: Math.floor(Date.now() / 1000) + 300,
    });

    const verified = await verifyCloudflareAccessJwt(
      assertion,
      "ada@example.com",
    );
    assert.equal(verified.email, "ada@example.com");

    const headers = new Headers({
      "cf-access-authenticated-user-email": "ada@example.com",
      "cf-access-jwt-assertion": assertion,
    });
    const identity = await requireGatewayIdentity(headers);
    assert.equal(identity.ok, true);
  });

  it("rejects a JWT whose email does not match the header", async () => {
    process.env.CF_ACCESS_TEAM_DOMAIN = ISSUER_HOST;
    process.env.CF_ACCESS_AUD = AUDIENCE;
    const { privateKey, publicKey } = generateKeyPairSync("rsa", {
      modulusLength: 2048,
    });
    const jwk = publicKey.export({ format: "jwk" });
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ keys: [{ ...jwk, kid: "test-key" }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      })) as typeof fetch;

    const assertion = signJwt(privateKey, {
      email: "ada@example.com",
      aud: AUDIENCE,
      iss: `https://${ISSUER_HOST}`,
      exp: Math.floor(Date.now() / 1000) + 300,
    });

    await assert.rejects(
      () => verifyCloudflareAccessJwt(assertion, "other@example.com"),
      /nicht zusammen/,
    );
  });
});
