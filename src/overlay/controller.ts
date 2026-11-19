// The overlay's behaviour: hover intent, expand/collapse, the banner queue,
// drag-catching and reporting the clickable area to Rust. Components stay
// purely presentational; they call the small API exported here.

import type { Banner } from "@/bindings/Banner";
import type { CursorEvent } from "@/bindings/CursorEvent";
import type { DropEvent } from "@/bindings/DropEvent";
import type { Settings } from "@/bindings/Settings";
import { api, EV, on } from "@/lib/backend";
import { useData } from "@/store/data";
import { MODULES, useUi, type Mode, type ModuleId } from "@/store/ui";
import { startPersonality } from "@/personality/director";
import { breaksFocus, dequeue, enqueue, type Queued } from "./banners";
import { cardSize, catchRect, hitRect, isRichBanner, sizeFor } from "./layout";

const HOVER_INTENT_MS = 80;
const LEAVE_DELAY_MS = 400;
const BANNER_GAP_MS = 380;

let queue: Queued[] = [];
/** Quiet banners held back during a focus session (latest per key). */
let held: Queued[] = [];
let hoverTimer: number | undefined;
let leaveTimer: number | undefined;
let bannerTimer: number | undefined;
let bannerRemaining = 0;
let bannerStartedAt = 0;
let catchTimer: number | undefined;
let pumpTimer: number | undefined;
let modeBeforeCatch: Mode = "collapsed";
let bannerSeq = 0;

const ui = () => useUi.getState();
const setUi = (patch: Parameters<ReturnType<typeof useUi.getState>["set"]>[0]) => ui().set(patch);

function clear(t: number | undefined) {
  if (t !== undefined) window.clearTimeout(t);
}

// ───────────── public API for components ─────────────

export function expand(module?: ModuleId) {
  clear(hoverTimer);
  clear(leaveTimer);
  pauseBanner();
  // Ashley's "about to send" card must not get lost: show it again after.
  const b = ui().banner;
  if (b && ui().mode === "banner" && b.kind === "ashleyConfirm") {
    queue = enqueue(queue, { ...b, durationMs: Math.max(3000, bannerRemaining) }, Date.now());
  }
  const patch: Parameters<typeof setUi>[0] = { mode: "expanded", banner: null };
  if (module) patch.module = module;
  setUi(patch);
  api.setExpanded(true).catch(() => {});
}

export function collapse() {
  if (ui().mode !== "expanded") return;
  setUi({ mode: "collapsed" });
  api.setExpanded(false).catch(() => {});
  if (ui().inside) scheduleHover();
  schedulePump(BANNER_GAP_MS);
}

export function toggle() {
  if (ui().mode === "expanded") collapse();
  else expand();
}

export function showModule(id: ModuleId) {
  const cur = MODULES.indexOf(ui().module);
  const next = MODULES.indexOf(id);
  if (cur === next) return;
  setUi({ module: id, direction: next > cur ? 1 : -1 });
}

export function stepModule(delta: 1 | -1) {
  const i = MODULES.indexOf(ui().module);
  const next = (i + delta + MODULES.length) % MODULES.length;
  setUi({ module: MODULES[next], direction: delta });
}

/** Click on the pill (any compact state) opens the card, or starts a drafted timer. */
export function onPillClick() {
  const { mode, banner, timerDraft } = ui();
  if (mode === "expanded" || mode === "catch") return;
  if (timerDraft !== null) {
    commitDraft();
    return;
  }
  if (mode === "banner" && banner) {
    // Ashley's confirm only answers to its buttons.
    if (banner.kind === "ashleyConfirm") return;
    if (banner.click) {
      runBannerAction(banner, banner.click);
      return;
    }
  }
  const unread = useData.getState().unread > 0;
  expand(banner ? moduleForBanner(banner) : unread ? "inbox" : undefined);
}

/** A button on the current banner was clicked. */
export function onBannerAction(action: string) {
  const b = ui().banner;
  if (b && ui().mode === "banner") runBannerAction(b, action);
}

function runBannerAction(b: Banner, action: string) {
  api.bannerAction(b.key, action).catch(() => {});
  if (action === "inbox") {
    expand("inbox");
    return;
  }
  // Rust answers these with a follow-up banner under the same key.
  if (b.kind === "ashleyConfirm" || action === "copy") {
    if (b.kind === "ashleyConfirm") decided.add(b.key);
    return;
  }
  clear(bannerTimer);
  bannerTimer = undefined;
  endBanner();
}

