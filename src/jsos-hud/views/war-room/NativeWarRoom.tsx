import { DraftHandoff, sourceUrl } from '../../ui/DraftHandoff';
import { ArrowUp, ChevronDown, Eraser, Eye, Minus, Plus, Square, Swords } from 'lucide-react';
import { useState, useSyncExternalStore } from 'react';
import { apiGet, apiPost, useApi } from '../../data/api';
import type { AgentInfo, NativeTurn, NativeWarRoomSnapshot } from '../../data/apiTypes';
import { editDraft, getEntry, watchDraft } from '../../data/composerDraft';
import { MODE_LABEL } from '../../data/warRoom';
import { Popover } from '../../ui/Popover';
import { useT } from '../../ui/settings';
import { Loading, ViewShell } from '../ViewShell';
import { NativeSituation, NativeTimeline, running } from './NativeTimeline';

type Mode = NativeTurn['mode'];
const modes: Mode[] = ['mention', 'all', 'council'];
const draftKey = 'war-room';
const getPrompt = () => getEntry(draftKey).draft.text;

function recipients(prompt: string, members: AgentInfo[], mode: Mode) {
  const clean = prompt.replace(/\x60{3}[\s\S]*?\x60{3}|\x60[^\x60\n]*\x60/g, ' ');
  const tags = Array.from(clean.matchAll(/(?:^|[^\w@.])@([\p{L}\p{N}_-]+)/gu), m => m[1].toLowerCase());
  const ask = /^\s*frag(?:e)?\s+([\p{L}\p{N}_-]+)/iu.exec(clean);
  if (ask && members.some(m => m.name.toLowerCase() === ask[1].toLowerCase() || m.id === ask[1].toLowerCase())) tags.push(ask[1].toLowerCase());
  if (!tags.length) return mode === 'mention' ? members.slice(0, 1) : members;
  const picked = new Set<AgentInfo>();
  for (const tag of tags) {
    if (tag === 'all' || tag === 'alle') {
      members.forEach(member => picked.add(member));
      continue;
    }
    const matches = members.filter(a => a.id.toLowerCase() === tag || a.name.toLowerCase() === tag || (a.id === 'hud-codex' && tag === 'admin'));
    if (matches.length !== 1) return [];
    picked.add(matches[0]);
  }
  return [...picked];
}

