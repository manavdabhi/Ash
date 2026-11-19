// The expanded card: header (eyes + title), the module area and the bottom
// dock. Swipe/scroll sideways, use ← → / 1–7, or click the dock to switch.
//
// Switching works like the reference island: the old card fades out into a
// soft blur in a couple of frames, the island resizes to the new card's own
// size, and the new card fades in from a blur (a hint of direction remains).

import { AnimatePresence, motion } from "motion/react";
import { Settings2 } from "lucide-react";
import { useRef, type WheelEvent } from "react";
import { api } from "@/lib/backend";
import { blurIn, content, fadeIn, fadeOut } from "@/lib/springs";
import { useData } from "@/store/data";
import { stepModule } from "@/overlay/controller";
import { useUi, type ModuleId } from "@/store/ui";
import { ActivityCard } from "../modules/ActivityCard";
import { InboxCard } from "../modules/InboxCard";
import { MediaCard } from "../modules/MediaCard";
import { SalahCard } from "../modules/SalahCard";
import { ShelfCard } from "../modules/ShelfCard";
import { SystemCard } from "../modules/SystemCard";
import { TodayCard } from "../modules/TodayCard";
import { Dock, MODULE_META } from "./Dock";
import { useCardSubtitle } from "./useCardSubtitle";

const VIEWS: Record<ModuleId, () => React.ReactElement> = {
  today: TodayCard,
  inbox: InboxCard,
  activity: ActivityCard,
  media: MediaCard,
  shelf: ShelfCard,
  salah: SalahCard,
  system: SystemCard,
};

const through = {
  enter: (dir: number) => ({ opacity: 0, x: dir * 10, scale: 0.98, filter: "blur(6px)" }),
  center: {
    opacity: 1,
    x: 0,
    scale: 1,
    filter: "blur(0px)",
    transition: { default: fadeIn, x: content, scale: content },
    transitionEnd: { filter: "none" },
  },
  exit: (dir: number) => ({ opacity: 0, x: dir * -6, scale: 0.99, filter: "blur(4px)", transition: fadeOut }),
};

const fadeOnly = {
  enter: { opacity: 0 },
  center: { opacity: 1, transition: { duration: 0.12 } },
  exit: { opacity: 0, transition: { duration: 0.06 } },
};

export function ExpandedCard() {
  const module = useUi((s) => s.module);
  const direction = useUi((s) => s.direction);
  const subtitle = useCardSubtitle(module);
  const View = VIEWS[module];
  const reduce = useData((s) => s.settings?.appearance.reduceMotion ?? false);
  const wheel = useRef({ acc: 0, lockedUntil: 0 });

  const onWheel = (e: WheelEvent) => {
    const w = wheel.current;
    const now = performance.now();
    const horizontal = Math.abs(e.deltaX) > Math.abs(e.deltaY);
    const delta = horizontal ? e.deltaX : e.shiftKey ? e.deltaY : 0;
    if (!delta || now < w.lockedUntil) return;
    w.acc += delta;
    if (Math.abs(w.acc) > 60) {
      stepModule(w.acc > 0 ? 1 : -1);
      w.acc = 0;
      w.lockedUntil = now + 420;
    }
  };

  return (
    <motion.div
      layout="position"
      className="card"
      {...blurIn(reduce, { delay: 0.02, scale: 0.96, blur: 8 })}
      onClick={(e) => e.stopPropagation()}
      onWheel={onWheel}
    >
      <header className="card__head">
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.div
            key={module}
            className="card__title"
            {...blurIn(reduce, { y: 4, scale: 1, blur: 4 })}
          >
            <span>{MODULE_META[module].label}</span>
            {subtitle ? <small>{subtitle}</small> : null}
          </motion.div>
        </AnimatePresence>
        <button className="icon-btn" title="Settings (or right-click the pill)" onClick={() => api.openSettings()}>
          <Settings2 size={16} />
        </button>
      </header>

      <div className="card__body">
        <AnimatePresence custom={direction} initial={false} mode="wait">
          <motion.div
            key={module}
            className="card__page"
            custom={direction}
            variants={reduce ? fadeOnly : through}
            initial="enter"
            animate="center"
            exit="exit"
          >
            <View />
          </motion.div>
        </AnimatePresence>
      </div>

      <Dock />
    </motion.div>
  );
}
