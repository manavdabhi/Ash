// Ash's eyes. Driven by the mood (from Rust), the cursor (gaze), random blinks
// and small idle drifts. Every parameter is a spring; the canvas redraws only
// while something is moving.

import { useEffect, useRef } from "react";
import type { Mood } from "@/bindings/Mood";
import { parseHex } from "@/lib/format";
import { useData } from "@/store/data";
import { useUi } from "@/store/ui";
import { drawEyes, type EyeFrame } from "./renderer";
import { ANIMATED_MOODS, MOODS } from "./moods";
import { BLINK, BOUNCE, GAZE, SOFT, Spring } from "./spring";

const CSS_W = 56;
const CSS_H = 26;
/** Extra resolution so the eyes stay crisp when scaled up in the card. */
const HEADROOM = 1.6;

type Key = "open" | "top" | "bottom" | "width" | "tilt" | "lookX" | "lookY" | "glow" | "scale" | "blink" | "r" | "g" | "b";

function makeSprings(mood: Mood): Record<Key, Spring> {
  const m = MOODS[mood];
  return {
    open: new Spring(m.open, SOFT),
    top: new Spring(m.top, SOFT),
    bottom: new Spring(m.bottom, SOFT),
    width: new Spring(m.width, SOFT),
    tilt: new Spring(m.tilt, SOFT),
    lookX: new Spring(m.lookX, GAZE),
    lookY: new Spring(m.lookY, GAZE),
    glow: new Spring(m.glow, SOFT),
    scale: new Spring(1, BOUNCE),
    blink: new Spring(1, BLINK),
    r: new Spring(m.color[0], SOFT),
    g: new Spring(m.color[1], SOFT),
    b: new Spring(m.color[2], SOFT),
  };
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);

