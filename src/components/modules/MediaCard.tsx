// Music: album art, live progress, controls, and lyrics that follow along.
// Works with anything Windows' media controls see (Spotify, browsers, VLC…).
// Beside it, Saved: the links to music you keep. A tap plays one; the page it
// comes from stays out of sight.

import { Bookmark, ExternalLink, Heart, Music2, Pause, Play, Plus, RotateCcw, RotateCw, SkipBack, SkipForward, UserRound, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { memo, useState, type ReactNode } from "react";
import type { MediaAction } from "@/bindings/MediaAction";
import type { MediaState } from "@/bindings/MediaState";
import type { SavedMusic } from "@/bindings/SavedMusic";
import { api } from "@/lib/backend";
import { trackTime } from "@/lib/format";
import { isLink } from "@/lib/links";
import { useStill } from "@/lib/music";
import { openSite, playSaved, setMusic } from "@/overlay/controller";
import { useData } from "@/store/data";
import { useUi, type MusicView } from "@/store/ui";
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

const VIEWS: [MusicView, string][] = [
  ["now", "Now"],
  ["saved", "Saved"],
];

export function MediaCard() {
  const view = useUi((s) => s.music);
  const starting = useUi((s) => s.starting);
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
      </header>
      <div className="music__body">{view === "saved" ? <Saved /> : starting ? <Starting key={starting.what} /> : <Now />}</div>
    </div>
  );
}

const FROM: Record<SavedMusic["service"], string> = { youtube: "YouTube", ytmusic: "YouTube Music", spotify: "Spotify", web: "" };

/** Everyone's own favourites: here once you're signed in. */
const FAVOURITES: [string, string, SavedMusic["service"]][] = [
  ["https://open.spotify.com/collection/tracks", "Liked songs", "spotify"],
  ["https://music.youtube.com/playlist?list=LM", "Liked music", "ytmusic"],
  ["https://www.youtube.com/playlist?list=LL", "Liked videos", "youtube"],
];

function Saved() {
  const music = useData((s) => s.library.music);
  const google = useData((s) => s.accounts.google.length > 0);
  const spotify = useData((s) => s.accounts.spotify);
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
  const favourites = FAVOURITES.filter(([url, , from]) => (from === "spotify" ? spotify : google) && !music.some((m) => m.url === url));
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
          placeholder="Paste a link to a song, album or playlist"
          onChange={(e) => {
            setLink(e.target.value);
            setError(null);
          }}
          onPaste={(e) => {
            const text = e.clipboardData.getData("text").trim();
            if (link || busy || !isLink(text)) return;
            e.preventDefault();
            add(text);
          }}
        />
        {busy ? <i className="dots" /> : null}
        {error ? <span className="linkbox__say is-err">{error}</span> : null}
      </form>
      {music.length || favourites.length ? (
        <div className="saved__list">
          {favourites.map(([url, title, from]) => (
            <button key={url} className="song" title={`Play your ${title.toLowerCase()}`} onClick={() => playSaved({ what: url, title, by: FROM[from], cover: null, url })}>
              <span className="song__cover is-fav">
                <Heart size={24} fill="currentColor" strokeWidth={0} />
                <Play className="song__play" size={20} fill="currentColor" />
              </span>
              <b>{title}</b>
              <small>{FROM[from]}</small>
            </button>
          ))}
          {music.map((m) => (
            <Song key={m.id} m={m} />
          ))}
        </div>
      ) : (
        <div className="empty">
          <Music2 size={24} />
          <b>Your music goes here</b>
          <span>Copy a link from YouTube, Spotify, SoundCloud or any site and press Ctrl+V. It stays here with its cover; tap it to play.</span>
        </div>
      )}
    </div>
  );
}

function Song({ m }: { m: SavedMusic }) {
  const from = FROM[m.service] || m.kind;
  return (
    <div className="song">
      <button title={`Play ${m.title}`} onClick={() => playSaved({ what: m.id, title: m.title, by: m.by || from, cover: m.cover, url: m.url })}>
        <span className="song__cover">
          {m.cover ? <img src={m.cover} alt="" draggable={false} /> : <Music2 size={24} />}
          <Play className="song__play" size={20} fill="currentColor" />
        </span>
        <b>{m.title}</b>
        <small>{m.by && m.by !== from ? `${m.by} · ${from}` : from}</small>
      </button>
      <button className="song__x" title="Remove from Saved" onClick={() => api.musicRemove(m.id)}>
        <X size={11} />
      </button>
    </div>
  );
}

/** Something from Saved is on its way, or won't come. */
function Starting() {
  const m = useUi((s) => s.starting)!;
  const page = useData((s) => s.pages.music);
  const error = page?.error ?? null;
  const away = () => useUi.setState({ starting: null });
  return (
    <div className="starting">
      <span className={`starting__art${error ? "" : " is-coming"}`}>{m.cover ? <img src={m.cover} alt="" /> : <Music2 size={30} />}</span>
      <div>
        <b>{m.title}</b>
        <small>{m.by}</small>
        {error ? (
          <>
            <span>{error}</span>
            <div className="starting__do">
              {page?.signin ? (
                <button className="chip" onClick={() => api.accountOpen(/spotify/.test(m.url) ? "spotify" : "google")}>
                  <UserRound size={12} /> Sign in
                </button>
              ) : null}
              <button className="chip" onClick={() => playSaved(m)}>
                <RotateCw size={12} /> Try again
              </button>
              <button className="chip" title="In a tab of Apps" onClick={() => (away(), openSite(m.url).catch(() => {}))}>
                <ExternalLink size={12} /> Open its page
              </button>
              <button className="chip" onClick={away}>
                <X size={12} /> Leave it
              </button>
            </div>
          </>
        ) : (
          <>
            <i className="pane__load" />
            <span>Starting…</span>
          </>
        )}
      </div>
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
        <span>Tap something you saved, or play it in any app: it shows up here.</span>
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
