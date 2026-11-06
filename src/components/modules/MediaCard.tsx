// Media: album art, title/artist, live progress and transport controls.
// Works with anything Windows' media controls see (Spotify, browsers, VLC…).

import { Music2, Pause, Play, SkipBack, SkipForward } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { api } from "@/lib/backend";
import { rgba, trackTime } from "@/lib/format";
import { useData } from "@/store/data";

/** Extrapolate the playback position between Windows' (sparse) timeline updates. */
function usePosition() {
  const media = useData((s) => s.media);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!media.playing) return;
    const t = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(t);
  }, [media.playing]);
  const elapsed = media.playing ? Math.max(0, now - media.sampledAt) * media.rate : 0;
  const pos = Math.min(media.durationMs || Infinity, media.positionMs + elapsed);
  return { pos, dur: media.durationMs };
}

export function MediaCard() {
  const media = useData((s) => s.media);
  const { pos, dur } = usePosition();
  const accent = media.accent ?? "#8b5cf6";

  if (!media.active) {
    return (
      <div className="media media--empty">
        <div className="media__placeholder">
          <Music2 size={26} />
        </div>
        <div>
          <div className="title">Nothing playing</div>
          <div className="muted small">Play something in Spotify, YouTube, VLC or any player and it shows up here.</div>
        </div>
      </div>
    );
  }

  return (
    <div className="media">
      <motion.div
        className="media__art"
        key={media.art ?? "none"}
        initial={{ opacity: 0, scale: 0.92 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ type: "spring", stiffness: 380, damping: 28 }}
        style={{ boxShadow: `0 10px 34px ${rgba(accent, 0.45)}` }}
      >
        {media.art ? <img src={media.art} alt="" /> : <Music2 size={30} />}
      </motion.div>
      <div className="media__info">
        <div className="media__title" title={media.title}>
          {media.title || "Unknown title"}
        </div>
        <div className="media__artist">{media.artist}</div>
        <div className="media__source">{media.source}</div>

        <div className="progress">
          <div className="progress__track">
            <motion.span
              style={{ background: `linear-gradient(90deg, ${rgba(accent, 0.75)}, #a78bfa)` }}
              animate={{ scaleX: dur ? Math.min(1, pos / dur) : 0 }}
              transition={{ type: "spring", stiffness: 90, damping: 24 }}
            />
          </div>
          <div className="progress__times">
            <span>{trackTime(pos)}</span>
            <span>{dur ? trackTime(dur) : "--:--"}</span>
          </div>
        </div>

        <div className="controls">
          <button className="ctl" disabled={!media.canPrev} onClick={() => api.media("prev")} title="Previous">
            <SkipBack size={17} fill="currentColor" />
          </button>
          <motion.button
            className="ctl ctl--main"
            whileTap={{ scale: 0.9 }}
            disabled={!media.canToggle}
            onClick={() => api.media("toggle")}
            title={media.playing ? "Pause" : "Play"}
          >
            {media.playing ? <Pause size={19} fill="currentColor" /> : <Play size={19} fill="currentColor" />}
          </motion.button>
          <button className="ctl" disabled={!media.canNext} onClick={() => api.media("next")} title="Next">
            <SkipForward size={17} fill="currentColor" />
          </button>
        </div>
      </div>
    </div>
  );
}
