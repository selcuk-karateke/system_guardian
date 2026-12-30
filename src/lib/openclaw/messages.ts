export type HudChatMessage = {
  id: string;
  role: string;
  text: string;
};

export type HudSession = {
  key: string;
  label: string;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : null;
}

function textFromContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part) => {
      const row = asRecord(part);
      if (!row) return "";
      if (typeof row.text === "string") return row.text;
      if (typeof row.content === "string") return row.content;
      return "";
    })
    .filter(Boolean)
    .join("\n");
}

export function normalizeHudSessions(payload: unknown): HudSession[] {
  const root = asRecord(payload);
  const rows = Array.isArray(payload)
    ? payload
    : Array.isArray(root?.sessions)
      ? root.sessions
      : Array.isArray(root?.items)
        ? root.items
        : [];
  const out: HudSession[] = [];
  for (const row of rows) {
    const item = asRecord(row);
    if (!item) continue;
    const key =
      (typeof item.key === "string" && item.key) ||
      (typeof item.sessionKey === "string" && item.sessionKey) ||
      "";
    if (!key) continue;
    const label =
      (typeof item.displayName === "string" && item.displayName) ||
      (typeof item.label === "string" && item.label) ||
      (typeof item.title === "string" && item.title) ||
      key;
    out.push({ key, label });
  }
  return out;
}

export function normalizeHudMessages(payload: unknown): HudChatMessage[] {
  const root = asRecord(payload);
  const rows = Array.isArray(root?.messages) ? root.messages : [];
  return rows.map((row, index) => {
    const item = asRecord(row) ?? {};
    const meta = asRecord(item.__openclaw);
    const id =
      (typeof meta?.id === "string" && meta.id) ||
      (typeof item.id === "string" && item.id) ||
      `msg-${index}`;
    const role = typeof item.role === "string" ? item.role : "assistant";
    const text =
      (typeof item.text === "string" && item.text) ||
      textFromContent(item.content) ||
      "";
    return { id, role, text };
  });
}
