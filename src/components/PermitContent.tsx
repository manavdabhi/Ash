// "Claude wants to run a command": the island opens by itself to ask.

import { motion } from "motion/react";
import { blurIn } from "@/lib/springs";
import { pendingPermission } from "@/overlay/controller";
import { useData } from "@/store/data";
import type { Box } from "./box";
import { PermitButtons } from "./ui/PermitButtons";

export function PermitContent({ box }: { box: Box }) {
  const reduce = useData((s) => s.settings?.appearance.reduceMotion ?? false);
  useData((s) => s.claude);
  const p = pendingPermission();
  return (
    <motion.div className="in permit" style={box} {...blurIn(reduce, { delay: 0.05, y: 6 })}>
      {p ? (
        <>
          <header>
            <b>{p.permission.title}</b>
            <small>{p.session.project}</small>
          </header>
          <code className="permit__what" title={p.permission.detail}>
            {p.permission.title.includes("command") ? <i>$</i> : null}
            {p.permission.detail}
          </code>
          <PermitButtons key={p.permission.id} p={p.permission} />
        </>
      ) : null}
    </motion.div>
  );
}
