// "Claude wants to run a command": the island opens by itself to ask.

import { motion } from "motion/react";
import { blurIn } from "@/lib/springs";
import { isLong, pendingAsk } from "@/overlay/asks";
import { useData } from "@/store/data";
import type { Box } from "./box";
import { AppIcon } from "./ui/AppIcon";
import { PermitButtons } from "./ui/PermitButtons";

export function PermitContent({ box }: { box: Box }) {
  const reduce = useData((s) => s.settings?.appearance.reduceMotion ?? false);
  useData((s) => s.claude);
  useData((s) => s.apps);
  const ask = pendingAsk();
  return (
    <motion.div className={`in permit${ask && isLong(ask) ? " permit--tall" : ""}`} style={box} {...blurIn(reduce, { delay: 0.05, y: 6 })}>
      {ask ? (
        <>
          <header>
            <b title={ask.title}>{ask.title}</b>
            <small>
              {ask.app ? <AppIcon app={ask.app} size={14} /> : null}
              {ask.from}
            </small>
          </header>
          <code className="permit__what" title={ask.detail}>
            {!ask.app && ask.title.includes("command") ? <i>$</i> : null}
            {ask.detail}
          </code>
          <PermitButtons key={ask.key} ask={ask} />
        </>
      ) : null}
    </motion.div>
  );
}
