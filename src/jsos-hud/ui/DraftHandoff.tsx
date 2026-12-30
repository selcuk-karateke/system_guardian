import { PORTABLE_HUD } from '../data/hudIdentity';
import { useApi } from '../data/api';
import type { SessionsResponse } from '../data/apiTypes';
import { sessionDraftKey } from '../data/composerDraft';
import { Forward, X } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useChatTargets } from '../components/ChatTargets';
import { useBridgeState } from '../data/codexBridge';
import { appendHandoff, bridgeDraftKey, getEntry, MAX_DRAFT_LENGTH, recipientDraftKey, watchDraft } from '../data/composerDraft';
import { handoffBlock, type HandoffSource } from '../data/handoff';
import { dateTime } from './format';
import { href } from './router';
import { useT } from './settings';
import { toast } from './toast';
import { openHandoffDialog } from './handoffDialog';
import './draftHandoff.css';

export function sourceUrl(view: string, param?: string) {
  // An incoming HUD URL may have query parameters unrelated to the conversation.
  return window.location.origin + window.location.pathname + href(view, param);
}

export function DraftHandoff({ collect }: { collect: () => HandoffSource }) {
  const t = useT();
  const trigger = useRef<HTMLButtonElement>(null);
  const [source, setSource] = useState<HandoffSource>();
  const close = useCallback(() => setSource(undefined), []);
  return <>
    <button ref={trigger} type="button" className="btn small handoff-start" onClick={() => {
      const snapshot = collect();
      if (snapshot.rows.length) setSource(snapshot);
      else toast(t('Keine vollständige Nachricht zur Auswahl.', 'No complete message available.'));
    }}><Forward size={13} /> {t('Als Entwurf an …', 'Send to draft…')}</button>
    {source && <HandoffDialog source={source} opener={trigger.current} close={close} />}
  </>;
}

function HandoffDialog({ source, opener, close }: { source: HandoffSource; opener: HTMLButtonElement | null; close: () => void }) {
  const t = useT();
  const title = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const transferred = useRef(false);
  const [selected, setSelected] = useState<Set<number>>(() => new Set());
  const [targetKey, setTargetKey] = useState('');
  const [done, setDone] = useState<{ name: string; key: string }>();
  const [error, setError] = useState('');
  // This hook reads the existing target list. It never acquires a chat session.
  const { targets, write } = useChatTargets();
  const admin = useBridgeState('ADMIN');
  const claude = useBridgeState('CLAUDE');
  const destinations = targets.flatMap(target => {
    if (!write || target.kind === 'room') return [];
    if (target.kind === 'agent') return target.key
      ? [{ name: target.name, key: recipientDraftKey(target.id, target.key), link: href('session', target.key) }] : [];
    const slot = target.id === 'ADMIN' ? admin : claude;
    return slot.resumeState ? [] : [
      { name: target.name, key: bridgeDraftKey(target.id, slot.contextId, slot.threadId), link: href('bridge', target.id) },
    ];
  });
  const chats=useApi<SessionsResponse>(write && PORTABLE_HUD ? 'sessions' : '');
  for(const chat of chats.data?.rows ?? []) {
    const key=sessionDraftKey(chat.key);
    if(!chat.archived && !destinations.some(d=>d.key===key)) destinations.push({key,name:chat.agentName+' · '+chat.label,link:href('session',chat.key)});
  }
  const destination = destinations.find(d => d.key === targetKey);
  const existing = useSyncExternalStore(watchDraft, () => getEntry(targetKey).draft.text);
  const block = handoffBlock(source, selected, dateTime);
  const tooLong = !!destination && !!block && existing.length + (existing ? 2 : 0) + block.length > MAX_DRAFT_LENGTH;
  useEffect(() => openHandoffDialog(dialog.current!, opener, close), [opener, close]);
  const toggle = (i: number) => {
    setSelected(current => {
      const next = new Set(current);
      if (next.has(i)) next.delete(i); else next.add(i);
      return next;
    });
    setError('');
  };
  const transfer = () => {
    if (transferred.current || !destination || !block || tooLong) return;
    if (!appendHandoff(destination.key, block)) {
      setError(t('Der Zielentwurf hat keinen Platz für diese Auswahl.', 'The destination draft has no room for this selection.'));
      return;
    }
    transferred.current = true;
    setDone({ name: destination.name, key: destination.key });
  };
  return createPortal(
    <dialog ref={dialog} className="modal handoff-dialog" aria-labelledby={title}>
      <header className="modal-head">
        <Forward size={16} /><h3 id={title}>{t('Als Entwurf übernehmen', 'Add to a draft')}</h3>
        <button type="button" className="icon-btn" onClick={close} aria-label={t('Schließen', 'Close')}><X size={16} /></button>
      </header>
      {done ? <>
        <p role="status">{t(`Der Entwurf für ${done.name} enthält deine Auswahl. Du kannst ihn vor dem Senden bearbeiten.`,
          `The draft for ${done.name} contains your selection. You can edit it before sending.`)}</p>
        <footer className="modal-foot"><span /><button type="button" className="btn" onClick={close}>{t('Schließen', 'Close')}</button>
          {destination?.key === done.key && <button type="button" className="btn is-primary" onClick={() => {
            window.location.hash = destination.link;
            close();
          }}>{t('Entwurf öffnen', 'Open draft')}</button>}
        </footer>
      </> : <>
        <p className="handoff-source">{source.title}</p>
        <fieldset className="handoff-choices"><legend>{t('Textauszüge auswählen', 'Select excerpts')}</legend>
          {source.rows.map((row, index) => <label key={index} className="handoff-row">
            <input type="checkbox" checked={selected.has(index)} onChange={() => toggle(index)} />
            <span><strong>{row.author}{row.at ? ' · ' + dateTime(row.at) : ''}</strong><span>{row.text}</span></span>
          </label>).reverse()}
        </fieldset>
        <label className="handoff-target">{t('Zielentwurf', 'Destination draft')}
          <select value={destination ? targetKey : ''} onChange={event => { setTargetKey(event.target.value); setError(''); }}>
            <option value="">{t('Agent auswählen', 'Choose an agent')}</option>
            {destinations.map(d => <option key={d.key} value={d.key}>{d.name}</option>)}
          </select>
        </label>
        {targetKey && !destination && <p className="view-note" role="status">{t('Der gewählte Zielchat ist nicht mehr aktiv. Wähle das Ziel erneut.', 'The destination chat changed. Choose the target again.')}</p>}
        {tooLong && <p className="view-note is-error" role="alert">{t('Die Auswahl passt nicht mehr in den Entwurf. Wähle weniger Nachrichten.', 'This selection exceeds the draft limit. Select fewer messages.')}</p>}
        {error && <p className="view-note is-error" role="alert">{error}</p>}
        <footer className="modal-foot"><span />
          <button type="button" className="btn" onClick={close}>{t('Abbrechen', 'Cancel')}</button>
          <button type="button" className="btn is-primary" disabled={!destination || !block || tooLong} onClick={transfer}>
            {t('In Entwurf übernehmen', 'Add to draft')}{selected.size > 0 ? ` (${selected.size})` : ''}
          </button>
        </footer>
      </>}
    </dialog>, opener?.closest('.hud') ?? document.body);
}