/** Ashley confirms already answered (so the countdown doesn't answer again). */
const decided = new Set<string>();

/** Banners that jump the queue: Ashley about to send, someone calling. */
function urgent(b: Banner) {
  return b.kind === "ashleyConfirm" || b.kind === "call";
}

// ───────────── focus timer: scroll on the pill to set minutes ─────────────

const STEP_MIN = 5;
let draftTimer: number | undefined;
let wheelAcc = 0;
let lastAdjust = 0;

function focusActive() {
  const t = useData.getState().timer;
  return t.active;
}

function commitDraft() {
  window.clearTimeout(draftTimer);
  const minutes = ui().timerDraft;
  setUi({ timerDraft: null });
  if (minutes !== null) api.timerStart(minutes).catch(() => {});
}

/** Wheel over the compact pill: choose minutes, or adjust a running session. */
export function onPillWheel(deltaY: number) {
  // Touchpads send many small deltas; a mouse notch is ~100.
  wheelAcc += deltaY;
  if (Math.abs(wheelAcc) < 40) return;
  const dir = wheelAcc < 0 ? 1 : -1; // scroll up = more time
  wheelAcc = 0;
  if (focusActive()) {
    const now = Date.now();
    if (now - lastAdjust < 90) return;
    lastAdjust = now;
    api.timerAdd(dir * STEP_MIN).catch(() => {});
    return;
  }
  const base = useData.getState().settings?.focus.defaultMinutes ?? 25;
  const cur = ui().timerDraft;
  const next = cur === null ? base : cur + dir * STEP_MIN;
  window.clearTimeout(draftTimer);
  if (next < STEP_MIN) {
    setUi({ timerDraft: null });
    return;
  }
  setUi({ timerDraft: Math.min(180, next) });
  // Stop scrolling for a moment and it starts.
  draftTimer = window.setTimeout(commitDraft, 1800);
}

function moduleForBanner(b: Banner): ModuleId | undefined {
  switch (b.kind) {
    case "media":
      return "media";
    case "salah":
    case "salahSoon":
      return "salah";
    case "nudge":
      return "activity";
    case "greeting":
    case "reminder":
    case "countdown":
    case "focus":
      return "today";
    case "clipboard":
    case "shelf":
      return "shelf";
    case "message":
    case "code":
    case "meeting":
    case "call":
    case "missedCall":
    case "away":
      return "inbox";
    case "battery":
    case "batteryLow":
    case "charged":
    case "networkDown":
    case "networkUp":
    case "disk":
    case "download":
      return "system";
    default:
      return undefined;
  }
}

// ───────────── hover intent ─────────────

function scheduleHover() {
  clear(hoverTimer);
  hoverTimer = window.setTimeout(() => {
    if (ui().inside && ui().mode === "collapsed") setUi({ mode: "hover" });
  }, HOVER_INTENT_MS);
}

function onCursor(e: CursorEvent) {
  const wasInside = ui().inside;
  setUi({ inside: e.inside, cursor: e.near || e.inside ? { x: e.x, y: e.y } : null });
  if (e.inside === wasInside) return;
  const mode = ui().mode;
  if (e.inside) {
    clear(leaveTimer);
    if (mode === "collapsed") scheduleHover();
    if (mode === "banner") pauseBanner();
  } else {
    clear(hoverTimer);
    if (mode === "hover") {
      leaveTimer = window.setTimeout(() => {
        if (!ui().inside && ui().mode === "hover") {
          setUi({ mode: "collapsed" });
          schedulePump(BANNER_GAP_MS);
        }
      }, LEAVE_DELAY_MS);
    }
    if (mode === "banner") resumeBanner();
  }
}

// ───────────── banners ─────────────

function onBanner(b: Banner) {
  const current = ui().banner;
  const mode = ui().mode;
  if (current && current.key === b.key && mode === "banner") {
    // Same key while showing: update in place and restart its clock.
    if (b.kind !== "ashleyConfirm") decided.delete(b.key);
    setUi({ banner: { ...b, id: current.id } });
    startBannerTimer(b.durationMs);
    return;
  }
  if (b.kind === "ashleyConfirm") decided.delete(b.key);
  queue = enqueue(queue, b, Date.now());
  if (urgent(b)) {
    if (mode === "banner" && current && !urgent(current)) {
      // Put what's showing back in line and make room right away.
      pauseBanner();
      queue = enqueue(queue, { ...current, durationMs: Math.max(2500, bannerRemaining) }, Date.now() - 1);
      setUi({ mode: ui().inside ? "hover" : "collapsed", banner: null });
      schedulePump(220);
      return;
    }
    if (mode === "expanded" && b.kind === "ashleyConfirm") {
      collapse();
      return;
    }
  }
  schedulePump(0);
}

