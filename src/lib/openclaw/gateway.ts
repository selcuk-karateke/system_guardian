import { randomUUID } from "node:crypto";
import type { AccessIdentity } from "@/lib/access/identity";
import {
  gatewayHttpToWs,
  getOpenClawGatewayOrigin,
  getOpenClawGatewayUrl,
} from "./config";

const HANDSHAKE_TIMEOUT_MS = 15_000;
const RPC_TIMEOUT_MS = 20_000;

export class OpenClawGatewayError extends Error {
  readonly status: number;

  constructor(message: string, status = 502) {
    super(message);
    this.name = "OpenClawGatewayError";
    this.status = status;
  }
}

type GatewayFrame = {
  type?: string;
  id?: string;
  ok?: boolean;
  event?: string;
  payload?: unknown;
  error?: { message?: string; details?: { code?: string } };
};

type NodeWebSocketCtor = {
  new (
    url: string,
    options?: { headers?: Record<string, string> },
  ): WebSocket;
};

function openSocket(url: string, headers: Record<string, string>): WebSocket {
  const Ctor = WebSocket as unknown as NodeWebSocketCtor;
  return new Ctor(url, { headers });
}

function parseFrame(raw: string): GatewayFrame | null {
  try {
    const value = JSON.parse(raw) as GatewayFrame;
    return value && typeof value === "object" ? value : null;
  } catch {
    return null;
  }
}

function waitFor(
  socket: WebSocket,
  predicate: (frame: GatewayFrame) => boolean,
  timeoutMs: number,
  timeoutMessage: string,
): Promise<GatewayFrame> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new OpenClawGatewayError(timeoutMessage, 504));
    }, timeoutMs);

    const onMessage = (event: MessageEvent) => {
      const raw = typeof event.data === "string" ? event.data : "";
      const frame = parseFrame(raw);
      if (!frame || !predicate(frame)) return;
      cleanup();
      resolve(frame);
    };
    const onError = () => {
      cleanup();
      reject(new OpenClawGatewayError("Chat-Schnittstelle nicht erreichbar"));
    };
    const onClose = () => {
      cleanup();
      reject(new OpenClawGatewayError("Chat-Schnittstelle nicht erreichbar"));
    };
    const cleanup = () => {
      clearTimeout(timer);
      socket.removeEventListener("message", onMessage);
      socket.removeEventListener("error", onError);
      socket.removeEventListener("close", onClose);
    };

    socket.addEventListener("message", onMessage);
    socket.addEventListener("error", onError);
    socket.addEventListener("close", onClose);
  });
}

export function buildGatewayUpgradeHeaders(input: {
  identity: AccessIdentity;
  clientAddress: string;
  origin: string;
  forwardedHost: string;
  forwardedProto: string;
}): Record<string, string> {
  return {
    Origin: input.origin,
    "cf-access-authenticated-user-email": input.identity.email,
    "cf-access-jwt-assertion": input.identity.assertion,
    "x-forwarded-user": input.identity.email,
    "x-forwarded-for": input.clientAddress,
    "x-forwarded-proto": input.forwardedProto,
    "x-forwarded-host": input.forwardedHost,
  };
}

export async function callOpenClawRpc(input: {
  identity: AccessIdentity;
  clientAddress: string;
  method: string;
  params: Record<string, unknown>;
}): Promise<unknown> {
  if (!input.identity.email || !input.identity.assertion) {
    throw new OpenClawGatewayError("Access-Identität fehlt", 401);
  }
  if (!input.clientAddress) {
    throw new OpenClawGatewayError("Client-Adresse fehlt", 400);
  }

  const gatewayUrl = getOpenClawGatewayUrl();
  if (!gatewayUrl) {
    throw new OpenClawGatewayError("OpenClaw-Gateway ist nicht konfiguriert", 503);
  }
  const origin = getOpenClawGatewayOrigin();
  if (!origin) {
    throw new OpenClawGatewayError("OpenClaw-Origin ist nicht konfiguriert", 503);
  }

  let forwardedHost = "localhost";
  let forwardedProto = "http";
  try {
    const parsed = new URL(origin);
    forwardedHost = parsed.host;
    forwardedProto = parsed.protocol.replace(":", "") || "http";
  } catch {
    /* keep defaults */
  }

  const wsUrl = gatewayHttpToWs(gatewayUrl);
  const headers = buildGatewayUpgradeHeaders({
    identity: input.identity,
    clientAddress: input.clientAddress,
    origin,
    forwardedHost,
    forwardedProto,
  });

  const socket = openSocket(wsUrl, headers);
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new OpenClawGatewayError("Chat-Schnittstelle nicht erreichbar", 504));
      }, HANDSHAKE_TIMEOUT_MS);
      socket.addEventListener("open", () => {
        clearTimeout(timer);
        resolve();
      });
      socket.addEventListener("error", () => {
        clearTimeout(timer);
        reject(new OpenClawGatewayError("Chat-Schnittstelle nicht erreichbar"));
      });
    });

    const challenge = await waitFor(
      socket,
      (frame) => frame.type === "event" && frame.event === "connect.challenge",
      HANDSHAKE_TIMEOUT_MS,
      "Gateway-Challenge fehlt",
    );
    const challengePayload =
      challenge.payload && typeof challenge.payload === "object"
        ? (challenge.payload as { ts?: unknown })
        : null;
    if (
      typeof challengePayload?.ts !== "number" ||
      !Number.isInteger(challengePayload.ts) ||
      challengePayload.ts < 0
    ) {
      throw new OpenClawGatewayError("Gateway-Challenge ungültig");
    }

    const connectId = randomUUID();
    socket.send(
      JSON.stringify({
        type: "req",
        id: connectId,
        method: "connect",
        params: {
          minProtocol: 4,
          maxProtocol: 4,
          client: {
            id: "openclaw-control-ui",
            version: "system-guardian",
            platform: "web",
            mode: "webchat",
          },
          role: "operator",
          scopes: ["operator.read", "operator.write"],
          caps: ["chat-only-assistant-text"],
          commands: [],
          permissions: {},
          locale: "de-DE",
          userAgent: "system-guardian-hud",
        },
      }),
    );

    const hello = await waitFor(
      socket,
      (frame) => frame.type === "res" && frame.id === connectId,
      HANDSHAKE_TIMEOUT_MS,
      "Gateway-Anmeldung fehlgeschlagen",
    );
    if (!hello.ok) {
      const code = hello.error?.details?.code;
      const message =
        hello.error?.message ||
        (code ? `Gateway lehnt die Anmeldung ab (${code})` : "Gateway lehnt die Anmeldung ab");
      throw new OpenClawGatewayError(message, 502);
    }

    const rpcId = randomUUID();
    socket.send(
      JSON.stringify({
        type: "req",
        id: rpcId,
        method: input.method,
        params: input.params,
      }),
    );
    const reply = await waitFor(
      socket,
      (frame) => frame.type === "res" && frame.id === rpcId,
      RPC_TIMEOUT_MS,
      "Gateway-Antwort fehlt",
    );
    if (!reply.ok) {
      throw new OpenClawGatewayError(
        reply.error?.message || "Gateway-Aufruf fehlgeschlagen",
        502,
      );
    }
    return reply.payload ?? null;
  } finally {
    try {
      socket.close();
    } catch {
      /* ignore */
    }
  }
}
