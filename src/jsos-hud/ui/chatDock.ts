import { useSyncExternalStore } from 'react';

// Whether the big chat with KIBO is open (it pushes the panels aside), and whether a menu of the
// input in the bottom bar is folded up (model, effort, ...: the panels make room for it the same way).

let open = false;
const listeners = new Set<() => void>();
/** Called right before it opens or closes (the start page measures its panels to glide them). */
const before = new Set<() => void>();

export function onBeforeChatDock(fn: () => void): () => void {
  before.add(fn);
  return () => {
    before.delete(fn);
  };
}

export function useChatDock(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    () => open,
  );
}

export function setChatDock(next: boolean): void {
  if (next === open) return;
  before.forEach((fn) => fn());
  open = next;
  listeners.forEach((l) => l());
}

export const toggleChatDock = () => setChatDock(!open);

let menus = 0;

export function useChatLift(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    () => menus > 0,
  );
}

/** A menu of the input opened (`true`) or closed; while any is open the panels make room. */
export function liftChat(up: boolean): void {
  const was = menus > 0;
  menus = Math.max(0, menus + (up ? 1 : -1));
  if (menus > 0 === was) return;
  before.forEach((fn) => fn());
  listeners.forEach((l) => l());
}
