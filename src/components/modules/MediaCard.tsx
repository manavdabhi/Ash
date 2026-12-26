// Music: album art, live progress, controls, and lyrics that follow along.
// Works with anything Windows' media controls see (Spotify, browsers, VLC…).
// Beside it: the playlists and favourites you saved, and YouTube, YouTube
// Music and Spotify themselves to play them on.

import { Bookmark, BookmarkCheck, ExternalLink, Heart, Music2, Pause, Play, Plus, RotateCcw, RotateCw, SkipBack, SkipForward, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { memo, useEffect, useState, type ReactNode } from "react";
import type { MediaAction } from "@/bindings/MediaAction";
import type { MediaState } from "@/bindings/MediaState";
import type { SavedMusic } from "@/bindings/SavedMusic";
import { api } from "@/lib/backend";
import { CHATS } from "@/lib/chats";
import { trackTime } from "@/lib/format";
import { useStill } from "@/lib/music";
import { setMusic } from "@/overlay/controller";
import { useData } from "@/store/data";
import { useUi, type MusicView } from "@/store/ui";
import { Bars } from "../Equalizer";
import { CardTools } from "../ui/CardTools";
import { usePosition } from "../ui/hooks";
import { PagePane } from "../ui/PagePane";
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

const VIEWS: [MusicView, string][] = [
  ["now", "Now"],
  ["saved", "Saved"],
  ["youtube", "YouTube"],
  ["ytmusic", "YT Music"],
  ["spotify", "Spotify"],
];

export function MediaCard() {
  const view = useUi((s) => s.music);
  const page = view !== "now" && view !== "saved";
  return (
    <div className="chat music">
      <header>
        <div className="chat__tabs">
          {VIEWS.map(([id, label]) => (
            <button key={id} className={`chat__tab chat__tab--text${id === view ? " is-on" : ""}`} aria-pressed={id === view} onClick={() => setMusic(id)}>
              <b>{label}</b>
            </button>
          ))}
        </div>
        {page ? (
          <>
            <Save key={view} site={view} />
            <button className="icon-btn" title="Open in your browser" onClick={() => api.chatOutside(view)}>
              <ExternalLink size={14} />
            </button>
            <CardTools />
          </>
        ) : null}
      </header>
      {page ? (
        <PagePane key={view} site={view} hint={`Sign in here once to have your own playlists and favourites. Ash can’t see your password.`} />
      ) : (
        <div className="music__body">{view === "saved" ? <Saved /> : <Now />}</div>
      )}
    </div>
  );
}

/** Keep the playlist, album or song that's open on the page. */
function Save({ site }: { site: string }) {
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!said) return;
    const t = window.setTimeout(() => setSaid(null), 5000);
    return () => window.clearTimeout(t);
  }, [said]);
  const save = async () => {
    setBusy(true);
    try {
      const l = await api.musicSaveOpen(site);
      setSaid({ ok: true, text: `Saved: ${l.music[0]?.title ?? ""}` });
    } catch (e) {
      setSaid({ ok: false, text: String(e) });
    }
    setBusy(false);
  };
  return (
    <>
      {said ? <span className={`linkbox__say${said.ok ? "" : " is-err"}`}>{said.text}</span> : null}
      <button className="chip" disabled={busy} title="Keep what's open here under Saved" onClick={save}>
        {said?.ok ? <BookmarkCheck size={12} /> : <Bookmark size={12} />} {busy ? "Saving…" : "Save this"}
      </button>
    </>
  );
}

/** Everyone's own favourites: they open once you're signed in. */
const FAVOURITES: [string, string, string][] = [
  ["https://open.spotify.com/collection/tracks", "Liked songs", "Spotify"],
  ["https://www.youtube.com/playlist?list=LL", "Liked videos", "YouTube"],
  ["https://music.youtube.com/playlist?list=LM", "Liked music", "YouTube Music"],
];

function Saved() {
  const music = useData((s) => s.library.music);
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const add = async (text: string) => {
    if (!text.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await api.musicAdd(text.trim());
      setLink("");
    } catch (e) {
      setError(String(e));
    }
    setBusy(false);
  };
  const play = async (what: string) => {
    setError(null);
    try {
      setMusic((await api.musicPlay(what)) as MusicView);
    } catch (e) {
      setError(String(e));
    }
  };
  return (
    <div className="saved">
      <form
        className="linkbox"
        onSubmit={(e) => {
          e.preventDefault();
          add(link);
        }}
      >
        <Plus size={13} />
        <input
          value={link}
          autoFocus
          spellCheck={false}
          placeholder="Paste a playlist, album or song link from YouTube or Spotify"
          onChange={(e) => {
            setLink(e.target.value);
            setError(null);
          }}
        />
        {busy ? <i className="dots" /> : null}
        {error ? <span className="linkbox__say is-err">{error}</span> : null}
      </form>
      <div className="saved__list">
        {FAVOURITES.filter(([url]) => !music.some((m) => m.url === url)).map(([url, title, by]) => (
          <button key={url} className="song" title={`Play your ${title.toLowerCase()}`} onClick={() => play(url)}>
            <span className="song__cover is-fav">
              <Heart size={24} fill="currentColor" strokeWidth={0} />
              <Play className="song__play" size={20} fill="currentColor" />
            </span>
            <b>{title}</b>
            <small>{by}</small>
          </button>
        ))}
        {music.map((m) => (
          <Song key={m.id} m={m} play={() => play(m.id)} />
        ))}
      </div>
    </div>
  );
}

function Song({ m, play }: { m: SavedMusic; play: () => void }) {
  return (
    <div className="song">
      <button title={`Play ${m.title}`} onClick={play}>
        <span className="song__cover">
          {m.cover ? <img src={m.cover} alt="" draggable={false} /> : <Music2 size={24} />}
          <Play className="song__play" size={20} fill="currentColor" />
        </span>
        <b>{m.title}</b>
        <small>
          {CHATS[m.service].name}
          {m.by ? ` · ${m.by}` : ` ${m.kind}`}
        </small>
      </button>
      <button className="song__x" title="Remove from Saved" onClick={() => api.musicRemove(m.id)}>
        <X size={11} />
      </button>
    </div>
  );
}

function Now() {
  const media = useData((s) => s.media);
  const still = useStill();
  const moving = media.playing && !still;

  if (!media.active) {
    return (
      <div className="empty">
        <Music2 size={24} />
        <b>Nothing playing</b>
        <span>Play something in Spotify, YouTube, VLC or any player and it shows up here.</span>
        <button className="chip" onClick={() => setMusic("saved")}>
          <Bookmark size={12} /> Play something I saved
        </button>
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
