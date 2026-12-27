// Plays a song from Saved while nobody sees the page. Every site has its own
// Play button; most start by themselves.

if (ASH.mode === "music" && top_) {
  let tries = 0;
  let pressed = 0;
  let playing = false;
  const sound = () => [...document.querySelectorAll("video, audio")].find((m) => !m.paused && !m.ended && m.currentTime > 0.1);
  const on = () => !!sound() || (at("spotify.com") && navigator.mediaSession?.playbackState === "playing");
  const press = (b) => {
    if (!b || pressed >= 5) return;
    pressed++;
    b.click();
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
    if (at("spotify.com")) return press(document.querySelector('[data-testid="action-bar-row"] [data-testid="play-button"], main [data-testid="play-button"]'));
    if (at("youtube.com")) {
      const list = document.querySelector('ytd-browse a[href*="/watch"][href*="list="], ytmusic-responsive-header-renderer ytmusic-play-button-renderer');
      if (list) return press(list);
    }
    const m = [...document.querySelectorAll("video, audio")].find((x) => x.currentSrc || x.src || x.querySelector("source"));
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
