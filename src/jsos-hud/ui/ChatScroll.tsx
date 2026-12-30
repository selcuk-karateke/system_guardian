import { ArrowDown } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { useT } from './settings';

/** How far from the bottom still counts as "at the bottom". */
const NEAR_PX = 160;

/**
 * Keeps a chat at its newest message while Operator is at the bottom, and leaves it alone while he
 * reads further up (`away`, with `unseen` new messages). The scroller is the view's body;
 * `endRef` sits at the end of the chat. `count` is the number of messages, `extra` anything else
 * that grows the chat (a live draft, "is typing").
 */
export function useChatScroll(endRef: RefObject<HTMLElement | null>, count: number, extra: unknown = 0) {
  const [away, setAway] = useState(false);
  const [unseen, setUnseen] = useState(0);
  const awayRef = useRef(false);
  const seenCount = useRef(count);

  const scroller = useCallback(() => endRef.current?.closest<HTMLElement>('.view-body') ?? null, [endRef]);

  const toBottom = useCallback(
    (smooth = true) => {
      const el = scroller();
      if (!el) return;
      el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
    },
    [scroller],
  );

  // Opening a chat: start at the newest message.
  useLayoutEffect(() => {
    toBottom(false);
  }, [toBottom]);

  useEffect(() => {
    const el = scroller();
    if (!el) return;
    const onScroll = () => {
      const a = el.scrollHeight - el.scrollTop - el.clientHeight > NEAR_PX;
      awayRef.current = a;
      setAway(a);
      if (!a) setUnseen(0);
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    // Content that grows after rendering (code blocks, images) keeps the bottom in view too.
    const content = endRef.current?.parentElement;
    const ro = new ResizeObserver(() => {
      if (!awayRef.current) el.scrollTop = el.scrollHeight;
    });
    if (content) ro.observe(content);
    return () => {
      el.removeEventListener('scroll', onScroll);
      ro.disconnect();
    };
  }, [scroller, endRef]);

  useEffect(() => {
    if (awayRef.current) setUnseen((n) => n + Math.max(0, count - seenCount.current));
    else toBottom(false);
    seenCount.current = count;
  }, [count, extra, toBottom]);

  const smooth = useCallback(() => toBottom(true), [toBottom]);
  // Straight to the newest message without scrolling through (e.g. when a chat opens).
  const jump = useCallback(() => toBottom(false), [toBottom]);
  return { away, unseen, toBottom: smooth, jump };
}

/** The arrow that brings a chat back to its newest message (shown while reading further up). */
export function JumpDown({ show, unseen, onClick }: { show: boolean; unseen: number; onClick: () => void }) {
  const t = useT();
  const label = t('Nach unten zur neuesten Nachricht', 'Jump to the newest message');
  return (
    <div className="jump-wrap" aria-hidden={!show}>
      {show && (
        <button className="jump-down" onClick={onClick} title={label} aria-label={label}>
          <ArrowDown size={17} strokeWidth={2.2} />
          {unseen > 0 && <em>{unseen > 99 ? '99+' : unseen}</em>}
        </button>
      )}
    </div>
  );
}
