// The island: one shape whose width, height, corners and place are springs.
// Content is laid out at its final size and revealed by the shape, so nothing
// reflows or stretches while it moves. The eyes are a single canvas that flies
// between the pill, the bar under a card, the faces inside the cards and the
// typewriter's carriage.

import { animate, AnimatePresence, motion, useMotionTemplate, useMotionValue, useTransform, type MotionValue, type Transition } from "motion/react";
import { useEffect, useLayoutEffect, useRef, type PointerEvent as RPointerEvent } from "react";
import { IslandReadouts } from "./IslandReadouts";
import { themeStyle } from "@/lib/theme";
import { api } from "@/lib/backend";
import { typer } from "@/lib/typer";
import { mixHex, rgba } from "@/lib/format";
import { useMusic, useStill } from "@/lib/music";
import * as springs from "@/lib/springs";
import { isHidden, isTallReply, onPillClick, onPillWheel, onSlideEnd, onSlideMove, onSlideStart } from "@/overlay/controller";
import { followY, ZONE_HINT } from "@/overlay/dock";
import { BUBBLE, BUBBLE_GAP, cardSize, DOCK, isRichBanner, sizeFor, type Size } from "@/overlay/layout";
import { isLong, pendingAsk } from "@/overlay/asks";
import { liveSession, useLive } from "@/overlay/live";
import { PHASES } from "@/personality/ambient";
import { cancelPress, consumeSuppressedClick, onPressEnd, onPressStart } from "@/personality/director";
import { usePersonality } from "@/personality/store";
import { useData } from "@/store/data";
import { useUi, type Mode, type ModuleId } from "@/store/ui";
import type { Box } from "./box";
import { BannerContent } from "./BannerContent";
import { Bubble } from "./Bubble";
import { CatchContent } from "./CatchContent";
import { ExpandedCard } from "./card/ExpandedCard";
import { Dock } from "./card/Tabs";
import { Eyes } from "./eyes/Eyes";
import { HoverLine } from "./HoverLine";
import { Hud } from "./Hud";
import { LiveLine } from "./LiveLine";
import { PermitContent } from "./PermitContent";
import { ReplyContent } from "./ReplyContent";
import { MusicBorder } from "./MusicBorder";
import { Particles, PillFx } from "./PillFx";

/** Where Ash's face sits inside a card (from the card's top centre), if it has one. */
function faceIn(module: ModuleId, card: { w: number; h: number }, look: string, choosing: boolean): { x: number; y: number; d: number } | null {
  switch (module) {
    case "home":
      return look === "clock" && !choosing ? { x: 0, y: 98, d: 104 } : null;
    case "claude":
      return { x: -card.w / 2 + 52, y: 50, d: 52 };
    case "ask":
      return { x: 0, y: 52, d: 62 };
    default:
      return null;
  }
}

interface EyesAt {
  x: number;
  y: number;
  s: number;
  /** Diameter of the face behind them (0 = none). */
  face: number;
}

function eyesAt(mode: Mode, size: Size, k: number, card: { w: number; h: number }, module: ModuleId, look: string, choosing: boolean): EyesAt {
  const left = -size.w / 2;
  switch (mode) {
    case "hover":
      return { x: left + 36 * k, y: size.h / 2, s: 1.05 * k, face: 0 };
    case "banner":
      return { x: left + 39 * k, y: size.h / 2, s: 1.1 * k, face: 0 };
    case "permit":
      return { x: left + 40 * k, y: 34 * k, s: 1.1 * k, face: 0 };
    case "reply":
      return { x: left + 40 * k, y: 36 * k, s: 1.1 * k, face: 0 };
    case "hud":
      return { x: left + 34 * k, y: size.h / 2, s: 0.9 * k, face: 0 };
    case "catch":
      return { x: 0, y: 50 * k, s: 1.35 * k, face: 62 * k };
    case "expanded": {
      const f = faceIn(module, card, look, choosing);
      if (f) return { x: f.x * k, y: f.y * k, s: (f.d / 62) * 1.18 * k, face: f.d * k };
      // The typewriter's carriage.
      if (module === "type") return { x: typer.x.get() * k, y: typer.y.get() * k, s: typer.size.get() * k, face: 0 };
      // The left end of the bar.
      return { x: (-DOCK.w / 2 + 29) * k, y: size.h + (DOCK.gap + DOCK.h / 2) * k, s: 0.82 * k, face: 0 };
    }
    default:
      return { x: 0, y: size.h / 2, s: k, face: 0 };
  }
}

