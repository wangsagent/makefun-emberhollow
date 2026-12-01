// Synthesised sound effects. One clear job: every sound the game makes is
// generated with WebAudio here — no audio files, no network.
let ctx = null;
let muted = false;

function audioCtx() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

export function unlockAudio() {
  audioCtx();
}

export function toggleMute() {
  muted = !muted;
  return muted;
}

export function isMuted() {
  return muted;
}

function blip(freqA, freqB, dur, type, vol, delay = 0) {
  if (muted) return;
  const ac = audioCtx();
  if (!ac) return;
  const t0 = ac.currentTime + delay;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freqA, t0);
  osc.frequency.exponentialRampToValueAtTime(Math.max(1, freqB), t0 + dur);
  gain.gain.setValueAtTime(vol, t0);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain).connect(ac.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

function noiseBurst(dur, vol, lowpass, delay = 0) {
  if (muted) return;
  const ac = audioCtx();
  if (!ac) return;
  const t0 = ac.currentTime + delay;
  const len = Math.max(1, Math.floor(ac.sampleRate * dur));
  const buf = ac.createBuffer(1, len, ac.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ac.createBufferSource();
  src.buffer = buf;
  const filter = ac.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = lowpass;
  const gain = ac.createGain();
  gain.gain.setValueAtTime(vol, t0);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(filter).connect(gain).connect(ac.destination);
  src.start(t0);
}

export const sfx = {
  chop() { noiseBurst(0.09, 0.5, 900); blip(160, 70, 0.08, 'triangle', 0.25); },
  mine() { noiseBurst(0.07, 0.45, 2400); blip(420, 180, 0.06, 'square', 0.12); },
  pickup() { blip(660, 990, 0.12, 'sine', 0.22); },
  craft() { blip(330, 330, 0.07, 'triangle', 0.2); blip(495, 495, 0.09, 'triangle', 0.2, 0.08); },
  eat() { blip(300, 520, 0.1, 'sine', 0.2); blip(520, 700, 0.1, 'sine', 0.16, 0.09); },
  hurt() { blip(220, 90, 0.18, 'sawtooth', 0.25); noiseBurst(0.12, 0.3, 700); },
  wolfDie() { blip(300, 60, 0.3, 'sawtooth', 0.2); },
  wolfHowl() { blip(380, 620, 0.7, 'sine', 0.1); blip(620, 420, 0.6, 'sine', 0.08, 0.5); },
  hit() { noiseBurst(0.08, 0.4, 1600); blip(200, 120, 0.07, 'square', 0.15); },
  dawn() { blip(392, 392, 0.15, 'sine', 0.15); blip(523, 523, 0.2, 'sine', 0.15, 0.14); blip(659, 659, 0.3, 'sine', 0.15, 0.28); },
  ding() { blip(1047, 1047, 0.16, 'sine', 0.22); blip(1568, 1568, 0.3, 'sine', 0.18, 0.09); },
  night() { blip(196, 147, 0.5, 'sine', 0.14); blip(147, 110, 0.7, 'sine', 0.12, 0.4); },
  win() { [523, 659, 784, 1047].forEach((f, i) => blip(f, f, 0.25, 'triangle', 0.2, i * 0.16)); },
  lose() { [330, 262, 196, 131].forEach((f, i) => blip(f, f * 0.9, 0.35, 'sawtooth', 0.14, i * 0.22)); },
  fire() { noiseBurst(0.25, 0.05, 500); },
  denied() { blip(140, 110, 0.12, 'square', 0.15); },
};
