// Plays a song from Saved while nobody sees the page. Every site has its own
// Play button; most start by themselves.

if (ASH.mode === "music" && top_) {
  let tries = 0;
  let pressed = 0;
  let playing = false;
  let patience = 0;
  // Many players never put their sound into the page: remember what they play.
  const players = new Set();
  const { play } = HTMLMediaElement.prototype;
  HTMLMediaElement.prototype.play = function (...a) {
    players.add(this);
    return play.apply(this, a);
  };
  const all = () => new Set([...document.querySelectorAll("video, audio"), ...players]);
  const sound = () => [...all()].find((m) => !m.paused && !m.ended && m.currentTime > 0.1);
  // What a page says about itself comes too early: some say "playing" before there's
  // a sound, or while they only ask a question. Ash puts the page out of sight once
  // it plays, and one that has made no sound by then never will. So: only believed
  // when no player is to be found, and after a while.
  let claims = 0;
  const on = () => {
    if (sound()) return true;
    claims = !at("youtube.com") && navigator.mediaSession?.playbackState === "playing" ? claims + 1 : 0;
    return claims > 6 || (playing && claims > 0);
  };
  /** Mostly the same button pauses again: give it time before a second try. */
  const press = (b) => {
    if (!b || pressed >= 4) return;
    pressed++;
    patience = 4;
    push(b);
  };
  /** Why it doesn't play, if the page says so. */
  const reason = () => {
    if (at("spotify.com")) return document.querySelector('[data-testid="login-button"]') ? "signin" : null;
    if (host.startsWith("accounts.")) return "signin";
    if (host.startsWith("consent.")) return "ask";
    const s = window.ytInitialPlayerResponse?.playabilityStatus;
    if (s?.status === "LOGIN_REQUIRED") return "signin";
    if (s && s.status !== "OK" && s.reason) return `says:${String(s.reason).slice(0, 140)}`;
    return null;
  };
  const start = () => {
    if (patience-- > 0) return;
    if (at("spotify.com")) return press(document.querySelector('[data-testid="action-bar-row"] [data-testid="play-button"], main [data-testid="play-button"]'));
    if (at("youtube.com")) {
      const list = document.querySelector('ytd-browse a[href*="/watch"][href*="list="], ytmusic-responsive-header-renderer ytmusic-play-button-renderer');
      if (list) return press(list);
    }
    const m = [...all()].find((x) => x.currentSrc || x.src || x.querySelector("source"));
    if (m) {
      m.muted = false;
      m.play().catch(() => press(playButton()));
    } else if (tries > 2) press(playButton());
  };
  whenReady(() => {
    const t = setInterval(() => {
      const now = on();
      if (now !== playing) {
        playing = now;
        tell("playing", { on: now });
        if (now) tries = 99;
      }
      if (playing || tries >= 99) return;
      tries++;
      const why = tries > 3 ? reason() : null;
      if (why || tries > 24) {
        tries = 99;
        tell("stuck", { why: why ?? "none" });
      } else if (tries > 1) start();
    }, 1200);
    addEventListener("pagehide", () => clearInterval(t));
  });
}

// ───────────── what comes after ─────────────

