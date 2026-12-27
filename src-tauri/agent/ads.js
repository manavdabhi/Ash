// Advertisements. Requests are stopped by Ash itself (services/guard.rs); here
// goes what's left on the page: empty places, notices, and YouTube's adverts,
// which come from the same place as the videos.

if (ASH.ads && (at("youtube.com") || at("youtube-nocookie.com"))) {
  const NAMES = ["adPlacements", "adSlots", "playerAds", "adBreakHeartbeatParams"];
  const prune = (o, deep = 0) => {
    if (!o || typeof o !== "object") return o;
    if (Array.isArray(o)) {
      if (deep < 2 && o.length < 20) o.forEach((x) => prune(x, deep + 1));
      return o;
    }
    for (const n of NAMES) if (n in o) delete o[n];
    if (o.playerResponse) prune(o.playerResponse, deep + 1);
    return o;
  };
  const wrap = (owner, name, f) => {
    owner[name] = new Proxy(owner[name], { apply: f });
  };
  wrap(JSON, "parse", (t, self, a) => prune(Reflect.apply(t, self, a)));
  wrap(Response.prototype, "json", (t, self, a) => Reflect.apply(t, self, a).then((o) => prune(o)));
  let first;
  try {
    Object.defineProperty(window, "ytInitialPlayerResponse", { configurable: true, get: () => first, set: (v) => (first = prune(v)) });
  } catch {}
  // One that got through anyway: to its end, and on.
  setInterval(() => {
    const player = document.querySelector(".html5-video-player.ad-showing");
    if (!player) return;
    player.querySelector(".ytp-skip-ad-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern")?.click();
    const v = player.querySelector("video");
    if (v && v.duration > 0 && Number.isFinite(v.duration) && v.currentTime < v.duration - 0.2) {
      v.muted = true;
      v.currentTime = v.duration - 0.1;
    }
  }, 400);
}

/** Hide what these selectors match. A bad one mustn't spoil the others. */
let hiding = null;
const hide = (selectors) => {
  hiding ??= styles(document, "");
  const rule = (list) => hiding.insertRule(`${list.join(",")}{display:none!important}`, hiding.cssRules.length);
  for (let i = 0; i < selectors.length; i += 50) {
    const some = selectors.slice(i, i + 50);
    try {
      rule(some);
    } catch {
      for (const s of some)
        try {
          rule([s]);
        } catch {}
    }
  }
};

if (ASH.ads && top_) {
  orders.hide = hide;
  tell("looks", { c: [], i: [], first: true });
  const seen = new Set();
  let c = [];
  let i = [];
  const note = (e) => {
    if (e.id && typeof e.id === "string" && !seen.has(`#${e.id}`)) {
      seen.add(`#${e.id}`);
      i.push(e.id);
    }
    for (const n of e.classList ?? [])
      if (!seen.has(n)) {
        seen.add(n);
        c.push(n);
      }
  };
  let due = 0;
  let fresh = [];
  const look = () => {
    due = 0;
    for (const n of fresh) {
      if (n.nodeType !== 1 || !n.isConnected) continue;
      note(n);
      n.querySelectorAll("[id],[class]").forEach(note);
    }
    fresh = [];
    if (c.length || i.length) {
      tell("looks", { c: c.slice(0, 4000), i: i.slice(0, 4000) });
      c = [];
      i = [];
    }
  };
  whenReady(() => {
    fresh = [document.documentElement];
    look();
    new MutationObserver((all) => {
      for (const m of all) if (m.type === "childList") fresh.push(...m.addedNodes);
      else fresh.push(m.target);
      if (!due) due = setTimeout(look, 600);
    }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "id"] });
  });
}