/** Spring a motion value to a target, keeping whatever speed it already has. */
function useSpringTo(target: number, t: Transition, instant = false): MotionValue<number> {
  const mv = useMotionValue(target);
  const spec = useRef(t);
  spec.current = t;
  useLayoutEffect(() => {
    if (instant) mv.set(target);
    else animate(mv, target, spec.current);
  }, [target, mv, instant]);
  return mv;
}

export function Pill() {
  const mode = useUi((s) => s.mode);
  const bannerId = useUi((s) => s.banner?.id ?? 0);
  const module = useUi((s) => s.module);
  const musicView = useUi((s) => s.music);
  const heights = useUi((s) => s.cardHeights);
  const slide = useUi((s) => s.slide);
  const peek = useUi((s) => s.peek);
  const full = useUi((s) => s.full);
  const dim = useUi((s) => s.dim);
  const win = useUi((s) => s.win);
  const tallReply = useUi((s) => isTallReply(s.reply));
  const choosing = useUi((s) => s.choosingLook);
  const settings = useData((s) => s.settings);
  const accent = useData((s) => s.media.accent);
  const playing = useData((s) => s.media.playing);
  const unread = useData((s) => s.unread);
  const visible = useData((s) => s.visible);
  const session = useData((s) => liveSession(s));
  const bannerAccent = useUi((s) => s.banner?.accent ?? null);
  const rich = useUi((s) => isRichBanner(s.banner));
  const phase = usePersonality((s) => s.phase);
  const [live, second] = useLive();

  const k = settings?.appearance.pillScale ?? 1;
  const reduce = settings?.appearance.reduceMotion ?? false;
  const glow = settings?.appearance.glowIntensity ?? 1;
  const glass = settings?.appearance.glassOpacity ?? 0.92;
  const dock = settings?.general.dock ?? "floating";
  const tucked = settings?.general.tucked ?? false;
  const look = settings?.appearance.homeLook ?? "clock";
  // While sliding, take the shape of wherever letting go would leave it.
  const shape = slide ? (slide.zone === "tucked" ? dock : slide.zone) : dock;
  const notch = shape === "notch";

  const tall = useData((s) => (mode === "permit" && s.apps ? !!pendingAsk() && isLong(pendingAsk()!) : false)) || (mode === "reply" && tallReply);
  const card = cardSize(module, { heights, music: musicView, win, scale: k, full });
  const size = sizeFor({ islandWidth: settings?.appearance.islandWidth, mode, scale: k, dock: shape, live, rich, card, tall });
  const hidden = isHidden(mode, peek, tucked, !!slide);
  const slots = [settings?.appearance.leftReadout ?? "cpu", settings?.appearance.rightReadout ?? "gpu"];
  const needsSample = slots.some(slot => ["cpu", "gpu", "memory"].includes(slot));
  const sampleResources = visible && !hidden && ((mode === "collapsed" && needsSample) || (mode === "expanded" && module === "system"));
  useEffect(() => {
    api.systemLive(sampleResources).catch(() => {});
    return () => { if (sampleResources) api.systemLive(false).catch(() => {}); };
  }, [sampleResources]);
  const restY = notch ? 0 : (settings?.general.offsetY ?? 8);
  const y = slide ? Math.max(restY + followY(slide.dy), -size.h * 0.55) : hidden ? -(size.h + 14) : restY;

  // ── the shape
  const seen = useRef(size);
  const grows = size.w * size.h >= seen.current.w * seen.current.h;
  useEffect(() => {
    seen.current = size;
  });
  const pick = (a: Transition) => (reduce ? springs.reduced : a);
  const w = useSpringTo(size.w, pick(grows ? springs.growW : springs.shrinkW));
  const h = useSpringTo(size.h, pick(grows ? springs.growH : springs.shrinkH));
  const r = useSpringTo(size.r, pick(springs.growW));
  const top = useSpringTo(notch && y <= 1 ? 0 : size.r, pick(springs.growW));
  const ty = useSpringTo(y, pick(slide ? springs.follow : hidden ? springs.shrinkW : springs.growH));
  const ears = useSpringTo(notch && !hidden ? 1 : 0, pick(springs.growW));
  const earX = useTransform(w, (v) => v / 2);
  const earScale = useTransform([ears, ty], ([e, t]: number[]) => Math.max(0, Math.min(1, e)) * (t > 1.5 ? 0 : 1));

  // ── the eyes and the face behind them
  const eyes = eyesAt(mode, size, k, card, module, look, choosing);
  const fly = pick(springs.fly);
  const ex = useSpringTo(eyes.x, fly);
  const ey = useSpringTo(eyes.y, fly);
  const es = useSpringTo(eyes.s, fly);
  const face = useSpringTo(eyes.face, fly);
  const typingNow = mode === "expanded" && module === "type";
  useEffect(() => {
    if (!typingNow) return;
    const go = (mv: MotionValue<number>) => (v: number) => void animate(mv, v * k, reduce ? { duration: 0 } : springs.typing);
    const off = [typer.x.on("change", go(ex)), typer.y.on("change", go(ey)), typer.size.on("change", go(es))];
    return () => off.forEach((f) => f());
  }, [typingNow, k, reduce, ex, ey, es]);
  const faceOpacity = useTransform(face, [0, 26], [0, 1]);

  // ── light: time of day, album art, Claude
  const chosen = settings?.appearance.accent ?? "#8b5cf6";
  const base = chosen === "#8b5cf6" ? mixHex(chosen, PHASES[phase].tint, 0.5) : chosen;
  const claude = session && (mode !== "banner" || session.phase === "waiting") ? session.phase : null;
  const claudeOn = !!claude && (mode === "permit" || (mode === "expanded" ? module === "claude" : (mode === "collapsed" || mode === "hover") && live === "claude"));
  const ring = !claudeOn ? null : claude === "done" ? "#6ee7b7" : claude === "waiting" ? "#fbbf24" : claude === "failed" ? "#ef4444" : "#e08a5f";
  const tint =
    mode === "expanded" && module === "media" && accent
      ? accent
      : mode === "banner" && bannerAccent
        ? bannerAccent
        : (mode === "hover" || mode === "collapsed") && live === "media" && accent
          ? accent
          : null;
  const lastTint = useRef("#8b5cf6");
  if (tint) lastTint.current = tint;
  const music = mode === "expanded" && module === "media";
  const glowHex = ring ?? tint ?? base;
  const strength = (mode === "collapsed" ? 0.57 : mode === "hover" ? 0.78 : music ? 0.5 : 0.36) * glow * (notch ? 0.8 : 1);
  const spread = mode === "collapsed" ? 22 : music ? 52 : 32;

  // ── the eyes nod, lean and squash with the music
  const still = useStill();
  const nod = playing && !still && (settings?.personality.vibeToMusic ?? true);
  const vibe = useRef<HTMLDivElement>(null);
  useMusic(nod, (m) => {
    const el = vibe.current;
    if (!el) return;
    const y = m.nod * 3.1;
    const squash = Math.max(0, m.nod) * 0.13;
    el.style.transform = `translate3d(${(m.lean * 0.9).toFixed(2)}px, ${y.toFixed(2)}px, 0) rotate(${(m.lean * 3.2).toFixed(2)}deg) scale(${(1 + squash * 0.7).toFixed(3)}, ${(1 - squash).toFixed(3)})`;
  });
  useEffect(() => {
    if (!nod && vibe.current) vibe.current.style.transform = "";
  }, [nod]);

  // ── a soft light that follows the cursor over the open card
  const isle = useRef<HTMLDivElement>(null);
  const haloX = useMotionValue(50);
  const halo = useMotionTemplate`radial-gradient(ellipse at ${haloX}% 60%, var(--emission) 8%, transparent 70%)`;
  useEffect(() => {
    if (still || !visible || glow === 0) return;
    const update = () => {
      const gaze = useUi.getState().gaze;
      const rect = isle.current?.getBoundingClientRect();
      if (gaze && rect) haloX.set(50 + 39 * Math.tanh((gaze.x - rect.left - rect.width / 2) / 280));
    };
    update();
    return useUi.subscribe((s, prev) => { if (s.gaze !== prev.gaze) update(); });
  }, [haloX, still, visible, glow]);
  const lx = useMotionValue(0);
  const ly = useMotionValue(0);
  const light = useMotionTemplate`radial-gradient(260px circle at ${lx}px ${ly}px, var(--pointer-light), transparent 70%)`;

  // Scrolling on the compact pill never scrolls the page; on the volume bar it changes the volume.
  useEffect(() => {
    const el = isle.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      const m = useUi.getState().mode;
      if (m === "expanded") return;
      e.preventDefault();
      onPillWheel(e.deltaY);
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);

  // ── press, slide, squeeze, click
  const swallow = useRef(false);
  const down = (e: RPointerEvent) => {
    if (e.button !== 0) return;
    swallow.current = false;
    onPressStart();
    if ((e.target as HTMLElement).closest("button, input, textarea, .no-slide")) return;
    onSlideStart(e.clientX, e.clientY);
    const move = (ev: PointerEvent) => {
      if (onSlideMove(ev.clientY)) cancelPress();
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      if (onSlideEnd(ev.type === "pointercancel")) {
        swallow.current = true;
        consumeSuppressedClick();
        window.setTimeout(() => (swallow.current = false), 60);
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };

  const box: Box = { width: size.w / k, height: size.h / k, marginLeft: -size.w / k / 2, zoom: k };
  return (
    <div className="stage" data-accent="" style={{ ...themeStyle(chosen), opacity: visible && !dim ? 1 : 0, transitionDuration: dim ? "0.06s" : undefined }}>
      <motion.div className="edge-glint" initial={false} animate={{ opacity: hidden ? 0.75 : 0, scaleX: hidden ? 1 : 0.3 }} transition={springs.growW} style={{ background: session ? (ring ?? base) : unread > 0 ? "#c4b5fd" : base }} />
      <motion.div className="isle-pos" style={{ y: ty }}>
        <Particles halfWidth={size.w / 2} centerY={eyes.y} />
        <PillFx notch={notch}>
          {mode !== "expanded" && !hidden && visible && glow > 0 && <motion.div aria-hidden="true" className="island-halo" data-breathe={!still || undefined}
            style={{ width: w, height: h, borderRadius: r, background: halo, ["--emission" as string]: glowHex, ["--pulse" as string]: glow }} />}
          <motion.i className="ear ear--l" style={{ x: useTransform(earX, (v) => -v), scale: earScale }} />
          <motion.i className="ear ear--r" style={{ x: earX, scale: earScale }} />
          <Bubble kind={mode === "collapsed" || mode === "hover" ? second : null} x={useTransform(w, (v) => v / 2 + BUBBLE_GAP * k)} size={BUBBLE * k} height={size.h} notch={notch} />
          <AnimatePresence>
            {mode === "expanded" ? <Dock key="dock" h={h} k={k} eyes={!typingNow && !faceIn(module, card, look, choosing)} reduce={reduce} /> : null}
          </AnimatePresence>
          <motion.div
            ref={isle}
            className={`isle isle--${mode}${notch ? " isle--notch" : ""}${tucked ? " isle--tucked" : ""}`}
            style={{
              ["--pulse" as string]: glow,
              ["--emission" as string]: glowHex,
              width: w,
              height: h,
              borderTopLeftRadius: top,
              borderTopRightRadius: top,
              borderBottomLeftRadius: r,
              borderBottomRightRadius: r,
              boxShadow: hidden ? "none" : `0 0 ${spread}px ${rgba(glowHex, strength)}, 0 10px 30px rgba(0, 0, 0, 0.5)`,
              ["--ash-glass" as string]: notch ? 1 : glass,
            }}
            data-breathe={!still && !hidden && glow > 0 || undefined}
            onClick={() => {
              if (swallow.current) return;
              if (!consumeSuppressedClick()) onPillClick();
            }}
            onPointerDown={down}
            onPointerUp={onPressEnd}
            onPointerCancel={onPressEnd}
            onPointerLeave={onPressEnd}
            onPointerMove={(e) => {
              const b = isle.current?.getBoundingClientRect();
              if (b) {
                lx.set(e.clientX - b.left);
                ly.set(e.clientY - b.top);
              }
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              if (!(e.target as HTMLElement).closest("input, textarea")) api.openSettings().catch(() => {});
            }}
          >
            <div
              className="isle__tint"
              style={{
                opacity: tint ? 1 : 0,
                background: music
                  ? `radial-gradient(90% 130% at 12% 10%, ${rgba(mixHex(lastTint.current, "#ffffff", 0.08), 0.62)}, transparent 70%), linear-gradient(115deg, ${rgba(mixHex(lastTint.current, "#0a0a0f", 0.35), 0.95)}, ${rgba(mixHex(lastTint.current, "#1e1b4b", 0.62), 0.95)})`
                  : `radial-gradient(120% 160% at 14% -10%, ${rgba(lastTint.current, 0.26)}, transparent 64%)`,
              }}
            />
            {!still && glow > 0 ? <motion.div className="isle__light" style={{ background: light }} /> : null}
            <div className="isle__rim" style={{ ["--ring" as string]: ring ?? "transparent" }} data-ring={ring ? (claude === "working" && !still ? "run" : "on") : undefined} />

            {mode === "collapsed" && <IslandReadouts scale={k} width={settings?.appearance.islandWidth ?? 228} />}
            <AnimatePresence initial={false}>
              {mode === "collapsed" && live && <LiveLine key={`live-${live}`} kind={live} box={box} />}
              {mode === "hover" && <HoverLine key="hover" box={box} />}
              {mode === "hud" && <Hud key="hud" box={box} />}
              {mode === "banner" && <BannerContent key={`banner-${bannerId}`} box={box} />}
              {mode === "permit" && <PermitContent key="permit" box={box} />}
              {mode === "reply" && <ReplyContent key="reply" box={box} />}
              {mode === "catch" && <CatchContent key="catch" box={box} />}
              {mode === "expanded" && <ExpandedCard key="card" box={box} />}
              {mode === "collapsed" && unread > 0 && live !== "claude" && (
                <motion.span key="unread" className="isle__unread" style={{ left: 11 * k }} initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }} transition={springs.touch} />
              )}
            </AnimatePresence>
          </motion.div>
          {/* Above the island, so they can leave it: to the bar and back. */}
          <motion.div className="face" style={{ x: ex, y: ey, width: face, height: face, opacity: faceOpacity }} />
          <motion.div className="eyes-slot" style={{ x: ex, y: ey, scale: es }}>
            <div ref={vibe} className={nod ? "eyes-vibe is-vibing" : "eyes-vibe"}>
              <Eyes />
            </div>
          </motion.div>
          <MusicBorder
            on={playing && !still && !hidden && !ring && !full && mode !== "permit" && mode !== "catch"}
            color={accent ?? chosen}
            w={w}
            h={h}
            top={top}
            bottom={r}
            notch={notch}
            reach={mode === "collapsed" ? 7.5 : 11}
            glow={glow}
          />
          <AnimatePresence>
            {slide ? (
              <motion.div
                key="hint"
                className="slide-hint"
                style={{ top: size.h + 10 }}
                initial={{ opacity: 0, y: -6, scale: 0.94 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                transition={springs.touch}
              >
                <span key={slide.zone}>{ZONE_HINT[slide.zone]}</span>
              </motion.div>
            ) : null}
          </AnimatePresence>
        </PillFx>
      </motion.div>
    </div>
  );
}
