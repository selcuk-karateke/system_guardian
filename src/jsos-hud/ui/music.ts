import { requestHud } from '../data/hudTransport';
import { PORTABLE_HUD } from '../data/hudIdentity';
import { useSyncExternalStore } from 'react';

/**
 * Music of the HUD. `sound/tracks.json` next to the HUD lists your own music files; the chosen
 * track plays when the HUD starts and can be stopped or switched in the top bar. Without a list
 * the start plays a power-up sound made right here in the browser. Browsers only allow sound after
 * the page was touched once; `startBootSound` then answers 'blocked' and the start screen asks for a tap.
 */
export type SoundStart = 'playing' | 'blocked' | 'off';

export interface Track {
  id: string;
  title: string;
  artist?: string;
  file: string;
}

interface MusicState {
  storageError?:boolean;
  tracks: Track[];
  current?: string;
  playing: boolean;
}

const KEY = 'jarvis.music';
const listeners = new Set<() => void>();

function readPick(): string | undefined {
  try {
    return localStorage.getItem(KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

let state: MusicState = { tracks: [], current: readPick(), playing: false };

function set(next: Partial<MusicState>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

export function useMusic(): MusicState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    () => state,
  );
}

const isTrack = (t: unknown): t is Track => {
  const x = t as Track;
  return !!x && typeof x.id === 'string' && typeof x.title === 'string' && typeof x.file === 'string' && /^[\w.-]+\.(mp3|m4a|ogg|wav)$/.test(x.file);
};

let loading: Promise<Track[]> | null = null;

export function loadTracks(): Promise<Track[]> {
  if (PORTABLE_HUD) return loading??=libraryStore().then(display).catch(()=>{loading=null;set({storageError:true});return state.tracks;});
  loading ??= fetch(new URL('sound/tracks.json', document.baseURI), { cache: 'no-store' })
    // A dev server answers unknown paths with the HTML page, which is no track list.
    .then((r) => (r.ok && (r.headers.get('content-type') ?? '').includes('json') ? r.json() : []))
    .then((list: unknown) => (Array.isArray(list) ? list.filter(isTrack) : []))
    .catch(() => [] as Track[])
    .then((tracks) => {
      set({ tracks, current: tracks.some((t) => t.id === state.current) ? state.current : tracks[0]?.id });
      return tracks;
    });
  return loading;
}

let audio: HTMLAudioElement | null = null;

type Library={files:{id:string;file:File}[];chosen?:string};
let library:Library={files:[]};
let profile:string|undefined;
let saving=Promise.resolve();
async function libraryStore(value?:Library):Promise<Library> {
  const owner=await requestHud<string>('GET','library/profile',{});
  if(!owner||profile&&profile!==owner)throw Error('Profile changed');
  profile=owner;
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open('jsos-hud-audio',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('library');
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>{
      const db=req.result;
      const tx=db.transaction('library',value?'readwrite':'readonly');
      const store=tx.objectStore('library');
      const result=value?store.put(value,owner):store.get(owner);
      tx.oncomplete=()=>{db.close();resolve(value??result.result??{files:[]});};
      tx.onabort=()=>{db.close();reject(tx.error);};
    };
  });
}
function display(next:Library){
  library=next;
  const tracks=next.files.map(({id,file})=>({id,title:file.name,file:state.tracks.find(t=>t.id===id)?.file??URL.createObjectURL(file)}));
  for(const old of state.tracks)if(!tracks.some(t=>t.id===old.id))URL.revokeObjectURL(old.file);
  set({tracks,current:tracks.some(t=>t.id===next.chosen)?next.chosen:tracks[0]?.id});
  return tracks;
}
function save(edit:(previous:Library)=>Library) {
  saving=saving.then(async()=>{
    await loadTracks();
    const next=edit(library);
    await libraryStore(next);
    display(next);
    set({storageError:false});
  }).catch(()=>set({storageError:true}));
}
export function chooseLocalTracks(files:File[]){
  if(!PORTABLE_HUD)return;
  save(previous=>({...previous,files:[...previous.files,...files.filter(f=>f.type.startsWith('audio/')).map(file=>({file,id:crypto.randomUUID()}))]}));
}
export function removeLocalTrack(id:string){
  if(!PORTABLE_HUD)return;
  if(id===state.current){stopMusic();audio?.removeAttribute('src');}
  save(previous=>({...previous,files:previous.files.filter(row=>row.id!==id)}));
}
function player(): HTMLAudioElement {
  if (!audio) {
    audio = new Audio();
    audio.volume = 0.8;
    audio.addEventListener('play', () => set({ playing: true }));
    audio.addEventListener('pause', () => set({ playing: false }));
    audio.addEventListener('ended', () => set({ playing: false }));
  }
  return audio;
}

/** Plays a track from the start (the chosen one if no id is given) and remembers the choice. */
export async function playTrack(id?: string): Promise<boolean> {
  const tracks = await loadTracks();
  const track = tracks.find((t) => t.id === (id ?? state.current)) ?? tracks[0];
  if (!track) return false;
  if (track.id !== state.current) {
    set({ current: track.id });
    try {
      if (!PORTABLE_HUD) localStorage.setItem(KEY, track.id);
      else save(previous=>({...previous,chosen:track.id}));
    } catch {
      /* private mode: remember it for this visit only */
    }
  }
  const a = player();
  const url = PORTABLE_HUD ? track.file : new URL(`sound/${track.file}`, document.baseURI).href;
  if (a.src !== url) a.src = url;
  a.currentTime = 0;
  try {
    await a.play();
    return true;
  } catch {
    return false;
  }
}

export function stopMusic(): void {
  if (!audio) return;
  audio.pause();
  audio.currentTime = 0;
}

export async function nextTrack(): Promise<void> {
  const tracks = await loadTracks();
  if (!tracks.length) return;
  const i = tracks.findIndex((t) => t.id === state.current);
  await playTrack(tracks[(i + 1) % tracks.length].id);
}

let ctx: AudioContext | null = null;

export async function startBootSound(): Promise<SoundStart> {
  const tracks = await loadTracks();
  if (tracks.length) return (await playTrack()) ? 'playing' : 'blocked';
  try {
    ctx ??= new AudioContext();
  } catch {
    return 'off';
  }
  if (ctx.state !== 'running') {
    // Without a tap the browser keeps the audio suspended; do not wait for it forever.
    await Promise.race([ctx.resume().catch(() => undefined), new Promise((r) => setTimeout(r, 200))]);
  }
  if (ctx.state !== 'running') return 'blocked';
  powerUp(ctx);
  return 'playing';
}

/** Short tick for every system check on the start screen (only with the built-in sound). */
export function bootBlip(): void {
  if (!ctx || ctx.state !== 'running' || state.tracks.length) return;
  const t = ctx.currentTime;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(1900, t);
  o.frequency.exponentialRampToValueAtTime(2400, t + 0.05);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.035, t + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
  o.connect(g).connect(ctx.destination);
  o.start(t);
  o.stop(t + 0.08);
}

function envelope(p: AudioParam, t0: number, points: [number, number][]) {
  p.setValueAtTime(points[0][1], t0 + points[0][0]);
  for (const [t, v] of points.slice(1)) p.linearRampToValueAtTime(v, t0 + t);
}

/** About five seconds: a deep swell, a rising chord, a sweep of air and an "online" chime. */
function powerUp(ac: AudioContext) {
  const t0 = ac.currentTime + 0.05;
  const master = ac.createGain();
  master.gain.value = 0.9;
  master.connect(ac.destination);

  const echo = ac.createDelay();
  echo.delayTime.value = 0.23;
  const feedback = ac.createGain();
  feedback.gain.value = 0.32;
  echo.connect(feedback).connect(echo);
  echo.connect(master);

  const sub = ac.createOscillator();
  sub.type = 'sine';
  sub.frequency.setValueAtTime(48, t0);
  sub.frequency.exponentialRampToValueAtTime(96, t0 + 2.6);
  const subGain = ac.createGain();
  envelope(subGain.gain, t0, [
    [0, 0],
    [1.4, 0.22],
    [3.2, 0.18],
    [4.8, 0],
  ]);
  sub.connect(subGain).connect(master);
  sub.start(t0);
  sub.stop(t0 + 5);

  // A major chord from detuned saws, opening up through a sweeping filter.
  const filter = ac.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = 6;
  filter.frequency.setValueAtTime(160, t0);
  filter.frequency.exponentialRampToValueAtTime(2600, t0 + 2.8);
  filter.frequency.exponentialRampToValueAtTime(900, t0 + 4.8);
  const pad = ac.createGain();
  envelope(pad.gain, t0, [
    [0, 0],
    [1.8, 0.05],
    [3, 0.06],
    [4.8, 0],
  ]);
  filter.connect(pad).connect(master);
  pad.connect(echo);
  for (const f of [110, 164.81, 220, 277.18]) {
    for (const detune of [-7, 7]) {
      const o = ac.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.detune.value = detune;
      o.connect(filter);
      o.start(t0);
      o.stop(t0 + 5);
    }
  }

  const noise = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const air = ac.createBufferSource();
  air.buffer = noise;
  const band = ac.createBiquadFilter();
  band.type = 'bandpass';
  band.Q.value = 1.2;
  band.frequency.setValueAtTime(300, t0);
  band.frequency.exponentialRampToValueAtTime(5000, t0 + 1.7);
  const airGain = ac.createGain();
  envelope(airGain.gain, t0, [
    [0, 0],
    [0.9, 0.05],
    [1.9, 0],
  ]);
  air.connect(band).connect(airGain).connect(master);
  air.start(t0);
  air.stop(t0 + 2);

  [880, 1318.5, 1760].forEach((f, i) => {
    const start = t0 + 3 + i * 0.07;
    const o = ac.createOscillator();
    o.type = 'sine';
    o.frequency.value = f;
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(0.06, start + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, start + 1.5);
    o.connect(g).connect(master);
    g.connect(echo);
    o.start(start);
    o.stop(start + 1.6);
  });
}
