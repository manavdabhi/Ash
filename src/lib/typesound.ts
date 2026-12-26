// The typewriter's sound, made on the spot from noise and a few tones: a type
// bar hitting paper, the space bar, the carriage sliding home and its bell.
// Every stroke differs a little. The audio engine only runs while typing.

let ctx: AudioContext | null = null;
let out: GainNode;
let noise: AudioBuffer;
let idle: number | undefined;

const vary = (v: number, by: number) => v * (1 + (Math.random() * 2 - 1) * by);

function ready(): AudioContext {
  if (!ctx) {
    ctx = new AudioContext({ latencyHint: "interactive" });
    out = ctx.createGain();
    out.gain.value = 0.34;
    out.connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  window.clearTimeout(idle);
  idle = window.setTimeout(() => ctx?.suspend().catch(() => {}), 2500);
  return ctx;
}

/** A burst of filtered noise: something hitting something. */
function hit(at: number, freq: number, q: number, level: number, decay: number) {
  const c = ctx!;
  const src = c.createBufferSource();
  src.buffer = noise;
  const f = c.createBiquadFilter();
  f.type = "bandpass";
  f.frequency.value = freq;
  f.Q.value = q;
  const g = c.createGain();
  g.gain.setValueAtTime(level, at);
  g.gain.setTargetAtTime(0, at, decay / 4);
  src.connect(f).connect(g).connect(out);
  src.start(at, Math.random() * 0.3, decay * 1.8);
}

function tone(at: number, freq: number, level: number, decay: number, to = freq) {
  const c = ctx!;
  const o = c.createOscillator();
  o.frequency.setValueAtTime(freq, at);
  if (to !== freq) o.frequency.exponentialRampToValueAtTime(to, at + decay);
  const g = c.createGain();
  g.gain.setValueAtTime(level, at);
  g.gain.setTargetAtTime(0, at, decay / 4);
  o.connect(g).connect(out);
  o.start(at);
  o.stop(at + decay * 1.8);
}

export type Stroke = "key" | "space" | "back" | "return" | "bell";

export function strike(kind: Stroke) {
  const c = ready();
  const t = c.currentTime + 0.002;
  switch (kind) {
    case "key":
      hit(t, vary(3400, 0.16), 0.9, vary(1.9, 0.15), 0.034); // the bar on the paper
      hit(t + 0.003, vary(1250, 0.12), 1.8, 1.5, 0.05); // its frame
      tone(t, vary(190, 0.1), 0.55, 0.07, 95); // the desk
      hit(t + vary(0.052, 0.25), vary(5200, 0.1), 2, 0.4, 0.018); // falling back
      break;
    case "space":
      hit(t, vary(850, 0.1), 1.1, 1.8, 0.055);
      tone(t, vary(140, 0.08), 0.6, 0.09, 80);
      break;
    case "back":
      hit(t, vary(2100, 0.1), 1.8, 1.2, 0.034);
      hit(t + 0.03, vary(1500, 0.1), 1.8, 0.9, 0.034);
      break;
    case "return":
      // The ratchet, tooth by tooth, then the stop.
      for (let i = 0; i < 7; i++) hit(t + i * 0.021, vary(2600 + i * 130, 0.05), 2.5, 0.75, 0.018);
      hit(t + 0.17, 900, 1.2, 1.7, 0.07);
      tone(t + 0.17, 120, 0.45, 0.1, 70);
      break;
    case "bell":
      tone(t, 2093, 0.24, 1.1);
      tone(t, 4186 * 1.004, 0.09, 0.6);
      tone(t, 5650, 0.025, 0.25);
      break;
  }
}