export function NativeWarRoom() {
  const t = useT();
  const agents = useApi<{ agents: AgentInfo[] }>('war-room/agents', undefined, 60_000);
  const room = useApi<NativeWarRoomSnapshot>('war-room', undefined, 900);
  const [optimistic, setOptimistic] = useState<NativeWarRoomSnapshot>();
  const [resetting, setResetting] = useState(false);
  const [selectedReset, setSelectedReset] = useState<string[]>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const prompt = useSyncExternalStore(watchDraft, getPrompt);
  const data = optimistic && room.data && optimistic.revision > room.data.revision ? optimistic : room.data;
  const revision = data?.revision;
  const turn = data?.turn;
  const active = !!data?.background || turn?.lanes.some(running) === true;
  const cards = useApi<{id:string; name:string; command:string; proof:string; kind:string; diff?:string; allowed:string[]; cwd?:string}[]>(
    active && room.data?.canWrite ? 'war-room/approvals' : '', undefined, 3000);
  const [decision, setDecision] = useState('');
  const decide = async (id: string, command:string, proof:string, choice:string) => {
    const allow=choice!=='deny';
    const token=JSON.stringify([id,proof,choice]);
    if (allow && decision !== token) { setDecision(token); return; }
    setPending(true);
    try { await apiPost('war-room/decide', {id, command, proof, decision: choice}); }
    catch { setError(t('Freigabe nicht bestätigt.', 'Decision unconfirmed.')); }
    finally { setDecision(''); setPending(false); cards.reload(); }
  };
  const write = room.data?.canWrite === true && !room.error;
  const locked = !write || pending || active;
  const mode = active && turn ? turn.mode : data?.settings?.mode ?? 'mention';
  const rounds = active && turn ? turn.rounds : data?.settings?.rounds ?? 3;
  const roster = [...(agents.data?.agents ?? [])].sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
  const ids = data?.settings?.members ?? roster.slice(0,20).map(a => a.id);
  const members = roster.filter((a, i) => i === 0 || ids.includes(a.id));
  const targets = recipients(prompt, members, mode);
  const names = targets.map(a => a.name).join(', ');
  const plan = { prompt, mode, rounds,
    agents: targets.map(a => a.id), members: members.map(a => a.id) };
  type Page = { history:NativeTurn[]; older?:string };
  const [pages,setPages] = useState<Record<string,Page>>({});
  const [loadingPage,setLoadingPage] = useState(false);
  let older = data?.older;
  const earlier: NativeTurn[] = [];
  while (older && pages[older]) {
    earlier.unshift(...pages[older].history);
    older = pages[older].older;
  }
  const loadPage = async (page:string) => {
    setLoadingPage(true);
    try {
      const result = await apiGet<Page>('war-room/history',{page,generation:String(data?.generation)});
      setPages(old=>({...old,[page]:result}));
    } catch { setError(t('Ältere Nachrichten konnten nicht geladen werden.', 'Could not load earlier messages.')); }
    finally { setLoadingPage(false); }
  };
  const turns = turn && !room.error ? [...earlier, ...(data?.history ?? []), turn,...(data?.parallel ?? [])].sort((a,b)=>a.at-b.at) : [];
  const hidden = turns.findIndex(item => item.id === data?.hidden) + 1;
  const shown = turns.slice(hidden);
  const change = async (action: 'settings' | 'visibility' | 'reset' | 'continue' | 'permission', fields: object) => {
    if (!write || pending || (active && action!=='continue' && !(action==='reset' && 'ids' in fields))) return;
    setPending(true);
    setError('');
    try {
      setOptimistic(await apiPost<NativeWarRoomSnapshot>('war-room/' + action, { revision, ...fields }));
      setResetting(false);
      setSelectedReset(undefined);
    } catch { setError(t('Der Raum hat sich geändert. Prüfe die Auswahl.', 'Room changed. Review the selection.')); }
    finally { setPending(false); room.reload(); }
  };
  const settings = (fields: object) => change('settings', { mode, rounds, members: members.map(a => a.id), ...fields });
  const council = mode === 'council';
  const warning = prompt.length > 8000 ? t('Maximal 8.000 Zeichen.', 'Up to 8,000 characters.')
    : !members.length ? t('Wähle einen Agenten aus.', 'Choose an agent.')
    : !targets.length ? t('Prüfe die @Namen und die Auswahl im Raum.', 'Check the @names and room membership.')
    : '';
  const ready = write && !pending && !agents.error && !warning && !!prompt.trim();
  const { reload } = room;

  const start = async () => {
    if (!ready) return;
    setPending(true);
    setError('');
    try {
      const result = await apiPost<NativeWarRoomSnapshot>('war-room/start', { ...plan, queue:active, confirmed: true, revision });
      setOptimistic(result);
      if ((result.queued || result.turn?.lanes.some(lane => lane.status === 'running')) && getPrompt() === prompt) editDraft(draftKey, { text: '' });
    } catch {
      setError(t('Start nicht bestätigt. Prüfe den Verlauf vor einem neuen Versuch.', 'Start unconfirmed. Check the timeline before retrying.'));
    } finally {
      setPending(false);
      reload();
    }
  };
  const stop = async (agentId?: string) => {
    setPending(true);
    setError('');
    try {
      const result = await apiPost<NativeWarRoomSnapshot>('war-room/stop', { agentId, id: turn?.id, jobId: data?.jobId, revision });
      setOptimistic(result);
      if ([result.turn,...(result.parallel??[])].some(item=>item?.lanes.some(l => (!agentId || l.agentId === agentId) && l.status === 'running'))) throw new Error();
    } catch {
      setError(t('Stopp nicht bestätigt. Prüfe den Verlauf.', 'Stop unconfirmed. Check the timeline.'));
    } finally {
      setPending(false);
      reload();
    }
  };
  const hint = mode === 'mention' ? t('Mit @Name gezielt fragen, ohne @ an die Leitung.', 'Use @name to address an agent, otherwise the lead replies.')
    : council ? t('Alle diskutieren. Die Leitung fasst zusammen.', 'Everyone discusses. The lead summarizes.')
    : t('Alle antworten. Mit @Name gezielt nachfragen.', 'Everyone answers. Use @name to address a participant.');
  const roomLabel = t('Raum', 'Room');
  return <ViewShell icon={Swords} title="War Room"
    subtitle={<>{members[0] && t(members[0].name + ' leitet · ', members[0].name + ' leads · ')}
      {members.length} {t('im Raum', 'in the room')} · {t('Raum', 'Room')} {data?.generation ?? '…'}</>}
    actions={<>
      {!!shown.length && <DraftHandoff collect={()=>({title:'War Room',reference:sourceUrl('warroom'),rows:shown.flatMap(row=>[
        ...(row.round===1&&!row.summary?[{author:t('Du','You'),text:row.prompt,at:row.at,seq:row.inputSeq}]:[]),
        ...row.lanes.flatMap(l=>l.status==='done'&&l.reply?[{author:l.name,text:l.reply,at:row.at,seq:l.seq}]:[])
      ]).sort((a,b)=>(a.seq??0)-(b.seq??0))})}/>}
      <div className="seg wr-modes" role="group" aria-label={t('Modus', 'Mode')}>
        {modes.map(m => <button key={m} disabled={locked} aria-pressed={mode === m} className={mode === m ? 'on' : ''}
          onClick={() => settings({ mode: m })}>{t(MODE_LABEL[m].de, MODE_LABEL[m].en)}</button>)}
      </div>
      <div className="wr-rounds">
        <span>{t('Runden', 'Rounds')}</span>
        <button className="icon-btn" disabled={locked || rounds <= 1} aria-label={t('Eine Runde weniger', 'One round fewer')} onClick={() => settings({ rounds: rounds - 1 })}><Minus size={13}/></button>
        <strong>{rounds}</strong>
        <button className="icon-btn" disabled={locked || rounds >= 20} aria-label={t('Eine Runde mehr', 'One round more')} onClick={() => settings({ rounds: rounds + 1 })}><Plus size={13}/></button>
      </div>
      {write && active && <button className="btn small is-stop" disabled={pending} onClick={() => stop()}><Square size={11}/>{t('Alle stoppen', 'Stop all')}</button>}
      <Popover className="wr-room-menu" label={roomLabel} trigger={<>{roomLabel}<ChevronDown size={13}/></>}>
        {close => <>
          <button className="pop-item as-button" disabled={!turn || locked} onClick={() => {void change('visibility', { hidden: !hidden }); close();}}>
            {hidden ? <Eye size={14}/> : <Eraser size={14}/>}
            <strong>{hidden ? t('Verlauf zeigen', 'Show history') : t('Verlauf ausblenden', 'Hide history')}</strong>
          </button>
          <button className="pop-item as-button" onClick={() => {reload(); agents.reload(); close();}}>{t('Neu laden', 'Reload')}</button>
          {roster.filter(a=>a.coding).map(a=><label key={a.id} className="pop-toggle">
            {a.name}
            <select aria-label={t('Sitzungsrechte für ', 'Session permissions for ') + a.name}
              disabled={locked} value={data?.permissions?.[a.id] ?? ''}
              onChange={event=>void change('permission',{agentId:a.id,permissionMode:event.target.value || null})}>
              <option value="">{t('Agentenstandard','Agent default')}</option>
              <option value="read-only">{t('Nur lesen','Read only')}</option>
              <option value="guarded">{t('Geprüft','Guarded')}</option>
              <option value="workspace">Workspace</option>
            </select>
          </label>)}
          <button className="pop-item as-button" disabled={!write || pending || !data?.participants?.length} onClick={() => {setSelectedReset([]); close();}}>{t('Agenten zurücksetzen', 'Reset agents')}</button>
          <button className="pop-item as-button" disabled={locked || !turn} onClick={() => {setResetting(true); close();}}>{t('Neuer Raum', 'New room')}</button>
          <div className="pop-foot">{t('Deine Geräte teilen diesen Raum. Ein neuer Raum beginnt mit frischen Sitzungen.', 'Your devices share this room. A new room starts fresh sessions.')}</div>
        </>}
      </Popover>
    </>}>
    <div className="wr native-room">
      <div className="wr-main">
        <Loading loading={!room.data && room.loading || !agents.data && agents.loading} error={room.error || agents.error} empty={roster.length === 0}/>
        {selectedReset && <div className="confirm-box"><p>{t('Wer soll neu beginnen? Die anderen Gespräche und der Verlauf bleiben erhalten.', 'Who starts over? Other chats and the timeline stay intact.')}</p>
          {roster.filter(a=>data?.participants?.includes(a.id)).map(a=><button type="button" className={'btn small' + (selectedReset.includes(a.id) ? ' is-primary' : '')} key={a.id} aria-pressed={selectedReset.includes(a.id)} onClick={()=>setSelectedReset(old=>old?.includes(a.id) ? old.filter(id=>id!==a.id) : [...(old??[]),a.id])}>{a.name}</button>)}
          <div><button className="btn small" onClick={()=>setSelectedReset(undefined)}>{t('Abbrechen','Cancel')}</button>
          <button className="btn small" disabled={!selectedReset.length || !write || pending} onClick={()=>change('reset',{confirmed:true,ids:selectedReset})}>{t('Auswahl zurücksetzen','Reset selection')}</button></div></div>}
        {resetting && <div className="confirm-box"><p>{t('Neuen Raum starten? Bisherige Gespräche bleiben in Sitzungen.', 'Start a new room? Previous chats remain in Sessions.')}</p>
          <button className="btn small" onClick={() => setResetting(false)}>{t('Abbrechen', 'Cancel')}</button>
          <button className="btn small" disabled={locked} onClick={() => change('reset', {confirmed:true})}>{t('Neuen Raum starten', 'Create room')}</button></div>}
        {older && !hidden && <button className="btn small" disabled={loadingPage} onClick={()=>loadPage(older!)}>{t('Ältere Nachrichten laden','Load earlier messages')}</button>}
        <NativeTimeline turns={shown} agents={roster} hidden={hidden} show={() => void change('visibility', { hidden: false })}/>
        {room.data && !write && !room.error && <p className="view-note">{t('Du kannst diesen Raum nur lesen.', 'This room is read-only.')}</p>}
        {write && active && !cards.error && cards.data?.map(card => <section key={card.id} className="wr-approval">
          <strong>{card.name} · {card.kind==='file'?t('Dateiänderung','File change'):card.kind==='tool'?t('Werkzeug','Tool'):t('Freigabe für diesen Befehl', 'Command approval')}</strong>
          <pre className="wr-approval-code">{card.command}</pre>
          {card.diff && <pre className="wr-approval-code">{card.diff.split('\n').map((line,i)=><div key={i} style={{color:line.startsWith('+')?'#71edbd':line.startsWith('-')?'#ff8a99':undefined}}>{line}</div>)}</pre>}
          {card.kind==='file'&&!card.diff&&<p>{t('Der Anbieter liefert keinen Dateivergleich.','Provider did not include a diff.')}</p>}
          {card.cwd && <p>{card.cwd}</p>}
          <div className="wr-approval-actions">
            {card.allowed.map(choice=><button type="button" key={choice} disabled={pending} className="btn small"
              onClick={()=>decide(card.id,card.command,card.proof,choice)}>
              {choice==='deny'?t('Ablehnen','Deny'):decision===JSON.stringify([card.id,card.proof,choice])?t('Bestätigen','Confirm'):
              choice==='allow-session'?t('Für diese Sitzung erlauben','Allow this session'):t('Einmal erlauben','Allow once')}
            </button>)}
          </div>
        </section>)}
        {write && data?.heldJobs?.map(job=><div key={job.id} className="wr-held"><span>{t('Rundenlimit erreicht. Übergabe an ', 'Round limit reached. Handoff to ')}{job.targets.join(', ')}</span>
          <button className="btn small" disabled={pending} onClick={()=>change('continue',{jobId:job.id})}>{t('Weiter','Continue')}</button></div>)}
        {write && <form className="composer" onSubmit={event => {event.preventDefault(); if (ready) void start();}}>
          {error && <div role="alert" className="view-note is-error">{error}
            <button type="button" className="btn small" onClick={() => {setError(''); reload();}}>{t('Neu laden', 'Reload')}</button>
          </div>}
          <textarea aria-label={t('Auftrag', 'Request')} rows={3} maxLength={8000} placeholder={hint}
            readOnly={pending} value={prompt} onChange={event => editDraft(draftKey, {text: event.target.value})}
            onKeyDown={event => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                if (ready) void start();
              }
            }}/>
          <div className="composer-row">
            <span className="composer-hint" aria-live="polite">
              {active && <>{t('Läuft im Hintergrund', 'Running in background')} · {t('Wartend', 'Queued')} {data?.queued ?? 0} · </>}
              {warning || <>{t('An ', 'To ')}{names}
                {council ? ' · ' + (rounds * targets.length + 1) + t(' Aufrufe inkl. Zusammenfassung', ' calls including summary')
                  : rounds > 1 && members.length > 1 ? t(' · Übergaben bis Runde ', ' · Handoffs through round ') + rounds : ''}
                {' · '}{prompt.length}/8000</>}
            </span>
            <button type="submit" className="btn is-primary" disabled={!ready}><ArrowUp size={15}/>{active ? t('Einreihen','Queue') : t('Senden','Send')}</button>
          </div>
        </form>}
      </div>
      <NativeSituation agents={roster} members={members} turns={shown} locked={locked}
        toggle={id => settings({ members: ids.includes(id) ? ids.filter(i => i !== id) : [...ids, id] })}
        stop={write && !pending ? stop : undefined}/>
    </div>
  </ViewShell>;
}
