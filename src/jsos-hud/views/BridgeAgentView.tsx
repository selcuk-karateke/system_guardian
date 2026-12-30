import { DEFAULT_OPERATOR, PORTABLE_HUD } from '../data/hudIdentity';
import { Archive, ArchiveRestore, Eye, EyeOff, History, MessageSquarePlus, Pencil, TerminalSquare, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import {
  archiveBridgeSession,
  bridgeAgent,
  deleteBridgeSession,
  newBridgeConversation,
  refreshBridgeSessions,
  renameBridgeSession,
  resumeBridgeSession,
  slotCommands,
  stopBridge,
  useBridgeSlot,
} from '../data/codexBridge';
import { toast } from '../ui/toast';
import { copyText } from '../ui/clipboard';
import { Hint } from '../ui/Hint';
import { RenameInput } from '../ui/RenameInput';
import { Composer } from '../ui/Composer';
import { bridgeDraftKey } from '../data/composerDraft';
import { BridgeChoiceChips, BridgeRightsChip, BridgeTranscript, sendBridgeMessage } from '../ui/BridgeChat';
import { ago } from '../ui/format';
import { href } from '../ui/router';
import { Chip, ViewShell } from './ViewShell';
import { JumpDown, useChatScroll } from '../ui/ChatScroll';
import { locale, useT } from '../ui/settings';

/** Chat with Codex or Claude through the JSOS bridge, in the HUD's own conversation. */
export function BridgeAgentView({ slot, operator = DEFAULT_OPERATOR }: { slot: string; operator?: string }) {
  const t = useT();
  const agent = bridgeAgent(slot) ?? { slot, name: slot, emoji: '🤖', engine: slot };
  const s = useBridgeSlot(slot);
  const [showSessions, setShowSessions] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [archiveView, setArchiveView] = useState(false);
  const [workingOn, setWorkingOn] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  // Codex has a real archive and can delete; Claude Code has neither, so the HUD only hides its sessions.
  const canDelete = agent.engine !== 'Claude Code';
  const word = canDelete
    ? { list: t('Archiv', 'Archive'), put: t('Archivieren', 'Archive'), back: t('Wiederherstellen', 'Restore'), done: t('Archiviert.', 'Archived.') }
    : { list: t('Ausgeblendet', 'Hidden'), put: t('Ausblenden', 'Hide'), back: t('Wieder zeigen', 'Show again'), done: t('Ausgeblendet.', 'Hidden.') };

  const sessionAction = async (id: string, label: string, what: 'archive' | 'restore' | 'delete') => {
    const question = t(
      `„${label}“ endgültig löschen?\n\nDer Verlauf ist danach weg, auch im Terminal und in deinen Apps. Wenn du ihn vielleicht noch brauchst, archiviere die Sitzung lieber.`,
      `Delete “${label}” for good?\n\nThe history will be gone, also in the terminal and in your apps. If you might still need it, archive the session instead.`,
    );
    if (what === 'delete' && !window.confirm(question)) return;
    setWorkingOn(id);
    try {
      if (what === 'delete') await deleteBridgeSession(slot, id);
      else await archiveBridgeSession(slot, id, what === 'archive');
      toast(what === 'delete' ? t('Gelöscht.', 'Deleted.') : what === 'archive' ? word.done : t('Wieder in der Liste.', 'Back in the list.'));
    } catch (e) {
      toast(t(`Das hat nicht geklappt: ${(e as Error).message}`, `That didn’t work: ${(e as Error).message}`));
    } finally {
      setWorkingOn(null);
    }
  };

  const scroll = useChatScroll(end, s.messages.length, `${s.draft.length}:${s.running}`);

  // Commands the HUD answers itself, like the terminal: copy the last answer, save the chat.
  const local = (text: string) => {
    if (text === '/copy') {
      const last = [...s.messages].reverse().find((m) => m.role === 'agent');
      if (last) copyText(last.text, t('Antwort', 'Answer'));
      else toast(t('Noch keine Antwort zum Kopieren.', 'No answer to copy yet.'));
      return true;
    }
    if (text === '/export') {
      const md = s.messages
        .map((m) => (m.role === 'user' ? `**${operator}:**\n\n${m.text}` : m.role === 'agent' ? `**${agent.name}:**\n\n${m.text}` : `> ${m.text}`))
        .join('\n\n---\n\n');
      const url = URL.createObjectURL(new Blob([`# ${agent.name} · ${new Date().toLocaleString(locale())}\n\n${md}\n`], { type: 'text/markdown' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `${agent.name.toLowerCase()}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.md`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      return true;
    }
    return false;
  };
  const current = s.sessions.find((x) => x.id === s.threadId);

  if (PORTABLE_HUD) {
    return (
      <ViewShell icon={TerminalSquare} title={agent.name} back={href('agents')}>
        <p>{t(
          'Öffne unter Agenten eine neue oder vorhandene CLI-Sitzung.',
          'Open a new or existing CLI session under Agents.',
        )}</p>
        <a className="btn" href={href('agents')}>{t('Agenten öffnen', 'Open agents')}</a>
      </ViewShell>
    );
  }

  return (
    <ViewShell
      icon={TerminalSquare}
      title={agent.name}
      back={href('agents')}
      subtitle={
        <>
          {agent.engine} {t('über die Codex-Brücke', 'via the Codex bridge')} · {s.cwd ?? '—'} · {s.connected ? t('verbunden', 'connected') : t('verbinde…', 'connecting…')}
          {current
            ? ` · ${t('Sitzung', 'Session')} ${current.label}`
            : s.threadId
              ? ` · ${t('Sitzung', 'Session')} ${s.threadId.slice(0, 8)}`
              : t(' · neues Gespräch', ' · new conversation')}
        </>
      }
      actions={
        <>
          {s.running && <Chip tone="green">{t('arbeitet', 'working')}</Chip>}
          <button
            className={`btn small ${showSessions ? 'is-primary' : ''}`}
            onClick={() => {
              setShowSessions((v) => !v);
              refreshBridgeSessions(slot);
            }}
          >
            <History size={13} /> {t('Sitzungen', 'Sessions')}
          </button>
          {s.threadId &&
            (editing === 'header' ? (
              <RenameInput
                value={current?.label ?? ''}
                max={120}
                onCancel={() => setEditing(null)}
                onSave={async (name) => {
                  await renameBridgeSession(slot, s.threadId!, name);
                  setEditing(null);
                }}
              />
            ) : (
              <button className="btn small" onClick={() => setEditing('header')}>
                <Pencil size={13} /> {t('Umbenennen', 'Rename')}
              </button>
            ))}
          <button className="btn small" disabled={s.running} onClick={() => newBridgeConversation(slot)}>
            <MessageSquarePlus size={13} /> {t('Neues Gespräch', 'New conversation')}
          </button>
        </>
      }
    >
      <div className={`split ${showSessions ? '' : 'is-single'}`}>
        <div className="split-main bridge-main">
          {s.messages.length === 0 && !s.running && (
            <Hint id="bridge-empty">
              {t(
                `Noch nichts in diesem Gespräch. Schreib ${agent.name} unten, oder setze unter „Sitzungen“ eine bestehende Sitzung fort.`,
                `Nothing in this conversation yet. Write to ${agent.name} below, or continue an existing session under “Sessions”.`,
              )}
            </Hint>
          )}
          <div className="chat">
            <BridgeTranscript slot={slot} operator={operator} />
            <div ref={end} />
          </div>
          <JumpDown show={scroll.away} unseen={scroll.unseen} onClick={scroll.toBottom} />
          <Composer
            key={s.contextId}
            draftKey={bridgeDraftKey(slot, s.contextId, s.threadId)}
            placeholder={t(`Nachricht an ${agent.name}…`, `Message ${agent.name}…`)}
            busy={s.running}
            autoFocus
            commands={slotCommands(s)}
            left={<BridgeRightsChip />}
            right={<BridgeChoiceChips slot={slot} s={s} />}
            onSend={async (text) => {
              if (local(text)) return;
              await sendBridgeMessage(slot, text);
            }}
            onStop={async () => stopBridge(slot)}
            hint={t('Enter senden · Shift+Enter neue Zeile · eigenes Gespräch, getrennt von deiner App', 'Enter to send · Shift+Enter for a new line · own conversation, separate from your app')}
            hintId="composer-bridge"
          />
        </div>
        {showSessions && (
          <div className="split-side">
            <div className="bridge-sessions-head">
              <h3 className="side-title">{t(`Sitzungen von ${agent.name}`, `${agent.name} sessions`)}</h3>
              <div className="seg" role="radiogroup" aria-label={t('Aktive oder archivierte Sitzungen', 'Active or archived sessions')}>
                <button className={archiveView ? '' : 'on'} role="radio" aria-checked={!archiveView} onClick={() => setArchiveView(false)}>
                  {t('Aktiv', 'Active')}
                </button>
                <button
                  className={archiveView ? 'on' : ''}
                  role="radio"
                  aria-checked={archiveView}
                  onClick={() => {
                    setArchiveView(true);
                    refreshBridgeSessions(slot, true);
                  }}
                >
                  {word.list}
                </button>
              </div>
            </div>
            {!archiveView && s.sessions.length === 0 && <div className="view-note">{s.connected ? t('Keine Sitzungen gefunden.', 'No sessions found.') : t('Verbinde…', 'Connecting…')}</div>}
            {archiveView && s.archived.length === 0 && <div className="view-note">{canDelete ? t('Keine archivierten Sitzungen.', 'No archived sessions.') : t('Keine ausgeblendeten Sitzungen.', 'No hidden sessions.')}</div>}
            <div className="bridge-sessions">
              {archiveView &&
                s.archived.map((x) => (
                  <div key={x.id} className="bridge-session-wrap">
                    <div className="bridge-session is-archived">
                      <strong>{x.label}</strong>
                      <span>{[x.source, x.updatedAt ? ago(x.updatedAt) : ''].filter(Boolean).join(' · ')}</span>
                    </div>
                    <div className="bridge-session-tools">
                      <button className="icon-btn" disabled={workingOn === x.id} onClick={() => sessionAction(x.id, x.label, 'restore')} title={word.back} aria-label={`${x.label}: ${word.back}`}>
                        {canDelete ? <ArchiveRestore size={13} /> : <Eye size={13} />}
                      </button>
                      {canDelete && (
                        <button className="icon-btn is-danger" disabled={workingOn === x.id} onClick={() => sessionAction(x.id, x.label, 'delete')} title={t('Löschen', 'Delete')} aria-label={t(`${x.label} löschen`, `Delete ${x.label}`)}>
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              {!archiveView &&
                s.sessions.map((x) => {
                  // A session touched in the last two minutes is probably open somewhere else right now.
                  const live = x.id !== s.threadId && !!x.updatedAt && Date.now() - x.updatedAt < 120_000;
                  const busyHere = x.id === s.threadId && s.running;
                  if (editing === x.id) {
                    return (
                      <div key={x.id} className="bridge-session is-editing">
                        <RenameInput
                          value={x.label}
                          max={120}
                          onCancel={() => setEditing(null)}
                          onSave={async (name) => {
                            await renameBridgeSession(slot, x.id, name);
                            setEditing(null);
                          }}
                        />
                      </div>
                    );
                  }
                  return (
                    <div key={x.id} className="bridge-session-wrap">
                      <button
                        className={`bridge-session ${x.id === s.threadId ? 'is-on' : ''}`}
                        disabled={s.running}
                        onClick={() => {
                          const question = t(
                            `Diese Sitzung ist gerade woanders aktiv. Wenn du sie hier fortsetzt, arbeiten zwei ${agent.name} gleichzeitig darin. Trotzdem fortsetzen?`,
                            `This session is active somewhere else right now. If you continue it here, two ${agent.name} instances will work in it at once. Continue anyway?`,
                          );
                          if (live && !window.confirm(question)) return;
                          resumeBridgeSession(slot, x.id);
                        }}
                      >
                        <strong>{x.label}</strong>
                        <span>{[x.source, x.updatedAt ? ago(x.updatedAt) : ''].filter(Boolean).join(' · ')}</span>
                        {x.id === s.threadId && <em>{t('im HUD offen', 'open in HUD')}</em>}
                        {live && <em className="is-live">{t('gerade aktiv', 'active now')}</em>}
                      </button>
                      <div className="bridge-session-tools">
                        <button className="icon-btn" onClick={() => setEditing(x.id)} title={t('Umbenennen', 'Rename')} aria-label={t(`${x.label} umbenennen`, `Rename ${x.label}`)}>
                          <Pencil size={13} />
                        </button>
                        <button
                          className="icon-btn"
                          disabled={workingOn === x.id || busyHere}
                          onClick={() => sessionAction(x.id, x.label, 'archive')}
                          title={word.put}
                          aria-label={`${x.label}: ${word.put}`}
                        >
                          {canDelete ? <Archive size={13} /> : <EyeOff size={13} />}
                        </button>
                        {canDelete && (
                          <button
                            className="icon-btn is-danger"
                            disabled={workingOn === x.id || busyHere || s.running}
                            onClick={() => sessionAction(x.id, x.label, 'delete')}
                            title={t('Löschen', 'Delete')}
                            aria-label={t(`${x.label} löschen`, `Delete ${x.label}`)}
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
            </div>
            {!canDelete && archiveView && (
              <Hint id="claude-hidden" className="view-note">
                {t(
                  'Ausgeblendet heißt: nicht mehr in den Listen von HUD und Apps. Die Sitzung selbst bleibt erhalten. Endgültig löschen kannst du Claude-Sitzungen in der Claude-Desktop-App.',
                  'Hidden means: no longer in the lists of the HUD and apps. The session itself is kept. You can delete Claude sessions for good in the Claude desktop app.',
                )}
              </Hint>
            )}
          </div>
        )}
      </div>
    </ViewShell>
  );
}
