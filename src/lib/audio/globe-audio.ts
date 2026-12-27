/**
 * Mic → FFT spectrum + band levels for Globus ring equalizer.
 */

export type GlobeAudioLevels = {
  bass: number;
  mid: number;
  treble: number;
  energy: number;
};

export const SILENT_AUDIO: GlobeAudioLevels = {
  bass: 0,
  mid: 0,
  treble: 0,
  energy: 0,
};

const SMOOTH = 0.28;

function avgRange(data: Uint8Array, from: number, to: number): number {
  const end = Math.min(data.length, Math.max(from + 1, to));
  let sum = 0;
  let n = 0;
  for (let i = from; i < end; i++) {
    sum += data[i] ?? 0;
    n++;
  }
  return n > 0 ? sum / n / 255 : 0;
}

function mix(prev: number, next: number, t = SMOOTH): number {
  return prev + (next - prev) * t;
}

function punch(v: number, gain: number, floor = 0.04): number {
  const gated = v < floor ? v * 0.15 : (v - floor) / (1 - floor);
  return Math.min(1, Math.max(0, gated) * gain);
}

export class GlobeAudioTap {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private stream: MediaStream | null = null;
  private freq = new Uint8Array(0);
  private time = new Uint8Array(0);
  private spectrumSmooth: Float32Array | null = null;
  private levels: GlobeAudioLevels = { ...SILENT_AUDIO };
  private running = false;

  get active(): boolean {
    return this.running;
  }

  getLevels(): GlobeAudioLevels {
    return this.levels;
  }

  async start(): Promise<void> {
    if (this.running) return;
    if (typeof window === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      throw new Error("Mikrofon nicht verfügbar");
    }

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: true,
      },
      video: false,
    });

    const AC =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    const ctx = new AC();
    await ctx.resume();

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.55;
    analyser.minDecibels = -85;
    analyser.maxDecibels = -25;
    const source = ctx.createMediaStreamSource(stream);
    source.connect(analyser);

    this.stream = stream;
    this.ctx = ctx;
    this.analyser = analyser;
    this.freq = new Uint8Array(analyser.frequencyBinCount);
    this.time = new Uint8Array(analyser.fftSize);
    this.running = true;
  }

  tick(): GlobeAudioLevels {
    if (!this.running || !this.analyser) {
      this.levels = { ...SILENT_AUDIO };
      return this.levels;
    }

    this.analyser.getByteFrequencyData(this.freq);
    this.analyser.getByteTimeDomainData(this.time);

    const bass = punch(avgRange(this.freq, 1, 12), 2.6);
    const mid = punch(avgRange(this.freq, 12, 90), 2.2);
    const treble = punch(avgRange(this.freq, 90, 360), 2.4);

    let peak = 0;
    let sumSq = 0;
    for (let i = 0; i < this.time.length; i++) {
      const v = ((this.time[i] ?? 128) - 128) / 128;
      sumSq += v * v;
      const a = Math.abs(v);
      if (a > peak) peak = a;
    }
    const rms = Math.sqrt(sumSq / Math.max(1, this.time.length));
    const energy = punch(Math.max(peak, rms * 1.8), 2.8, 0.03);

    this.levels = {
      bass: mix(this.levels.bass, bass),
      mid: mix(this.levels.mid, mid),
      treble: mix(this.levels.treble, treble),
      energy: mix(this.levels.energy, energy),
    };
    return this.levels;
  }

  /**
   * Log-spaced EQ bars 0..1 (smoothed). Call after tick() in the same frame.
   */
  fillSpectrum(out: Float32Array): void {
    const n = out.length;
    if (n < 1) return;
    if (!this.running || !this.analyser || this.freq.length < 8) {
      out.fill(0);
      return;
    }

    if (!this.spectrumSmooth || this.spectrumSmooth.length !== n) {
      this.spectrumSmooth = new Float32Array(n);
    }
    const smooth = this.spectrumSmooth;
    const bins = this.freq.length;
    // Skip DC; half the previous ceiling (~20Hz–8kHz) — tighter EQ range
    const lo = 2;
    const hi = Math.min(bins - 1, Math.floor(bins * 0.36));

    for (let i = 0; i < n; i++) {
      const t0 = i / n;
      const t1 = (i + 1) / n;
      // Log spacing so bass bars aren't a thin wedge
      const a0 = lo * Math.pow(hi / lo, t0);
      const a1 = lo * Math.pow(hi / lo, t1);
      const from = Math.max(lo, Math.floor(a0));
      const to = Math.min(hi, Math.max(from + 1, Math.ceil(a1)));
      let sum = 0;
      let count = 0;
      for (let b = from; b < to; b++) {
        sum += this.freq[b] ?? 0;
        count++;
      }
      // Slight gamma so mid levels read; punch keeps room noise down
      const raw = punch(count > 0 ? sum / count / 255 : 0, 2.35, 0.025);
      const shaped = Math.pow(raw, 0.85);
      smooth[i] = mix(smooth[i]!, shaped, 0.45);
      out[i] = smooth[i]!;
    }
  }

  stop(): void {
    this.running = false;
    for (const t of this.stream?.getTracks() ?? []) t.stop();
    this.stream = null;
    void this.ctx?.close();
    this.ctx = null;
    this.analyser = null;
    this.spectrumSmooth = null;
    this.levels = { ...SILENT_AUDIO };
  }
}
