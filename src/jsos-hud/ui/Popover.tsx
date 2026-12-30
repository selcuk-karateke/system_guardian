import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** Told when a popover inside opens or closes (the input in the bottom bar makes room for its menus). */
export const PopoverLift = createContext<((up: boolean) => void) | null>(null);

/**
 * Where popovers that open upwards are drawn instead of beside their button: the slot right above the
 * input in the bottom bar, so every window there grows out of the input, just as wide.
 */
export const SheetSlot = createContext<HTMLElement | null>(null);

/** Tells the bottom bar while a window is open (lifts the panels aside) and closes it on outside click or Escape. */
export function useSheet(open: boolean, close: () => void, inside: (node: Node) => boolean) {
  const lift = useContext(PopoverLift);
  useEffect(() => {
    if (!open || !lift) return;
    lift(true);
    return () => lift(false);
  }, [open, lift]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!inside(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      close();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey, true);
    };
    // `inside` and `close` only read refs and set state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
}

/** Button with a dropdown panel; closes on outside click or Escape. */
export function Popover({
  trigger,
  children,
  className = '',
  align = 'right',
  label,
  up = false,
  buttonClass = 'icon-btn',
  title,
}: {
  trigger: ReactNode;
  children: (close: () => void) => ReactNode;
  className?: string;
  align?: 'left' | 'right';
  label: string;
  /** Opens above the button (for things at the bottom, like the chat input). */
  up?: boolean;
  buttonClass?: string;
  title?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const slot = useContext(SheetSlot);
  useSheet(open, () => setOpen(false), (node) => !!ref.current?.contains(node) || !!panel.current?.contains(node));
  const body = open && (
    <div ref={panel} className={`popover align-${align} ${up ? 'is-up' : ''} ${up && slot ? 'is-sheet' : ''}`}>
      {children(() => setOpen(false))}
    </div>
  );
  return (
    <div className={`popover-wrap ${className}`} ref={ref}>
      <button type="button" className={`${buttonClass} ${open ? 'is-open' : ''}`} aria-label={label} title={title} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {trigger}
      </button>
      {body && (up && slot ? createPortal(body, slot) : body)}
    </div>
  );
}
