import {
  isCloudflareAccessConfigured,
} from "./config";
import { readAccessHeaders } from "./headers";
import { verifyCloudflareAccessJwt } from "./jwt";

export type AccessIdentity = {
  email: string;
  assertion: string;
};

export type AccessIdentityResult =
  | { ok: true; identity: AccessIdentity }
  | { ok: false; status: number; error: string };

/**
 * Gateway calls need a verified Access person.
 * Missing Access config does not lock the existing Guardian UI.
 */
export async function requireGatewayIdentity(
  headers: Headers,
): Promise<AccessIdentityResult> {
  const pair = readAccessHeaders(headers);
  if (!pair) {
    return {
      ok: false,
      status: 401,
      error: "Access-Identität fehlt",
    };
  }
  if (!isCloudflareAccessConfigured()) {
    return {
      ok: false,
      status: 503,
      error: "Cloudflare Access ist nicht konfiguriert",
    };
  }
  try {
    const verified = await verifyCloudflareAccessJwt(
      pair.assertion,
      pair.email,
    );
    return {
      ok: true,
      identity: { email: verified.email, assertion: pair.assertion },
    };
  } catch (err) {
    return {
      ok: false,
      status: 401,
      error: err instanceof Error ? err.message : "Access-JWT ungültig",
    };
  }
}

export function clientAddressFromHeaders(headers: Headers): string | null {
  const cf = headers.get("cf-connecting-ip")?.trim();
  if (cf) return cf;
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || null;
}
