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
