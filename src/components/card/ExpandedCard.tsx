// The expanded card: header (eyes + title), a horizontally paged module area,
// and the bottom dock. Swipe/scroll sideways or use ← → / 1–7 to switch.

import { AnimatePresence, motion } from "motion/react";
import { Settings2 } from "lucide-react";
import { useRef, type WheelEvent } from "react";
import { api } from "@/lib/backend";
import { content, pager } from "@/lib/springs";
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

const slide = {
  enter: (dir: number) => ({ x: dir * 48, opacity: 0 }),
  center: { x: 0, opacity: 1 },
  exit: (dir: number) => ({ x: dir * -48, opacity: 0 }),
};

export function ExpandedCard() {
  const module = useUi((s) => s.module);
  const direction = useUi((s) => s.direction);
  const subtitle = useCardSubtitle(module);
  const View = VIEWS[module];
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
      initial={{ opacity: 0 }}
      animate={{ opacity: 1, transition: { ...content, delay: 0.08 } }}
      exit={{ opacity: 0, transition: { duration: 0.08 } }}
      onClick={(e) => e.stopPropagation()}
      onWheel={onWheel}
    >
      <header className="card__head">
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.div
            key={module}
            className="card__title"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={content}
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
        <AnimatePresence custom={direction} initial={false} mode="popLayout">
          <motion.div
            key={module}
            className="card__page"
            custom={direction}
            variants={slide}
            initial="enter"
            animate="center"
            exit="exit"
            transition={pager}
          >
            <View />
          </motion.div>
        </AnimatePresence>
      </div>

      <Dock />
    </motion.div>
  );
}
