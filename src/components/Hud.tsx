import { motion } from "motion/react";
import { blurIn } from "@/lib/springs";
import { useData } from "@/store/data";
import type { Box } from "./box";
import { VolumeBar } from "./ui/VolumeBar";

export function Hud({ box }: { box: Box }) {
  const reduce = useData((s) => s.settings?.appearance.reduceMotion ?? false);
  return (
    <motion.div className="in hud" style={box} {...blurIn(reduce, { delay: 0.02, scale: 0.96 })}>
      <VolumeBar />
    </motion.div>
  );
}
