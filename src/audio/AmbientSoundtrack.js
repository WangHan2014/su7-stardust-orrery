/**
 * SU7 · STARDUST ORRERY — original generative ambient soundtrack.
 *
 * Zero audio files: a small Web Audio score of warm detuned pad chords, glass
 * celeste bells and a procedural convolution room. No samples or third-party
 * recordings. The night gallery and the white showroom use two related moods
 * (D minor / F major colours) so switching display modes also warms the music.
 *
 * Browsers require a user gesture before audio can sound. The engine therefore
 * stays dormant until the first trusted interaction (or the music button).
 */

const BEAT = 0.96; // ~62.5 BPM, slow gallery breathing
const BELL_STEP = BEAT * 0.5; // eighth-note celeste grid
const PAD_BEATS = 8;
const PAD_INTERVAL = BEAT * PAD_BEATS;
const PAD_DURATION = 10.6;
const PAD_ATTACK = 2.45;
const PAD_RELEASE = 4.1;
const MASTER_LEVEL = 0.56;

const note = (midi) => 440 * 2 ** ((midi - 69) / 12);

/** Harmony and twinkling celesta motifs, all original. */
const MOODS = Object.freeze({
  particles: {
    // D minor add9 → B♭ major7 → F major9 → C add9: nocturnal, spacious.
    pad: [
      [38, 50, 57, 62, 65, 69],
      [46, 53, 58, 62, 65, 69],
      [41, 53, 57, 60, 64, 67],
      [36, 48, 55, 60, 62, 67],
    ],
    cutoff: 960,
    bellCutoff: 6800,
    padLevel: 1.0,
    bellLevel: 1.0,
    // D F G A C D pentatonic, 32 eighth-note steps.
    motif: [
      81, null, 77, null, null, 84, null, 79,
      86, null, 84, null, null, 81, null, 77,
      79, null, 81, null, 84, null, null, 86,
      null, 84, 81, null, 79, null, 77, null,
    ],
  },
  showcase: {
    // F major9 → C add9 → D minor9 → B♭ major7: daylight, warm, clear.
    pad: [
      [41, 53, 57, 60, 64, 67],
      [36, 48, 55, 60, 62, 67],
      [38, 50, 57, 60, 64, 65],
      [46, 53, 58, 62, 65, 69],
    ],
    cutoff: 1380,
    bellCutoff: 8200,
    padLevel: 0.93,
    bellLevel: 0.9,
    // F G A C D F major pentatonic, warmer phrase.
    motif: [
      77, null, 81, null, 84, null, 81, 79,
      null, 77, null, 74, 79, null, 81, null,
      84, null, 81, null, 77, 79, null, 74,
      null, 77, null, 72, 74, null, null, null,
    ],
  },
});

function makeRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class AmbientSoundtrack {
  constructor({ onChange = () => {} } = {}) {
    this.onChange = onChange;
    this.AudioContextClass = typeof window !== 'undefined' ? (window.AudioContext || window.webkitAudioContext) : null;
    this.supported = Boolean(this.AudioContextClass);
    this.ctx = null;
    this.master = null;
    this.analyser = null;
    this.padBus = null;
    this.bellBus = null;
    this.playing = false; // scheduler is producing notes
    this.enabled = true; // user preference: music desired (false = muted)
    this.mood = 'particles';
    this.padIndex = 0;
    this.bellStep = 0;
    this.nextPadTime = 0;
    this.nextBellTime = 0;
    this.timer = null;
    this.notesScheduled = 0;
    this.lastVisibilityHandler = null;
  }

  /** Lazily create the graph inside a user gesture so no autoplay warning fires. */
  ensureContext() {
    if (!this.supported || this.ctx) return true;
    try {
      this.ctx = new this.AudioContextClass({ latencyHint: 'playback' });
    } catch {
      try { this.ctx = new this.AudioContextClass(); } catch { this.supported = false; return false; }
    }
    this.buildGraph();
    this.ctx.addEventListener('statechange', () => {
      if (this.ctx?.state === 'running' && this.enabled && !this.playing) this.beginPlayback();
      this.onChange();
    });
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.hidden) {
        if (this.ctx.state === 'running') this.ctx.suspend().catch(() => {});
      } else if (this.playing && this.enabled && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    });
    this.onChange();
    return true;
  }

  buildGraph() {
    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -17;
    compressor.knee.value = 18;
    compressor.ratio.value = 3.2;
    compressor.attack.value = 0.015;
    compressor.release.value = 0.48;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0.82;
    this.master.connect(compressor);
    compressor.connect(this.analyser);
    this.analyser.connect(ctx.destination);

    // Original synthetic hall: decaying filtered-noise impulse, 3.1 seconds.
    const reverb = ctx.createConvolver();
    const seconds = 3.1;
    const frames = Math.floor(ctx.sampleRate * seconds);
    const impulse = ctx.createBuffer(2, frames, ctx.sampleRate);
    const random = makeRandom(0x51a7c0de);
    for (let channel = 0; channel < 2; channel++) {
      const data = impulse.getChannelData(channel);
      let low = 0;
      for (let i = 0; i < frames; i++) {
        const white = random() * 2 - 1;
        low += 0.34 * (white - low);
        const envelope = (1 - i / frames) ** 2.3;
        data[i] = low * envelope * (channel === 0 ? 1 : 0.94);
      }
    }
    reverb.buffer = impulse;
    this.reverb = reverb;
    const wet = ctx.createGain();
    wet.gain.value = 0.55;
    reverb.connect(wet);
    wet.connect(this.master);

    this.padBus = ctx.createGain();
    this.padBus.gain.value = 0.70;
    this.padBus.connect(this.master);
    const padSend = ctx.createGain();
    padSend.gain.value = 0.42;
    this.padBus.connect(padSend);
    padSend.connect(reverb);

    this.bellBus = ctx.createGain();
    this.bellBus.gain.value = 0.92;
    this.bellBus.connect(this.master);
    const bellSend = ctx.createGain();
    bellSend.gain.value = 0.58;
    this.bellBus.connect(bellSend);
    bellSend.connect(reverb);

    // Very quiet high air, an almost subliminal sense of a large hall.
    const air = ctx.createBufferSource();
    const airBuffer = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
    const airData = airBuffer.getChannelData(0);
    const airRandom = makeRandom(0x9e3779b9);
    let airLow = 0;
    for (let i = 0; i < airData.length; i++) {
      airLow += 0.08 * ((airRandom() * 2 - 1) - airLow);
      airData[i] = airLow;
    }
    air.buffer = airBuffer;
    air.loop = true;
    const airFilter = ctx.createBiquadFilter();
    airFilter.type = 'bandpass';
    airFilter.frequency.value = 5200;
    airFilter.Q.value = 0.5;
    const airGain = ctx.createGain();
    airGain.gain.value = 0.022;
    air.connect(airFilter);
    airFilter.connect(airGain);
    airGain.connect(this.master);
    air.start();
    this.air = air;
  }

  applyMasterGain(now = this.ctx?.currentTime ?? 0) {
    if (!this.master || !this.ctx) return;
    const target = this.enabled ? MASTER_LEVEL : 0.0001;
    const current = Math.max(0.0001, this.master.gain.value);
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setValueAtTime(current, now);
    this.master.gain.exponentialRampToValueAtTime(target, now + (this.enabled ? 1.15 : 0.28));
  }

  /** Called from a trusted pointerdown/keydown. Must create context synchronously. */
  async unlock() {
    if (!this.supported || !this.enabled) return false;
    if (!this.ensureContext()) return false;
    try {
      if (this.ctx.state !== 'running') await this.ctx.resume();
    } catch {
      return false;
    }
    if (this.ctx.state === 'running' && !this.playing) this.beginPlayback();
    this.onChange();
    return this.ctx.state === 'running';
  }

  /** Button / N shortcut: start → mute → unmute. */
  async toggle() {
    if (!this.supported) return false;
    if (this.ctx?.state === 'running' && this.enabled) {
      this.enabled = false;
      this.applyMasterGain();
      this.onChange();
      return false;
    }
    this.enabled = true;
    const running = await this.unlock();
    if (running) this.applyMasterGain();
    this.onChange();
    return running && this.enabled;
  }

  setMood(mood) {
    if (!(mood in MOODS) || this.mood === mood) return;
    this.mood = mood;
    this.bellStep = 0;
    if (this.ctx && this.playing) this.nextBellTime = Math.max(this.nextBellTime, this.ctx.currentTime + BEAT * 0.75);
  }

  beginPlayback() {
    if (!this.ctx || !this.enabled || this.playing || this.ctx.state !== 'running') return;
    this.playing = true;
    const now = this.ctx.currentTime;
    this.padIndex = 0;
    this.bellStep = 0;
    this.nextPadTime = now + 0.18;
    this.nextBellTime = now + 1.1;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setValueAtTime(0.0001, now);
    this.master.gain.exponentialRampToValueAtTime(MASTER_LEVEL, now + 2.8);
    clearInterval(this.timer);
    this.timer = setInterval(() => this.tick(), 120);
    this.tick();
  }

  tick() {
    const ctx = this.ctx;
    if (!ctx || !this.playing || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    if (this.nextPadTime < now - 0.1) this.nextPadTime = now + 0.22;
    let guard = 0;
    while (this.nextPadTime < now + 0.85 && guard++ < 4) {
      const mood = MOODS[this.mood];
      const chord = mood.pad[this.padIndex % mood.pad.length];
      this.schedulePad(chord, this.nextPadTime, this.padIndex, mood);
      this.nextPadTime += PAD_INTERVAL;
      this.padIndex++;
    }
    if (this.nextBellTime < now - 0.2) this.nextBellTime = now + 0.22;
    guard = 0;
    while (this.nextBellTime < now + 0.45 && guard++ < 4) {
      const mood = MOODS[this.mood];
      const midi = mood.motif[this.bellStep % mood.motif.length];
      if (midi != null) this.scheduleBell(midi, this.nextBellTime, this.bellStep, mood);
      this.nextBellTime += BELL_STEP;
      this.bellStep++;
    }
  }

  schedulePad(chord, start, chordIndex, mood) {
    const ctx = this.ctx;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(mood.cutoff, start);
    filter.Q.value = 0.42;
    filter.connect(this.padBus);
    const pans = [-0.26, 0.18, -0.12, 0.24, -0.18, 0.12, 0.26];
    const peaks = [0.074, 0.052, 0.046, 0.039, 0.034, 0.029, 0.025];
    let remaining = chord.length;
    for (let i = 0; i < chord.length; i++) {
      const frequency = note(chord[i]);
      const osc = ctx.createOscillator();
      osc.type = i === 0 ? 'sine' : (i < 3 ? 'triangle' : 'sine');
      osc.frequency.setValueAtTime(frequency, start);
      osc.detune.setValueAtTime((i % 2 === 0 ? -3 : 3) + chordIndex * 0.17, start);
      const gain = ctx.createGain();
      const peak = peaks[i] * mood.padLevel;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(peak, start + PAD_ATTACK + i * 0.10);
      gain.gain.setValueAtTime(peak, start + PAD_DURATION - PAD_RELEASE);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + PAD_DURATION);
      let pan = null;
      if (typeof ctx.createStereoPanner === 'function') {
        pan = ctx.createStereoPanner();
        pan.pan.setValueAtTime(pans[i] ?? 0, start);
        gain.connect(pan);
        pan.connect(filter);
      } else {
        gain.connect(filter);
      }
      osc.connect(gain);
      osc.start(start);
      osc.stop(start + PAD_DURATION + 0.06);
      osc.onended = () => {
        try { osc.disconnect(); gain.disconnect(); pan?.disconnect(); } catch { /* already detached */ }
        remaining--;
        if (remaining === 0) { try { filter.disconnect(); } catch { /* already detached */ } }
      };
      this.notesScheduled++;
    }
  }

  scheduleBell(midi, start, step, mood) {
    const ctx = this.ctx;
    const frequency = note(midi);
    const panValue = Math.sin(step * 1.71) * 0.42;
    const out = ctx.createGain();
    let tail = out;
    if (typeof ctx.createStereoPanner === 'function') {
      const pan = ctx.createStereoPanner();
      pan.pan.setValueAtTime(panValue, start);
      out.connect(pan);
      pan.connect(this.bellBus);
      tail = pan;
    } else {
      out.connect(this.bellBus);
    }
    const velocity = [0.92, 0.76, 1.0, 0.82][step % 4];
    const peak = 0.052 * mood.bellLevel * velocity;
    const voices = [
      { mult: 1.0, gain: peak, decay: 2.35, stopAfter: 3.7 },
      { mult: 2.004, gain: peak * 0.24, decay: 0.86, stopAfter: 2.05 },
      { mult: 3.01, gain: peak * 0.075, decay: 0.48, stopAfter: 1.35 },
    ];
    let remaining = voices.length;
    for (const voice of voices) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(frequency * voice.mult, start);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, start);
      g.gain.linearRampToValueAtTime(voice.gain, start + 0.013);
      g.gain.exponentialRampToValueAtTime(0.0001, start + voice.decay);
      osc.connect(g);
      g.connect(out);
      osc.start(start);
      osc.stop(start + voice.stopAfter);
      osc.onended = () => {
        try { osc.disconnect(); g.disconnect(); } catch { /* already detached */ }
        remaining--;
        if (remaining === 0) { try { out.disconnect(); tail.disconnect(); } catch { /* already detached */ } }
      };
      this.notesScheduled++;
    }
  }

  getLevels() {
    if (!this.analyser) return { rms: 0, peak: 0 };
    const data = new Float32Array(this.analyser.fftSize);
    this.analyser.getFloatTimeDomainData(data);
    let sum = 0;
    let peak = 0;
    for (const sample of data) {
      sum += sample * sample;
      if (Math.abs(sample) > peak) peak = Math.abs(sample);
    }
    const rms = Math.sqrt(sum / data.length);
    return { rms, peak };
  }

  getState() {
    const contextState = this.ctx?.state ?? 'uninitialized';
    const running = contextState === 'running';
    const playing = running && this.playing;
    const muted = !this.enabled;
    const levels = playing && !muted ? this.getLevels() : { rms: 0, peak: 0 };
    return {
      supported: this.supported,
      contextState,
      playing,
      enabled: this.enabled,
      muted,
      mood: this.mood,
      notesScheduled: this.notesScheduled,
      rms: Number(levels.rms.toFixed(5)),
      peak: Number(levels.peak.toFixed(5)),
      label: playing && this.enabled ? '静音' : '开启音乐',
    };
  }
}
