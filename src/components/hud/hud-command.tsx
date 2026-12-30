"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Send } from "lucide-react";
import type { HudChatMessage, HudSession } from "@/lib/openclaw/messages";
import { HudCore } from "./hud-core";
import { HudPanel } from "./hud-panel";

type Overview = {
  crisisStage: number | null;
  gatewayConfigured: boolean;
  servers: Array<{
    id: string;
    name: string;
    host: string;
    status: string;
    openAlertCount: number;
    cpuPercent: number | null;
  }>;
  alerts: Array<{
    id: string;
    level: string;
    module: string;
    message: string;
    createdAt: string;
  }>;
};

type HudStatus = {
  ok: boolean;
  gatewayConfigured: boolean;
  identity: string | null;
  error: string | null;
};

async function readJson(res: Response): Promise<Record<string, unknown>> {
  try {
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return { error: "Ungültige Antwort" };
  }
}

function tone(status: string): string {
  if (status === "critical" || status === "crit") return "crit";
  if (status === "warning" || status === "warn") return "warn";
  if (status === "ok" || status === "healthy") return "ok";
  return "";
}

export function HudCommand() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [status, setStatus] = useState<HudStatus | null>(null);
  const [sessions, setSessions] = useState<HudSession[]>([]);
  const [sessionKey, setSessionKey] = useState("");
  const [messages, setMessages] = useState<HudChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [chatError, setChatError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);

  const ready = Boolean(status?.ok && sessionKey);
  const alert = Boolean(overview?.crisisStage && overview.crisisStage <= 2);

  useEffect(() => {
    let cancelled = false;
    async function boot() {
      setLoading(true);
      const [overviewRes, statusRes] = await Promise.all([
        fetch("/api/hud/overview", { cache: "no-store" }),
        fetch("/api/hud/status", { cache: "no-store" }),
      ]);
      const overviewBody = await readJson(overviewRes);
      const statusBody = await readJson(statusRes);
      if (cancelled) return;

      if (!overviewRes.ok) {
        setOverviewError(
          typeof overviewBody.error === "string"
            ? overviewBody.error
            : "Lage nicht erreichbar",
        );
      } else {
        setOverview({
          crisisStage:
            typeof overviewBody.crisisStage === "number"
              ? overviewBody.crisisStage
              : null,
          gatewayConfigured: overviewBody.gatewayConfigured === true,
          servers: Array.isArray(overviewBody.servers)
            ? (overviewBody.servers as Overview["servers"])
            : [],
          alerts: Array.isArray(overviewBody.alerts)
            ? (overviewBody.alerts as Overview["alerts"])
            : [],
        });
      }

      const nextStatus: HudStatus = {
        ok: statusBody.ok === true,
        gatewayConfigured: statusBody.gatewayConfigured === true,
        identity:
          typeof statusBody.identity === "string" ? statusBody.identity : null,
        error: typeof statusBody.error === "string" ? statusBody.error : null,
      };
      setStatus(nextStatus);

      if (nextStatus.ok) {
        const sessionsRes = await fetch("/api/hud/sessions", {
          cache: "no-store",
        });
        const sessionsBody = await readJson(sessionsRes);
        if (!cancelled) {
          if (!sessionsRes.ok) {
            setChatError(
              typeof sessionsBody.error === "string"
                ? sessionsBody.error
                : "Chat-Schnittstelle nicht erreichbar",
            );
          } else {
            const list = Array.isArray(sessionsBody.sessions)
              ? (sessionsBody.sessions as HudSession[])
              : [];
            setSessions(list);
            setSessionKey(list[0]?.key ?? "");
          }
        }
      } else {
        setChatError(
          nextStatus.error ||
            (nextStatus.gatewayConfigured
              ? "Access-Identität fehlt"
              : "OpenClaw-Gateway ist nicht konfiguriert"),
        );
      }
      if (!cancelled) setLoading(false);
    }
    void boot();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!sessionKey || !status?.ok) return;
    let cancelled = false;
    async function loadHistory() {
      const res = await fetch(
        `/api/hud/chat?sessionKey=${encodeURIComponent(sessionKey)}`,
        { cache: "no-store" },
      );
      const body = await readJson(res);
      if (cancelled) return;
      if (!res.ok) {
        setChatError(
          typeof body.error === "string"
            ? body.error
            : "Chat-Schnittstelle nicht erreichbar",
        );
        return;
      }
      setMessages(
        Array.isArray(body.messages) ? (body.messages as HudChatMessage[]) : [],
      );
    }
    void loadHistory();
    return () => {
      cancelled = true;
    };
  }, [sessionKey, status?.ok]);

  async function send() {
    const message = draft.trim();
    if (!ready || !message || sending) return;
    setSending(true);
    setChatError(null);
    const idempotencyKey = crypto.randomUUID();
    const res = await fetch("/api/hud/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sessionKey, message, idempotencyKey }),
    });
    const body = await readJson(res);
    if (!res.ok) {
      setChatError(
        typeof body.error === "string"
          ? body.error
          : "Chat-Schnittstelle nicht erreichbar",
      );
      setSending(false);
      return;
    }
    setDraft("");
    for (let i = 0; i < 6; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 700));
      const historyRes = await fetch(
        `/api/hud/chat?sessionKey=${encodeURIComponent(sessionKey)}`,
        { cache: "no-store" },
      );
      const historyBody = await readJson(historyRes);
      if (historyRes.ok && Array.isArray(historyBody.messages)) {
        setMessages(historyBody.messages as HudChatMessage[]);
      }
    }
    setSending(false);
  }

  const servers = overview?.servers ?? [];
  const alerts = overview?.alerts ?? [];

  return (
    <div className="hud-cc">
      {loading ? <p className="hud-empty">Lade Kommandozentrale…</p> : null}
      <div className="hud-home">
        <HudPanel className="agents" title="Active Agents" right={<span>{servers.length}</span>}>
          {overviewError ? (
            <p className="hud-error">{overviewError}</p>
          ) : servers.length === 0 ? (
            <p className="hud-empty">Keine Server</p>
          ) : (
            servers.map((server) => (
              <div className="hud-row" key={server.id}>
                <span className={`hud-dot ${tone(server.status)}`} />
                <strong>{server.name}</strong>
                <em>
                  {server.openAlertCount > 0
                    ? `${server.openAlertCount} offen`
                    : server.status}
                </em>
              </div>
            ))
          )}
        </HudPanel>

        <HudCore
          alert={alert}
          label={
            status?.identity
              ? status.identity
              : overview?.crisisStage
                ? `S${overview.crisisStage}`
                : "K.I.B.O."
          }
        />

        <HudPanel className="feed" title="Live Intelligence Feed" right={<span>{alerts.length}</span>}>
          {overviewError ? (
            <p className="hud-error">{overviewError}</p>
          ) : alerts.length === 0 ? (
            <p className="hud-empty">Keine offenen Meldungen</p>
          ) : (
            alerts.slice(0, 6).map((item) => (
              <div className="hud-row" key={item.id}>
                <span className={`hud-dot ${tone(item.level)}`} />
                <strong>{item.module}</strong>
                <em>{item.level}</em>
              </div>
            ))
          )}
        </HudPanel>

        <HudPanel className="timeline" title="Mission Timeline">
          {alerts.length === 0 ? (
            <p className="hud-empty">Keine Timeline</p>
          ) : (
            alerts.slice(0, 5).map((item) => (
              <div className="hud-row" key={`t-${item.id}`}>
                <span className={`hud-dot ${tone(item.level)}`} />
                <strong>{item.message}</strong>
                <em>
                  {new Date(item.createdAt).toLocaleTimeString("de-DE", {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </em>
              </div>
            ))
          )}
        </HudPanel>

        <div className="hud-home-bottom">
          <HudPanel title="Memory Insights">
            <p className="hud-empty">
              Guardian-Historie bleibt unter{" "}
              <Link href="/history">Historie</Link>.
            </p>
          </HudPanel>
          <HudPanel title="LLM Status">
            <div className="hud-row">
              <span
                className={`hud-dot ${overview?.gatewayConfigured ? "ok" : "warn"}`}
              />
              <strong>OpenClaw</strong>
              <em>
                {overview?.gatewayConfigured ? "konfiguriert" : "nicht gesetzt"}
              </em>
            </div>
            <div className="hud-row">
              <span className={`hud-dot ${status?.identity ? "ok" : "warn"}`} />
              <strong>Access</strong>
              <em>{status?.identity ?? "Identität fehlt"}</em>
            </div>
          </HudPanel>
          <HudPanel title="Notes">
            <p className="hud-empty">
              {alerts.length} offene Warnungen
              {overview?.crisisStage ? ` · S${overview.crisisStage}` : ""}
            </p>
          </HudPanel>
        </div>

        <HudPanel className="commands" title="Quick Commands">
          <div className="hud-row">
            <span className="hud-dot" />
            <Link href="/">Dashboard</Link>
            <em>Lage</em>
          </div>
          <div className="hud-row">
            <span className="hud-dot" />
            <Link href="/monitor">Monitor</Link>
            <em>Wand</em>
          </div>
          <div className="hud-row">
            <span className="hud-dot" />
            <Link href="/settings">Einstellungen</Link>
            <em>Ops</em>
          </div>
        </HudPanel>
      </div>

      <div>
        {sessions.length > 0 ? (
          <div className="mb-2 flex flex-wrap gap-2">
            {sessions.map((row) => (
              <button
                key={row.key}
                type="button"
                className="rounded-full border border-cyan-400/30 px-3 py-1 text-xs text-cyan-100"
                onClick={() => setSessionKey(row.key)}
              >
                {row.label}
              </button>
            ))}
          </div>
        ) : null}
        {chatError ? <p className="hud-error">{chatError}</p> : null}
        {messages.length > 0 ? (
          <div className="hud-chat-log">
            {messages.slice(-4).map((msg) => (
              <div key={msg.id}>
                {msg.role}: {msg.text}
              </div>
            ))}
          </div>
        ) : null}
        <form
          className="hud-composer"
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
        >
          <textarea
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Nachricht an KIBO"
            disabled={!ready || sending}
            rows={2}
          />
          <button
            type="submit"
            className="hud-send"
            disabled={!ready || sending || !draft.trim()}
            aria-label="Senden"
          >
            <Send className="size-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
