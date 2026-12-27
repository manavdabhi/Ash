// The open card. Swipe or shift-scroll sideways, use ← → or 1–9, or click a
// tab in the bar below to switch: the old
// card fades out, the island resizes, the new one fades in.

import { AnimatePresence, motion } from "motion/react";
import { lazy, Suspense, useRef, type WheelEvent } from "react";
import { blurIn, content, fadeIn, fadeOut } from "@/lib/springs";
import { stepModule } from "@/overlay/controller";
import { cardSize, PAD } from "@/overlay/layout";
import { useData } from "@/store/data";
import { useUi, type ModuleId } from "@/store/ui";
import type { Box } from "../box";
import { ActivityCard } from "../modules/ActivityCard";
import { AppsCard } from "../modules/AppsCard";
import { AskCard } from "../modules/AskCard";
import { CalendarCard } from "../modules/CalendarCard";
import { ClaudeCard } from "../modules/ClaudeCard";
import { ClipsCard } from "../modules/ClipsCard";
import { DevicesCard } from "../modules/DevicesCard";
import { HomeCard } from "../modules/HomeCard";
import { InboxCard } from "../modules/InboxCard";
import { MediaCard } from "../modules/MediaCard";
import { ShelfCard } from "../modules/ShelfCard";
import { SystemCard } from "../modules/SystemCard";
import { TypeCard } from "../modules/TypeCard";
import { VideoCard } from "../modules/VideoCard";

// Large, and not used every day: loaded the first time you open them.
const BoardCard = lazy(() => import("../modules/BoardCard").then((m) => ({ default: m.BoardCard })));
const FilesCard = lazy(() => import("../modules/FilesCard").then((m) => ({ default: m.FilesCard })));

const VIEWS: Record<ModuleId, React.ComponentType> = {
  home: HomeCard,
  claude: ClaudeCard,
  media: MediaCard,
  ask: AskCard,
  inbox: InboxCard,
  calendar: CalendarCard,
  shelf: ShelfCard,
  clips: ClipsCard,
  type: TypeCard,
  board: BoardCard,
  apps: AppsCard,
  files: FilesCard,
  video: VideoCard,
  activity: ActivityCard,
  devices: DevicesCard,
  system: SystemCard,
};

const through = {
  enter: (dir: number) => ({ opacity: 0, x: dir * 18, scale: 0.97 }),
  center: {
    opacity: 1,
    x: 0,
    scale: 1,
    transition: { default: fadeIn, x: content, scale: content },
  },
  exit: (dir: number) => ({ opacity: 0, x: dir * -12, scale: 0.98, transition: fadeOut }),
};

const fadeOnly = {
  enter: { opacity: 0 },
  center: { opacity: 1, transition: { duration: 0.12 } },
  exit: { opacity: 0, transition: { duration: 0.06 } },
};

export function ExpandedCard({ box }: { box: Box }) {
  const module = useUi((s) => s.module);
  const direction = useUi((s) => s.direction);
  const heights = useUi((s) => s.cardHeights);
  const reduce = useData((s) => s.settings?.appearance.reduceMotion ?? false);
  const music = useUi((s) => s.music);
  const win = useUi((s) => s.win);
  const full = useUi((s) => s.full);
  const View = VIEWS[module];
  const wheel = useRef({ acc: 0, lockedUntil: 0 });

  const onWheel = (e: WheelEvent) => {
    const w = wheel.current;
    const now = performance.now();
    // Rows that scroll sideways keep the wheel to themselves.
    if ((e.target as HTMLElement).closest(".hscroll")) return;
    const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.shiftKey ? e.deltaY : 0;
    if (!delta || now < w.lockedUntil) return;
    w.acc += delta;
    if (Math.abs(w.acc) > 60) {
      stepModule(w.acc > 0 ? 1 : -1);
      w.acc = 0;
      w.lockedUntil = now + 420;
    }
  };

  return (
    <motion.div className="in card" style={box} {...blurIn(reduce, { delay: 0.03, scale: 0.95, blur: 0 })} onClick={(e) => e.stopPropagation()} onWheel={onWheel}>
      <div className="card__body">
        <AnimatePresence custom={direction} initial={false} mode="wait">
          <motion.div
            key={module}
            className={`card__page page--${module}`}
            // Laid out for this card's size even while the island is still another's.
            style={{ height: cardSize(module, { heights, music, win, scale: box.zoom, full }).h - PAD * 2 }}
            custom={direction}
            variants={reduce ? fadeOnly : through}
            initial="enter"
            animate="center"
            exit="exit"
          >
            <Suspense fallback={null}>
              <View />
            </Suspense>
          </motion.div>
        </AnimatePresence>
      </div>
    </motion.div>
  );
}