export function Eyes({ className }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let ratio = Math.max(1, window.devicePixelRatio || 1) * HEADROOM;
    const resize = () => {
      ratio = Math.max(1, window.devicePixelRatio || 1) * HEADROOM;
      canvas.width = Math.round(CSS_W * ratio);
      canvas.height = Math.round(CSS_H * ratio);
      wake();
    };

    let mood: Mood = useData.getState().mood;
    const s = makeSprings(mood);
    // Gaze offset from cursor/drift, added on top of the mood's resting gaze.
    let gaze = { x: 0, y: 0 };
    let glowBoost = 0;
    let glowIntensity = useData.getState().settings?.appearance.glowIntensity ?? 1;
    let glowColor: [number, number, number] = [167, 139, 250];
    let reduceMotion = useData.getState().settings?.appearance.reduceMotion ?? false;

    let raf = 0;
    let last = 0;
    const frame = (t: number) => {
      const dt = last ? Math.min(0.05, (t - last) / 1000) : 1 / 60;
      last = t;
      let moving = false;
      for (const k in s) moving = s[k as Key].step(dt) || moving;
      const f: EyeFrame = {
        open: s.open.value,
        top: s.top.value,
        bottom: s.bottom.value,
        width: s.width.value,
        tilt: s.tilt.value,
        lookX: s.lookX.value,
        lookY: s.lookY.value,
        glow: s.glow.value,
        scale: s.scale.value,
        blink: s.blink.value,
        r: s.r.value,
        g: s.g.value,
        b: s.b.value,
        glowIntensity,
        glowColor,
      };
      drawEyes(ctx, CSS_W, CSS_H, ratio, f);
      if (moving) raf = requestAnimationFrame(frame);
      else {
        raf = 0;
        last = 0;
      }
    };
    const wake = () => {
      if (!raf) raf = requestAnimationFrame(frame);
    };

    const applyMood = () => {
      const m = MOODS[mood];
      s.open.to(m.open);
      s.top.to(m.top);
      s.bottom.to(m.bottom);
      s.width.to(m.width);
      s.tilt.to(m.tilt);
      s.glow.to(m.glow + glowBoost);
      s.r.to(m.color[0]);
      s.g.to(m.color[1]);
      s.b.to(m.color[2]);
      s.lookX.to(m.lookX + gaze.x);
      s.lookY.to(m.lookY + gaze.y);
      wake();
    };
    const setGaze = (x: number, y: number) => {
      gaze = { x, y };
      const m = MOODS[mood];
      s.lookX.to(Math.max(-1, Math.min(1, m.lookX + x)));
      s.lookY.to(Math.max(-1, Math.min(1, m.lookY + y)));
      wake();
    };

    // ── blinking: every 3–7 s, sometimes twice
    let blinkTimer = 0;
    const blink = () => {
      const visible = useData.getState().visible && !document.hidden;
      if (visible && mood !== "happy") {
        const slow = mood === "sleepy";
        s.blink.to(0.06, slow ? { stiffness: 500, damping: 34 } : BLINK);
        wake();
        window.setTimeout(() => {
          s.blink.to(1);
          wake();
          if (!slow && Math.random() < 0.18) {
            window.setTimeout(() => {
              s.blink.to(0.06);
              wake();
              window.setTimeout(() => {
                s.blink.to(1);
                wake();
              }, 85);
            }, 160);
          }
        }, slow ? 260 : 85);
      }
      blinkTimer = window.setTimeout(blink, rand(3000, 7000));
    };
    blinkTimer = window.setTimeout(blink, rand(1500, 4000));

    // ── idle drift: small glances every few seconds when nobody is near
    let driftTimer = 0;
    const drift = () => {
      const { cursor, mode } = useUi.getState();
      const visible = useData.getState().visible && !document.hidden;
      if (visible && !cursor && !reduceMotion && mode !== "expanded") {
        if (mood === "thinking") setGaze(rand(-0.9, 0.1), rand(-0.1, 0.2));
        else setGaze(rand(-0.28, 0.28), rand(-0.18, 0.12));
      }
      driftTimer = window.setTimeout(drift, mood === "thinking" ? rand(900, 1600) : rand(2500, 5500));
    };
    driftTimer = window.setTimeout(drift, rand(2000, 4000));

    // ── breathing glow for Ashley moods (listening / thinking / working)
    let breathTimer = 0;
    const breathe = (up: boolean) => {
      if (!ANIMATED_MOODS.includes(mood) || reduceMotion) {
        glowBoost = 0;
        return;
      }
      glowBoost = up ? 0.35 : 0;
      s.glow.to(MOODS[mood].glow + glowBoost, { stiffness: 30, damping: 9 });
      wake();
      breathTimer = window.setTimeout(() => breathe(!up), 1100);
    };

    const onMood = (next: Mood, prev: Mood) => {
      mood = next;
      window.clearTimeout(breathTimer);
      glowBoost = 0;
      applyMood();
      if (reduceMotion) return;
      if (next === "happy" && prev !== "happy") s.scale.kick(2.4);
      if (next === "alert") {
        // Two quick pulses.
        s.scale.kick(1.6);
        glowBoost = 0.6;
        s.glow.to(MOODS.alert.glow + glowBoost, { stiffness: 400, damping: 14 });
        window.setTimeout(() => {
          glowBoost = 0;
          s.glow.to(MOODS[mood].glow, SOFT);
          s.scale.kick(1.2);
          wake();
        }, 420);
      }
      if (ANIMATED_MOODS.includes(next)) breathe(true);
    };

    const unsubData = useData.subscribe((st, prev) => {
      if (st.mood !== prev.mood) onMood(st.mood, prev.mood);
      if (st.settings !== prev.settings) {
        glowIntensity = st.settings?.appearance.glowIntensity ?? 1;
        reduceMotion = st.settings?.appearance.reduceMotion ?? false;
        wake();
      }
      if (st.media.accent !== prev.media.accent || st.media.playing !== prev.media.playing) {
        const accent = st.media.playing && st.media.accent ? parseHex(st.media.accent) : null;
        // Album art tints the glow, subtly: 30% towards the art's colour.
        glowColor = accent
          ? [167 + (accent[0] - 167) * 0.3, 139 + (accent[1] - 139) * 0.3, 250 + (accent[2] - 250) * 0.3]
          : [167, 139, 250];
        wake();
      }
    });

    // ── gaze follows the cursor while it's near or inside
    const unsubUi = useUi.subscribe((st, prev) => {
      if (st.cursor !== prev.cursor) {
        if (st.cursor) {
          const r = canvas.getBoundingClientRect();
          const cx = r.left + r.width / 2;
          const cy = r.top + r.height / 2;
          setGaze(
            Math.max(-1, Math.min(1, (st.cursor.x - cx) / 160)),
            Math.max(-1, Math.min(1, (st.cursor.y - cy) / 70)),
          );
        } else setGaze(0, 0);
      }
      if (st.mode !== prev.mode) {
        // A little perk when the pill opens or catches something.
        if ((st.mode === "hover" || st.mode === "catch") && !reduceMotion) s.scale.kick(1.4);
        s.glow.to(MOODS[mood].glow + (st.mode === "hover" || st.mode === "catch" ? 0.3 : 0) + glowBoost);
        if (st.mode === "catch") s.open.to(MOODS[mood].open * 1.15);
        else s.open.to(MOODS[mood].open);
        wake();
      }
    });

    resize();
    window.addEventListener("resize", resize);
    if (ANIMATED_MOODS.includes(mood)) breathe(true);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(blinkTimer);
      window.clearTimeout(driftTimer);
      window.clearTimeout(breathTimer);
      window.removeEventListener("resize", resize);
      unsubData();
      unsubUi();
    };
  }, []);

  return <canvas ref={canvasRef} className={className} style={{ width: CSS_W, height: CSS_H }} aria-label="Ash" />;
}
