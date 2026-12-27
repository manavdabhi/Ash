// Runs inside the pages Ash opens (never in Ash's own UI). These files are put
// together, in one function, by services/pages.rs, which fills in ASH:
//   mode   "wall" | "tile" | "music" | "site"   what the page is for
//   home   origin of Ash's own pages
//   ads    block advertisements
//   dark   give websites Ash's looks
// Pages can't reach Ash. They can only post the few messages below, and Ash
// treats each of them as coming from a stranger.

const top_ = window.top === window;
const host = location.hostname.replace(/^(www|m)\./, "");
const at = (domain) => host === domain || host.endsWith(`.${domain}`);

/** Tell Ash something (only the page itself can, not the frames in it). */
const bridge = window.chrome?.webview;
const send = bridge?.postMessage?.bind(bridge);
const tell = (what, more = {}) => {
  // As text: Tauri listens too, and an object is lost on the way to Ash because Tauri can't read it.
  if (top_ && send) send(`ash:${JSON.stringify({ ash: what, ...more })}`);
};

const styles = (root, css) => {
  const s = new CSSStyleSheet();
  s.replaceSync(css);
  root.adoptedStyleSheets = [...root.adoptedStyleSheets, s];
  return s;
};

/** Run once there's a document to work on. */
const whenReady = (f) => (document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", f, { once: true }) : f());

/** The page's own large Play button, if it has one. */
const playButton = () => {
  const seen = (e) => {
    const r = e.getBoundingClientRect();
    return r.width > 14 && r.height > 14;
  };
  const says = (e) => `${e.getAttribute("aria-label") ?? ""} ${e.title ?? ""} ${(e.textContent ?? "").trim().slice(0, 24)}`.trim();
  const named = (e) => /^(play|listen|watch now|▶)/i.test(says(e)) || (!says(e) && /play/i.test(e.getAttribute("class") ?? ""));
  const size = (e) => Math.min(e.getBoundingClientRect().width, 120) * Math.min(e.getBoundingClientRect().height, 120);
  const all = [];
  const look = (root, deep) => {
    all.push(...root.querySelectorAll("button, [role='button'], a[class*='play' i], [class*='play-button' i], [class*='playbutton' i]"));
    if (deep < 6) for (const e of root.querySelectorAll("*")) if (e.shadowRoot) look(e.shadowRoot, deep + 1);
  };
  look(document, 0);
  return all
    .filter((e) => seen(e) && named(e) && !/^play(list|er|s\b)/i.test(says(e)) && !/google/i.test(e.getAttribute("class") ?? ""))
    .sort((a, b) => size(b) - size(a))[0];
};

/** On some the part drawn as a button listens, on others what's around it: a
 *  click on the inner one reaches both. */
const push = (b) => {
  const inner = [...b.querySelectorAll("[class*='play' i]")].find((e) => e instanceof HTMLElement);
  (inner ?? b).click();
};

// What Ash asks of a page. A page could call it too, on itself; it gains
// nothing by that.
const orders = {};
if (top_)
  try {
    Object.defineProperty(window, "__ash", { value: (what, x) => orders[what]?.(x) });
  } catch {}
