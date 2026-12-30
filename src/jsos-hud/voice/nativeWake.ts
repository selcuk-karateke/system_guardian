import { requestHud } from '../data/hudTransport';
import { getSettings, tr } from '../ui/settings';
import { setWakeWord } from './voice';
import type { WakeListener } from './wakeword';

type Reply = { state: string };
let report: { score?: (n:number)=>void; level?: (n:number)=>void } | undefined;

// Only the authenticated parent starts the detector. The iframe owns its
// audio worklet, the local ONNX models and the meter in the settings view.
if (typeof window !== 'undefined') {
  Object.defineProperty(window, 'startJsosLocalDetector', {
    async value(hit:()=>void, signal:AbortSignal) {
      const engine = await import('./wakeword');
      return engine.listenForWakeWord(hit, n=>report?.score?.(n), n=>report?.level?.(n), signal);
    },
  });
}

export async function listenForWakeWord(onWake: () => void, onScore?: (n: number) => void,
    _level?: (n: number) => void, signal?: AbortSignal): Promise<WakeListener> {
  const language = getSettings().lang === 'de' ? 'de-DE' : 'en-US';
  report = {score:onScore,level:_level};
  const reply = await requestHud<Reply>('POST', 'wake/start', { language }, signal);
  if (reply.state !== 'listening') {
    report=undefined;
    throw new Error(reply.state === 'permission' ? tr('Mikrofon nicht freigegeben.', 'Microphone permission denied.')
      : tr('Lokales Weckwort konnte nicht starten. Prüfe Mikrofon und WebAssembly.', 'Local wake word failed. Check microphone and WebAssembly.'));
  }
  let timer: number | undefined;
  let closed = false;
  const stop = () => {
    if (closed) return;
    closed = true;
    report = undefined;
    window.clearTimeout(timer);
    void requestHud('POST', 'wake/stop', { disarm: !getSettings().wake || getSettings().micOff }).catch(() => {});
  };
  const poll = async () => {
    if (closed) return;
    const result = await requestHud<Reply>('GET', 'wake/status', {}, signal).catch(() => ({state:'closed'}));
    if (closed || signal?.aborted) return;
    if (result.state === 'detected') { onScore?.(1); onWake(); return; }
    if (result.state !== 'listening') {
      stop();
      setWakeWord(false);
      return;
    }
    timer = window.setTimeout(poll, 350);
  };
  timer = window.setTimeout(poll, 350);
  signal?.addEventListener('abort', stop, {once:true});
  if (signal?.aborted) stop();
  return {stop};
}
