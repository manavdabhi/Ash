// Shown while something is dragged over the pill: it opens wide to catch it.

import type { Box } from "./box";
import { Check, FileDown, Image, Link2, Type } from "lucide-react";
import { motion } from "motion/react";
import { blurIn } from "@/lib/springs";
import { useData } from "@/store/data";
import { useUi } from "@/store/ui";

export function CatchContent({ box }: { box: Box }) {
  const drag = useUi((s) => s.drag);
  const reduce = useData((s) => s.settings?.appearance.reduceMotion ?? false);
  const kinds = drag?.kinds ?? [];
  const caught = drag?.caught ?? 0;
  const Icon = caught > 0 ? Check : kinds.includes("files") ? FileDown : kinds.includes("image") ? Image : kinds.includes("link") ? Link2 : Type;
  const label =
    caught > 0
      ? caught === 1 ? "Got it" : `Got all ${caught}`
      : kinds.includes("files")
        ? "Let go, I’ll take it"
        : kinds.includes("image")
          ? "Drop the image here"
          : kinds.includes("link")
            ? "Drop the link here"
            : "Drop the text here";
  return (
    <motion.div
      style={box}
      className={`in catch${caught > 0 ? " catch--done" : ""}`}
      {...blurIn(reduce, { delay: 0.03, y: 5 })}
    >
      <Icon size={16} strokeWidth={2.2} />
      <span>{label}</span>
    </motion.div>
  );
}
