import { DEFAULT_OPERATOR, PORTABLE_HUD } from '../data/hudIdentity';
import { NativeWarRoom } from './war-room/NativeWarRoom';
import { StandaloneWarRoom } from './war-room/StandaloneWarRoom';

export { RoomFeed } from './war-room/RoomFeed';

export function WarRoomView({ operator = DEFAULT_OPERATOR }: { operator?: string }) {
  return PORTABLE_HUD ? <NativeWarRoom /> : <StandaloneWarRoom operator={operator} />;
}
