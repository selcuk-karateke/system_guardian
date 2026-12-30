import { NextRequest, NextResponse } from "next/server";
import { withHudGateway } from "@/lib/hud/proxy";
import { normalizeHudMessages } from "@/lib/openclaw/messages";

const MAX_MESSAGE = 8_000;
const MAX_SESSION_KEY = 512;

function readSessionKey(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const key = value.trim();
  if (!key || key.length > MAX_SESSION_KEY) return null;
  return key;
}

export async function GET(request: NextRequest) {
  return withHudGateway(request, async ({ rpc }) => {
    const sessionKey = readSessionKey(
      request.nextUrl.searchParams.get("sessionKey"),
    );
    if (!sessionKey) {
      return NextResponse.json(
        { error: "sessionKey fehlt" },
        { status: 400 },
      );
    }
    const payload = await rpc("chat.history", { sessionKey, limit: 80 });
    return NextResponse.json({
      ok: true,
      sessionKey,
      messages: normalizeHudMessages(payload),
    });
  });
}

export async function POST(request: NextRequest) {
  return withHudGateway(request, async ({ rpc }) => {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Ungültiges JSON" }, { status: 400 });
    }
    const record =
      body && typeof body === "object" ? (body as Record<string, unknown>) : {};
    const sessionKey = readSessionKey(record.sessionKey);
    const message =
      typeof record.message === "string" ? record.message.trim() : "";
    if (!sessionKey) {
      return NextResponse.json(
        { error: "sessionKey fehlt" },
        { status: 400 },
      );
    }
    if (!message || message.length > MAX_MESSAGE) {
      return NextResponse.json(
        { error: "Nachricht fehlt oder ist zu lang" },
        { status: 400 },
      );
    }
    const idempotencyKey =
      typeof record.idempotencyKey === "string" && record.idempotencyKey.trim()
        ? record.idempotencyKey.trim().slice(0, 128)
        : crypto.randomUUID();

    const payload = await rpc("chat.send", {
      sessionKey,
      message,
      idempotencyKey,
    });
    return NextResponse.json({
      ok: true,
      sessionKey,
      idempotencyKey,
      result: payload,
    });
  });
}
