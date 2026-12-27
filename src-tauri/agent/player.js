// Ash's own video player, for any site. It looks for the video on the page
// (or in a frame of it), lets it fill the place and hides everything else, and
// draws Ash's controls over it in the colours of where the video comes from.
//
// Frames talk to the one above them: a frame says what it has, the top one
// picks, and the choice goes back down to the frame that has the video.

const watching = ASH.mode === "tile" || (ASH.mode === "wall" && !top_);

if (watching) {
  /** The outermost frame of the place on the wall. */
  const root = ASH.mode === "tile" ? top_ : window.parent === window.top;
  /** To Ash: through the frames above, then the wall or the app itself. */
  const say = (what, more = {}) => {
    const m = { ash: what, ...more };
    if (!root) window.parent.postMessage({ ash: "pass", m }, "*");
    else if (ASH.mode === "tile") tell(what, more);
    else window.top.postMessage(m, ASH.home);
  };

  const below = new Map(); // frames that have a video: window → { area, playing, at }
  let main = null; // the <video>, or the frame with it
  let chosen = root;
  let paths = [];
  let ui = null;
  let sound = false;
  let large = true;
  let resting = false;
  let stopped = false; // by a person
  let ticks = 0;
  let presses = 0;
  let stuck = false;

  // ───────────── finding it ─────────────

  function* roots(r = document, deep = 0) {
    yield r;
    if (deep > 4) return;
    for (const e of r.querySelectorAll("*")) if (e.shadowRoot && e.localName !== "ash-player") yield* roots(e.shadowRoot, deep + 1);
  }
  const areaOf = (e) => {
    const r = e.getBoundingClientRect();
    return r.width * r.height;
  };
  const videos = () => {
    const out = [];
    for (const r of roots()) for (const v of r.querySelectorAll("video")) if (!v.error && (v.readyState > 0 || v.currentSrc || v.srcObject)) out.push(v);
    return out;
  };
  /** The best there is here: { e, area, playing }. */
  const best = () => {
    const enough = Math.min(200 * 110, innerWidth * innerHeight * 0.16);
    const all = videos().map((e) => ({ e, area: areaOf(e), playing: !e.paused }));
    for (const f of document.querySelectorAll("iframe")) {
      const b = below.get(f.contentWindow);
      // One without a video says 0.
      if (b && Date.now() - b.at < 4000 && (b.area > 0 || f === main)) all.push({ e: f, area: Math.min(areaOf(f), b.area), playing: b.playing });
    }
    return all.filter((x) => x.area >= enough || x.e === main).sort((a, b) => b.area * (b.playing ? 3 : 1) - a.area * (a.playing ? 3 : 1))[0];
  };

  // ───────────── giving it the whole place ─────────────

  const STAGE = `
    html[ash-on], html[ash-on] > body { overflow: hidden !important; background: #000 !important }
    html[ash-on] *:not(ash-player) { visibility: hidden !important }
    [ash-path] { transform: none !important; translate: none !important; scale: none !important; rotate: none !important; filter: none !important; perspective: none !important; contain: none !important; container-type: normal !important; will-change: auto !important; clip-path: none !important; mask: none !important; opacity: 1 !important; overflow: visible !important; backdrop-filter: none !important; content-visibility: visible !important; animation: none !important; transition: none !important }
    [ash-main][ash-main] { visibility: visible !important; display: block !important; position: fixed !important; inset: 0 !important; width: 100vw !important; height: 100vh !important; min-width: 0 !important; min-height: 0 !important; max-width: none !important; max-height: none !important; margin: 0 !important; padding: 0 !important; border: 0 !important; border-radius: 0 !important; transform: none !important; translate: none !important; scale: none !important; opacity: 1 !important; filter: none !important; clip: auto !important; clip-path: none !important; object-fit: contain !important; object-position: center !important; z-index: 2147483000 !important; background: #000 !important; transition: none !important; animation: none !important }
    html[ash-on] .ytp-caption-window-container, html[ash-on] .ytp-caption-window-container * { visibility: visible !important }
    html[ash-up] .ytp-caption-window-container { transform: translateY(-44px) !important }`;
  const dressed = new WeakSet();

  const unstage = () => {
    for (const p of paths) p.removeAttribute("ash-path");
    paths = [];
    main?.removeAttribute("ash-main");
    document.documentElement.removeAttribute("ash-on");
    ui?.remove();
    ui = null;
    main = null;
  };
  const stage = (e) => {
    unstage();
    main = e;
    stopped = false;
    for (let n = e; n; n = n.parentNode ?? n.host) {
      if (n instanceof ShadowRoot || n === document) {
        if (!dressed.has(n)) {
          dressed.add(n);
          styles(n, STAGE);
        }
        if (n === document) break;
        n = n.host;
      }
      if (n !== e && n.setAttribute) {
        n.setAttribute("ash-path", "");
        paths.push(n);
      }
    }
    e.setAttribute("ash-main", "");
    document.documentElement.setAttribute("ash-on", "");
    if (e.localName === "video") {
      e.controls = false;
      hear();
      if (!resting) e.play().catch(() => {});
      ui = controls(e);
    } else order("chosen");
    say("staged");
  };

  // ───────────── what Ash and the frames say ─────────────

  const order = (what, on) => {
    if (main?.localName === "iframe") main.contentWindow?.postMessage({ ash: "order", what, on }, "*");
  };
  const hear = () => {
    if (main?.localName === "video" && main.muted === sound) main.muted = !sound;
  };
  const obey = (what, on) => {
    if (what === "sound") sound = on;
    else if (what === "large") large = on;
    else if (what === "rest") {
      if (on && !resting && main?.localName === "video") main.ashRan = !main.paused;
      resting = on;
      if (main?.localName === "video") {
        if (on) main.pause();
        else if (main.ashRan) main.play().catch(() => {});
      }
    } else if (what === "chosen") {
      chosen = true;
      return tick();
    }
    hear();
    ui?.fresh();
    order(what, on);
  };
  addEventListener("message", (e) => {
    const m = e.data;
    if (!m || typeof m !== "object" || typeof m.ash !== "string") return;
    if (m.ash === "have" && e.source !== window) below.set(e.source, { area: Number(m.area) || 0, playing: !!m.playing, at: Date.now() });
    else if (m.ash === "pass" && main && e.source === main.contentWindow && m.m && ["focus", "hear", "full"].includes(m.m.ash)) say(m.m.ash, { on: !!m.m.on });
    else if (m.ash === "order" && e.source === window.parent && (!root || e.origin === ASH.home)) {
      if (m.what === "all") for (const k of ["sound", "large", "rest"]) obey(k, !!m[k]);
      else obey(m.what, !!m.on);
    } else return;
    e.stopImmediatePropagation();
  });
  // Ash talks to a page of its own directly.
  if (root && top_) orders.watch = (all) => {
    for (const k of ["sound", "large", "rest"]) obey(k, !!all[k]);
  };

  // Nothing is heard that Ash didn't say should be.
  document.addEventListener("play", (e) => (e.target === main ? hear() : (e.target.muted = true)), true);
  document.addEventListener("volumechange", (e) => e.target === main && hear(), true);

  // A small place that shows the site itself (it asks for a sign-in, or there's nothing
  // on): a click makes it the large one, like any other. Only then is it for the site.
  for (const what of ["pointerdown", "pointerup", "mousedown", "mouseup", "click", "auxclick", "dblclick"])
    window.addEventListener(
      what,
      (e) => {
        if (!chosen || large || !e.isTrusted || e.composedPath().some((n) => n.localName === "ash-player")) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (what === "click") say("focus");
      },
      true,
    );

  // ───────────── looking, now and then ─────────────

  let last = null;
  const tick = () => {
    ticks++;
    const b = best();
    if (!root) window.parent.postMessage({ ash: "have", area: b ? (b.e === main ? innerWidth * innerHeight : b.area) : 0, playing: b?.playing ?? false }, "*");
    if (!chosen) return;
    const gone = main && !main.isConnected;
    // The one it has never got going, and another plays.
    const better = main?.localName === "video" && b && b.e !== main && b.playing && main.paused && main.currentTime === 0;
    if (b && b.e !== main && b.e === last && (!main || gone || better)) stage(b.e);
    else if (gone) unstage();
    last = b?.e ?? null;
    if (main?.localName === "iframe") {
      order("chosen");
      obeyAll();
    }
    if (main?.localName === "video") {
      ui?.fresh();
      if (main.paused && !stopped && !resting && !main.ended && ticks < 60) main.play().catch(() => {});
      return;
    }
    if (main) return;
    if ((ticks === 5 || ticks === 11) && presses++ < 2) {
      const b = playButton();
      if (b) push(b);
    }
    const refuses = at("youtube.com") && document.querySelector(".ytp-error, yt-playability-error-supported-renderers");
    if (root && !stuck && (ticks > 24 || (refuses && ticks > 3))) {
      stuck = true;
      say("stuck");
    }
  };
  const obeyAll = () => {
    order("sound", sound);
    order("large", large);
  };
  whenReady(() => {
    tick();
    setInterval(tick, 600);
    if (root) say("here");
  });

  // ───────────── Ash's controls ─────────────

  const SVG = "http://www.w3.org/2000/svg";
  const ICONS = {
    play: "M7 4.5v15a1 1 0 0 0 1.5.86l12.5-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5z",
    pause: "M7 4h3.4v16H7zM13.6 4H17v16h-3.4z",
    again: "M12 5V1.5L6.8 6 12 10.5V7a5.5 5.5 0 1 1-5.5 5.5h-2A7.5 7.5 0 1 0 12 5z",
    back: "M12 4.500a7.500 7.500 0 1 1-7.200 5.400M4.200 4.600v5.300h5.300",
    on: "M12 4.500a7.500 7.500 0 1 0 7.200 5.400M19.800 4.600v5.300h-5.300",
    loud: "M4 9.5v5h3.5L12 19V5L7.500 9.5zM14.5 8.300a5 5 0 0 1 0 7.400M17 5.800a8.500 8.500 0 0 1 0 12.400",
    mute: "M4 9.5v5h3.5L12 19V5L7.500 9.5zM15.5 9.500l5 5M20.500 9.500l-5 5",
    pip: "M3 5h18v14H3zM12.500 11.500h6.500v5h-6.500z",
    cc: "M3 5h18v14H3zM10.500 10a2.200 2.200 0 1 0 0 4M17.500 10a2.200 2.200 0 1 0 0 4",
    full: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
  };
  const LINES = new Set(["pip", "cc", "full", "back", "on"]);
  const make = (tag, cls, ...kids) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    e.append(...kids);
    return e;
  };
  const icon = (name) => {
    const s = document.createElementNS(SVG, "svg");
    s.setAttribute("viewBox", "0 0 24 24");
    const p = document.createElementNS(SVG, "path");
    p.setAttribute("d", ICONS[name]);
    if (LINES.has(name)) p.setAttribute("class", "line");
    else if (name === "loud" || name === "mute") p.setAttribute("class", "both");
    s.append(p);
    return s;
  };
  const clock = (t) => {
    if (!Number.isFinite(t)) return "–:––";
    const s = Math.max(0, Math.floor(t));
    const two = (n) => String(n).padStart(2, "0");
    return s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
  };
  const PLACES = [
    ["youtube.com", "YouTube", "#ff0033"],
    ["youtube-nocookie.com", "YouTube", "#ff0033"],
    ["twitch.tv", "Twitch", "#9146ff"],
    ["vimeo.com", "Vimeo", "#17d5ff"],
    ["dailymotion.com", "Dailymotion", "#0a84ff"],
    ["tiktok.com", "TikTok", "#fe2c55"],
    ["instagram.com", "Instagram", "#e1306c"],
    ["facebook.com", "Facebook", "#1877f2"],
    ["reddit.com", "Reddit", "#ff4500"],
    ["streamable.com", "Streamable", "#0f90fa"],
    ["loom.com", "Loom", "#625df5"],
    ["kick.com", "Kick", "#53fc18"],
    ["netflix.com", "Netflix", "#e50914"],
    ["x.com", "X", "#a1a1aa"],
  ];
  const place = () => {
    const p = PLACES.find(([d]) => at(d));
    if (p) return { name: p[1], color: p[2] };
    if (location.origin === ASH.home) return { name: "Video", color: "#8b5cf6" };
    const word = host.split(".").at(-2) ?? host;
    return { name: word[0].toUpperCase() + word.slice(1), color: "#8b5cf6" };
  };

  const LOOKS = `
    :host { all: initial; visibility: visible !important; position: fixed !important; inset: 0 !important; z-index: 2147483647 !important; display: block !important }
    * { box-sizing: border-box; user-select: none; -webkit-user-select: none }
    .p { position: absolute; inset: 0; container-type: size; font: 500 12px "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif; color: #fff; overflow: hidden; cursor: none; outline: none }
    .p.up { cursor: default }
    .p::before { content: ""; position: absolute; inset: 0; opacity: 0; transition: opacity .3s; pointer-events: none;
      background: linear-gradient(to top, rgba(10,10,15,.82), rgba(10,10,15,0) 42%), radial-gradient(120% 60% at 50% 108%, color-mix(in srgb, var(--c) 30%, transparent), transparent 70%), linear-gradient(to bottom, rgba(10,10,15,.5), transparent 24%);
      box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--c) 60%, transparent), inset 0 0 26px -10px var(--c) }
    .p.up::before { opacity: 1 }
    .chip { position: absolute; left: 10px; top: 10px; display: flex; align-items: center; gap: 7px; padding: 4px 10px 4px 5px; border-radius: 99px; background: rgba(10,10,15,.62); border: 1px solid color-mix(in srgb, var(--c) 45%, transparent); opacity: 0; transform: translateY(-6px); transition: .3s }
    .chip i { width: 20px; height: 20px; border-radius: 50%; background: var(--c); display: grid; place-items: center }
    .yt .chip i { width: 23px; height: 16px; border-radius: 5px }
    .chip svg { width: 10px; height: 10px; fill: #fff }
    .up .chip { opacity: 1; transform: none }
    .badge { position: absolute; left: 50%; top: 50%; width: 64px; height: 64px; margin: -32px; border-radius: 50%; border: 0; display: grid; place-items: center; background: color-mix(in srgb, var(--c) 88%, #0a0a0f); box-shadow: 0 8px 34px -4px color-mix(in srgb, var(--c) 75%, transparent); opacity: 0; transform: scale(.6); transition: opacity .2s, transform .35s cubic-bezier(.3,1.6,.5,1); pointer-events: none }
    .yt .badge { width: 74px; height: 52px; margin: -26px -37px; border-radius: 15px }
    .badge svg { width: 26px; height: 26px; fill: #fff }
    .still .badge, .flash .badge { opacity: 1; transform: none }
    .wait::after { content: ""; position: absolute; left: 50%; top: 50%; width: 46px; height: 46px; margin: -23px; border-radius: 50%; border: 3px solid rgba(255,255,255,.16); border-top-color: var(--c); animation: r .9s linear infinite; pointer-events: none }
    @keyframes r { to { rotate: 360deg } }
    .bar { position: absolute; left: 12px; right: 12px; bottom: 8px; opacity: 0; transform: translateY(10px); transition: .25s; pointer-events: none }
    .up .bar { opacity: 1; transform: none; pointer-events: auto }
    .line1 { height: 16px; display: flex; align-items: center; cursor: pointer; touch-action: none }
    .track { position: relative; width: 100%; height: 3px; border-radius: 9px; background: rgba(255,255,255,.22); transition: height .15s }
    .line1:hover .track, .drag .track { height: 6px }
    .track b, .track u { position: absolute; left: 0; top: 0; bottom: 0; border-radius: 9px; background: rgba(255,255,255,.28); width: 0 }
    .track u { background: var(--c); box-shadow: 0 0 12px -1px var(--c) }
    .track u::after { content: ""; position: absolute; right: -7px; top: 50%; width: 14px; height: 14px; margin-top: -7px; border-radius: 50%; background: var(--c); border: 2.5px solid #fff; scale: 0; transition: scale .15s }
    .line1:hover u::after, .drag u::after { scale: 1 }
    .tip { position: absolute; bottom: 16px; translate: -50% 0; padding: 2px 7px; border-radius: 7px; background: rgba(10,10,15,.85); font-size: 11px; opacity: 0; pointer-events: none }
    .line1:hover .tip, .drag .tip { opacity: 1 }
    .row { display: flex; align-items: center; gap: 3px; height: 34px }
    button { all: unset; box-sizing: border-box; width: 32px; height: 32px; border-radius: 50%; display: grid; place-items: center; cursor: pointer; transition: background .15s, transform .15s }
    button:hover { background: rgba(255,255,255,.14) } button:active { transform: scale(.88) }
    button svg { width: 18px; height: 18px; fill: #fff }
    button .line, .both { stroke: #fff; stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round } button .line { fill: none }
    button.go { background: var(--c); margin-right: 3px } button.go:hover { filter: brightness(1.12) }
    button.rate { width: auto; padding: 0 9px; border-radius: 99px; font: 600 12px "Segoe UI Variable Text", "Segoe UI", sans-serif }
    .vol { width: 0; overflow: hidden; transition: width .2s; display: flex; align-items: center; height: 32px }
    .vs:hover .vol, .vol.drag { width: 72px } .vs { display: flex; align-items: center }
    .vol div { position: relative; width: 60px; height: 4px; margin: 0 6px; border-radius: 9px; background: rgba(255,255,255,.25) }
    .vol div u { position: absolute; inset: 0 auto 0 0; border-radius: 9px; background: #fff }
    .time { font-variant-numeric: tabular-nums; margin-left: 7px; color: rgba(255,255,255,.88); white-space: nowrap }
    .live { display: none; align-items: center; gap: 5px; margin-left: 7px; padding: 2px 8px; border-radius: 6px; background: var(--c); font-weight: 700; font-size: 11px; letter-spacing: .04em }
    .islive .live { display: flex } .islive .time, .islive .line1, .islive .skip, .islive .rate { display: none }
    .gap { flex: 1 }
    .thin { position: absolute; left: 0; bottom: 0; height: 2.5px; background: var(--c); width: 0; opacity: .9; transition: opacity .2s; pointer-events: none }
    .up .thin, .islive .thin { opacity: 0 }
    .note { position: absolute; left: 50%; bottom: 14px; translate: -50% 0; padding: 5px 12px; border-radius: 99px; background: rgba(10,10,15,.72); white-space: nowrap; opacity: 0; transition: opacity .2s; pointer-events: none }
    .side .badge { scale: .62 } .side .bar { display: none } .side.up .note { opacity: 1 }
    @container (max-width: 430px) { .skip, .pip, .cc, .vol, .rate { display: none !important } }
    @container (max-width: 250px) { .chip, .time, .full { display: none !important } .badge { scale: .7 } }
    @container (max-height: 150px) { .chip { display: none } .badge { scale: .7 } }
    @media (prefers-reduced-motion: reduce) { * { transition: none !important } }`;

  function controls(v) {
    const { name, color } = place();
    const hostEl = document.createElement("ash-player");
    const shadow = hostEl.attachShadow({ mode: "closed" });
    styles(shadow, LOOKS);
    const button = (cls, i, title, f) => {
      const b = make("button", cls, ...(i ? [icon(i)] : []));
      b.title = title;
      b.tabIndex = -1;
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        f();
      });
      return b;
    };
    const skip = (s) => {
      v.currentTime = Math.max(0, Math.min((Number.isFinite(v.duration) ? v.duration : v.currentTime + s) - 0.1, v.currentTime + s));
    };
    const toggle = () => {
      if (v.ended) v.currentTime = 0;
      stopped = !v.paused;
      if (v.paused || v.ended) v.play().catch(() => {});
      else v.pause();
      flash();
    };
    const RATES = [1, 1.25, 1.5, 2, 0.75];
    const badge = make("div", "badge", icon("play"));
    const go = button("go", "pause", "Play or pause (space)", toggle);
    const mute = button("", "loud", "Sound (M)", () => say("hear", { on: !sound }));
    const rate = button("rate", null, "Speed", () => {
      v.playbackRate = RATES[(RATES.indexOf(v.playbackRate) + 1) % RATES.length];
      fresh();
    });
    const words = at("youtube.com") ? document.querySelector(".ytp-subtitles-button") : null;
    const cc = button("cc", "cc", "Subtitles", () => words?.click());
    if (!words || words.style.display === "none") cc.style.display = "none";
    const pip = button("pip", "pip", "Over your other windows", () => (document.pictureInPictureElement ? document.exitPictureInPicture() : v.requestPictureInPicture())?.catch?.(() => {}));
    const full = button("full", "full", "Full size (F)", () => say("full"));
    const level = make("u");
    const vol = make("span", "vol", make("div", "", level));
    const played = make("u");
    const loaded = make("b");
    const tip = make("span", "tip");
    const track = make("div", "track", loaded, played, tip);
    const line = make("div", "line1", track);
    const time = make("span", "time");
    const thin = make("div", "thin");
    const row = make("div", "row", go, button("skip", "back", "10 seconds back (←)", () => skip(-10)), button("skip", "on", "10 seconds on (→)", () => skip(10)), make("span", "vs", mute, vol), time, make("span", "live", "LIVE"), make("span", "gap"), rate, cc, pip, full);
    const bar = make("div", "bar", line, row);
    const chip = make("div", "chip", make("i", "", icon("play")), make("span", "", name));
    const p = make("div", `p${name === "YouTube" ? " yt" : ""}`, chip, badge, bar, thin, make("div", "note", "Click to watch this one"));
    p.style.setProperty("--c", color);
    p.tabIndex = 0;
    shadow.append(p);
    document.documentElement.append(hostEl);

    let away;
    const sink = () => {
      p.classList.remove("up");
      document.documentElement.removeAttribute("ash-up");
    };
    const rise = () => {
      p.classList.add("up");
      document.documentElement.toggleAttribute("ash-up", large);
      fresh();
      clearTimeout(away);
      away = setTimeout(() => !v.paused && !p.querySelector(".drag") && !bar.matches(":hover") && sink(), 2200);
    };
    let flashing;
    const flash = () => {
      badge.replaceChildren(icon(v.ended ? "again" : v.paused ? "play" : "pause"));
      p.classList.add("flash");
      clearTimeout(flashing);
      flashing = setTimeout(() => p.classList.remove("flash"), 420);
    };
    /** Slide along something: f gets 0–1. */
    const slide = (el, mark, f) => {
      const go = (e) => {
        const r = el.getBoundingClientRect();
        f(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)));
      };
      el.parentElement.addEventListener("pointerdown", (e) => {
        e.stopPropagation();
        mark.classList.add("drag");
        el.parentElement.setPointerCapture(e.pointerId);
        go(e);
      });
      el.parentElement.addEventListener("pointermove", (e) => mark.classList.contains("drag") && go(e));
      for (const end of ["pointerup", "pointercancel"]) el.parentElement.addEventListener(end, () => mark.classList.remove("drag"));
      el.parentElement.addEventListener("click", (e) => e.stopPropagation());
    };
    slide(track, line, (n) => {
      if (Number.isFinite(v.duration)) v.currentTime = n * v.duration;
      fresh();
    });
    line.addEventListener("pointermove", (e) => {
      const r = track.getBoundingClientRect();
      const n = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
      tip.style.left = `${n * 100}%`;
      tip.textContent = clock(n * v.duration);
    });
    slide(vol.firstChild, vol, (n) => {
      v.volume = n;
      if (!sound) say("hear", { on: true });
      fresh();
    });

    const fresh = () => {
      const live = v.duration === Infinity;
      p.classList.toggle("islive", live);
      p.classList.toggle("side", !large);
      p.classList.toggle("still", (v.paused || v.ended) && large);
      p.classList.toggle("wait", !v.paused && !v.ended && v.readyState < 3);
      if (v.paused) p.classList.add("up");
      const n = v.duration > 0 && !live ? v.currentTime / v.duration : 0;
      thin.style.width = `${n * 100}%`;
      if (!p.classList.contains("up")) return;
      played.style.width = `${n * 100}%`;
      const b = v.buffered;
      let end = 0;
      for (let k = 0; k < b.length; k++) if (b.start(k) <= v.currentTime + 0.5) end = b.end(k);
      loaded.style.width = `${v.duration > 0 && !live ? (end / v.duration) * 100 : 0}%`;
      time.textContent = `${clock(v.currentTime)} / ${clock(v.duration)}`;
      const set = (el, i) => {
        if (el.ashIcon !== i) {
          el.ashIcon = i;
          el.replaceChildren(icon(i));
        }
      };
      set(go, v.ended ? "again" : v.paused ? "play" : "pause");
      if (!p.classList.contains("flash")) set(badge, v.ended ? "again" : "play");
      set(mute, sound && v.volume > 0 ? "loud" : "mute");
      level.style.width = `${(sound ? v.volume : 0) * 100}%`;
      rate.textContent = `${v.playbackRate}×`;
    };

    p.addEventListener("pointermove", rise);
    p.addEventListener("pointerleave", () => !v.paused && sink());
    let clicks;
    p.addEventListener("click", () => {
      p.focus({ preventScroll: true });
      if (!large) return say("focus");
      // Twice is for full size: don't stop and start it on the way.
      clearTimeout(clicks);
      clicks = setTimeout(toggle, 210);
    });
    p.addEventListener("dblclick", () => {
      clearTimeout(clicks);
      if (large) say("full");
    });
    p.addEventListener("contextmenu", (e) => e.preventDefault());
    const stop = new AbortController();
    const events = { signal: stop.signal };
    for (const k of ["play", "pause", "ended", "waiting", "playing", "timeupdate", "durationchange", "volumechange", "ratechange", "seeking"]) v.addEventListener(k, fresh, events);
    v.addEventListener("play", rise, events);
    addEventListener(
      "keydown",
      (e) => {
        if (e.ctrlKey || e.altKey || e.metaKey) return;
        const k = e.key.toLowerCase();
        const f = { " ": toggle, k: toggle, arrowleft: () => skip(-5), arrowright: () => skip(5), j: () => skip(-10), l: () => skip(10), arrowup: () => (v.volume = Math.min(1, v.volume + 0.05)), arrowdown: () => (v.volume = Math.max(0, v.volume - 0.05)), m: () => say("hear", { on: !sound }), f: () => say("full") }[k];
        if (!f) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        f();
        rise();
      },
      { capture: true, signal: stop.signal },
    );
    rise();
    return {
      fresh,
      remove() {
        stop.abort();
        clearTimeout(away);
        clearTimeout(clicks);
        hostEl.remove();
      },
    };
  }
}
