import { requestHud } from '../data/hudTransport';
import { tr } from '../ui/settings';
import type { TalkStarter } from './voice';

type Reply = { transcriptError?:boolean; state?: string; id?: number; mode?:"listening"|"speaking"|"thinking"; caption?:{who:"user"|"jarvis"; text:string}; level?:number; ending?:boolean; version?:number };

function failure(state: string | undefined) {
  switch (state) {
    case 'target':
      return tr('Öffne zuerst einen Chat im HUD.', 'Open a HUD conversation first.');
    case 'gesture':
      return tr('Klicke zum Sprechen auf das Mikrofon.', 'Click the microphone to start talking.');
    case 'permission':
      return tr('Gib der OpenClaw-Seite das Mikrofon frei.', 'Allow microphone access for the OpenClaw page.');
    case 'microphone':
      return tr('Das Mikrofon konnte nicht geöffnet werden.', 'The microphone could not be opened.');
    case 'unsupported':
      return tr('Dieser Anbieter unterstützt den direkten HUD-Sprachchat nicht.', 'This provider does not support direct HUD voice chat.');
    case 'audio-blocked':
      return tr('Der Browser konnte die Stimme nicht abspielen.', 'The browser could not play the voice.');
    case 'connection':
      return tr('Die Verbindung zum Sprachdienst konnte nicht aufgebaut werden.', 'Could not connect to the voice service.');
    default:
      return tr('Sprachchat ist gerade nicht verfügbar.', 'Voice chat is unavailable right now.');
  }
}

export const startNativeTalk: TalkStarter = async (events, options) => {
  if (!options?.target) throw new Error(failure('target'));
  const result = await requestHud<Reply>('POST', 'talk/start', {...options.target,idleMs:options.idleMs??60000,opening:options.opening}, options.signal);
  if (result?.state !== 'listening' || !Number.isSafeInteger(result.id) || !result.id) {
    throw new Error(failure(result?.state));
  }
  const id = result.id;
  const controller = new AbortController();
  let version=0, ending=false, warned=false;
  let closed = false;
  let timer: number | undefined;

  function close() {
    if (closed) return;
    closed = true;
    controller.abort();
    window.clearTimeout(timer);
    void requestHud('POST', 'talk/stop', { id }).catch(() => undefined);
  }

  async function check() {
    if (closed) return;
    try {
      const current = await requestHud<Reply>('GET', 'talk/status', { id }, controller.signal);
      if (closed) return;
      if (current?.state === 'listening') {
        if(current.transcriptError&&!warned){
          warned=true;
          events.caption({who:'jarvis',text:tr('Sprachbeitrag konnte nicht gespeichert werden.','Voice transcript could not be saved.')});
        }
        if(current.mode) events.mode(current.mode);
        if(current.caption&&current.version&&version!==current.version){version=current.version;events.caption(current.caption);}
        if(current.ending!==undefined&&ending!==current.ending){ending=current.ending;events.ending(ending);}
        events.level(current.level??0);
        timer = window.setTimeout(check, 100);
        return;
      }
      close();
      events.ended(current?.state === 'closed' ? undefined : failure(current?.state));
    } catch {
      if (closed) return;
      close();
      events.ended(failure(undefined));
    }
  }

  events.mode('listening');
  timer = window.setTimeout(check, 500);
  return {
    close,
    setMuted(muted) {
      if (!closed) void requestHud('POST', 'talk/mute', { id, muted }).catch(() => undefined);
    },
    say(text){if(!closed)void requestHud('POST','talk/configure',{id,text}).catch(()=>undefined);},
    setIdle(idleMs){if(!closed)void requestHud('POST','talk/configure',{id,idleMs}).catch(()=>undefined);},
  };
};
