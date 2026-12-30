import { Plus, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useApi } from '../data/api';
import type { AgentInfo } from '../data/apiTypes';
import { startTask } from '../data/hud';
import { useT } from '../ui/settings';
import { modelName } from '../ui/words';
import { toast } from '../ui/toast';

const listeners = new Set<(open: boolean) => void>();

export function openTaskDialog() {
  listeners.forEach((l) => l(true));
}

/** "Start New Task": picks an agent, writes the first message, opens the new session. */
export function TaskDialogHost() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    listeners.add(setOpen);
    return () => {
      listeners.delete(setOpen);
    };
  }, []);
  return open ? <TaskDialog onClose={() => setOpen(false)} /> : null;
}

function TaskDialog({ onClose }: { onClose: () => void }) {
  const agents = useApi<{ agents: AgentInfo[] }>('agents');
  const list = agents.data?.agents ?? [];
  const [agentId, setAgentId] = useState<string>();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const t = useT();
  const chosen = agentId ?? list.find((a) => a.isDefault)?.id ?? list[0]?.id;

  useEffect(() => {
    area.current?.focus();
  }, []);

  const submit = async () => {
    const msg = text.trim();
    if (!msg || !chosen || busy) return;
    setBusy(true);
    try {
      await startTask(chosen, msg);
      onClose();
    } catch (error) {
      toast(`${t('Aufgabe nicht gestartet', 'Task not started')}: ${(error as Error).message}`);
      setBusy(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="modal panel" role="dialog" aria-modal="true" aria-label={t('Neue Aufgabe', 'Start New Task')}>
        <header className="modal-head">
          <Plus size={16} />
          <h3>{t('Neue Aufgabe', 'Start New Task')}</h3>
          <button className="icon-btn" onClick={onClose} aria-label={t('Schließen', 'Close')}>
            <X size={15} />
          </button>
        </header>
        <div className="modal-label">Agent</div>
        <div className="agent-pick">
          {agents.error && <span className="view-note is-error">{agents.error}</span>}
          {list.map((a) => (
            <button key={a.id} className={`agent-opt ${a.id === chosen ? 'is-on' : ''}`} onClick={() => setAgentId(a.id)}>
              <span className="avatar-dot small">{a.emoji ?? a.name[0]}</span>
              <span>
                <strong>{a.name}</strong>
                <em>{a.model ? modelName(a.model) : a.id}</em>
              </span>
            </button>
          ))}
        </div>
        <div className="modal-label">{t('Aufgabe', 'Task')}</div>
        <textarea
          ref={area}
          className="modal-text"
          rows={6}
          maxLength={8000}
          value={text}
          placeholder={t('Was soll erledigt werden? Je genauer, desto besser.', 'What needs to be done? The more precise, the better.')}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              void submit();
            }
          }}
        />
        <footer className="modal-foot">
          <span>{t('Startet eine neue Sitzung. Strg+Enter startet.', 'Starts a new session. Ctrl+Enter to start.')}</span>
          <button className="btn" onClick={onClose}>
            {t('Abbrechen', 'Cancel')}
          </button>
          <button className="btn is-primary" onClick={submit} disabled={!text.trim() || !chosen || busy}>
            {busy ? t('Starte…', 'Starting…') : t('Starten', 'Start')}
          </button>
        </footer>
      </div>
    </div>
  );
}
