// Shown while something is dragged over the pill: it opens wide to catch it.

import { Check, FileDown, Image, Link2, Type } from "lucide-react";
import { motion } from "motion/react";
import { content } from "@/lib/springs";
import { useUi } from "@/store/ui";

export function CatchContent() {
  const drag = useUi((s) => s.drag);
  const kinds = drag?.kinds ?? [];
  const caught = drag?.caught ?? 0;
  const Icon = caught > 0 ? Check : kinds.includes("files") ? FileDown : kinds.includes("image") ? Image : kinds.includes("link") ? Link2 : Type;
  const label =
    caught > 0
      ? `Caught ${caught} ${caught === 1 ? "item" : "items"}`
      : kinds.includes("files")
        ? "Drop to keep on the shelf"
        : kinds.includes("image")
          ? "Drop the image here"
          : kinds.includes("link")
            ? "Drop the link here"
            : "Drop the text here";
  return (
    <motion.div
      layout="position"
      className={`catch${caught > 0 ? " catch--done" : ""}`}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0, transition: { ...content, delay: 0.05 } }}
      exit={{ opacity: 0, transition: { duration: 0.1 } }}
    >
      <Icon size={16} strokeWidth={2.2} />
      <span>{label}</span>
    </motion.div>
  );
}
