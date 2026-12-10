/**
 * Music and sound effects, synthesised in the browser with the Web Audio API (no audio files).
 * Off unless the person turns it on; browsers also require a click before any sound plays.
 */
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let loop: ReturnType<typeof setInterval> | null = null;

function ac() {
  if (!ctx) {
    const C = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!C) return null;
    ctx = new C();
    master = ctx.createGain();
    master.gain.value = 0.18;
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

function note(freq: number, at: number, dur: number, type: OscillatorType = 'triangle', vol = 1) {
  const c = ac();
  if (!c || !master) return;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(vol, at + 0.01);
  g.gain.exponentialRampToValueAtTime(0.001, at + dur);
  o.connect(g).connect(master);
  o.start(at);
  o.stop(at + dur + 0.05);
}

const hz = (semitonesFromA4: number) => 440 * Math.pow(2, semitonesFromA4 / 12);

export function stopMusic() {
  if (loop) clearInterval(loop);
  loop = null;
}

/** A gentle looping tune for the lobby, or a busier one while a question is open. */
export function playMusic(kind: 'lobby' | 'question') {
  stopMusic();
  const c = ac();
  if (!c) return;
  const lobby = [0, 4, 7, 12, 7, 4, -5, -1, 2, 7, 2, -1, -3, 0, 4, 9, 4, 0, -5, -1, 2, 7, 11, 7];
  const quest = [0, 3, 7, 3, 0, 3, 7, 10, -2, 2, 5, 2, -2, 2, 5, 9];
  const seq = kind === 'lobby' ? lobby : quest;
  const step = kind === 'lobby' ? 0.24 : 0.16;
  let i = 0;
  const bar = () => {
    const now = c.currentTime + 0.05;
    for (let k = 0; k < 8; k++) {
      const n = seq[(i + k) % seq.length];
      note(hz(n - 12), now + k * step, step * 0.9, 'triangle', 0.5);
      if (k % 4 === 0) note(hz(n - 24), now + k * step, step * 3, 'sine', 0.6);
    }
    i += 8;
  };
  bar();
  loop = setInterval(bar, step * 8 * 1000);
}

export function tick(urgent = false) {
  const c = ac();
  if (c) note(urgent ? 1320 : 880, c.currentTime, 0.06, 'square', 0.25);
}

export function chime(good: boolean) {
  const c = ac();
  if (!c) return;
  const t = c.currentTime;
  (good ? [0, 4, 7, 12] : [0, -1, -5]).forEach((n, i) => note(hz(n + 3), t + i * 0.09, 0.35, 'triangle', 0.8));
}

export function fanfare() {
  const c = ac();
  if (!c) return;
  const t = c.currentTime;
  [
    [0, 0],
    [4, 0.15],
    [7, 0.3],
    [12, 0.45],
    [7, 0.75],
    [12, 0.9],
    [16, 1.05],
  ].forEach(([n, at]) => note(hz(n + 3), t + at, 0.5, 'sawtooth', 0.35));
}

export function unlockAudio() {
  ac();
}
