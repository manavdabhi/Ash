// The pill: one element that morphs (size + corner radius, via Motion's
// transform-based layout animation) between every state: collapsed, hover,
// banner, catch and the expanded card. Content cross-fades inside it.

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, type CSSProperties } from "react";
import { api } from "@/lib/backend";
import { mixHex, rgba } from "@/lib/format";
import * as springs from "@/lib/springs";
import { cardSize, isRichBanner, sizeFor, type Size } from "@/overlay/layout";
import { onPillClick, onPillWheel } from "@/overlay/controller";
import { PHASES } from "@/personality/ambient";
import { consumeSuppressedClick, glanceWithWheel, onPressEnd, onPressStart } from "@/personality/director";
import { usePersonality } from "@/personality/store";
import { useData } from "@/store/data";
import { useUi, type Mode } from "@/store/ui";
import { BannerContent } from "./BannerContent";
import { CatchContent } from "./CatchContent";
import { ExpandedCard } from "./card/ExpandedCard";
import { Equalizer } from "./Equalizer";
import { Eyes } from "./eyes/Eyes";
import { HoverLine } from "./HoverLine";
import { Particles, PillFx } from "./PillFx";
import { TimerChip } from "./ui/timer";

/** Where the eyes sit (centre point, px from the pill's top-left) and how big. */
function eyesPlacement(mode: Mode, size: Size, playing: boolean, scale: number) {
  switch (mode) {
    case "hover":
      return { x: 34 * scale, y: size.h / 2, s: 1 };
    case "banner":
      return { x: 38 * scale, y: size.h / 2, s: 1.08 };
    case "catch":
      return { x: size.w / 2, y: 30 * scale, s: 1.18 };
    case "expanded":
      return { x: 44 * scale, y: 30 * scale, s: 1.12 };
    default:
      return { x: size.w / 2 - (playing ? 10 * scale : 0), y: size.h / 2, s: 1 };
  }
}

