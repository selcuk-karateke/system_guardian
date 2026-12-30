import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { hideHint, useHintVisible, useT } from './settings';

/** Closes a hint for good (on this device); "Hinweise wieder zeigen" in the settings brings it back. */
export function HintClose({ id }: { id: string }) {
  const t = useT();
  return (
    <button className="hint-close" onClick={() => hideHint(id)} aria-label={t('Hinweis ausblenden', 'Hide hint')} title={t('Ausblenden', 'Hide')}>
      <X size={13} />
    </button>
  );
}

/** A hint with a small ✕; `className` keeps the look of the place it sits in. */
export function Hint({ id, className = 'view-note', children }: { id: string; className?: string; children: ReactNode }) {
  if (!useHintVisible(id)) return null;
  return (
    <div className={`${className} hint`}>
      <div className="hint-body">{children}</div>
      <HintClose id={id} />
    </div>
  );
}
