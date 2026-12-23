// Music: album art, live progress, controls, and lyrics that follow along.
// Works with anything Windows' media controls see (Spotify, browsers, VLC…).

import { Music2, Pause, Play, SkipBack, SkipForward } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useRef } from "react";
import { api } from "@/lib/backend";
import { trackTime } from "@/lib/format";
import { touch } from "@/lib/springs";
import { useMusic, useStill } from "@/lib/music";
import { useData } from "@/store/data";
import { Bars } from "../Equalizer";
import { usePosition } from "../ui/hooks";
import { Lyrics } from "./Lyrics";

export function MediaCard() {
  const media = useData((s) => s.media);
  const { pos, dur } = usePosition(250);
  const still = useStill();
  const moving = media.playing && !still;
  // The cover swells a little on every beat.
  const cover = useRef<HTMLDivElement>(null);
  useMusic(moving, (m) => {
    if (cover.current) cover.current.style.transform = `scale(${(1 + m.pulse * 0.045).toFixed(4)})`;
  });

  if (!media.active) {
    return (
      <div className="empty">
        <Music2 size={24} />
        <b>Nothing playing</b>
        <span>Play something in Spotify, YouTube, VLC or any player and it shows up here.</span>
      </div>
    );
  }
  const Btn = ({ dir }: { dir: "prev" | "next" }) => (
    <motion.button className="ctl" whileHover={{ scale: 1.2 }} whileTap={{ scale: 0.8, x: dir === "next" ? 4 : -4 }} transition={touch} disabled={dir === "prev" ? !media.canPrev : !media.canNext} onClick={() => api.media(dir)} title={dir === "prev" ? "Previous" : "Next"}>
      {dir === "prev" ? <SkipBack size={18} fill="currentColor" /> : <SkipForward size={18} fill="currentColor" />}
    </motion.button>
  );
  return (
    <div className="media">
      <div className="media__left">
        <div className="media__top">
          <div ref={cover} className="media__cover">
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.div
              key={media.title}
              className={`media__art${media.playing ? "" : " is-paused"}`}
              initial={{ opacity: 0, rotateY: 70, scale: 0.8 }}
              animate={{ opacity: 1, rotateY: 0, scale: media.playing ? 1 : 0.92 }}
              exit={{ opacity: 0, rotateY: -70, scale: 0.8 }}
              transition={{ type: "spring", stiffness: 260, damping: 24 }}
            >
              {media.art ? <img src={media.art} alt="" /> : <Music2 size={30} />}
            </motion.div>
          </AnimatePresence>
          </div>
          <div className="media__info">
            <div className="media__title" title={media.title}>
              {media.title || "Unknown title"}
            </div>
            <div className="media__artist">{media.artist}</div>
            <div className="media__source">{media.source}</div>
            <div className="spectrum">
              <Bars n={16} on={moving} />
            </div>
          </div>
        </div>
        <div className="media__bar">
          <span>{trackTime(pos)}</span>
          <div className="media__track">
            <motion.i animate={{ scaleX: dur ? Math.min(1, pos / dur) : 0 }} transition={{ type: "spring", stiffness: 90, damping: 24 }} />
          </div>
          <span>{dur ? `-${trackTime(Math.max(0, dur - pos))}` : "--:--"}</span>
        </div>
        <div className="media__ctls">
          <Btn dir="prev" />
          <motion.button className="ctl ctl--main" whileHover={{ scale: 1.08 }} whileTap={{ scale: 0.86 }} transition={touch} disabled={!media.canToggle} onClick={() => api.media("toggle")} title={media.playing ? "Pause" : "Play"}>
            {media.playing ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" />}
          </motion.button>
          <Btn dir="next" />
        </div>
      </div>
      <Lyrics />
    </div>
  );
}
