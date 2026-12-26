// Tiny Web-Audio sound cues (no assets). All calls are no-ops if audio unavailable or muted.
let ctx: AudioContext | null = null;
let muted = false;

try {
  const stored = localStorage.getItem('vigna:sound-muted');
  muted = stored === '1';
} catch {
  /* ignore */
}

function getCtx(): AudioContext | null {
  if (muted) return null;
  if (ctx) return ctx;
  try {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    ctx = new Ctor();
    return ctx;
  } catch {
    return null;
  }
}

export function setSoundMuted(value: boolean) {
  muted = value;
  try {
    localStorage.setItem('vigna:sound-muted', value ? '1' : '0');
  } catch {
    /* ignore */
  }
}

export function isSoundMuted() {
  return muted;
}

export function playTone(freq: number, duration = 0.12, type: OscillatorType = 'sine', gain = 0.08) {
  const c = getCtx();
  if (!c) return;
  try {
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    g.gain.value = gain;
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + duration);
    osc.connect(g).connect(c.destination);
    osc.start();
    osc.stop(c.currentTime + duration);
  } catch {
    /* ignore */
  }
}

export const soundCues = {
  start: () => {
    playTone(440, 0.08, 'triangle', 0.06);
    setTimeout(() => playTone(660, 0.1, 'triangle', 0.06), 90);
  },
  success: () => {
    playTone(660, 0.1, 'sine', 0.08);
    setTimeout(() => playTone(880, 0.12, 'sine', 0.08), 110);
    setTimeout(() => playTone(1100, 0.16, 'sine', 0.07), 230);
  },
  error: () => {
    playTone(220, 0.16, 'sawtooth', 0.07);
    setTimeout(() => playTone(160, 0.2, 'sawtooth', 0.07), 150);
  },
  click: () => playTone(520, 0.05, 'square', 0.04),
};