function schedulePump(delay: number) {
  clear(pumpTimer);
  pumpTimer = window.setTimeout(pump, delay);
}

function holdingBanners() {
  const { timer, settings } = useData.getState();
  return timer.active && !timer.paused && (settings?.focus.holdBanners ?? true);
}

function pump() {
  const { mode, inside, timerDraft } = ui();
  if (timerDraft !== null || !useData.getState().visible) return;
  // Urgent banners show even while the cursor rests on the pill (and wait for it).
  const first = queue[0]?.banner;
  const canInterrupt = !!first && urgent(first) && mode === "hover";
  if ((mode !== "collapsed" || inside) && !canInterrupt) return;
  // During focus, quiet banners wait until the session is over.
  if (holdingBanners()) {
    for (const q of queue.filter((q) => !breaksFocus(q.banner))) {
      held = held.filter((h) => h.banner.key !== q.banner.key).concat(q).slice(-5);
    }
    queue = queue.filter((q) => breaksFocus(q.banner));
  }
  const [next, rest] = dequeue(queue, Date.now());
  queue = rest;
  if (!next) return;
  setUi({ mode: "banner", banner: { ...next, id: ++bannerSeq } });
  startBannerTimer(next.durationMs);
}

function startBannerTimer(ms: number) {
  clear(bannerTimer);
  bannerRemaining = ms;
  bannerStartedAt = Date.now();
  if (!ui().inside) bannerTimer = window.setTimeout(endBanner, ms);
}

function pauseBanner() {
  if (bannerTimer === undefined) return;
  clear(bannerTimer);
  bannerTimer = undefined;
  bannerRemaining = Math.max(1200, bannerRemaining - (Date.now() - bannerStartedAt));
}

function resumeBanner() {
  if (ui().mode !== "banner") return;
  bannerStartedAt = Date.now();
  bannerTimer = window.setTimeout(endBanner, Math.max(1200, bannerRemaining));
}

function endBanner() {
  bannerTimer = undefined;
  if (ui().mode !== "banner") return;
  // Ashley's countdown ran out without a "Cancel": send it.
  const b = ui().banner;
  if (b && b.kind === "ashleyConfirm" && !decided.has(b.key)) {
    decided.add(b.key);
    api.bannerAction(b.key, "send").catch(() => {});
  }
  setUi({ mode: ui().inside ? "hover" : "collapsed", banner: null });
  schedulePump(BANNER_GAP_MS);
}

// ───────────── drag & drop catching ─────────────

function onDrop(e: DropEvent) {
  const mode = ui().mode;
  switch (e.phase) {
    case "enter":
      clear(catchTimer);
      if (mode !== "catch") modeBeforeCatch = mode === "banner" ? "collapsed" : mode;
      if (mode === "banner") pauseBanner();
      setUi({ mode: "catch", drag: { kinds: e.kinds, caught: 0 } });
      break;
    case "leave":
      if (mode === "catch") {
        setUi({ mode: modeBeforeCatch === "expanded" ? "expanded" : "collapsed", drag: null });
        schedulePump(BANNER_GAP_MS);
      }
      break;
    case "drop":
      setUi({ drag: { kinds: ui().drag?.kinds ?? [], caught: e.caught } });
      clear(catchTimer);
      catchTimer = window.setTimeout(() => {
        const back = modeBeforeCatch === "expanded" ? "expanded" : "collapsed";
        setUi({ mode: back, drag: null, shelfTab: "shelf" });
        schedulePump(BANNER_GAP_MS);
      }, 1100);
      break;
    default:
      break;
  }
}

// ───────────── hit area ─────────────

let lastRect = "";

function reportHitRect() {
  const { mode } = ui();
  const { settings, media, timer } = useData.getState();
  const scale = settings?.appearance.pillScale ?? 1;
  const offsetY = settings?.general.offsetY ?? 8;
  const { banner, module, cardHeights } = ui();
  const size = sizeFor(mode, scale, media.playing || timer.active, isRichBanner(banner), cardSize(module, cardHeights));
  const rect = hitRect(size, offsetY);
  const key = JSON.stringify(rect);
  if (key === lastRect) return;
  lastRect = key;
  api.setHitRect(rect, catchRect(offsetY)).catch(() => {});
}

