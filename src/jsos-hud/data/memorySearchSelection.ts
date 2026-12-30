import type { SceneFocus } from '../ui/brain/MemoryScene';

export interface MemorySearchSelection {
  agent: string;
  source: string;
  query: string;
  selected: number;
  focus?: SceneFocus;
}

export function changeMemorySearch(
  current: MemorySearchSelection,
  changes: Partial<Pick<MemorySearchSelection, 'agent' | 'source' | 'query'>>,
): MemorySearchSelection {
  const next = { ...current, ...changes };
  if (next.agent === current.agent && next.source === current.source && next.query === current.query) return current;
  return { ...next, selected: -1, focus: undefined };
}
