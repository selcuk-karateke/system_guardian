import { desc, eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { metricsSnapshots } from "@/db/schema";
import {
  clientAddressFromHeaders,
  requireGatewayIdentity,
} from "@/lib/access/identity";
import { requireApiSession } from "@/lib/auth/require-role";
import type { HudHealthData } from "@/lib/jsos/system-payload";
import { buildHudSystemPayload } from "@/lib/jsos/system-payload";
import {
  getGlobalCrisisStage,
  getLatestCheckByModule,
  getRecentAlerts,
  getServerOverview,
  getServersWithStatus,
} from "@/lib/dashboard-data";
import { hudRuntimeStatus } from "@/lib/hud/proxy";
import {
  callOpenClawRpc,
  OpenClawGatewayError,
} from "@/lib/openclaw/gateway";
import {
  normalizeHudMessages,
  normalizeHudSessions,
} from "@/lib/openclaw/messages";

const MAX_MESSAGE = 8_000;
const MAX_SESSION_KEY = 512;

type Text = string | { de: string; en: string };

export type JsosDashboardState = {
  now: number;
  connection: "live" | "offline";
  alert: boolean;
  operator: { name: string; role: string };
  core: {
    id: string;
    label: string;
    status: Text;
    tone: "cyan" | "green" | "amber" | "red" | "purple" | "blue";
    icon: string;
  }[];
  feed: {
    id: string;
    title: Text;
    sub: Text;
    tag: "INFO" | "WARN" | "TIP" | "LIVE" | "ERROR" | "DONE";
    tone: "cyan" | "green" | "amber" | "red" | "purple" | "blue";
    icon: string;
    at: number;
  }[];
  agents: {
    id: string;
    name: string;
    role: string;
    status: "active" | "standby" | "done" | "error";
    tone: "cyan" | "green" | "amber" | "red" | "purple" | "blue";
    icon: string;
  }[];
  timeline: {
    id: string;
    time: string;
    title: string;
    status: "done" | "running" | "upcoming";
    eta: Text;
    progress: number;
    tone: "cyan" | "green" | "amber" | "red" | "purple" | "blue";
  }[];
  system:
    | { node: string; cpu: number; ram: number; disk: number }
    | { node: string; available: false };
  memory: {
    memories: number | null;
    activeSessions: number;
    toolCalls: number | null;
  };
  llms: {
    id: string;
    name: string;
    detail: Text;
    status: "connected" | "standby" | "offline";
    initial: string;
  }[];
  nodes: {
    id: string;
    name: string;
    detail: Text;
    status: "online" | "idle" | "offline";
    ping: number;
    metric?: Text;
  }[];
  env: { location: string; weather: Text; network: Text };
  alerts: number;
  activity: number;
  sessionsOpen: number;
  lanesRunning: number;
};

type SessionRow = {
  key: string;
  agentId: string;
  agentName: string;
  label: string;
  status: string;
  running: boolean;
  background: boolean;
  pinned: boolean;
  unread: boolean;
};

const EMPTY_ROOM = {
  gen: 0,
  seq: 0,
  settings: { members: [] as string[], mode: "mention", maxRounds: 3 },
  contexts: {},
  seen: {},
  floor: {},
  epoch: {},
  viewFrom: 0,
  activity: {},
  messages: [] as unknown[],
  updatedAt: 0,
};

function localized(de: string, en: string): Text {
  return { de, en };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : null;
}

function readSessionKey(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const key = value.trim();
  if (!key || key.length > MAX_SESSION_KEY) return null;
  return key;
}

function jsonError(error: string, status: number) {
  return NextResponse.json({ error }, { status });
}

function emptyGraphStatus() {
  return {
    builtAt: null,
    nodes: 0,
    building: false,
    failed: false,
    limited: true,
    due: false,
    retryAfterMs: 0,
  };
}

async function requireBridgeSession() {
  return requireApiSession();
}

type GatewayCtx = {
  identityEmail: string;
  rpc: (method: string, params: Record<string, unknown>) => Promise<unknown>;
};

async function optionalGateway(
  request: NextRequest,
): Promise<GatewayCtx | null> {
  const identity = await requireGatewayIdentity(request.headers);
  if (!identity.ok) return null;
  const clientAddress = clientAddressFromHeaders(request.headers);
  if (!clientAddress) return null;
  return {
    identityEmail: identity.identity.email,
    rpc: (method, params) =>
      callOpenClawRpc({
        identity: identity.identity,
        clientAddress,
        method,
        params,
      }),
  };
}

async function requireGateway(
  request: NextRequest,
): Promise<GatewayCtx | NextResponse> {
  const identity = await requireGatewayIdentity(request.headers);
  if (!identity.ok) return jsonError(identity.error, identity.status);
  const clientAddress = clientAddressFromHeaders(request.headers);
  if (!clientAddress) return jsonError("Client-Adresse fehlt", 400);
  return {
    identityEmail: identity.identity.email,
    rpc: (method, params) =>
      callOpenClawRpc({
        identity: identity.identity,
        clientAddress,
        method,
        params,
      }),
  };
}

function isResponse(value: GatewayCtx | NextResponse): value is NextResponse {
  return value instanceof NextResponse;
}

function mapSessions(payload: unknown): SessionRow[] {
  return normalizeHudSessions(payload).map((session) => {
    const agentId = session.key.split(":")[1] || "main";
    return {
      key: session.key,
      agentId,
      agentName: agentId,
      label: session.label,
      status: "idle",
      running: false,
      background: false,
      pinned: false,
      unread: false,
    };
  });
}

function mapAgents(payload: unknown, sessions: SessionRow[]) {
  const root = asRecord(payload);
  const rows = Array.isArray(root?.agents) ? root.agents : [];
  const agents = [];
  for (const row of rows) {
    const item = asRecord(row);
    if (!item || typeof item.id !== "string") continue;
    const owned = sessions.filter((session) => session.agentId === item.id);
    agents.push({
      id: item.id,
      name: typeof item.name === "string" ? item.name : item.id,
      emoji:
        typeof asRecord(item.identity)?.emoji === "string"
          ? String(asRecord(item.identity)?.emoji)
          : undefined,
      model:
        typeof asRecord(item.model)?.primary === "string"
          ? String(asRecord(item.model)?.primary)
          : undefined,
      fallbacks: Array.isArray(asRecord(item.model)?.fallbacks)
        ? (asRecord(item.model)?.fallbacks as unknown[]).filter(
            (value): value is string => typeof value === "string",
          )
        : [],
      isDefault: item.id === root?.defaultId,
      sessions: owned.length,
      running: owned.filter((session) => session.running).length,
    });
  }
  if (agents.length === 0) {
    return [
      {
        id: "main",
        name: "KIBO",
        fallbacks: [] as string[],
        isDefault: true,
        sessions: sessions.length,
        running: 0,
      },
    ];
  }
  return agents;
}

export async function loadJsosSnapshot(
  operatorName: string,
): Promise<JsosDashboardState> {
  const [servers, alerts, crisisStage] = await Promise.all([
    getServersWithStatus(),
    getRecentAlerts(24),
    getGlobalCrisisStage(),
  ]);
  const primary = servers[0];
  const hasMetrics =
    primary &&
    primary.cpuPercent != null &&
    primary.ramPercent != null &&
    primary.diskPercent != null;
  const critical = alerts.some((alert) => alert.level === "critical");
  const warning = alerts.some((alert) => alert.level === "warning");
  const feed = alerts.slice(0, 12).map((alert) => ({
    id: alert.id,
    title: alert.message,
    sub: `${alert.module} · ${alert.level}`,
    tag:
      alert.level === "critical"
        ? ("ERROR" as const)
        : alert.level === "warning"
          ? ("WARN" as const)
          : ("INFO" as const),
    tone:
      alert.level === "critical"
        ? ("red" as const)
        : alert.level === "warning"
          ? ("amber" as const)
          : ("cyan" as const),
    icon: alert.level === "critical" ? "error" : "warn",
    at: alert.lastSeenAt?.getTime() ?? alert.createdAt.getTime(),
  }));
  const nodes = servers.map((server) => ({
    id: server.id,
    name: server.name,
    detail: server.host,
    status:
      server.status === "critical"
        ? ("offline" as const)
        : server.status === "warning"
          ? ("idle" as const)
          : ("online" as const),
    ping: 0,
    metric:
      server.openAlertCount > 0
        ? localized(
            `${server.openAlertCount} Alerts`,
            `${server.openAlertCount} alerts`,
          )
        : localized("OK", "OK"),
  }));
  const gateway = hudRuntimeStatus().gatewayConfigured;
  return {
    now: Date.now(),
    connection: "live",
    alert: critical || crisisStage === 1,
    operator: { name: operatorName, role: "Operator" },
    core: [
      {
        id: "gateway",
        label: "Gateway",
        status: gateway
          ? localized("Bereit", "Ready")
          : localized("Optional", "Optional"),
        tone: gateway ? "green" : "amber",
        icon: "core",
      },
      {
        id: "memory",
        label: "Memory",
        status: localized(`${alerts.length} Alerts`, `${alerts.length} alerts`),
        tone: "blue",
        icon: "memory",
      },
      {
        id: "voice",
        label: "Voice",
        status: localized("Bereit", "Ready"),
        tone: "cyan",
        icon: "voice",
      },
      {
        id: "agents",
        label: "Agents",
        status: localized(
          `${servers.length} Server`,
          `${servers.length} servers`,
        ),
        tone: "purple",
        icon: "agents",
      },
      {
        id: "llms",
        label: "LLMs",
        status: gateway
          ? localized("OpenClaw", "OpenClaw")
          : localized("Nicht verbunden", "Not linked"),
        tone: gateway ? "amber" : "blue",
        icon: "llm",
      },
      {
        id: "system",
        label: "System",
        status: critical
          ? "ALARM"
          : warning
            ? localized("Warnung", "Warning")
            : "Optimal",
        tone: critical ? "red" : warning ? "amber" : "green",
        icon: "system",
      },
    ],
    feed,
    agents: servers.map((server) => ({
      id: server.id,
      name: server.name,
      role: server.host,
      status:
        server.status === "critical"
          ? ("error" as const)
          : server.status === "warning"
            ? ("standby" as const)
            : ("active" as const),
      tone:
        server.status === "critical"
          ? ("red" as const)
          : server.status === "warning"
            ? ("amber" as const)
            : ("green" as const),
      icon: "shield",
    })),
    timeline: servers.slice(0, 6).map((server) => ({
      id: server.id,
      time: server.lastCheckAt
        ? server.lastCheckAt.toLocaleTimeString("de-DE", {
            hour: "2-digit",
            minute: "2-digit",
          })
        : "—",
      title: server.name,
      status:
        server.status === "healthy"
          ? ("done" as const)
          : ("running" as const),
      eta:
        server.openAlertCount > 0
          ? localized(
              `${server.openAlertCount} offen`,
              `${server.openAlertCount} open`,
            )
          : localized("Ruhig", "Quiet"),
      progress: server.status === "healthy" ? 1 : 0.45,
      tone:
        server.status === "critical"
          ? ("red" as const)
          : server.status === "warning"
            ? ("amber" as const)
            : ("cyan" as const),
    })),
    system: hasMetrics
      ? {
          node: primary.name,
          cpu: primary.cpuPercent ?? 0,
          ram: primary.ramPercent ?? 0,
          disk: primary.diskPercent ?? 0,
        }
      : { node: primary?.name ?? "Guardian", available: false },
    memory: {
      memories: null,
      activeSessions: servers.length,
      toolCalls: null,
    },
    llms: [
      {
        id: "openclaw",
        name: "OpenClaw",
        detail: gateway
          ? localized("Gateway konfiguriert", "Gateway configured")
          : localized("Nicht verknüpft", "Not linked"),
        status: gateway ? "standby" : "offline",
        initial: "O",
      },
    ],
    nodes,
    env: {
      location: "—",
      weather: "—",
      network: "Guardian",
    },
    alerts: alerts.length,
    activity: servers.length
      ? servers.filter((server) => server.status !== "healthy").length /
        servers.length
      : 0,
    sessionsOpen: 0,
    lanesRunning: servers.filter((server) => server.status !== "healthy")
      .length,
  };
}

async function readJson(request: NextRequest): Promise<Record<string, unknown>> {
  try {
    const body: unknown = await request.json();
    return asRecord(body) ?? {};
  } catch {
    return {};
  }
}

async function gatewayCall(
  ctx: GatewayCtx,
  method: string,
  params: Record<string, unknown>,
) {
  try {
    return await ctx.rpc(method, params);
  } catch (err) {
    if (err instanceof OpenClawGatewayError) {
      throw err;
    }
    throw new OpenClawGatewayError("Chat-Schnittstelle nicht erreichbar", 502);
  }
}

export async function handleJsosGet(
  request: NextRequest,
  path: string,
): Promise<NextResponse> {
  const session = await requireBridgeSession();
  if (!session.ok) return session.response;

  try {
    if (path === "snapshot") {
      return NextResponse.json(await loadJsosSnapshot(session.username));
    }
    if (path === "hud") {
      const gateway = await optionalGateway(request);
      let chat: string | undefined;
      if (gateway) {
        try {
          const rows = mapSessions(
            await gatewayCall(gateway, "sessions.list", {
              limit: 60,
              ownerFirst: true,
            }),
          );
          chat = rows[0]?.key;
        } catch {
          chat = undefined;
        }
      }
      return NextResponse.json({
        write: Boolean(gateway),
        chat,
        access: gateway?.identityEmail,
      });
    }
    if (path === "sessions") {
      const gateway = await optionalGateway(request);
      if (!gateway) return NextResponse.json({ total: 0, rows: [] });
      const rows = mapSessions(
        await gatewayCall(gateway, "sessions.list", {
          limit: 60,
          ownerFirst: true,
        }),
      );
      const running = request.nextUrl.searchParams.get("running");
      const filtered =
        running === "1" ? rows.filter((row) => row.running) : rows;
      return NextResponse.json({ total: filtered.length, rows: filtered });
    }
    if (path === "agents") {
      const gateway = await optionalGateway(request);
      if (!gateway) {
        return NextResponse.json({
          agents: [
            {
              id: "main",
              name: "KIBO",
              fallbacks: [],
              isDefault: true,
              sessions: 0,
              running: 0,
            },
          ],
        });
      }
      const [agentsPayload, sessionsPayload] = await Promise.all([
        gatewayCall(gateway, "agents.list", {}).catch(() => ({ agents: [] })),
        gatewayCall(gateway, "sessions.list", {
          limit: 60,
          ownerFirst: true,
        }).catch(() => ({ sessions: [] })),
      ]);
      return NextResponse.json({
        agents: mapAgents(agentsPayload, mapSessions(sessionsPayload)),
      });
    }
    if (path === "session") {
      const gateway = await requireGateway(request);
      if (isResponse(gateway)) return gateway;
      const key = readSessionKey(request.nextUrl.searchParams.get("key"));
      if (!key) return jsonError("sessionKey fehlt", 400);
      const payload = await gatewayCall(gateway, "chat.history", {
        sessionKey: key,
        limit: 80,
      });
      const messages = normalizeHudMessages(payload).map((message) => ({
        ...message,
        isError: false,
      }));
      return NextResponse.json({
        session: { key, label: key },
        total: messages.length,
        hasMore: false,
        messages,
      });
    }
    if (path === "session/message") {
      return NextResponse.json({ ok: false, unavailableReason: "not_found" });
    }
    if (path === "session/setup") {
      return NextResponse.json({
        session: { fresh: true },
        restricted: true,
        models: [],
        usage: [],
      });
    }
    if (path === "session/work") {
      return NextResponse.json({
        progress: null,
        goal: null,
        subagents: [],
      });
    }
    if (path === "commands") {
      return NextResponse.json({ commands: [] });
    }
    if (path === "feed") {
      const snapshot = await loadJsosSnapshot(session.username);
      return NextResponse.json({ items: snapshot.feed });
    }
    if (path === "core") {
      const snapshot = await loadJsosSnapshot(session.username);
      return NextResponse.json({
        healthy: !snapshot.alert,
        plugins: { loaded: [], errors: [], unavailable: [] },
        channels: [],
        system: null,
      });
    }
    if (path === "cost") {
      return NextResponse.json({
        daily: [],
        totals: { costUsd: 0, tokens: 0 },
        breakdown: null,
      });
    }
    if (path === "providers") {
      return NextResponse.json({ providers: [] });
    }
    if (path === "nodes") {
      const snapshot = await loadJsosSnapshot(session.username);
      return NextResponse.json({
        nodes: snapshot.nodes.map((node) => ({
          id: node.id,
          name: node.name,
          connected: node.status === "online",
          paired: true,
          caps: 0,
          commands: 0,
        })),
        clients: [],
      });
    }
    if (path === "skills") {
      return NextResponse.json({ skills: [], toolGroups: [] });
    }
    if (path === "cron") {
      return NextResponse.json({ jobs: [], canRun: false });
    }
    if (path === "cron/runs") {
      return NextResponse.json({ runs: [] });
    }
    if (path === "coding/targets") {
      return NextResponse.json([]);
    }
    if (path === "coding/sessions") {
      return NextResponse.json({
        catalogs: [
          { id: "codex", status: "unavailable", sessions: [] },
          { id: "claude", status: "unavailable", sessions: [] },
        ],
      });
    }
    if (path === "coding/catalog") {
      return NextResponse.json({
        items: [],
        rows: [],
        sessions: [],
      });
    }
    if (path === "agent/files") {
      return NextResponse.json({ files: [] });
    }
    if (path === "memory/graph") {
      return NextResponse.json({
        building: false,
        totals: { nodes: 0, memory: 0, sessions: 0 },
        topics: [],
        nodes: [],
        edges: [],
      });
    }
    if (path === "memory" || path === "memory/gbrain") {
      return NextResponse.json({ results: [], index: null });
    }
    if (path === "memory/status") {
      return NextResponse.json({ status: "unavailable" });
    }
    if (path === "greeting") {
      const snapshot = await loadJsosSnapshot(session.username);
      return NextResponse.json({
        at: snapshot.now,
        spoken: snapshot.alert
          ? "Es gibt offene kritische Alerts."
          : "Guardian ist ruhig.",
        details: snapshot.feed.map((item) => String(item.title)).join("\n"),
        preparing: false,
        fresh: true,
      });
    }
    if (path === "visits") {
      const snapshot = await loadJsosSnapshot(session.username);
      return NextResponse.json({
        asOf: snapshot.now,
        gatewayConnected: hudRuntimeStatus().gatewayConfigured,
        startedAt: snapshot.now,
        droppedThrough: 0,
        jobLimitAt: null,
        items: snapshot.feed,
        approvals: [],
        completed: [],
      });
    }
    if (path === "room") {
      return NextResponse.json(EMPTY_ROOM);
    }
    if (path === "war-room") {
      return NextResponse.json({
        generation: 0,
        revision: 0,
        canWrite: false,
        history: [],
      });
    }
    if (path === "war-room/agents") {
      return NextResponse.json({ agents: [] });
    }
    if (path === "war-room/history") {
      return NextResponse.json({ items: [], rows: [] });
    }
    if (path === "war-room/approvals") {
      return NextResponse.json([]);
    }
    if (path === "system" || path === "system/summary") {
      const snapshot = await loadJsosSnapshot(session.username);
      if (snapshot.system && "available" in snapshot.system) {
        return jsonError("Host-Messwerte nicht verfügbar", 503);
      }
      const overview = await getServerOverview();
      const serverId = overview.server?.id;
      const healthCheck = serverId
        ? await getLatestCheckByModule("server_health", serverId)
        : undefined;
      const history = serverId
        ? await db
            .select()
            .from(metricsSnapshots)
            .where(eq(metricsSnapshots.serverId, serverId))
            .orderBy(desc(metricsSnapshots.createdAt))
            .limit(60)
        : [];
      const payload = buildHudSystemPayload({
        host: snapshot.system.node,
        health: (healthCheck?.data ?? null) as HudHealthData | null,
        metrics: overview.metrics ?? null,
        history,
      });
      if (path === "system/summary") {
        return NextResponse.json(payload.summary);
      }
      return NextResponse.json(payload.part);
    }
    if (path === "maintenance") {
      return NextResponse.json({
        at: Date.now(),
        connection: hudRuntimeStatus().gatewayConfigured ? "ok" : "offline",
        search: "skipped",
        graph: emptyGraphStatus(),
      });
    }
    if (path === "maintenance/graph") {
      return NextResponse.json(emptyGraphStatus());
    }
    if (path === "memory/node") {
      return NextResponse.json({ snippet: "" });
    }
    if (path === "library/profile") {
      return NextResponse.json(session.username);
    }
    if (path === "wake/status") {
      return NextResponse.json({ state: "closed" });
    }
    if (path.startsWith("talk/")) {
      return jsonError("Talk ist hier nicht verfügbar", 503);
    }
    return jsonError("Diese Funktion ist nicht verfügbar.", 404);
  } catch (err) {
    if (err instanceof OpenClawGatewayError) {
      return jsonError(err.message, err.status);
    }
    return jsonError("HUD-Daten nicht erreichbar", 503);
  }
}

export async function handleJsosPost(
  request: NextRequest,
  path: string,
): Promise<NextResponse> {
  const session = await requireBridgeSession();
  if (!session.ok) return session.response;
  const body = await readJson(request);

  try {
    if (path === "chat/send") {
      const gateway = await requireGateway(request);
      if (isResponse(gateway)) return gateway;
      const sessionKey = readSessionKey(body.sessionKey);
      const message =
        typeof body.message === "string" ? body.message.trim() : "";
      if (!sessionKey) return jsonError("sessionKey fehlt", 400);
      if (!message || message.length > MAX_MESSAGE) {
        return jsonError("Nachricht fehlt oder ist zu lang", 400);
      }
      const payload = await gatewayCall(gateway, "chat.send", {
        sessionKey,
        message,
        idempotencyKey: crypto.randomUUID(),
      });
      return NextResponse.json({ ok: true, result: payload });
    }
    if (path === "chat/abort") {
      const gateway = await requireGateway(request);
      if (isResponse(gateway)) return gateway;
      const sessionKey = readSessionKey(body.sessionKey);
      if (!sessionKey) return jsonError("sessionKey fehlt", 400);
      await gatewayCall(gateway, "chat.abort", { sessionKey });
      return NextResponse.json({ ok: true });
    }
    if (path === "hud-session") {
      const gateway = await requireGateway(request);
      if (isResponse(gateway)) return gateway;
      const agentId =
        typeof body.agentId === "string" && body.agentId.trim()
          ? body.agentId.trim()
          : "main";
      const listed = mapSessions(
        await gatewayCall(gateway, "sessions.list", {
          limit: 60,
          ownerFirst: true,
        }),
      );
      if (listed[0]?.key) {
        return NextResponse.json({ key: listed[0].key });
      }
      const created = await gatewayCall(gateway, "sessions.create", {
        agentId,
        displayName: "KIBO HUD",
      });
      const key =
        readSessionKey(asRecord(created)?.key) ||
        readSessionKey(created) ||
        listed[0]?.key;
      if (!key) return jsonError("Session konnte nicht angelegt werden", 502);
      return NextResponse.json({ key });
    }
    if (path === "task") {
      const gateway = await requireGateway(request);
      if (isResponse(gateway)) return gateway;
      const agentId =
        typeof body.agentId === "string" && body.agentId.trim()
          ? body.agentId.trim()
          : "main";
      const message =
        typeof body.message === "string" ? body.message.trim() : "";
      const created = await gatewayCall(gateway, "sessions.create", {
        agentId,
        displayName: message.slice(0, 60) || "KIBO HUD",
      });
      const key =
        readSessionKey(asRecord(created)?.key) || readSessionKey(created);
      if (!key) return jsonError("Session konnte nicht angelegt werden", 502);
      if (message) {
        await gatewayCall(gateway, "chat.send", {
          sessionKey: key,
          message,
          idempotencyKey: crypto.randomUUID(),
        });
      }
      return NextResponse.json({ key });
    }
    if (
      path === "session/archive" ||
      path === "session/delete" ||
      path === "session/rename" ||
      path === "session/setup" ||
      path === "session/goal"
    ) {
      return jsonError("Diese Funktion ist nicht verfügbar.", 501);
    }
    if (path === "greeting/prepare") {
      return NextResponse.json({ ok: true });
    }
    if (path === "maintenance/graph") {
      return NextResponse.json(emptyGraphStatus());
    }
    if (path === "cron/run") {
      return jsonError("Diese Funktion ist nicht verfügbar.", 501);
    }
    if (path.startsWith("room") || path.startsWith("war-room")) {
      return jsonError("War Room ist hier nicht verfügbar.", 501);
    }
    if (path.startsWith("talk/")) {
      return jsonError("Talk ist hier nicht verfügbar", 503);
    }
    return jsonError("Diese Funktion ist nicht verfügbar.", 404);
  } catch (err) {
    if (err instanceof OpenClawGatewayError) {
      return jsonError(err.message, err.status);
    }
    return jsonError("Chat-Schnittstelle nicht erreichbar", 502);
  }
}