export function Pill() {
  const mode = useUi((s) => s.mode);
  const bannerId = useUi((s) => s.banner?.id ?? 0);
  const settings = useData((s) => s.settings);
  const playing = useData((s) => s.media.playing);
  const timerActive = useData((s) => s.timer.active);
  const wide = playing || timerActive;
  const accent = useData((s) => s.media.accent);
  const bannerAccent = useUi((s) => s.banner?.accent ?? null);
  const rich = useUi((s) => isRichBanner(s.banner));
  const module = useUi((s) => s.module);
  const cardH = useUi((s) => s.cardHeights[s.module]);
  const unread = useData((s) => s.unread);
  const visible = useData((s) => s.visible);
  const phase = usePersonality((s) => s.phase);
  const vibeSetting = useData((s) => s.settings?.personality.vibeToMusic ?? true);

  const scale = settings?.appearance.pillScale ?? 1;
  const offsetY = settings?.general.offsetY ?? 8;
  const reduce = settings?.appearance.reduceMotion ?? false;
  const glowIntensity = settings?.appearance.glowIntensity ?? 1;
  const glass = settings?.appearance.glassOpacity ?? 0.92;

  const size = sizeFor(mode, scale, wide, rich, cardSize(module, cardH ? { [module]: cardH } : undefined));

  // A wash of colour behind the content: the album art on the Media card,
  // the app's colour on a message banner (theme stays black and purple).
  const tintColor =
    mode === "expanded" && module === "media" && accent
      ? accent
      : mode === "banner" && bannerAccent && rich
        ? bannerAccent
        : mode === "hover" && playing && accent && !timerActive
          ? accent
          : null;
  const lastTint = useRef<string>("#8b5cf6");
  if (tintColor) lastTint.current = tintColor;
  const tintStrength = mode === "expanded" ? 0.34 : 0.2;
  const transition = reduce
    ? springs.reduced
    : mode === "collapsed"
      ? springs.settle
      : mode === "hover"
        ? springs.hover
        : springs.morph;

  // Glow: purple tinted by the time of day, nudged towards the album art
  // while music plays, or the banner's accent (red only for a real battery alert).
  const base = mixHex("#8b5cf6", PHASES[phase].tint, 0.5);
  const tint =
    mode === "banner" && bannerAccent ? bannerAccent : playing && accent ? mixHex(base, accent, 0.35) : base;
  const strength = (mode === "collapsed" ? 0.26 : mode === "hover" ? 0.5 : 0.42) * glowIntensity;
  const spread = mode === "collapsed" ? 16 : mode === "hover" ? 30 : 34;

  const style: CSSProperties = {
    width: size.w,
    height: size.h,
    borderRadius: size.r,
    boxShadow: `0 0 ${spread}px ${rgba(tint, strength)}, 0 10px 30px rgba(0, 0, 0, 0.5)`,
    ["--ash-glass" as string]: glass,
  };

  const eyes = eyesPlacement(mode, size, wide, scale);
  const pillRef = useRef<HTMLDivElement>(null);
  const vibing = vibeSetting && playing && !reduce && (mode === "collapsed" || mode === "hover");

  // Scrolling on the compact pill moves its gaze (and tickles it); inside the
  // card it switches modules (handled there). Never scroll the page.
  useEffect(() => {
    const el = pillRef.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const m = useUi.getState().mode;
      if (m !== "expanded" && m !== "catch") {
        onPillWheel(e.deltaY);
        glanceWithWheel(e.deltaY);
      }
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);

  return (
    <div className="stage" style={{ paddingTop: offsetY, opacity: visible ? 1 : 0 }}>
      <Particles halfWidth={size.w / 2} centerY={offsetY + size.h / 2} />
      <PillFx>
      <motion.div
        ref={pillRef}
        layout
        transition={transition}
        className={`pill pill--${mode}`}
        style={style}
        onClick={() => {
          if (!consumeSuppressedClick()) onPillClick();
        }}
        onPointerDown={(e) => e.button === 0 && onPressStart()}
        onPointerUp={onPressEnd}
        onPointerCancel={onPressEnd}
        onPointerLeave={onPressEnd}
        onContextMenu={(e) => {
          e.preventDefault();
          api.openSettings().catch(() => {});
        }}
      >
        <div
          className="pill__tint"
          style={{
            opacity: tintColor ? 1 : 0,
            background: `radial-gradient(120% 150% at 16% -10%, ${rgba(lastTint.current, tintStrength)}, transparent 62%), radial-gradient(90% 120% at 100% 110%, ${rgba(mixHex(lastTint.current, "#8b5cf6", 0.5), tintStrength * 0.45)}, transparent 70%)`,
          }}
        />
        <div className="pill__rim" />
        <AnimatePresence>
          {mode === "hover" && !reduce && (
            <motion.div
              key="sweep"
              className="pill__sweep"
              initial={{ x: "-110%", opacity: 0 }}
              animate={{ x: "110%", opacity: [0, 1, 0] }}
              exit={{ opacity: 0 }}
              transition={{ x: { type: "spring", stiffness: 60, damping: 16 }, opacity: { duration: 0.9 } }}
            />
          )}
        </AnimatePresence>

        <motion.div
          layout
          transition={transition}
          className="eyes-slot"
          style={{ left: eyes.x - 36, top: eyes.y - 17 }}
        >
          <motion.div animate={{ scale: eyes.s * scale }} transition={transition}>
            <div className={vibing ? "eyes-vibe is-vibing" : "eyes-vibe"}>
              <Eyes />
            </div>
          </motion.div>
        </motion.div>

        <AnimatePresence initial={false} mode="popLayout">
          {mode === "collapsed" && timerActive && <TimerChip key="timer" />}
          {mode === "collapsed" && playing && !timerActive && <Equalizer key="eq" />}
          {mode === "collapsed" && unread > 0 && (
            <motion.span
              key="unread"
              className="pill__unread"
              initial={{ scale: 0, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0, opacity: 0 }}
              transition={springs.hover}
              title={`${unread} unread`}
            />
          )}
          {mode === "hover" && <HoverLine key="hover" />}
          {mode === "banner" && <BannerContent key={`banner-${bannerId}`} />}
          {mode === "catch" && <CatchContent key="catch" />}
          {mode === "expanded" && <ExpandedCard key="card" />}
        </AnimatePresence>
      </motion.div>
      </PillFx>
    </div>
  );
}
