import { Bot, CheckCircle2, ChevronDown, ChevronUp, Circle, ListChecks, LoaderCircle, Target } from 'lucide-react';
import { useContext, useEffect, useState } from 'react';
import { apiPost } from '../data/api';
import { ago, num } from '../ui/format';
import { PopoverLift } from '../ui/Popover';
import { RichText } from '../ui/RichText';
import { href } from '../ui/router';
import { tr, useT } from '../ui/settings';
import { toast } from '../ui/toast';

// What KIBO is working on, as in OpenClaw's own chat: his progress card (steps and a note), the
// session's goal, and the subagents he started. A strip on top of the input; open, it shows all.

export interface SessionWork {
  progress: { markdown?: string; steps: { step: string; status: string }[]; updatedAt?: number } | null;
  goal: { id?: string; objective: string; status?: string; tokensUsed?: number; tokenBudget?: number; turns?: number; note?: string; updatedAt?: number } | null;
  sessionId?: string;
  running?: boolean;
  subagents: { key: string; label: string; agentName: string; role?: string; running: boolean; activityAt?: number }[];
}

const GOAL_STATUS: Record<string, [string, string]> = {
  active: ['aktiv', 'active'],
  paused: ['pausiert', 'paused'],
  blocked: ['blockiert', 'blocked'],
  usage_limited: ['Limit erreicht', 'limit reached'],
  budget_limited: ['Budget erreicht', 'budget reached'],
  complete: ['erreicht', 'reached'],
};

/** Whether there is anything to show (a card, a goal or subagents at work). */
export const hasWork = (w?: SessionWork | null) => !!w && (!!w.progress || !!w.goal || w.subagents.some((s) => s.running));

const tokens = (v?: number) => (v === undefined ? '—' : v >= 1000 ? `${num(v / 1000, v >= 10_000 ? 0 : 1)} k` : String(v));

export function WorkStrip({ sessionKey, work, reload }: { sessionKey: string; work: SessionWork; reload: () => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  // "Clear goal" asks once in place: the first click turns the button into "Really clear?".
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (!asking) return;
    const timer = window.setTimeout(() => setAsking(false), 4000);
    return () => window.clearTimeout(timer);
  }, [asking]);
  const lift = useContext(PopoverLift);
  // Open, it grows over the panels: they make room like for the other windows.
  useEffect(() => {
    if (!open || !lift) return;
    lift(true);
    return () => lift(false);
  }, [open, lift]);

  const steps = work.progress?.steps ?? [];
  const done = steps.filter((s) => s.status === 'completed').length;
  const running = work.subagents.filter((s) => s.running);
  const goal = work.goal;
  const goalAction = (action: 'pause' | 'resume' | 'complete' | 'clear') => {
    if (!goal?.id) return;
    if (action === 'clear' && !asking) {
      setAsking(true);
      return;
    }
    setAsking(false);
    apiPost('session/goal', { sessionKey, goalId: goal.id, sessionId: work.sessionId, action })
      .then(reload)
      .catch((e: Error) => toast(`${tr('Ziel ändern fehlgeschlagen', 'Changing the goal failed')}: ${e.message}`));
  };

  return (
    <div className={`work-strip ${open ? 'is-open' : ''}`}>
      <button type="button" className="work-head" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        {work.progress && (
          <span className="work-chip">
            <ListChecks size={14} />
            {t('Fortschritt', 'Task progress')}
            {steps.length > 0 && <b>{t(`${done} von ${steps.length}`, `${done} of ${steps.length}`)}</b>}
          </span>
        )}
        {goal && (
          <span className={`work-chip is-goal is-${goal.status ?? 'active'}`}>
            <Target size={14} />
            {t('Ziel', 'Goal')}
            <b>{t(...(GOAL_STATUS[goal.status ?? 'active'] ?? [goal.status ?? '', goal.status ?? '']))}</b>
          </span>
        )}
        {running.length > 0 && (
          <span className="work-chip is-agents">
            <Bot size={14} />
            <b>{t(`${running.length} ${running.length === 1 ? 'Subagent arbeitet' : 'Subagenten arbeiten'}`, `${running.length} ${running.length === 1 ? 'subagent working' : 'subagents working'}`)}</b>
          </span>
        )}
        <em>{ago(work.progress?.updatedAt ?? goal?.updatedAt ?? running[0]?.activityAt)}</em>
        {open ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
      </button>

      {open && (
        <div className="work-body">
          {work.progress && (
            <section>
              {steps.length > 0 && (
                <ol className="work-steps">
                  {steps.map((s, i) => (
                    <li key={i} className={`is-${s.status}`}>
                      {s.status === 'completed' ? <CheckCircle2 size={15} /> : s.status === 'in_progress' ? <LoaderCircle size={15} className="spin" /> : <Circle size={15} />}
                      <span>{s.step}</span>
                    </li>
                  ))}
                </ol>
              )}
              {work.progress.markdown && (
                <div className="work-note">
                  <RichText text={work.progress.markdown} />
                </div>
              )}
            </section>
          )}

          {goal && (
            <section className="work-goal">
              <div className="pop-title">{t('Ziel', 'Goal')}</div>
              <p>{goal.objective}</p>
              <span>
                {t(...(GOAL_STATUS[goal.status ?? 'active'] ?? [goal.status ?? '', goal.status ?? '']))}
                {goal.tokensUsed !== undefined && ` · ${tokens(goal.tokensUsed)}${goal.tokenBudget ? ` / ${tokens(goal.tokenBudget)}` : ''} ${t('Tokens', 'tokens')}`}
                {goal.turns ? t(` · ${goal.turns} Runden`, ` · ${goal.turns} turns`) : ''}
              </span>
              {goal.note && <span className="work-goal-note">{goal.note}</span>}
              {goal.id && (
                <div className="work-actions">
                  {goal.status === 'paused' ? (
                    <button type="button" className="btn small" onClick={() => goalAction('resume')}>
                      {t('Fortsetzen', 'Resume')}
                    </button>
                  ) : goal.status !== 'complete' ? (
                    <button type="button" className="btn small" onClick={() => goalAction('pause')}>
                      {t('Pausieren', 'Pause')}
                    </button>
                  ) : null}
                  {goal.status !== 'complete' && (
                    <button type="button" className="btn small" onClick={() => goalAction('complete')}>
                      {t('Als erreicht markieren', 'Mark as reached')}
                    </button>
                  )}
                  <button type="button" className={`btn small is-stop ${asking ? 'is-asking' : ''}`} onClick={() => goalAction('clear')}>
                    {asking ? t('Wirklich löschen?', 'Really clear?') : t('Ziel löschen', 'Clear goal')}
                  </button>
                </div>
              )}
            </section>
          )}

          {work.subagents.length > 0 && (
            <section>
              <div className="pop-title">{t('Subagenten', 'Subagents')}</div>
              <div className="work-agents">
                {work.subagents.map((s) => (
                  <a key={s.key} className={`node-row ${s.running ? 'is-online' : 'is-idle'}`} href={href('session', s.key)}>
                    <span className="dot" />
                    <div>
                      <strong>{s.label}</strong>
                      <span>
                        {s.agentName}
                        {s.role ? ` · ${s.role}` : ''}
                      </span>
                    </div>
                    <em>{s.running ? t('arbeitet', 'working') : ago(s.activityAt)}</em>
                  </a>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