// ───────────── startup ─────────────

let started = false;

export function startOverlay() {
  if (started) return;
  started = true;
  const data = useData.getState;

  // A reloaded webview starts collapsed; make Rust agree.
  api.setExpanded(false).catch(() => {});
  api
    .snapshot()
    .then((s) => {
      data().applySnapshot(s);
      reportHitRect();
      startPersonality({ banner: onBanner });
    })
    .catch(() => {});

  on<CursorEvent>(EV.cursor, onCursor);
  on<boolean>(EV.visibility, (visible) => {
    useData.setState({ visible });
    if (!visible) {
      clear(hoverTimer);
      clear(leaveTimer);
      // Ashley can't be confirmed while Ash is hidden: let it ask out loud.
      const pending = [ui().banner, ...queue.map((q) => q.banner)].filter(
        (b): b is Banner => !!b && b.kind === "ashleyConfirm" && !decided.has(b.key),
      );
      for (const b of pending) {
        decided.add(b.key);
        api.bannerAction(b.key, "unseen").catch(() => {});
      }
      queue = queue.filter((q) => q.banner.kind !== "ashleyConfirm");
      if (ui().mode !== "expanded") setUi({ mode: "collapsed", banner: null });
    } else schedulePump(600);
  });
  on<boolean>(EV.toggle, (expanded) => {
    if (expanded) expand();
    else collapse();
  });
  on<boolean>(EV.focus, (focused) => {
    if (!focused) collapse();
  });
  on<Banner>(EV.banner, onBanner);
  on<DropEvent>(EV.drop, onDrop);
  on(EV.mood, (mood) => useData.setState({ mood: mood as never }));
  on(EV.media, (media) => useData.setState({ media: media as never }));
  on(EV.activity, (activity) => useData.setState({ activity: activity as never }));
  on(EV.system, (system) => useData.setState({ system: system as never }));
  on(EV.resources, (resources) => useData.setState({ resources: resources as never }));
  on(EV.salah, (salah) => useData.setState({ salah: salah as never }));
  on<Settings>(EV.settings, (settings) => {
    useData.setState({ settings });
    reportHitRect();
  });
  on(EV.timer, (timer) => useData.setState({ timer: timer as never }));
  on(EV.reminders, () => useData.setState((s) => ({ remindersVersion: s.remindersVersion + 1 })));
  on<number>(EV.inbox, (unread) => useData.setState((s) => ({ unread, inboxVersion: s.inboxVersion + 1 })));
  on(EV.clipboard, () => useData.setState((s) => ({ clipVersion: s.clipVersion + 1 })));
  on(EV.shelf, () => useData.setState((s) => ({ shelfVersion: s.shelfVersion + 1 })));

  useUi.subscribe((s, prev) => {
    if (s.mode !== prev.mode || s.banner !== prev.banner || s.module !== prev.module || s.cardHeights !== prev.cardHeights) {
      reportHitRect();
    }
  });
  useData.subscribe((s, prev) => {
    if (s.media.playing !== prev.media.playing || s.timer.active !== prev.timer.active) reportHitRect();
    // Focus over: let the held banners through (song changes are stale by now).
    if (prev.timer.active && !s.timer.active && held.length) {
      const now = Date.now();
      for (const h of held.filter((h) => h.banner.priority !== "low")) queue = enqueue(queue, h.banner, now);
      held = [];
      schedulePump(1200);
    }
  });

  window.addEventListener("keydown", (e) => {
    if (ui().mode !== "expanded") return;
    // Typing in a field (e.g. adding a reminder) mustn't switch cards.
    if ((e.target as HTMLElement | null)?.closest?.("input, textarea")) return;
    if (e.key === "Escape") collapse();
    else if (e.key === "ArrowRight") stepModule(1);
    else if (e.key === "ArrowLeft") stepModule(-1);
    else if (/^[1-7]$/.test(e.key)) showModule(MODULES[Number(e.key) - 1]);
  });
  window.addEventListener("blur", () => {
    // In Tauri the focus event from Rust handles this; in a browser preview, use blur.
    if (!("__TAURI_INTERNALS__" in window)) collapse();
  });
}
