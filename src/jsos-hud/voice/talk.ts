import { apiPost, BRIDGE_BASE, bridgeError } from '../data/api';
import { tr } from '../ui/settings';
import { toast } from '../ui/toast';
import { chunks } from './greeting';
import { chime, registerTalk, type Caption, type TalkMode, type TalkStarter } from './voice';
import { PORTABLE_HUD } from '../data/hudIdentity';
import { startNativeTalk } from './nativeTalk';

// A live call with KIBO through OpenClaw Talk (GPT-Live over the ChatGPT subscription).
// Audio and the "oai-events" data channel go directly to OpenAI over WebRTC; OpenClaw asks the
// KIBO agent whenever the voice needs him and ends the call. Over the data channel this page
// reads the transcript (captions, and each finished turn goes into the HUD chat) and can hand the
// voice something to say (the greeting). The HUD bridge sets the call up and relays its events.

/** A call ends by itself after this long without anyone speaking. */
const IDLE_MS = 60_000;
/** This long before hanging up for silence, the input shows that the call is about to end. */
const WARN_MS = 10_000;
const SPEAKING_LEVEL = 0.018;
const TALKING_LEVEL = 0.03;

const CLOSED_TEXT: Record<string, { de: string; en: string } | undefined> = {
  close_requested: undefined,
  remote_hangup: undefined,
  expired: { de: 'Die Gesprächszeit ist abgelaufen.', en: 'The conversation time is up.' },
  connection_lost: { de: 'Die Verbindung ist abgerissen.', en: 'The connection dropped.' },
  content: { de: 'Das Gespräch wurde vom Anbieter beendet.', en: 'The provider ended the conversation.' },
};

/**
 * A short closing sentence ends the call: "Danke KIBO", "Passt, danke", "Tschüss", "Gute Nacht",
 * "Bis morgen", "Das war's", "Leg auf" … (and the same in English). A plain "Danke" or "Stopp" does
 * not: those are often said in the middle of a talk (thanks for an answer, cutting KIBO short).
 */
const J = String.raw`(\s+jarvis)?`;
/** An optional thanks after the goodbye ("Das war's, danke", "That's all, thanks"). */
const T = String.raw`(\s+(danke|danke dir|thanks|thank you))?`;
const GOODBYE = [
  // German
  new RegExp(String.raw`^((ok(ay)?|alles klar|passt|super|gut|perfekt)\s+)?(danke|dankeschön|danke schön|vielen dank)\s+jarvis$`),
  new RegExp(String.raw`^((ok(ay)?|alles klar|passt|super|gut|perfekt)\s+)(danke|dankeschön|danke schön|vielen dank)${J}$`),
  new RegExp(String.raw`^((danke|vielen dank)\s+)?(das war'?s|das war es|das wär'?s|das wäre es|das wäre alles|das reicht|mehr nicht)${T}${J}$`),
  new RegExp(String.raw`^((danke|ok(ay)?|alles klar)\s+)?(tschüss|tschüs|tschau|ciao|servus|bye|ade|bis später|bis dann|bis morgen|bis gleich|gute nacht|schönen abend|schönen tag)${T}${J}$`),
  new RegExp(String.raw`^((danke|ok(ay)?|alles klar)\s+)?(ich bin fertig|wir sind fertig|ich muss los|ich geh jetzt)${J}$`),
  new RegExp(String.raw`^(jarvis\s+)?(leg auf|auflegen|gespräch beenden|beende das gespräch|ende|schluss für heute)$`),
  // English
  new RegExp(String.raw`^((ok(ay)?|alright|great|perfect)\s+)?(thanks|thank you)\s+jarvis$`),
  new RegExp(String.raw`^((thanks|thank you|ok(ay)?)\s+)?(that'?s all|that'?s it|that will be all|i'?m done|we'?re done)${T}${J}$`),
  new RegExp(String.raw`^((thanks|thank you|ok(ay)?)\s+)?(bye|goodbye|good night|see you|see you later|talk later)${T}${J}$`),
  new RegExp(String.raw`^(jarvis\s+)?(hang up|end call|end the call)$`),
];

