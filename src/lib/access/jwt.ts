import { createPublicKey, createVerify } from "node:crypto";
import {
  getCloudflareAccessAudience,
  getCloudflareAccessIssuer,
} from "./config";

type Jwk = {
  kid?: string;
  kty?: string;
  n?: string;
  e?: string;
  alg?: string;
};

type JwtPayload = {
  email?: string;
  aud?: string | string[];
  iss?: string;
  exp?: number;
  nbf?: number;
};

const CLOCK_SKEW_SEC = 60;
const JWKS_TTL_MS = 60 * 60 * 1000;

let jwksCache: { issuer: string; fetchedAt: number; keys: Jwk[] } | null =
  null;

function decodePart(part: string): unknown {
  return JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
}

function audienceMatches(
  aud: string | string[] | undefined,
  expected: string,
): boolean {
  if (typeof aud === "string") return aud === expected;
  return Array.isArray(aud) && aud.includes(expected);
}

async function loadJwks(issuer: string): Promise<Jwk[]> {
  const now = Date.now();
  if (
    jwksCache &&
    jwksCache.issuer === issuer &&
    now - jwksCache.fetchedAt < JWKS_TTL_MS
  ) {
    return jwksCache.keys;
  }
  const res = await fetch(`${issuer}/cdn-cgi/access/certs`, {
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error("Access-Zertifikate nicht erreichbar");
  }
  const body = (await res.json()) as { keys?: Jwk[] };
  const keys = Array.isArray(body.keys) ? body.keys : [];
  jwksCache = { issuer, fetchedAt: now, keys };
  return keys;
}

export function resetAccessJwksCache(): void {
  jwksCache = null;
}

export async function verifyCloudflareAccessJwt(
  assertion: string,
  expectedEmail: string,
): Promise<{ email: string }> {
  const issuer = getCloudflareAccessIssuer();
  const audience = getCloudflareAccessAudience();
  if (!issuer || !audience) {
    throw new Error("Cloudflare Access ist nicht konfiguriert");
  }

  const parts = assertion.split(".");
  if (parts.length !== 3) throw new Error("Access-JWT ungültig");
  const [headPart, payloadPart, signaturePart] = parts;
  if (!headPart || !payloadPart || !signaturePart) {
    throw new Error("Access-JWT ungültig");
  }

  const header = decodePart(headPart) as { alg?: string; kid?: string };
  if (header.alg !== "RS256") throw new Error("Access-JWT Algorithmus ungültig");

  const keys = await loadJwks(issuer);
  const jwk = keys.find((key) => key.kid && key.kid === header.kid) ?? keys[0];
  if (!jwk?.n || !jwk.e) throw new Error("Access-Schlüssel fehlt");

  const key = createPublicKey({ key: jwk, format: "jwk" });
  const verifier = createVerify("RSA-SHA256");
  verifier.update(`${headPart}.${payloadPart}`);
  verifier.end();
  const ok = verifier.verify(key, Buffer.from(signaturePart, "base64url"));
  if (!ok) throw new Error("Access-JWT Signatur ungültig");

  const payload = decodePart(payloadPart) as JwtPayload;
  const now = Math.floor(Date.now() / 1000);
  if (payload.iss !== issuer) throw new Error("Access-JWT Issuer ungültig");
  if (!audienceMatches(payload.aud, audience)) {
    throw new Error("Access-JWT Audience ungültig");
  }
  if (typeof payload.exp !== "number" || payload.exp + CLOCK_SKEW_SEC < now) {
    throw new Error("Access-JWT abgelaufen");
  }
  if (typeof payload.nbf === "number" && payload.nbf - CLOCK_SKEW_SEC > now) {
    throw new Error("Access-JWT noch nicht gültig");
  }

  const email = (payload.email ?? "").trim();
  if (!email) throw new Error("Access-JWT ohne E-Mail");
  if (email.toLowerCase() !== expectedEmail.trim().toLowerCase()) {
    throw new Error("Access-Header und JWT gehören nicht zusammen");
  }
  return { email };
}
