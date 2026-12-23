// Music: album art, live progress, controls, and lyrics that follow along.
// Works with anything Windows' media controls see (Spotify, browsers, VLC…).

import { MicVocal, Music2, Pause, Play, SkipBack, SkipForward } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect } from "react";
import { api } from "@/lib/backend";
import { trackTime } from "@/lib/format";
import { touch } from "@/lib/springs";
import { patchSettings } from "@/overlay/controller";
import { useData } from "@/store/data";
import { usePosition } from "../ui/hooks";

function useLyrics() {
  const title = useData((s) => s.media.title);
  const artist = useData((s) => s.media.artist);
  const online = useData((s) => s.settings?.media.onlineLyrics ?? false);
  const lyrics = useData((s) => s.lyrics);
  useEffect(() => {
    let alive = true;
    api
      .lyrics()
      .then((l) => alive && useData.setState({ lyrics: l }))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [title, artist]);
  const enable = () => {
    patchSettings((s) => void (s.media.onlineLyrics = true));
    // Saved first, then looked up.
    window.setTimeout(() => api.lyrics(true).then((l) => useData.setState({ lyrics: l })), 250);
  };
  return { lyrics: lyrics?.key === `${title}\u0001${artist}` ? lyrics : null, online, enable };
}

const ROW = 38;

function LyricsView({ pos }: { pos: number }) {
  const { lyrics, online, enable } = useLyrics();
  const lines = lyrics?.lines ?? [];
  if (lines.length === 0) {
    return (
      <div className="lyrics lyrics--none">
        <MicVocal size={18} />
        {lyrics?.searching ? (
          <span>Looking for the lyrics…</span>
        ) : online ? (
          <span>No lyrics found for this one.</span>
        ) : (
          <>
            <button className="bbtn bbtn--white" onClick={enable}>
              Show lyrics
            </button>
            <small>Looks songs up on lrclib.net (sends the title and artist)</small>
          </>
        )}
      </div>
    );
  }
  let at = -1;
  // A touch early reads better than a touch late.
  for (let i = 0; i < lines.length && lines[i].atMs <= pos + 250; i++) at = i;
  return (
    <div className="lyrics">
      <motion.div className="lyrics__roll" animate={{ y: -Math.max(0, at) * ROW + ROW * 1.3 }} transition={{ type: "spring", stiffness: 130, damping: 22 }}>
        {lines.map((l, i) => (
          <motion.p key={i} className={i === at ? "is-on" : ""} animate={{ opacity: i === at ? 1 : Math.max(0.12, 0.42 - Math.abs(i - at) * 0.1), scale: i === at ? 1 : 0.94 }} transition={{ type: "spring", stiffness: 200, damping: 24 }}>
            {l.text || "♪"}
          </motion.p>
        ))}
      </motion.div>
    </div>
  );
}

export function MediaCard() {
  const media = useData((s) => s.media);
  const { pos, dur } = usePosition(250);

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
          <div className="media__info">
            <div className="media__title" title={media.title}>
              {media.title || "Unknown title"}
            </div>
            <div className="media__artist">{media.artist}</div>
            <div className="media__source">{media.source}</div>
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
      <LyricsView pos={pos} />
    </div>
  );
}