/** What KIBO always knows in a call, on the silent channel (never read aloud). */
const CALL_RULES =
  'Wenn er sich verabschiedet, etwa mit „Danke KIBO“, „Tschüss“, „Gute Nacht“ oder „Bis morgen“, antworte mit einem einzigen kurzen, ' +
  'natürlichen Abschiedssatz, ohne Rückfrage und ohne noch etwas anzubieten. Danach endet das Gespräch.';

/**
 * OpenClaw has the voice say "I’ll check that request." (in English, fixed in its code) whenever it
 * hands a question to the KIBO agent. It stays in the voice (we do not patch OpenClaw), but not
 * in the captions or the saved conversation.
 */
const FILLER = /\bI(?:[’']ll| will) check that request\.?\s*/gi;
const withoutFiller = (text: string) => text.replace(FILLER, '');

export function isGoodbye(text: string): boolean {
  const t = text
    .toLowerCase()
    .replace(/[’`´]/g, "'")
    .replace(/[.,!?;:"„“]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return t.split(' ').length <= 6 && GOODBYE.some((re) => re.test(t));
}

interface TalkEvent {
  type?: string;
  payload?: Record<string, unknown>;
}

/** An event of the voice on the data channel (both GPT-Live dialects). */
interface VoiceEvent {
  type?: string;
  delta?: string;
  reason?: string;
  item?: { id?: string; text?: string };
  turn?: { id?: string; role?: string; transcript?: string };
}

function analyser(ctx: AudioContext, stream: MediaStream): AnalyserNode {
  const a = ctx.createAnalyser();
  a.fftSize = 512;
  ctx.createMediaStreamSource(stream).connect(a);
  return a;
}

function levelOf(a: AnalyserNode | undefined, buf: Float32Array<ArrayBuffer>): number {
  if (!a) return 0;
  a.getFloatTimeDomainData(buf);
  let sum = 0;
  for (const v of buf) sum += v * v;
  return Math.sqrt(sum / buf.length);
}

const closedText = (reason: string) => {
  const known = CLOSED_TEXT[reason];
  if (reason in CLOSED_TEXT) return known && tr(known.de, known.en);
  return reason ? tr(`Gespräch beendet (${reason})`, `Conversation ended (${reason})`) : undefined;
};

const start: TalkStarter = async (ev, opts) => {
  const signal = opts?.signal;
  let mic: MediaStream | undefined;
  let ctx: AudioContext | undefined;
  let micLevel: AnalyserNode | undefined;
  let audio: HTMLAudioElement | undefined;
  const buf = new Float32Array(512);

  let id: string | undefined;
  let stoppedId: string | undefined;
  let pc: RTCPeerConnection | undefined;
  let channel: RTCDataChannel | undefined;
  let events: EventSource | undefined;
  let remoteLevel: AnalyserNode | undefined;
  let raf = 0;
  let closed = false;
  let muted = false;
  let mode: TalkMode = 'connecting';
  let lastVoice = Date.now();
  let idleMs = opts?.idleMs ?? IDLE_MS;
  let lastSpeech = 0;
  let awaiting = false;
  let entry = 0;
  /** After a goodbye: when it was said, and whether KIBO has answered it yet. */
  let closingSince = 0;
  let farewellSpoken = false;
  let endingSoon = false;
  const partial = new Map<string, string>();

  const setMode = (m: TalkMode) => {
    if (closed || m === mode) return;
    mode = m;
    ev.mode(m);
  };

  const resumeAudio = () => { if (!closed) void audio?.play().catch(() => undefined); };
  const cleanup = () => {
    closed = true;
    signal?.removeEventListener('abort', abort);
    document.removeEventListener('pointerdown', resumeAudio);
    cancelAnimationFrame(raf);
    events?.close();
    if (channel) {
      channel.onmessage = null;
      channel.onopen = null;
      channel.close();
    }
    if (pc) {
      pc.ontrack = null;
      pc.onconnectionstatechange = null;
      pc.close();
    }
    mic?.getTracks().forEach((t) => t.stop());
    mic = undefined;
    if (audio) audio.srcObject = null;
    if (ctx) void ctx.close().catch(() => undefined);
    ctx = undefined;
    if (id && stoppedId !== id) {
      stoppedId = id;
      void apiPost('talk/stop', { id }).catch(() => undefined);
    }
  };

  const end = (error?: string) => {
    if (closed) return;
    cleanup();
    ev.ended(error);
  };
  const abort = () => end();
  const check = () => {
    if (closed || signal?.aborted) throw new DOMException('Talk stopped', 'AbortError');
  };
  signal?.addEventListener('abort', abort, { once: true });

  const finish = () => {
    chime(false);
    end();
  };

  const caption = (who: Caption['who'], key: string, text: string, done: boolean) => {
    const k = `${who}:${key}`;
    const full = done ? text : (partial.get(k) ?? '') + text;
    if (done) partial.delete(k);
    else partial.set(k, full);
    const shown = who === 'jarvis' ? withoutFiller(full) : full;
    if (shown.trim()) ev.caption({ who, text: shown.trim().slice(-220) });
  };

  /** A finished turn goes into the HUD chat with KIBO. */
  const save = (role: 'user' | 'assistant', raw: string) => {
    const text = role === 'assistant' ? withoutFiller(raw) : raw;
    if (closed || !id || !text.trim()) return;
    void apiPost('talk/transcript', { id, entryId: String(++entry), role, text }).catch(() => undefined);
  };

  /** Something for KIBO to say in his own words, in pieces the voice accepts. */
  /** Something for KIBO: to say in his own words ("speakable"), or only to know ("commentary", never read aloud). */
  const append = (text: string, kind: 'speakable' | 'commentary') => {
    if (closed || channel?.readyState !== 'open') return;
    for (const piece of chunks(text)) {
      channel.send(JSON.stringify({ type: 'session.context.append', channel: kind, content: [{ type: 'input_text', text: piece }] }));
    }
  };
  const speak = (text: string) => append(text, 'speakable');

  const onVoice = (e: VoiceEvent) => {
    if (closed) return;
    switch (e.type) {
      case 'input_transcript.added':
      case 'session.input_transcript.delta':
        lastVoice = Date.now();
        caption('user', e.item?.id ?? 'live', e.item?.text ?? e.delta ?? '', false);
        break;
      case 'output_transcript.added':
      case 'session.output_transcript.delta':
        caption('jarvis', e.item?.id ?? 'live', e.item?.text ?? e.delta ?? '', false);
        break;
      case 'turn.done': {
        const role = e.turn?.role;
        const text = e.turn?.transcript ?? '';
        if (role === 'user') {
          lastVoice = Date.now();
          caption('user', e.turn?.id ?? 'live', text, true);
          save('user', text);
          // Goodbye: let KIBO finish his farewell, then end (see loop).
          if (isGoodbye(text)) closingSince = Date.now();
          awaiting = true;
          if (mode !== 'speaking') setMode('thinking');
        } else if (role === 'assistant') {
          caption('jarvis', e.turn?.id ?? 'live', text, true);
          save('assistant', text);
        }
        break;
      }
      case 'delegation.created':
      case 'session.delegation.created':
        // The voice asks the KIBO agent: thinking.
        awaiting = true;
        if (mode !== 'speaking') setMode('thinking');
        break;
      case 'session.closed':
        end(closedText(String(e.reason ?? '')));
        break;
    }
  };

  const onTalk = (e: TalkEvent) => {
    if (closed) return;
    if (e.type === 'session.error') end(String(e.payload?.message ?? e.payload?.text ?? tr('Fehler im Gespräch', 'Error in the conversation')));
    else if (e.type === 'session.closed') end(closedText(String(e.payload?.reason ?? '')));
  };

  const loop = () => {
    if (closed) return;
    raf = requestAnimationFrame(loop);
    const now = Date.now();
    const remote = levelOf(remoteLevel, buf);
    const own = muted ? 0 : levelOf(micLevel, buf);
    if (closingSince) {
      if (remote > SPEAKING_LEVEL) farewellSpoken = true;
      const quietFor = now - Math.max(lastSpeech, closingSince);
      // Ends once his farewell is over, or when none comes, and never later than 15 s.
      if ((farewellSpoken && remote <= SPEAKING_LEVEL && quietFor > 1200) || (!farewellSpoken && now - closingSince > 4000) || now - closingSince > 15_000) {
        finish();
        return;
      }
    }
    if (remote > SPEAKING_LEVEL) {
      lastVoice = lastSpeech = now;
      awaiting = false;
      setMode('speaking');
      ev.level(Math.min(1, remote * 7));
      return;
    }
    if (mode === 'speaking' && now - lastSpeech > 700) setMode(awaiting ? 'thinking' : 'listening');
    if (own > TALKING_LEVEL && mode !== 'speaking') {
      lastVoice = now;
      if (mode === 'thinking' && !awaiting) setMode('listening');
      ev.level(Math.min(1, own * 5));
    } else ev.level(0);
    // Silent (or muted) for a while: the call ends by itself, shown a few seconds before (never when switched off).
    const silent = mode === 'listening' && idleMs > 0 ? now - lastVoice : 0;
    const soon = silent > Math.max(0, idleMs - WARN_MS);
    if (soon !== endingSoon) {
      endingSoon = soon;
      ev.ending(soon);
    }
    if (idleMs > 0 && silent > idleMs) finish();
  };

  try {
    check();
    // getUserMedia cannot be cancelled; a late stream is closed by the catch below.
    mic = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    check();
    ctx = new AudioContext();
    if (ctx.state === 'suspended') await ctx.resume().catch(() => undefined);
    check();
    micLevel = analyser(ctx, mic);
    audio = new Audio();
    audio.autoplay = true;
    const call = await apiPost<{ voiceSessionId: string }>('talk/start', {});
    id = call.voiceSessionId;
    check();
    events = new EventSource(`${BRIDGE_BASE}/api/talk/events?id=${encodeURIComponent(id)}`);
    events.addEventListener('talk', (e) => {
      try {
        onTalk(JSON.parse((e as MessageEvent<string>).data) as TalkEvent);
      } catch {
        /* one bad event must not end the call */
      }
    });

    pc = new RTCPeerConnection();
    for (const track of mic.getAudioTracks()) pc.addTrack(track, mic);
    channel = pc.createDataChannel('oai-events');
    channel.onmessage = (e) => {
      try {
        onVoice(JSON.parse(String(e.data)) as VoiceEvent);
      } catch {
        /* not an event we know */
      }
    };
    channel.onopen = () => {
      if (closed) return;
      if (mode === 'connecting') setMode('listening');
      // How to say goodbye, silently; then the greeting, for KIBO to say in his own words.
      append(CALL_RULES, 'commentary');
      if (opts?.opening) speak(opts.opening);
    };
    pc.ontrack = (e) => {
      if (closed || !audio || !ctx) return;
      const stream = e.streams[0] ?? new MediaStream([e.track]);
      audio.srcObject = stream;
      void audio.play().catch(() => {
        if (closed) return;
        toast(tr('Klick einmal ins HUD, dann hörst du KIBO.', 'Click once into the HUD to hear KIBO.'));
        document.addEventListener('pointerdown', resumeAudio, { once: true });
      });
      remoteLevel = analyser(ctx, stream);
    };

    pc.onconnectionstatechange = () => {
      if (pc?.connectionState === 'failed') end(closedText('connection_lost'));
    };
    const offer = await pc.createOffer();
    check();
    await pc.setLocalDescription(offer);
    check();
    const res = await fetch(`${BRIDGE_BASE}/api/talk/offer?id=${encodeURIComponent(id)}`, {
      method: 'POST',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/sdp', 'X-Jarvis-Hud': '1' },
      body: offer.sdp,
      signal,
    });
    check();
    if (!res.ok) throw new Error(bridgeError(await res.json().catch(() => ({})), res.status));
    const answer = await res.text();
    check();
    await pc.setRemoteDescription({ type: 'answer', sdp: answer });
    check();
    lastVoice = Date.now();
    loop();
  } catch (error) {
    cleanup();
    throw error;
  }

  return {
    close: () => end(),
    say: speak,
    setIdle(ms: number) {
      idleMs = ms;
      lastVoice = Date.now();
    },
    setMuted(on: boolean) {
      muted = on;
      if (closed) return;
      mic?.getAudioTracks().forEach((t) => {
        t.enabled = !on;
      });
    },
  };
};

registerTalk(PORTABLE_HUD ? startNativeTalk : start);
