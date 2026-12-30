import { ArrowRight, Copy, Square } from 'lucide-react';
import { useRef, type CSSProperties } from 'react';
import type { AgentInfo, NativeTurn } from '../../data/apiTypes';
import { JumpDown, useChatScroll } from '../../ui/ChatScroll';
import { copyText } from '../../ui/clipboard';
import { clock } from '../../ui/format';
import { RichText } from '../../ui/RichText';
import { href } from '../../ui/router';
import { useT } from '../../ui/settings';

type Lane = NativeTurn['lanes'][number];
export const running = ({ status }: Lane) => ['starting', 'running', 'stopping'].includes(status);
const colors = ['var(--cyan)', '#ff8ac5', '#71edbd', '#c4abff'];
const tint = (i: number) => ({ '--agent': colors[i % colors.length] } as CSSProperties);
function useStatuses() {
  const t = useT();
  return {
    starting: t('Wird vorbereitet', 'Preparing'), running: t('Arbeitet', 'Working'),
    stopping: t('Wird gestoppt', 'Stopping'), stopped: t('Gestoppt', 'Stopped'),
    done: t('Fertig', 'Done'), failed: t('Fehlgeschlagen', 'Failed'),
    unconfirmed: t('Start unbestätigt', 'Start unconfirmed'),
  };
}

export function NativeTimeline({ turns, agents, hidden, show }: {
  turns: NativeTurn[]; agents: AgentInfo[]; hidden: number; show: () => void;
}) {
  const t = useT();
  const status = useStatuses();
  const end = useRef<HTMLDivElement>(null);

  const scroll = useChatScroll(end, turns.length, turns.flatMap(t=>t.lanes.map(l=>t.id+l.status+l.draft?.length)).join(':'));
  return <>
    <div className="chat wr-chat" role="log" aria-label={t('Raumverlauf', 'Room history')}>
      {!!hidden && <div className="wr-note">{hidden} {t('Runden ausgeblendet', 'rounds hidden')} · <button className="wr-link" onClick={show}>{t('zeigen', 'show')}</button></div>}
      {turns.map(turn => <div className="native-turn" key={turn.id}>
        {turn.round === 1 && !turn.summary && <div className="msg is-user">
          <div className="msg-body">
            <div className="native-question">{turn.prompt}</div>
            <div className="msg-meta">{t('Du', 'You')} · {clock(turn.at)} · {turn.lanes.map(l => l.name).join(', ')}</div>
          </div>
        </div>}
        {turn.mode === 'council' && <div className="wr-divider"><span>{turn.summary
          ? t('Zusammenfassung', 'Summary') : t('Runde', 'Round') + ' ' + turn.round + ' / ' + turn.rounds}</span></div>}
        {turn.lanes.map(lane => {
          const index = agents.findIndex(a => a.id === lane.agentId);
          return <div key={lane.agentId} className={'msg is-agent wr-msg' + (turn.summary ? ' is-summary' : '')} style={tint(Math.max(index, 0))}>
            <span className="avatar-dot">{agents[index]?.emoji || lane.name[0]}</span>
            <div className="msg-body">
              <div className="msg-meta">
                <strong className="wr-name">{lane.name}</strong> · {status[lane.status]}
                {lane.key && <a className="wr-link" href={href('session', lane.key)}>{t('Sitzung öffnen', 'Open session')}</a>}
                {lane.reply && <button className="msg-copy" aria-label={t('Antwort kopieren', 'Copy reply')} onClick={() => copyText(lane.reply!, lane.name)}><Copy size={12}/></button>}
              </div>
              {lane.resumeFailed&&<p role="alert">{t('OpenClaw konnte den Auftrag nach dem Neustart nicht fortsetzen. Prüfe die Sitzung, bevor du ihn erneut sendest.','OpenClaw could not resume after restart. Check the session before sending again.')}</p>}
              {lane.draft && running(lane) && <div className="native-question" aria-live="polite">{lane.draft}</div>}
              {lane.reply && <RichText text={lane.reply} />}
            </div>
          </div>;
        })}
        {!!turn.resetIds?.length && <div className="wr-divider"><span>{t('Neues Gespräch', 'Fresh conversation')} · {turn.resetIds.map(id => agents.find(a=>a.id===id)?.name ?? id).join(', ')}</span></div>}
      </div>)}
      <div ref={end} />
    </div>
    <JumpDown show={scroll.away} unseen={scroll.unseen} onClick={scroll.toBottom}/>
  </>;
}

export function NativeSituation({ agents, members, turns, locked, toggle, stop }: {
  agents: AgentInfo[]; members: AgentInfo[]; turns: NativeTurn[]; locked: boolean;
  toggle: (id: string) => void; stop?: (id: string) => void;
}) {
  const t = useT();
  const status = useStatuses();
  const lanes=turns.flatMap(turn=>turn.lanes).reverse();
  return <aside className="wr-side"><section className="wr-lage">
    <h3 className="side-title">{t('Lage', 'Situation')}</h3>
    <ul className="wr-agents">
      {agents.map((agent, index) => {
        const on = members.includes(agent);
        const lead = agent === members[0];
        const lane = lanes.find(l => l.agentId === agent.id && running(l));
        const working = lane && running(lane);
        const full = !on && members.length >= 20;
        return <li key={agent.id} style={tint(index)} className={'wr-agent' + (!on ? ' is-out' : working ? ' is-working' : '')}>
          <button type="button" className="wr-agent-main" disabled={locked || full || lead} aria-pressed={on}
            title={full ? t('Maximal 20 Agenten', 'Up to 20 agents') : '@' + (agent.coding ? agent.name.toLowerCase() : agent.id)}
            onClick={() => toggle(agent.id)}>
            <span className="avatar-dot small">{agent.emoji || agent.name[0]}</span>
            <span className="wr-agent-text"><strong>{agent.name}</strong><em>
              {lead && t('Leitung · ', 'Lead · ')}
              {working ? status[lane.status] : on ? t('bereit', 'ready') : t('nicht im Raum', 'not in the room')}
            </em></span>
          </button>
          {working && stop && <button className="wr-agent-stop" aria-label={t(agent.name + ' stoppen', 'Stop ' + agent.name)} onClick={() => stop(agent.id)}><Square size={10} fill="currentColor"/></button>}
        </li>;
      })}
    </ul>
    <h3 className="side-title">{t('Wer an wen', 'Who asked whom')}</h3>
    {!turns.length ? <div className="wr-flow-empty">{t('Noch keine Aufträge in dieser Ansicht.', 'No tasks in this view yet.')}</div> :
      <ol className="wr-flow">{turns.slice(-5).reverse().map(turn => <li key={turn.id}>
        <strong style={tint(0)}>{turn.round === 1 && !turn.summary ? t('Du', 'You') : turn.mode !== 'council' ? t('Übergabe','Handoff') : t('Rat', 'Council')}</strong>
        <ArrowRight size={12}/><span>{turn.lanes.map(l => l.name).join(', ')}</span><em>{clock(turn.at)}</em>
      </li>)}</ol>}
  </section></aside>;
}
