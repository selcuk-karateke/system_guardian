import { useSyncExternalStore } from 'react';
import type { DashboardSource, DashboardState } from './types';

export function useDashboard(source: DashboardSource): DashboardState {
  return useSyncExternalStore(source.subscribe, source.getSnapshot);
}
