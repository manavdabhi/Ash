// A second thing going on gets its own bubble: it buds off the island's side
// and slips back in when it's over. Click it to open that card.

import { AnimatePresence, motion, type MotionValue } from "motion/react";
import type { LiveKind } from "@/overlay/layout";
import { onBubbleClick } from "@/overlay/controller";
import { useData } from "@/store/data";
import { Equalizer } from "./Equalizer";
import { ClaudeMark } from "./ui/ClaudeMark";
import { TimerRing, useTimerRemaining } from "./ui/timer";

function Ring() {
  const t = useData((d) => d.timer);
  const left = useTimerRemaining(5000);
  return <TimerRing progress={t.totalMs ? 1 - left / t.totalMs : 0} size={17} stroke={3} paused={t.paused} />;
}

export function Bubble({ kind, x, size, height, notch }: { kind: LiveKind; x: MotionValue<number>; size: number; height: number; notch: boolean }) {
  return (
    <motion.div className="bubble-pos" style={{ x, top: notch ? 5 : (height - size) / 2 }}>
      <AnimatePresence>
        {kind ? (
          <motion.button
            key={kind}
            className="bubble"
            style={{ width: size, height: size }}
            initial={{ x: -size * 1.2, scale: 0.4, opacity: 0 }}
            animate={{ x: 0, scale: 1, opacity: 1 }}
            exit={{ x: -size * 1.2, scale: 0.4, opacity: 0 }}
            transition={{ type: "spring", stiffness: 420, damping: 24 }}
            whileHover={{ scale: 1.12 }}
            whileTap={{ scale: 0.92 }}
            onClick={onBubbleClick}
            title={kind === "timer" ? "Focus" : kind === "media" ? "Music" : "Claude"}
          >
            {kind === "timer" ? <Ring /> : kind === "media" ? <Equalizer inline /> : <ClaudeMark size={15} spin />}
          </motion.button>
        ) : null}
      </AnimatePresence>
    </motion.div>
  );
}
