import { Check, X } from 'lucide-react';
import { useState } from 'react';
import { useT } from './settings';

/** Inline name field: Enter or ✓ saves, Esc or ✕ cancels; a failed save shows why and stays open. */
export function RenameInput({
  value,
  onSave,
  onCancel,
  max = 80,
}: {
  value: string;
  onSave: (name: string) => Promise<void>;
  onCancel: () => void;
  max?: number;
}) {
  const [text, setText] = useState(value);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const t = useT();

  const save = async () => {
    const name = text.replace(/\s+/g, ' ').trim();
    if (!name || name === value) return onCancel();
    setBusy(true);
    setError(undefined);
    try {
      await onSave(name);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <form
      className="rename"
      onClick={(e) => e.stopPropagation()}
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <input
        autoFocus
        value={text}
        maxLength={max}
        disabled={busy}
        aria-label={t('Neuer Name', 'New name')}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            onCancel();
          }
        }}
      />
      <button type="submit" className="icon-btn" disabled={busy} title={t('Speichern (Enter)', 'Save (Enter)')} aria-label={t('Speichern', 'Save')}>
        <Check size={14} />
      </button>
      <button type="button" className="icon-btn" disabled={busy} onClick={onCancel} title={t('Abbrechen (Esc)', 'Cancel (Esc)')} aria-label={t('Abbrechen', 'Cancel')}>
        <X size={14} />
      </button>
      {error && <span className="rename-error">{error}</span>}
    </form>
  );
}
