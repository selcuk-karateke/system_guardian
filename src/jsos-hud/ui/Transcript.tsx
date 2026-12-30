import { ChevronDown, Copy, Wrench } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { ChatMessage } from '../data/apiTypes';
import type { PendingMessage } from '../data/hud';
import { copyText } from './clipboard';
import { DraftHandoff, sourceUrl } from './DraftHandoff';
import { sessionRows } from '../data/handoff';
import { Typing } from './Composer';
import { clock } from './format';
import { RichText } from './RichText';
import { tr, useT } from './settings';

// The messages of a chat, shared by the session page and the chat that opens beside the command center.

interface ToolEntry {
  name: string;
  isError: boolean;
  text?: string;
  truncated?: boolean;
  fullTextError?: string;
}

export type Item = { kind: 'msg'; msg: ChatMessage } | { kind: 'tools'; at?: number; tools: ToolEntry[] };

/** Folds tool-only assistant turns and tool results into one compact line between messages. */
export function toItems(messages: ChatMessage[]): Item[] {
  const items: Item[] = [];
  const group = (at?: number): ToolEntry[] => {
    const last = items[items.length - 1];
    if (last?.kind === 'tools') return last.tools;
    const fresh: Item = { kind: 'tools', at, tools: [] };
    items.push(fresh);
    return fresh.tools;
  };
  for (const m of messages) {
    const isTool = m.role === 'toolResult' || m.role === 'tool';
    if (isTool) {
      const tools = group(m.at);
      const pending = tools.find((t) => t.name === (m.toolName ?? 'tool') && t.text === undefined);
      if (pending) {
        pending.isError = m.isError;
        pending.text = m.text;
        pending.truncated = m.truncated;
        pending.fullTextError = m.fullTextError;
      } else tools.push({ name: m.toolName ?? 'tool', isError: m.isError, text: m.text, truncated: m.truncated, fullTextError: m.fullTextError });
      continue;
    }
    if (m.role === 'assistant' && !m.text.trim()) {
      if (m.tools?.length) group(m.at).push(...m.tools.map((name) => ({ name, isError: false })));
      continue;
    }
    if (!m.text.trim()) continue;
    items.push({ kind: 'msg', msg: m });
  }
  return items;
}

function ToolLine({ tools }: { tools: ToolEntry[] }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const failed = tools.filter((t) => t.isError).length;
  return (
    <div className={`tool-line ${failed ? 'has-error' : ''}`}>
      <button className="tool-line-head" onClick={() => setOpen((o) => !o)}>
        <Wrench size={12} />
        Worked · {tools.length} {tools.length === 1 ? t('Schritt', 'step') : t('Schritte', 'steps')}
        {failed > 0 && <span className="tool-pill is-error">{t(`${failed} Fehler`, `${failed} failed`)}</span>}
        <ChevronDown size={12} className={open ? 'rot' : ''} />
      </button>
      {open && (
        <div className="tool-line-body">
          <div className="tool-pills">
            {tools.map((t, i) => (
              <span key={i} className={`tool-pill ${t.isError ? 'is-error' : ''}`}>
                {t.name} {t.isError ? '✗' : '✓'}
              </span>
            ))}
          </div>
          {tools.map((t, i) => (
            <div key={i}>
              <b>{t.name}</b>
              <>{t.truncated && <div className="view-note is-error">{t.fullTextError ?? tr('Werkzeugtext unvollständig.', 'Tool text incomplete.')}</div>}<pre>{t.text ?? tr('(kein Ergebnis)', '(no result)')}</pre></>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Messages, tool steps, messages still being sent and "is working", in the order of the chat. */
export function Transcript({
  items,
  pending,
  busy,
  operator,
  agentName,
  avatar,
  session,
}: {
  items: Item[];
  pending: PendingMessage[];
  busy: boolean;
  operator: string;
  agentName: string;
  avatar: ReactNode;
  session?: { key: string; title: string; id?: string };
}) {
  const t = useT();
  return (
    <>
    {items.map((it, i) =>
      it.kind === 'tools' ? (
        <ToolLine key={i} tools={it.tools} />
      ) : (
        it.msg.role === 'user' ? (
          <div key={i} className="msg is-user">
            <div className="msg-body">
              <div className="bubble">
                {it.msg.truncated && <div className="view-note is-error">{t('Text unvollständig: ', 'Incomplete text: ')}{it.msg.fullTextError ?? it.msg.truncationReason ?? t('Volltext wird geladen.', 'Loading full text.')}</div>}
                <RichText text={it.msg.text} />
              </div>
              <button className="msg-copy" aria-label={t('Nachricht kopieren', 'Copy message')} onClick={() => copyText(it.msg.text, t('Nachricht', 'Message'))}>
                <Copy size={12} />
              </button>
              <div className="msg-meta">
                {operator} · {clock(it.msg.at)}
              </div>
            </div>
            <span className="avatar-dot is-user">{operator[0]}</span>
          </div>
        ) : (
          <div key={i} className="msg is-agent">
            <span className="avatar-dot">{avatar}</span>
            <div className="msg-body">
              <div className="msg-meta">
                {agentName} · {clock(it.msg.at)}
                <button className="msg-copy" aria-label={t('Nachricht kopieren', 'Copy message')} onClick={() => copyText(it.msg.text, t('Nachricht', 'Message'))}>
                  <Copy size={12} />
                </button>
              </div>
              {it.msg.truncated && <div className="view-note is-error">{t('Text unvollständig: ', 'Incomplete text: ')}{it.msg.fullTextError ?? it.msg.truncationReason ?? t('Volltext wird geladen.', 'Loading full text.')}</div>}
                <RichText text={it.msg.text} />
            </div>
          </div>
        )
      ),
    )}
    {pending.map((p) => (
      <div key={`p${p.id}`} className="msg is-user is-pending">
        <div className="msg-body">
          <div className="bubble">
            <RichText text={p.text} />
            {p.files && <div className="bubble-files">📎 {p.files.join(', ')}</div>}
          </div>
          <div className="msg-meta">
            {operator} · {t('wird gesendet…', 'sending…')}
          </div>
        </div>
        <span className="avatar-dot is-user">{operator[0]}</span>
      </div>
    ))}
    {busy && <Typing avatar={avatar} label={t(`${agentName} arbeitet…`, `${agentName} is working…`)} />}
    {session && items.length > 0 && <DraftHandoff key={`${session.key}/${session.id ?? ''}`} collect={() => ({
      title: `${agentName} · ${session.title}`,
      reference: sourceUrl('session', session.key),
      rows: sessionRows(items.flatMap(it => it.kind === 'msg' ? [it.msg] : []), operator, agentName),
    })} />}
    </>
  );
}
