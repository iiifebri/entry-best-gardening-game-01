// Synthesised sound effects only: WebAudio oscillators and filtered noise, no audio files.
// The context is created lazily on the first sound call (after a user gesture), so ?shot=
// staging stays silent and never initialises audio. Master gain 0.25. Mute persists in
// localStorage under MUTE_KEY, same try/catch pattern as the best score.

import { MUTE_KEY } from './config.js';

export function createAudio() {
  let context = null;
  let master = null;
  let waterNodes = null;
  let muted = false;
  try {
    muted = window.localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    muted = false;
  }

  function ensureContext() {
    if (context !== null) return context;
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return null;
      context = new AudioContextClass();
      master = context.createGain();
      master.gain.value = muted ? 0 : 0.25;
      master.connect(context.destination);
    } catch {
      context = null;
    }
    return context;
  }

  function resumeContext() {
    const ctx = ensureContext();
    if (ctx !== null && ctx.state === 'suspended') {
      try {
        const resumed = ctx.resume();
        if (resumed && resumed.catch) resumed.catch(() => {});
      } catch {
        // Audio stays suspended until the next gesture; the game plays on silently.
      }
    }
    return ctx;
  }

  /** One short oscillator note: frequency slides from `from` to `to` over `seconds`. */
  function tone(from, to, seconds, type, gain, delay) {
    const ctx = resumeContext();
    if (ctx === null || master === null || muted) return;
    const start = ctx.currentTime + (delay || 0);
    const oscillator = ctx.createOscillator();
    const envelope = ctx.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(from, start);
    if (to !== from) oscillator.frequency.exponentialRampToValueAtTime(Math.max(1, to), start + seconds);
    envelope.gain.setValueAtTime(0, start);
    envelope.gain.linearRampToValueAtTime(gain, start + 0.01);
    envelope.gain.exponentialRampToValueAtTime(0.001, start + seconds);
    oscillator.connect(envelope);
    envelope.connect(master);
    oscillator.start(start);
    oscillator.stop(start + seconds + 0.05);
  }

  /** A short burst of white noise through a bandpass filter, for the weed-pop. */
  function noiseBurst(seconds, frequency, gain) {
    const ctx = resumeContext();
    if (ctx === null || master === null || muted) return;
    const start = ctx.currentTime;
    const length = Math.max(1, Math.floor(ctx.sampleRate * seconds));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let index = 0; index < length; index += 1) data[index] = Math.random() * 2 - 1;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = frequency;
    const envelope = ctx.createGain();
    envelope.gain.setValueAtTime(gain, start);
    envelope.gain.exponentialRampToValueAtTime(0.001, start + seconds);
    source.connect(filter);
    filter.connect(envelope);
    envelope.connect(master);
    source.start(start);
    source.stop(start + seconds);
  }

  return {
    isMuted() {
      return muted;
    },
    setMuted(value) {
      muted = !!value;
      try {
        window.localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
      } catch {
        // Storage can be off: the mute then lasts this visit only.
      }
      if (master !== null) master.gain.value = muted ? 0 : 0.25;
      if (muted) this.waterStop();
    },
    /** The pour: filtered noise, bandpass 1200 Hz, ramps up in 0.08 s and holds while watering. */
    waterStart() {
      const ctx = resumeContext();
      if (ctx === null || master === null || muted || waterNodes !== null) return;
      const length = ctx.sampleRate;
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let index = 0; index < length; index += 1) data[index] = Math.random() * 2 - 1;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1200;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(0.2, ctx.currentTime + 0.08);
      source.connect(filter);
      filter.connect(gain);
      gain.connect(master);
      source.start();
      waterNodes = { source, gain };
    },
    waterStop() {
      if (waterNodes === null) return;
      const ctx = context;
      const nodes = waterNodes;
      waterNodes = null;
      if (ctx === null) return;
      try {
        nodes.gain.gain.setValueAtTime(nodes.gain.gain.value, ctx.currentTime);
        nodes.gain.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.1);
        nodes.source.stop(ctx.currentTime + 0.12);
      } catch {
        try {
          nodes.source.stop();
        } catch {
          // Already stopped: nothing to clean up.
        }
      }
    },
    /** Seed planted: soft plip, sine 300 to 420 Hz, 0.08 s. */
    plant() {
      tone(300, 420, 0.08, 'sine', 0.5, 0);
    },
    /** Crop harvested: chime that climbs a pitch ladder with the combo. */
    harvest(combo) {
      const safeCombo = Math.min(combo || 0, 20);
      tone(660 + 30 * safeCombo, 660 + 30 * safeCombo, 0.12, 'sine', 0.5, 0);
      tone(1320 + 60 * safeCombo, 1320 + 60 * safeCombo, 0.18, 'sine', 0.25, 0);
    },
    /** Weed pulled: pop, square 220 to 90 Hz plus a short noise burst. */
    weedPull() {
      tone(220, 90, 0.08, 'square', 0.4, 0);
      noiseBurst(0.06, 900, 0.3);
    },
    /** Crop withers: low droop, sine 180 to 110 Hz, 0.3 s, quiet. */
    wither() {
      tone(180, 110, 0.3, 'sine', 0.3, 0);
    },
    /** New day begins: two-note chime, 523 / 784 Hz, staggered 0.08 s. */
    dawn() {
      tone(523, 523, 0.1, 'sine', 0.4, 0);
      tone(784, 784, 0.1, 'sine', 0.4, 0.08);
    },
    /** Season changes: 4-note arpeggio, 523 / 659 / 784 / 1047 Hz, staggered 0.07 s. */
    seasonChange() {
      tone(523, 523, 0.1, 'sine', 0.4, 0);
      tone(659, 659, 0.1, 'sine', 0.4, 0.07);
      tone(784, 784, 0.1, 'sine', 0.4, 0.14);
      tone(1047, 1047, 0.1, 'sine', 0.4, 0.21);
    },
    /** Harvest Festival: fanfare, 392 / 523 / 659 / 784 Hz, staggered 0.1 s. */
    festival() {
      tone(392, 392, 0.15, 'sine', 0.45, 0);
      tone(523, 523, 0.15, 'sine', 0.45, 0.1);
      tone(659, 659, 0.15, 'sine', 0.45, 0.2);
      tone(784, 784, 0.15, 'sine', 0.45, 0.3);
    },
    /** Start / restart / resume: short square 700 Hz, 0.05 s. */
    click() {
      tone(700, 700, 0.05, 'square', 0.3, 0);
    },
  };
}
