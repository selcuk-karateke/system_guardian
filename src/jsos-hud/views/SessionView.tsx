import { DEFAULT_OPERATOR } from '../data/hudIdentity';
import { Archive, Copy, MessageSquareText, Pencil, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { apiGet, apiPost, IS_DEMO, useApi } from '../data/api';
import { readSessionForCopy } from '../data/sessionText';
import { sessionDraftKey } from '../data/composerDraft';
import { useSessionHistory } from '../data/useSessionHistory';
import type { SessionResponse } from '../data/apiTypes';
import { abortChat, archiveSession, awaitingReply, confirmDeleteSession, sendChat, settlePending, usePending } from '../data/hud';
import { toast } from '../ui/toast';
import { copyText } from '../ui/clipboard';
import { Composer, type CommandItem } from '../ui/Composer';
import { toItems, Transcript } from '../ui/Transcript';
import { clock, sessionTitle, usd } from '../ui/format';
import { RenameInput } from '../ui/RenameInput';
import { useSessionControls } from '../ui/SessionControls';
import { PORTABLE_HUD } from '../data/hudIdentity';
import { hasWork, WorkStrip, type SessionWork } from '../components/WorkStrip';
import { href, navigate } from '../ui/router';
import { Chip, Loading, ViewShell } from './ViewShell';
import { Hint } from '../ui/Hint';
import { JumpDown, useChatScroll } from '../ui/ChatScroll';
import { modelName } from '../ui/words';
import { useT } from '../ui/settings';

/** Transcript of one session (last 80 entries) with a composer; polls faster while the agent answers. */
export function SessionView({ sessionKey, operator = DEFAULT_OPERATOR }: { sessionKey: string; operator?: string }) {
  const t = useT();
  const pending = usePending(sessionKey);
  const [busy, setBusy] = useState(pending.length > 0);
  const [renaming, setRenaming] = useState(false);
  const [copying, setCopying] = useState(false);
  const copyController = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => copyController.current?.abort(), [sessionKey]);
  const { data, error, loading, reload, updatedAt, loadOlder, loadingOlder, hasOlder } = useSessionHistory(sessionKey, busy ? 2_000 : 8_000, busy);
  const end = useRef<HTMLDivElement>(null);
  const items = useMemo(() => toItems(data?.messages ?? []), [data]);
  const s = data?.session;

  useEffect(() => {
    if (data) settlePending(sessionKey, data.messages);
  }, [data, sessionKey]);
  useEffect(() => {
    setBusy(awaitingReply(data?.messages ?? [], s?.running, pending.length > 0));
    // Re-check once the short grace period after sending has passed.
    const t = window.setTimeout(() => setBusy(awaitingReply(data?.messages ?? [], s?.running, pending.length > 0)), 21_000);
    return () => window.clearTimeout(t);
  }, [data, s?.running, pending.length]);

  const count = (data?.messages.length ?? 0) + pending.length;
  const scroll = useChatScroll(end, count, busy);

  const access = useApi<{write: boolean}>(PORTABLE_HUD ? 'hud' : '', undefined, 5000);
  const canWrite = !IS_DEMO && sessionKey.startsWith('agent:') && (!PORTABLE_HUD || access.data?.write === true && !access.error);
  // The "/" menu: the slash commands this session's agent understands.
  const commands = useApi<{ commands: CommandItem[] }>('commands', { agent: canWrite ? sessionKey.split(':')[1] : undefined });
  const skills = useMemo(() => commands.data?.commands.filter((c) => c.source === 'skill'), [commands.data]);
  // Rights, model, effort and context of this session, next to the input.
  const controls = useSessionControls(canWrite ? sessionKey : undefined);
  // Progress card, goal and subagents of this session, on top of the input (as in the bottom bar).
  const work = useApi<SessionWork>(canWrite ? 'session/work' : '', canWrite ? { key: sessionKey } : undefined, busy ? 2_000 : 5_000, busy);
  const agentName = s?.agentName ?? 'Agent';
  const avatar = s?.agentEmoji ?? agentName[0];
  const copySession = async () => {
    if (copyController.current) return;
    const controller = new AbortController();
    copyController.current = controller;
    setCopying(true);
    try {
      const readPage = (offset: number) => apiGet<SessionResponse>(
        'session', { key: sessionKey, fresh: '1', offset: String(offset) }, controller.signal,
      );
      const messages = await readSessionForCopy(await readPage(0), readPage, id =>
        apiGet('session/message', { key: sessionKey, id }, controller.signal));
      if (controller.signal.aborted) return;
      const text = messages.map(m => {
        const author = m.role === 'user' ? operator : m.role === 'assistant' ? agentName : (m.toolName ?? m.role);
        return `${author} (${clock(m.at)}):\n${[...(m.tools ?? []), m.text].join('\n')}`;
      }).join('\n\n');
      await copyText(text, 'Chat');
    } catch (e) {
      if (!controller.signal.aborted) toast(t('Kopieren fehlgeschlagen', 'Copy failed') + ': ' + (e as Error).message);
    } finally {
      copyController.current = undefined;
      if (!controller.signal.aborted) setCopying(false);
    }
  };
  return (
    <ViewShell
      icon={MessageSquareText}
      title={s ? sessionTitle(s.label, sessionKey) : t('Sitzung', 'Session')}
      back={href('sessions')}
      subtitle={
        s && (
          <>
            {s.agentName ?? s.agentId} {s.channel ? `· ${s.channel}` : ''} · {modelName(s.model)} · {usd(s.costUsd)}
            {data?.hasMore ? t(` · letzte ${count} von ${data.total} Einträgen`, ` · last ${count} of ${data.total} entries`) : ''}
          </>
        )
      }
      onReload={reload} reloading={loading} updatedAt={updatedAt}
      actions={
        <>
          {s?.running && <Chip tone="green">{t('läuft gerade', 'running now')}</Chip>}
          {renaming ? (
            <RenameInput
              value={s?.label ?? ''}
              onCancel={() => setRenaming(false)}
              onSave={async (label) => {
                await apiPost('session/rename', { sessionKey, label });
                setRenaming(false);
                reload();
              }}
            />
          ) : (
            canWrite && (
              <>
                <button className="btn small" onClick={() => setRenaming(true)}>
                  <Pencil size={13} /> {t('Umbenennen', 'Rename')}
                </button>
                <button
                  className="btn small"
                  disabled={!!s?.running}
                  title={t('Aus der Liste nehmen; unter Sitzungen › Archiv holst du sie zurück', 'Remove from the list; bring it back under Sessions › Archive')}
                  onClick={() =>
                    archiveSession(sessionKey)
                      .then(() => {
                        toast(t('Archiviert. Unter Sitzungen › Archiv holst du sie zurück.', 'Archived. You can bring it back under Sessions › Archive.'));
                        navigate('sessions');
                      })
                      .catch((e: Error) => toast(t(`Archivieren fehlgeschlagen: ${e.message}`, `Archiving failed: ${e.message}`)))
                  }
                >
                  <Archive size={13} /> {t('Archivieren', 'Archive')}
                </button>
                <button
                  className="btn small is-stop"
                  disabled={!!s?.running}
                  onClick={() =>
                    confirmDeleteSession(sessionKey, s?.label ?? sessionKey)
                      .then((gone) => {
                        if (!gone) return;
                        toast(t('Gelöscht.', 'Deleted.'));
                        navigate('sessions');
                      })
                      .catch((e: Error) => toast(t(`Löschen fehlgeschlagen: ${e.message}`, `Deleting failed: ${e.message}`)))
                  }
                >
                  <Trash2 size={13} /> {t('Löschen', 'Delete')}
                </button>
              </>
            )
          )}
          <button
            className="btn small"
            disabled={copying || !data?.total}
            onClick={copySession}
          >
            <Copy size={13} /> {copying ? t('Chat wird geladen…', 'Loading chat…') : t('Chat kopieren', 'Copy chat')}
          </button>
        </>
      }
    >
      <Loading error={error} loading={loading && !data} empty={count === 0 && !canWrite} />
      {count === 0 && canWrite && data && (
        <Hint id="session-empty">{t(`Noch keine Nachrichten. Schreib ${agentName} einfach unten.`, `No messages yet. Just write to ${agentName} below.`)}</Hint>
      )}
      <div className="chat">
        {hasOlder && <button className="btn small" disabled={loadingOlder} onClick={() => void loadOlder()}>{t(loadingOlder ? 'Lade ältere Nachrichten…' : 'Ältere Nachrichten laden', loadingOlder ? 'Loading older messages…' : 'Load older messages')}</button>}
        <Transcript items={items} pending={pending} busy={busy} operator={operator} agentName={agentName} avatar={avatar}
          session={{ key: sessionKey, title: sessionTitle(s?.label, sessionKey), id: data?.sessionId }} />
        <div ref={end} />
      </div>
      <JumpDown show={scroll.away} unseen={scroll.unseen} onClick={scroll.toBottom} />
      {canWrite ? (
        <div className="composer-dock">
          {work.data && hasWork(work.data) && <WorkStrip sessionKey={sessionKey} work={work.data} reload={work.reload} />}
          <Composer
            draftKey={sessionDraftKey(sessionKey)}
            placeholder={t(`Nachricht an ${agentName}…`, `Message ${agentName}…`)}
            busy={busy}
            autoFocus
            commands={canWrite ? commands.data?.commands : undefined}
            attach
            goals
            skills={skills}
            left={controls.left}
            right={controls.right}
            onSend={async (text, files, goal) => {
              await sendChat(sessionKey, text, files, goal);
              if (goal) window.setTimeout(work.reload, 1500);
            }}
            onStop={() => abortChat(sessionKey)}
            hint={
              s?.channel && s.channel !== 'webchat'
                ? t(`Antwort bleibt im HUD und geht nicht an ${s.channel}.`, `The answer stays in the HUD and does not go to ${s.channel}.`)
                : t('Enter senden · Shift+Enter neue Zeile', 'Enter to send · Shift+Enter for a new line')
            }
            hintId={s?.channel && s.channel !== 'webchat' ? 'composer-channel' : 'composer-keys'}
          />
        </div>
      ) : (
        <div className="chat-readonly">{IS_DEMO ? t('Demo-Modus: nur lesen.', 'Demo mode: read only.') : t('Diese Sitzung gehört zu keinem Agenten, nur lesen.', 'This session belongs to no agent: read only.')}</div>
      )}
    </ViewShell>
  );
}
