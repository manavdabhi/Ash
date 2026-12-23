// A tiny equaliser beside the eyes while music plays: the bars jump on the
// beat (see lib/beat.ts) and stand still in between, and while saving power.

import { motion } from "motion/react";
import { bars, useBeat, useCalm } from "@/lib/beat";
import { mixHex } from "@/lib/format";
import { useData } from "@/store/data";

export function Equalizer({ inline = false }: { inline?: boolean }) {
  const accent = useData((s) => s.media.accent);
  const playing = useData((s) => s.media.playing);
  const calm = useCalm();
  const heights = bars(useBeat(playing && !calm));
  const color = accent ? mixHex("#a78bfa", accent, 0.45) : "#a78bfa";
  return (
    <motion.div
      className={inline ? "eq eq--inline" : "eq"}
      initial={{ opacity: 0, scale: 0.6 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.6 }}
      transition={{ type: "spring", stiffness: 500, damping: 32 }}
      style={{ ["--eq" as string]: color }}
      data-paused={!playing}
    >
      {heights.map((h, i) => (
        <span key={i} style={{ transform: `scaleY(${playing ? h.toFixed(2) : 0.3})` }} />
      ))}
    </motion.div>
  );
}
