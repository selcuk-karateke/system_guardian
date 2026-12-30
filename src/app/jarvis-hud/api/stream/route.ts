import { NextRequest } from "next/server";
import { requireApiSession } from "@/lib/auth/require-role";
import { loadJsosSnapshot } from "@/lib/jsos/bridge";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const session = await requireApiSession();
  if (!session.ok) return session.response;

  const encoder = new TextEncoder();
  let closed = false;
  const stream = new ReadableStream({
    async start(controller) {
      const send = async () => {
        if (closed) return;
        const snapshot = await loadJsosSnapshot(session.username);
        controller.enqueue(
          encoder.encode(
            `event: snapshot\ndata: ${JSON.stringify(snapshot)}\n\n`,
          ),
        );
      };
      try {
        await send();
      } catch {
        controller.close();
        return;
      }
      const timer = setInterval(() => {
        void send().catch(() => {
          closed = true;
          clearInterval(timer);
          try {
            controller.close();
          } catch {
            /* already closed */
          }
        });
      }, 2000);
      request.signal.addEventListener("abort", () => {
        closed = true;
        clearInterval(timer);
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      });
    },
    cancel() {
      closed = true;
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-store",
      Connection: "keep-alive",
    },
  });
}
