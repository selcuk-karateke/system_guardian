import { useEffect, useLayoutEffect, type RefObject } from 'react';
import { SHEET_PX } from '../components/ChatDock';
import { onBeforeChatDock } from './chatDock';
import { setSetting } from './settings';

// With the chat open below the start page, KIBO' ring stays big above it and the panels move
// to the free sides; they glide there and back. The glide measures every panel before the change,
// places it, and animates it from its old spot to the new one.

const COL = 380;
const GAP = 14;
// What stands above the input is tucked this far behind the next piece (see .chat-dock and .work-strip).
const TUCK = 18;
// The ring keeps at least this height; the chat gives up height first.
const MIN_RING = 360;
// The tallest a menu of the input gets (see .popover.is-sheet).
const MENU_PX = 458;
const MS = 650;
const EASE = 'cubic-bezier(0.22, 0.9, 0.25, 1)';
// Panels in page order: left column (agents, devices), right column (feed, timeline), row below
// (memory, models, commands). Open: left agents, devices, memory; right feed, timeline, models, commands.
const LEFT = [0, 1, 4];
const RIGHT = [2, 3, 5, 6];

let before: Map<HTMLElement, DOMRect> | null = null;

function parts(home: HTMLElement): HTMLElement[] {
  const core = home.querySelector<HTMLElement>(':scope > .core-panel');
  return [...home.querySelectorAll<HTMLElement>('.holo-card'), ...(core ? [core] : [])];
}

/** How many window pixels one stage pixel is (the stage is scaled to the window). */
function stageScale(home: HTMLElement): number {
  const stage = home.closest<HTMLElement>('.stage');
  return stage ? stage.getBoundingClientRect().width / stage.offsetWidth : 1;
}

function place(home: HTMLElement) {
  const cards = [...home.querySelectorAll<HTMLElement>('.holo-card')];
  const core = home.querySelector<HTMLElement>(':scope > .core-panel');
  const width = home.offsetWidth;
  const stack = (order: number[], x: number) => {
    let y = 0;
    for (const i of order) {
      const card = cards[i];
      if (!card) continue;
      Object.assign(card.style, { position: 'absolute', left: `${x}px`, top: `${y}px`, width: `${COL}px` });
      y += card.offsetHeight + GAP;
    }
  };
  stack(LEFT, 0);
  stack(RIGHT, width - COL);
  if (!core) return;
  // The ring fills the room above what stands on the input in the bottom bar: the chat (on top of the
  // work strip, if there is one) or a menu. Measured from the real heights, which change while typing
  // or when the strip opens.
  const bar = document.querySelector<HTMLElement>('.bar-chat');
  let ringBottom = home.offsetHeight / 2;
  if (bar) {
    const scale = stageScale(home);
    const barBottom = (bar.getBoundingClientRect().bottom - home.getBoundingClientRect().top) / scale;
    const composerTop = barBottom - (bar.querySelector<HTMLElement>('.bar-stack > .composer')?.offsetHeight ?? 84);
    const strip = bar.querySelector<HTMLElement>('.work-strip');
    const base = composerTop - (strip ? strip.offsetHeight - TUCK : 0);
    if (document.querySelector('.hud.chat-open.chat-bottom')) {
      const chat = Math.max(220, Math.min(SHEET_PX, base - GAP - MIN_RING));
      bar.style.setProperty('--sheet-h', `${chat + TUCK}px`);
      ringBottom = base - chat - GAP;
    } else {
      ringBottom = composerTop + TUCK - MENU_PX - GAP;
    }
  }
  Object.assign(core.style, {
    position: 'absolute',
    // Out of its grid cell, so it is placed on the whole page like the panels.
    gridArea: 'auto',
    left: `${COL + GAP}px`,
    top: '0px',
    width: `${width - 2 * (COL + GAP)}px`,
    height: `${Math.max(240, ringBottom)}px`,
  });
}

function clear(home: HTMLElement) {
  for (const el of parts(home)) Object.assign(el.style, { position: '', gridArea: '', left: '', top: '', width: '', height: '' });
  document.querySelector<HTMLElement>('.bar-chat')?.style.removeProperty('--sheet-h');
}

function glide(home: HTMLElement) {
  const from = before;
  before = null;
  if (!from) return;
  const scale = stageScale(home);
  for (const [el, a] of from) {
    const b = el.getBoundingClientRect();
    if (!b.width || !b.height || !el.isConnected) continue;
    if (el.classList.contains('core-panel')) {
      // The ring's size follows the height of its box: it shrinks or grows evenly and glides to the
      // new middle (stretching the box's width and height apart would distort it).
      const k = a.height / b.height;
      const cx = (a.left + a.width / 2 - (b.left + b.width / 2)) / scale;
      const cy = (a.top + a.height / 2 - (b.top + b.height / 2)) / scale;
      if (Math.abs(cx) < 1 && Math.abs(cy) < 1 && Math.abs(k - 1) < 0.01) continue;
      el.animate([{ transformOrigin: '50% 50%', transform: `translate(${cx}px, ${cy}px) scale(${k})` }, { transformOrigin: '50% 50%', transform: 'none' }], {
        duration: MS,
        easing: EASE,
      });
      continue;
    }
    const dx = (a.left - b.left) / scale;
    const dy = (a.top - b.top) / scale;
    const sx = a.width / b.width;
    const sy = a.height / b.height;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(sx - 1) < 0.01 && Math.abs(sy - 1) < 0.01) continue;
    el.animate([{ transformOrigin: '0 0', transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})` }, { transformOrigin: '0 0', transform: 'none' }], {
      duration: MS,
      easing: EASE,
    });
  }
}

/** Measures the start page now, so its next change of layout glides instead of jumping. */
function capture(home: HTMLElement | null) {
  before = home ? new Map(parts(home).map((p) => [p, p.getBoundingClientRect()])) : null;
}

/** "Only KIBO" on or off: the panels leave (or come back) and the ring grows (or shrinks) smoothly. */
export function setOnlyJarvis(on: boolean) {
  capture(document.querySelector<HTMLElement>('.home.holo'));
  setSetting('focus', on);
}

/**
 * Rearranges the start page (hologram view) while the chat is open below (`active`), and lets the
 * ring glide to its new size when "only KIBO" (`focus`) switches.
 */
export function useHoloChatLayout(home: RefObject<HTMLElement | null>, active: boolean, focus: boolean) {
  useEffect(
    () =>
      onBeforeChatDock(() => capture(home.current)),
    [home],
  );

  useLayoutEffect(() => {
    const el = home.current;
    if (!el) return;
    if (!active) {
      clear(el);
      glide(el);
      return;
    }
    place(el);
    glide(el);
    // Panels that grow or shrink (a new feed entry) push the ones below; the input and the work strip
    // growing (typing, opening the strip) move the ring.
    const ro = new ResizeObserver(() => place(el));
    el.querySelectorAll('.holo-card').forEach((card) => ro.observe(card));
    const stack = document.querySelector('.bar-stack');
    if (stack) ro.observe(stack);
    return () => ro.disconnect();
  }, [home, active]);

  useLayoutEffect(() => {
    const el = home.current;
    if (el) glide(el);
  }, [home, focus]);
}
