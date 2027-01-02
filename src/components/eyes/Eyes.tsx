// Ash's eyes. The engine (engine.ts) does the drawing and springs; this
// component wires it to the app: the mood from Rust, the cursor (gaze),
// random blinks and idle glances, and the personality director's reactions.

import { useEffect, useRef } from "react";
import { attachEyes, tempo } from "@/personality/director";
import { unwatched } from "@/overlay/sight";
import { useData } from "@/store/data";
import { useUi } from "@/store/ui";
import { EyesEngine } from "./engine";
import { MOODS } from "./moods";
import { CANVAS_H, CANVAS_W } from "./renderer";

const rand = (a: number, b: number) => a + Math.random() * (b - a);

export function Eyes({ className }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const e = new EyesEngine(canvas, useData.getState().mood);
    e.reduceMotion = useData.getState().settings?.appearance.reduceMotion ?? false;
    e.preset = useData.getState().settings?.appearance.eyePreset ?? "classic";
    const detach = attachEyes(e);
    // Nothing moves when nobody would see it, and less while saving power.
    const saving = () => useData.getState().system.saving;

    // ── blinking: every 3–7 s (slower at night), sometimes twice
    let blinkTimer = 0;
    const blink = () => {
      if (!unwatched() && !e.reacting && e.mood !== "happy") {
        const slow = e.mood === "sleepy";
        e.blink(slow);
        if (!slow && Math.random() < 0.18) e.after(240, () => e.blink());
      }
      blinkTimer = window.setTimeout(blink, rand(3000, 7000) * tempo().blink * (saving() ? 2.5 : 1));
    };
    blinkTimer = window.setTimeout(blink, rand(1500, 4000));

    // ── idle glances when nobody is near
    let driftTimer = 0;
    const drift = () => {
      const { gaze, mode } = useUi.getState();
      if (!unwatched() && !saving() && !gaze && !e.reduceMotion && mode !== "expanded" && !e.reacting) {
        if (e.mood === "thinking") e.setGaze(rand(-0.9, 0.1), rand(-0.1, 0.2));
        else e.setGaze(rand(-0.28, 0.28), rand(-0.18, 0.12));
      }
      const base = e.mood === "thinking" ? rand(900, 1600) : rand(5000, 10000);
      driftTimer = window.setTimeout(drift, base * tempo().drift);
    };
    driftTimer = window.setTimeout(drift, rand(2500, 4500));

    // ── breathing glow while Ashley is listening / thinking / working
    let breathTimer = 0;
    const breathe = (up: boolean) => {
      if (!e.isAnimatedMood() || e.reduceMotion || saving()) {
        e.glowBoost = 0;
        return;
      }
      e.glowBoost = up ? 0.35 : 0;
      if (!e.reacting) e.set("glow", MOODS[e.mood].glow + e.glowBoost, { stiffness: 30, damping: 9 });
      breathTimer = window.setTimeout(() => breathe(!up), 1100);
    };

    const unsubData = useData.subscribe((st, prev) => {
      if (st.mood !== prev.mood) {
        window.clearTimeout(breathTimer);
        e.glowBoost = 0;
        e.setMood(st.mood);
        if (e.isAnimatedMood()) breathe(true);
      }
      if (st.settings !== prev.settings) {
        e.reduceMotion = st.settings?.appearance.reduceMotion ?? false;
        e.preset = st.settings?.appearance.eyePreset ?? "classic";
        e.wake();
      }
    });

    function follow(point: { x: number; y: number } | null) {
      if (!point) return e.setGaze(0, 0);
      const center = e.center();
      const dx = point.x - center.x;
      const dy = point.y - center.y;
      const distance = Math.hypot(dx, dy, 75);
      e.setGaze(dx / distance, dy / distance);
    }
    follow(useUi.getState().gaze);
    const unsubUi = useUi.subscribe((st, prev) => {
      if (st.gaze !== prev.gaze || st.mode !== prev.mode) follow(st.gaze);
      if (st.mode !== prev.mode && !e.reacting) {
        // A little perk when the pill opens or catches something.
        if ((st.mode === "hover" || st.mode === "catch") && !e.reduceMotion) e.kick("scale", 1.4);
        const perk = st.mode === "hover" || st.mode === "catch" ? 0.3 : 0;
        e.set("glow", MOODS[e.mood].glow + perk + e.glowBoost);
        e.set("open", MOODS[e.mood].open * (st.mode === "catch" ? 1.15 : 1));
      }
    });

    const onResize = () => e.resize();
    window.addEventListener("resize", onResize);
    if (e.isAnimatedMood()) breathe(true);
    return () => {
      window.clearTimeout(blinkTimer);
      window.clearTimeout(driftTimer);
      window.clearTimeout(breathTimer);
      window.removeEventListener("resize", onResize);
      unsubData();
      unsubUi();
      detach();
      e.destroy();
    };
  }, []);

  return <canvas ref={canvasRef} className={className} style={{ width: CANVAS_W, height: CANVAS_H }} aria-label="Ash" />;
}
