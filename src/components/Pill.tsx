// The pill: one element that morphs (size + corner radius, via Motion's
// transform-based layout animation) between every state: collapsed, hover,
// banner, catch and the expanded card. Content cross-fades inside it.

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, type CSSProperties } from "react";
import { api } from "@/lib/backend";
import { mixHex, rgba } from "@/lib/format";
import * as springs from "@/lib/springs";
import { sizeFor, type Size } from "@/overlay/layout";
import { onPillClick } from "@/overlay/controller";
import { useData } from "@/store/data";
import { useUi, type Mode } from "@/store/ui";
import { BannerContent } from "./BannerContent";
import { CatchContent } from "./CatchContent";
import { ExpandedCard } from "./card/ExpandedCard";
import { Equalizer } from "./Equalizer";
import { Eyes } from "./eyes/Eyes";
import { HoverLine } from "./HoverLine";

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
  const accent = useData((s) => s.media.accent);
  const bannerAccent = useUi((s) => s.banner?.accent ?? null);
  const visible = useData((s) => s.visible);

  const scale = settings?.appearance.pillScale ?? 1;
  const offsetY = settings?.general.offsetY ?? 8;
  const reduce = settings?.appearance.reduceMotion ?? false;
  const glowIntensity = settings?.appearance.glowIntensity ?? 1;
  const glass = settings?.appearance.glassOpacity ?? 0.92;

  const size = sizeFor(mode, scale, playing);
  const transition = reduce
    ? springs.reduced
    : mode === "collapsed"
      ? springs.settle
      : mode === "hover"
        ? springs.hover
        : springs.morph;

  // Glow: purple, nudged towards the album art while music plays, or the
  // banner's accent (e.g. red only for a real battery alert).
  const base = "#8b5cf6";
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

  const eyes = eyesPlacement(mode, size, playing, scale);
  const pillRef = useRef<HTMLDivElement>(null);

  // Horizontal swipe / scroll inside the card switches modules (handled in the card);
  // keep the wheel from scrolling the page.
  useEffect(() => {
    const el = pillRef.current;
    if (!el) return;
    const stop = (e: WheelEvent) => e.preventDefault();
    el.addEventListener("wheel", stop, { passive: false });
    return () => el.removeEventListener("wheel", stop);
  }, []);

  return (
    <div className="stage" style={{ paddingTop: offsetY, opacity: visible ? 1 : 0 }}>
      <motion.div
        ref={pillRef}
        layout
        transition={transition}
        className={`pill pill--${mode}`}
        style={style}
        onClick={onPillClick}
        onContextMenu={(e) => {
          e.preventDefault();
          api.openSettings().catch(() => {});
        }}
      >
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
          style={{ left: eyes.x - 28, top: eyes.y - 13 }}
        >
          <motion.div animate={{ scale: eyes.s * scale }} transition={transition}>
            <Eyes />
          </motion.div>
        </motion.div>

        <AnimatePresence initial={false} mode="popLayout">
          {mode === "collapsed" && playing && <Equalizer key="eq" />}
          {mode === "hover" && <HoverLine key="hover" />}
          {mode === "banner" && <BannerContent key={`banner-${bannerId}`} />}
          {mode === "catch" && <CatchContent key="catch" />}
          {mode === "expanded" && <ExpandedCard key="card" />}
        </AnimatePresence>
      </motion.div>
    </div>
  );
}
