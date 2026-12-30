import { useEffect, useState } from 'react';

type Listener = (msg: string) => void;
const listeners = new Set<Listener>();

/** Shows a short HUD notice, e.g. for features that need write access. */
export function toast(message: string): void {
  listeners.forEach((l) => l(message));
}

export function ToastHost() {
  const [items, setItems] = useState<{ id: number; text: string }[]>([]);
  useEffect(() => {
    let seq = 0;
    const on: Listener = (text) => {
      const id = ++seq;
      setItems((list) => [...list.slice(-2), { id, text }]);
      window.setTimeout(() => setItems((list) => list.filter((i) => i.id !== id)), 3800);
    };
    listeners.add(on);
    return () => {
      listeners.delete(on);
    };
  }, []);
  return (
    <div className="toasts" aria-live="polite">
      {items.map((i) => (
        <div key={i.id} className="toast">
          {i.text}
        </div>
      ))}
    </div>
  );
}
