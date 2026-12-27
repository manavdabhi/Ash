// The resting island while something is going on: a bit of it on the left, a
// bit on the right, the eyes in the middle.

import { motion } from "motion/react";
import { blurIn } from "@/lib/springs";
import type { LiveKind } from "@/overlay/layout";
import { liveSession } from "@/overlay/live";
import { useData } from "@/store/data";
import type { Box } from "./box";
import { Equalizer } from "./Equalizer";
import { ClaudeMark, Elapsed } from "./ui/ClaudeMark";

function ClaudeLive() {
  const s = useData((d) => liveSession(d));
  if (!s) return null;
  const word =
    s.phase === "waiting" ? "Needs you" : s.phase === "done" ? "Done" : s.phase === "failed" ? "Stopped" : { think: "Thinking", read: "Reading", edit: "Editing", run: "Running" }[s.step];
  return (
    <>
      <ClaudeMark size={15} spin={s.phase === "working"} />
      <b key={word} className="live__word">
        {word}
      </b>
      <Elapsed session={s} className="live__end" />
    </>
  );
}

function MediaLive() {
  const art = useData((d) => d.media.art);
  return (
    <>
      {art ? <img className="live__art" src={art} alt="" /> : <span className="line__dot" />}
      <span className="live__end">
        <Equalizer inline />
      </span>
    </>
  );
}

export function LiveLine({ kind, box }: { kind: Exclude<LiveKind, null>; box: Box }) {
  const reduce = useData((s) => s.settings?.appearance.reduceMotion ?? false);
  return (
    <motion.div className="in live" style={box} {...blurIn(reduce, { delay: 0.04, scale: 0.94, blur: 4 })}>
      {kind === "claude" ? <ClaudeLive /> : <MediaLive />}
    </motion.div>
  );
}