if (ASH.mode === "music" && top_) {
  // {repeat, shuffle, single, more}: how you want it. `single`: one song, and
  // Ash knows what comes next; otherwise the site plays its own list.
  let how = null;
  let done = false;
  const ad = () => !!document.querySelector(".html5-video-player.ad-showing, ytmusic-player[ad-showing]");
  const spotify = at("spotify.com");
  const ytm = host === "music.youtube.com";

  const over = () => {
    if (done || !how) return;
    done = true;
    for (const m of document.querySelectorAll("video, audio")) m.pause();
    tell("ended");
  };

  // Next and Previous (on the card, the keyboard, your earphones) go through your songs.
  const session = navigator.mediaSession;
  const theirs = {};
  const KEYS = { nexttrack: "next", previoustrack: "prev" };
  const set = MediaSession.prototype.setActionHandler;
  const keys = () => {
    for (const k in KEYS) {
      const ours = how?.single && how.more;
      try {
        if (ours) set.call(session, k, () => tell(KEYS[k]));
        else if (k in theirs) set.call(session, k, theirs[k]);
      } catch {}
    }
  };
  MediaSession.prototype.setActionHandler = function (k, f) {
    if (!(k in KEYS)) return set.call(this, k, f);
    theirs[k] = f;
    if (!(how?.single && how.more)) set.call(this, k, f);
  };

  const ended = (m) => {
    if (done || !how || ad() || (Number.isFinite(m.duration) && m.duration < 3)) return;
    if (how.repeat === "one") {
      m.currentTime = 0;
      m.play().catch(() => {});
      return;
    }
    if (how.single && at("youtube.com")) return over();
    // Another one of its list may follow.
    const p = document.getElementById("movie_player");
    const [n, all] = [p?.getPlaylistIndex?.() ?? -1, p?.getPlaylist?.()?.length ?? 0];
    if (!how.single && !ytm && all && n === all - 1 && !how.shuffle) return over();
    setTimeout(() => {
      const sounds = [...document.querySelectorAll("video, audio"), ...heard].some((x) => !x.paused && !x.ended);
      if (!sounds) over();
    }, how.single ? 1500 : 6000);
  };
  const heard = new Set();
  const { play } = HTMLMediaElement.prototype;
  HTMLMediaElement.prototype.play = function (...a) {
    // Those never put into the page are only met here.
    if (!heard.has(this)) {
      heard.add(this);
      this.addEventListener("ended", () => ended(this));
    }
    return play.apply(this, a);
  };
  document.addEventListener("ended", (e) => e.target instanceof HTMLMediaElement && !heard.has(e.target) && ended(e.target), true);

  // Sites with buttons for it get them pressed, one step at a time.
  let presses = 0;
  const turn = (b, is, want) => {
    if (!b || is === want || presses > 8) return;
    presses++;
    b.click();
  };
  let mixed = false;
  let title = "";
  let same = 0;
  const look = () => {
    if (!how || done) return;
    const one = how.repeat === "one";
    if (!spotify) for (const m of [...document.querySelectorAll("video, audio"), ...heard]) m.loop = one && !ad();
    if (spotify) {
      const r = document.querySelector('[data-testid="control-button-repeat"]');
      turn(r, r?.getAttribute("aria-checked"), one ? "mixed" : how.repeat === "all" && !how.single ? "true" : "false");
      const s = document.querySelector('[data-testid="control-button-shuffle"]');
      if (!how.single) turn(s, s?.getAttribute("aria-checked"), String(how.shuffle));
    } else if (ytm && !how.single) {
      const bar = document.querySelector("ytmusic-player-bar");
      turn(bar?.querySelector(".repeat"), (bar?.getAttribute("repeat-mode") ?? "").toLowerCase(), { off: "none", all: "all", one: "one" }[how.repeat]);
    } else if (at("youtube.com") && !how.single && how.shuffle !== mixed) {
      // Asked again it would mix again.
      const p = document.getElementById("movie_player");
      if (p?.setShuffle && p.getPlaylist?.()?.length) p.setShuffle((mixed = how.shuffle));
    }
    // These two go on to a song of their choice without a word.
    if ((spotify || ytm) && how.single && !one && !ad()) {
      const t = session.metadata?.title ?? "";
      if (t && t === title) same++;
      else if (t && title && same > 3) return over();
      else if (t) [title, same] = [t, 0];
    }
  };
  orders.queue = (x) => {
    how = x;
    presses = 0;
    keys();
    look();
  };
  tell("queue");
  whenReady(() => {
    // The first question may have come before Ash was listening.
    tell("queue");
    const t = setInterval(look, 1200);
    addEventListener("pagehide", () => clearInterval(t));
  });
}
