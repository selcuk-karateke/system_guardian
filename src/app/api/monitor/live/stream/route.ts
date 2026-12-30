import { NextRequest } from "next/server";
import {
  getFreshAgentLive,
  toMonitorLivePayload,
} from "@/lib/agent/ingest";
import { AGENT_FRESH_MS } from "@/lib/agent/types";
import { requireApiSession } from "@/lib/auth/require-role";
import {
  clampLiveStreamIntervalMs,
  encodeSseComment,
  encodeSseData,
} from "@/lib/monitor/live-stream";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * SSE push of the same payload as GET /api/monitor/live.
 * Session-Auth when AUTH is on. intervalMs is clamped to 2s–5min.
 */
export async function GET(req: NextRequest) {
  const gate = await requireApiSession();
  if (!gate.ok) return gate.response;

  const serverId = req.nextUrl.searchParams.get("serverId")?.trim();
  if (!serverId) {
    return new Response(JSON.stringify({ ok: false, error: "serverId required" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const intervalMs = clampLiveStreamIntervalMs(
    req.nextUrl.searchParams.get("intervalMs"),
  );
  const encoder = new TextEncoder();
  let stop: (() => void) | null = null;

  const stream = new ReadableStream({
    start(controller) {
      let closed = false;
      let timer: ReturnType<typeof setTimeout> | null = null;

      const close = () => {
        if (closed) return;
        closed = true;
        if (timer) clearTimeout(timer);
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      };
      stop = close;

      const push = async () => {
        if (closed) return;
        try {
          const live = await getFreshAgentLive(serverId, AGENT_FRESH_MS);
          if (closed) return;
          controller.enqueue(
            encoder.encode(encodeSseData(toMonitorLivePayload(live))),
          );
        } catch {
          if (closed) return;
          controller.enqueue(
            encoder.encode(
              encodeSseData({ ok: false, error: "live unavailable" }),
            ),
          );
        }
        if (!closed) {
          controller.enqueue(encoder.encode(encodeSseComment("keepalive")));
          timer = setTimeout(() => void push(), intervalMs);
        }
      };

      req.signal.addEventListener("abort", close);
      void push();
    },
    cancel() {
      stop?.();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
