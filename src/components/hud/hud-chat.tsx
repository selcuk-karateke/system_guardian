"use client";

import { useEffect, useMemo, useState } from "react";
import type { HudChatMessage, HudSession } from "@/lib/openclaw/messages";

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

export function HudChat() {
  const [status, setStatus] = useState<HudStatus | null>(null);
  const [sessions, setSessions] = useState<HudSession[]>([]);
  const [sessionKey, setSessionKey] = useState<string>("");
  const [messages, setMessages] = useState<HudChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);

  const ready = Boolean(status?.ok && sessionKey);
  const selected = useMemo(
    () => sessions.find((row) => row.key === sessionKey) ?? null,
    [sessions, sessionKey],
  );

  useEffect(() => {
    let cancelled = false;
    async function boot() {
      setLoading(true);
      setError(null);
      const statusRes = await fetch("/api/hud/status", { cache: "no-store" });
      const statusBody = await readJson(statusRes);
      if (cancelled) return;
      const nextStatus: HudStatus = {
        ok: statusBody.ok === true,
        gatewayConfigured: statusBody.gatewayConfigured === true,
        identity:
          typeof statusBody.identity === "string" ? statusBody.identity : null,
        error: typeof statusBody.error === "string" ? statusBody.error : null,
      };
      setStatus(nextStatus);
      if (!nextStatus.ok) {
        setError(
          nextStatus.error ||
            (nextStatus.gatewayConfigured
              ? "Access-Identität fehlt"
              : "OpenClaw-Gateway ist nicht konfiguriert"),
        );
        setLoading(false);
        return;
      }

      const sessionsRes = await fetch("/api/hud/sessions", { cache: "no-store" });
      const sessionsBody = await readJson(sessionsRes);
      if (cancelled) return;
      if (!sessionsRes.ok) {
        setError(
          typeof sessionsBody.error === "string"
            ? sessionsBody.error
            : "Chat-Schnittstelle nicht erreichbar",
        );
        setLoading(false);
        return;
      }
      const list = Array.isArray(sessionsBody.sessions)
        ? (sessionsBody.sessions as HudSession[])
        : [];
      setSessions(list);
      const first = list[0]?.key ?? "";
      setSessionKey(first);
      setLoading(false);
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
        setError(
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
    setError(null);
    const idempotencyKey = crypto.randomUUID();
    const res = await fetch("/api/hud/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sessionKey, message, idempotencyKey }),
    });
    const body = await readJson(res);
    if (!res.ok) {
      setError(
        typeof body.error === "string"
          ? body.error
          : "Chat-Schnittstelle nicht erreichbar",
      );
      setSending(false);
      return;
    }
    setDraft("");
    for (let i = 0; i < 8; i += 1) {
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

  return (
    <div className="space-y-4">
      <div>
        <p className="text-xs uppercase tracking-[0.18em] text-sky-300/80">
          K.I.B.O.
        </p>
        <h1 className="text-2xl font-semibold text-zinc-50">Chat</h1>
        <p className="mt-1 text-sm text-zinc-400">
          {status?.identity
            ? `Angemeldet als ${status.identity}`
            : "Guardian bleibt die Ops-Oberfläche. Dieser Chat spricht nur mit geprüfter Person."}
        </p>
      </div>

      {error ? (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-100">
          {error}
        </div>
      ) : null}

      {loading ? (
        <p className="text-sm text-zinc-400">Lade HUD…</p>
      ) : (
        <div className="sg-hud">
          <aside className="sg-hud-panel sg-hud-sessions">
            {sessions.length === 0 ? (
              <p className="p-3 text-sm text-zinc-500">Keine Sessions</p>
            ) : (
              sessions.map((row) => (
                <button
                  key={row.key}
                  type="button"
                  className="sg-hud-session"
                  aria-current={row.key === sessionKey}
                  onClick={() => setSessionKey(row.key)}
                >
                  {row.label}
                </button>
              ))
            )}
          </aside>
          <section className="sg-hud-panel sg-hud-chat">
            <div className="border-b border-zinc-800 px-3 py-2 text-sm text-zinc-400">
              {selected?.label ?? "Keine Session gewählt"}
            </div>
            <div className="sg-hud-log">
              {messages.length === 0 ? (
                <p className="text-sm text-zinc-500">Noch keine Nachrichten</p>
              ) : (
                messages.map((msg) => (
                  <div
                    key={msg.id}
                    className="sg-hud-msg"
                    data-role={msg.role}
                  >
                    {msg.text || "…"}
                  </div>
                ))
              )}
            </div>
            <form
              className="sg-hud-compose"
              onSubmit={(event) => {
                event.preventDefault();
                void send();
              }}
            >
              <textarea
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                placeholder="Nachricht an den Agenten"
                disabled={!ready || sending}
              />
              <button
                type="submit"
                className="rounded-md bg-sky-500 px-3 py-2 text-sm font-medium text-zinc-950 disabled:opacity-40"
                disabled={!ready || sending || !draft.trim()}
              >
                Senden
              </button>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
