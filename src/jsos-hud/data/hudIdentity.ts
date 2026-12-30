// A build-time boundary also applies when the packaged document is opened directly.
export const PORTABLE_HUD = (import.meta as ImportMeta & { env?: { VITE_JSOS_EMBED?: string } }).env?.VITE_JSOS_EMBED === '1';
export const DEFAULT_OPERATOR = PORTABLE_HUD ? 'Operator' : 'Operator';
export const ROOM_OPERATOR_ID = PORTABLE_HUD ? 'operator' : 'operator';
