// A tiny equaliser beside the eyes: its bars follow what's really playing.

import { motion } from "motion/react";
import { useEffect, useRef } from "react";
import { mixHex } from "@/lib/format";
import { useMusic, useStill } from "@/lib/music";
import { useData } from "@/store/data";

export function Equalizer({ inline = false }: { inline?: boolean }) {
  const accent = useData((s) => s.media.accent);
  const playing = useData((s) => s.media.playing);
  const still = useStill();
  const color = accent ? mixHex("#a78bfa", accent, 0.45) : "#a78bfa";
  return (
    <motion.div
      className={inline ? "eq eq--inline" : "eq"}
      initial={{ opacity: 0, scale: 0.6 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.6 }}
      transition={{ type: "spring", stiffness: 500, damping: 32 }}
      style={{ ["--eq" as string]: color }}
    >
      <Bars n={4} on={playing && !still} />
    </motion.div>
  );
}

/** `n` bars on a common ground, low notes left. */
export function Bars({ n, on }: { n: number; on: boolean }) {
  const bars = useRef<(HTMLSpanElement | null)[]>([]);
  useMusic(on, (m) => {
    for (let i = 0; i < n; i++) {
      const el = bars.current[i];
      if (el) el.style.transform = `scaleY(${m.bar(i, n).toFixed(3)})`;
    }
  });
  // Off, the stylesheet's own value applies: the bars sink to rest.
  useEffect(() => {
    if (!on) bars.current.forEach((el) => el && (el.style.transform = ""));
  }, [on]);
  return Array.from({ length: n }, (_, i) => (
    <span key={i} ref={(el) => void (bars.current[i] = el)} className={on ? undefined : "is-off"} />
  ));
}
