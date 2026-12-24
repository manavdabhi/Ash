// Music: album art, live progress, controls, and lyrics that follow along.
// Works with anything Windows' media controls see (Spotify, browsers, VLC…).

import { Music2, Pause, Play, RotateCcw, RotateCw, SkipBack, SkipForward } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { memo, type ReactNode } from "react";
import type { MediaAction } from "@/bindings/MediaAction";
import type { MediaState } from "@/bindings/MediaState";
import { api } from "@/lib/backend";
import { trackTime } from "@/lib/format";
import { useStill } from "@/lib/music";
import { useData } from "@/store/data";
import { Bars } from "../Equalizer";
import { usePosition } from "../ui/hooks";
import { Lyrics } from "./Lyrics";

/** Where the song is. On its own, so that only this redraws as time passes. */
function Progress() {
  const { pos, dur } = usePosition(250);
  return (
    <div className="media__bar">
      <span>{trackTime(pos)}</span>
      <div className="media__track">
        <motion.i animate={{ scaleX: dur ? Math.min(1, pos / dur) : 0 }} transition={{ type: "spring", stiffness: 90, damping: 24 }} />
      </div>
      <span>{dur ? `-${trackTime(Math.max(0, dur - pos))}` : "--:--"}</span>
    </div>
  );
}

const Controls = memo(function Controls({ playing, canPrev, canNext, canToggle, canSeek }: Pick<MediaState, "playing" | "canPrev" | "canNext" | "canToggle" | "canSeek">) {
  const button = (action: MediaAction, title: string, able: boolean, icon: ReactNode, kind = "") => (
    <button type="button" className={`ctl ${kind}`} disabled={!able} title={able ? title : `${title}: not offered by this player`} onClick={() => api.media(action).catch(() => {})}>
      {icon}
    </button>
  );
  return (
    <div className="media__ctls">
      {button("prev", canPrev ? "Previous" : "From the start", canPrev || canSeek, <SkipBack size={18} fill="currentColor" />)}
      {button("back", "10 seconds back", canSeek, <><RotateCcw size={23} strokeWidth={1.8} /><b>10</b></>, "ctl--skip")}
      {button("toggle", playing ? "Pause" : "Play", canToggle, playing ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" />, "ctl--main")}
      {button("forward", "10 seconds on", canSeek, <><RotateCw size={23} strokeWidth={1.8} /><b>10</b></>, "ctl--skip")}
      {button("next", "Next", canNext, <SkipForward size={18} fill="currentColor" />)}
    </div>
  );
});

export function MediaCard() {
  const media = useData((s) => s.media);
  const still = useStill();
  const moving = media.playing && !still;

  if (!media.active) {
    return (
      <div className="empty">
        <Music2 size={24} />
        <b>Nothing playing</b>
        <span>Play something in Spotify, YouTube, VLC or any player and it shows up here.</span>
      </div>
    );
  }
  return (
    <div className="media">
      <div className="media__left">
        <div className="media__top">
          <div className="media__cover">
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
        <Progress />
        <Controls playing={media.playing} canPrev={media.canPrev} canNext={media.canNext} canToggle={media.canToggle} canSeek={media.canSeek} />
      </div>
      <Lyrics />
    </div>
  );
}
