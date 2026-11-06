// A tiny equaliser beside the eyes while music plays. Pure CSS transform
// animation (compositor-only), paused when nothing is playing.

import { motion } from "motion/react";
import { mixHex } from "@/lib/format";
import { useData } from "@/store/data";

export function Equalizer({ inline = false }: { inline?: boolean }) {
  const accent = useData((s) => s.media.accent);
  const playing = useData((s) => s.media.playing);
  const color = accent ? mixHex("#a78bfa", accent, 0.45) : "#a78bfa";
  return (
    <motion.div
      layout="position"
      className={inline ? "eq eq--inline" : "eq"}
      initial={{ opacity: 0, scale: 0.6 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.6 }}
      transition={{ type: "spring", stiffness: 500, damping: 32 }}
      style={{ ["--eq" as string]: color }}
      data-paused={!playing}
    >
      <span />
      <span />
      <span />
      <span />
    </motion.div>
  );
}
