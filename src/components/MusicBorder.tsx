// The living edge of the island while music plays, in the song's colour. It is
// drawn just outside the shape, on one canvas that follows the shape's springs.

import { animate, type MotionValue } from "motion/react";
import { useEffect, useRef } from "react";
import { mixHex, rgba } from "@/lib/format";
import { useMusic } from "@/lib/music";
import { outline, Ripple } from "@/lib/ripple";

/** Room around the island for the waves and their glow. */
const ROOM = 26;
const SIDES = 220;
/** The glow is drawn this small and scaled up: soft anyway, and a fraction of the work. */
const SOFT = 0.25;

interface Props {
  on: boolean;
  color: string;
  w: MotionValue<number>;
  h: MotionValue<number>;
  /** Corner radius above and below. */
  top: MotionValue<number>;
  bottom: MotionValue<number>;
  notch: boolean;
  /** How high the waves go, in px. */
  reach: number;
  glow: number;
}

export function MusicBorder({ on, color, w, h, top, bottom, notch, reach, glow }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const water = useRef<Ripple>(null as unknown as Ripple);
  water.current ??= new Ripple();
  const line = useRef(new Float32Array(SIDES * 4));
  const beats = useRef(0);
  const soft = useRef<HTMLCanvasElement>(null as unknown as HTMLCanvasElement);
  soft.current ??= document.createElement("canvas");
  const height = useRef(reach);

  // The colour and the height of the waves glide over when the song or the shape changes.
  const shown = useRef(color);
  useEffect(() => {
    const from = shown.current;
    const c = animate(0, 1, { duration: 0.7, onUpdate: (t) => (shown.current = mixHex(from, color, t)) });
    return () => c.stop();
  }, [color]);

  useMusic(on, (m, dt) => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    const r = water.current;
    if (m.beats !== beats.current) {
      beats.current = m.beats;
      if (m.real > 0.5) r.beat(m.force);
    }
    // Only what is really heard moves it, never the made-up rhythm of the bars.
    r.step(dt, (x) => m.note(x) * m.real);
    height.current += (reach - height.current) * (1 - Math.exp(-dt * 9));

    const s = { w: w.get(), h: h.get(), top: top.get(), bottom: bottom.get() };
    const ratio = window.devicePixelRatio || 1;
    // In steps, so that a shape on the move doesn't need a new canvas every frame.
    const cw = Math.ceil((s.w + 2 * ROOM) / 48) * 48;
    const ch = Math.ceil((s.h + 2 * ROOM) / 48) * 48;
    const pw = Math.round(cw * ratio);
    const ph = Math.round(ch * ratio);
    if (el.width !== pw || el.height !== ph) {
      el.width = pw;
      el.height = ph;
      el.style.width = `${cw}px`;
      el.style.height = `${ch}px`;
      el.style.marginLeft = `${-cw / 2}px`;
      soft.current.width = cw * SOFT;
      soft.current.height = ch * SOFT;
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    ctx.translate(cw / 2, ROOM);

    const o = outline(s, SIDES, line.current);
    // A wave's crest, rounded through the middles between the points.
    const wave = (back: boolean) => {
      const px = (i: number) => {
        const k = (i % SIDES) * 4;
        const y = o[k + 1];
        // Stuck to the top of the screen, the waves die out towards it.
        const free = notch ? Math.max(0, Math.min(1, (y - 4) / 14)) : 1;
        const d = Math.max(0, r.at((i % SIDES) / SIDES, back)) * height.current * free;
        return [o[k] + o[k + 2] * d, y + o[k + 3] * d];
      };
      const path = new Path2D();
      let [ax, ay] = px(0);
      let [bx, by] = px(1);
      path.moveTo((ax + bx) / 2, (ay + by) / 2);
      for (let i = 2; i <= SIDES + 1; i++) {
        [ax, ay] = [bx, by];
        [bx, by] = px(i);
        path.quadraticCurveTo(ax, ay, (ax + bx) / 2, (ay + by) / 2);
      }
      path.closePath();
      return path;
    };
    const behind = wave(true);
    const crest = wave(false);
    const edge = new Path2D();
    for (let i = 0; i < SIDES; i++) edge.lineTo(o[i * 4], o[i * 4 + 1]);
    edge.closePath();

    // Paint only outside the island.
    const outside = new Path2D();
    outside.rect(-cw / 2, -ROOM, cw, ch);
    outside.addPath(edge);
    ctx.save();
    ctx.clip(outside, "evenodd");
    const hue = shown.current;
    const e = r.energy();
    const paint = (alpha: number, light: number) => {
      const c = mixHex(hue, "#ffffff", light);
      if (!notch) return rgba(c, alpha);
      const g = ctx.createLinearGradient(0, 2, 0, 20);
      g.addColorStop(0, rgba(c, 0));
      g.addColorStop(1, rgba(c, alpha));
      return g;
    };
    ctx.lineJoin = "round";
    // The glow: thin veils on top of each other, so it fades without steps.
    const g = soft.current.getContext("2d");
    if (g) {
      g.setTransform(SOFT, 0, 0, SOFT, 0, 0);
      g.clearRect(0, 0, cw, ch);
      g.translate(cw / 2, ROOM);
      g.lineJoin = "round";
      g.strokeStyle = paint((0.045 + 0.06 * e) * glow, 0);
      for (let width = 26; width >= 6; width -= 5) {
        g.lineWidth = width;
        g.stroke(crest);
      }
      ctx.drawImage(soft.current, -cw / 2, -ROOM, cw, ch);
    }
    ctx.fillStyle = paint(0.2 + 0.2 * e, 0);
    ctx.fill(behind);
    ctx.fillStyle = paint(0.4 + 0.4 * e, 0.1);
    ctx.fill(crest);
    ctx.strokeStyle = paint(0.6 + 0.4 * e, 0.35);
    ctx.lineWidth = 2;
    ctx.stroke(crest);
    ctx.restore();
  });

  return <canvas ref={canvas} className={on ? "wave-rim is-on" : "wave-rim"} style={{ top: -ROOM }} aria-hidden />;
}
