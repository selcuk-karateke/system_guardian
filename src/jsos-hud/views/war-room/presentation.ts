import type { CSSProperties } from 'react';
import type { Participant, WarRoomState } from '../../data/warRoom';

export function participantActivity({ working, room }: WarRoomState, id: string) {
  return working[id] ?? room.activity[id]?.state;
}

export function participantStyle(participant?: Participant): CSSProperties {
  return { '--agent': participant?.color ?? 'var(--cyan)' } as CSSProperties;
}
