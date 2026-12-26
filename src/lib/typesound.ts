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
    const press = ctx.createDynamicsCompressor();
    press.threshold.value = -14;
    out = ctx.createGain();
    out.gain.value = 0.5;
    out.connect(press).connect(ctx.destination);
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
  g.gain.exponentialRampToValueAtTime(0.0001, at + decay);
  src.connect(f).connect(g).connect(out);
  src.start(at, Math.random() * 0.3, decay + 0.02);
}

function tone(at: number, freq: number, level: number, decay: number, to = freq) {
  const c = ctx!;
  const o = c.createOscillator();
  o.frequency.setValueAtTime(freq, at);
  if (to !== freq) o.frequency.exponentialRampToValueAtTime(to, at + decay);
  const g = c.createGain();
  g.gain.setValueAtTime(level, at);
  g.gain.exponentialRampToValueAtTime(0.0001, at + decay);
  o.connect(g).connect(out);
  o.start(at);
  o.stop(at + decay + 0.02);
}

export type Stroke = "key" | "space" | "back" | "return" | "bell";

export function strike(kind: Stroke) {
  const c = ready();
  const t = c.currentTime + 0.002;
  switch (kind) {
    case "key":
      hit(t, vary(3400, 0.16), 1.1, vary(0.85, 0.2), 0.035); // the bar on the paper
      hit(t + 0.004, vary(1250, 0.12), 2.2, 0.5, 0.05); // its frame
      tone(t, vary(190, 0.1), 0.34, 0.055, 95); // the desk
      hit(t + vary(0.052, 0.25), vary(5200, 0.1), 3, 0.12, 0.018); // falling back
      break;
    case "space":
      hit(t, vary(850, 0.1), 1.2, 0.5, 0.05);
      tone(t, vary(140, 0.08), 0.42, 0.075, 80);
      break;
    case "back":
      hit(t, vary(2100, 0.1), 2.4, 0.38, 0.03);
      hit(t + 0.03, vary(1500, 0.1), 2.4, 0.26, 0.03);
      break;
    case "return":
      // The ratchet, tooth by tooth, then the stop.
      for (let i = 0; i < 7; i++) hit(t + i * 0.021, vary(2600 + i * 130, 0.05), 4, 0.2, 0.016);
      hit(t + 0.17, 900, 1.2, 0.7, 0.07);
      tone(t + 0.17, 120, 0.5, 0.1, 70);
      break;
    case "bell":
      tone(t, 2093, 0.16, 0.9);
      tone(t, 4186 * 1.004, 0.06, 0.5);
      tone(t, 5650, 0.025, 0.25);
      break;
  }
}
