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
import { dequeue, enqueue, type Queued } from "./banners";
import { catchRect, hitRect, sizeFor } from "./layout";

const HOVER_INTENT_MS = 80;
const LEAVE_DELAY_MS = 400;
const BANNER_GAP_MS = 380;

let queue: Queued[] = [];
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

/** Click on the pill (any compact state) opens the card. */
export function onPillClick() {
  const { mode, banner } = ui();
  if (mode === "expanded" || mode === "catch") return;
  expand(banner ? moduleForBanner(banner) : undefined);
}

function moduleForBanner(b: Banner): ModuleId | undefined {
  switch (b.kind) {
    case "media":
      return "media";
    case "salah":
    case "salahSoon":
      return "salah";
    case "nudge":
    case "greeting":
      return "activity";
    case "clipboard":
    case "shelf":
      return "shelf";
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
  if (current && current.key === b.key && ui().mode === "banner") {
    // Same key while showing: update in place and restart its clock.
    setUi({ banner: { ...b, id: current.id } });
    startBannerTimer(b.durationMs);
    return;
  }
  queue = enqueue(queue, b, Date.now());
  schedulePump(0);
}

function schedulePump(delay: number) {
  clear(pumpTimer);
  pumpTimer = window.setTimeout(pump, delay);
}

function pump() {
  const { mode, inside } = ui();
  if (mode !== "collapsed" || inside || !useData.getState().visible) return;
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
  const { settings, media } = useData.getState();
  const scale = settings?.appearance.pillScale ?? 1;
  const offsetY = settings?.general.offsetY ?? 8;
  const size = sizeFor(mode, scale, media.playing);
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
  on(EV.clipboard, () => useData.setState((s) => ({ clipVersion: s.clipVersion + 1 })));
  on(EV.shelf, () => useData.setState((s) => ({ shelfVersion: s.shelfVersion + 1 })));

  useUi.subscribe((s, prev) => {
    if (s.mode !== prev.mode) reportHitRect();
  });
  useData.subscribe((s, prev) => {
    if (s.media.playing !== prev.media.playing) reportHitRect();
  });

  window.addEventListener("keydown", (e) => {
    if (ui().mode !== "expanded") return;
    if (e.key === "Escape") collapse();
    else if (e.key === "ArrowRight") stepModule(1);
    else if (e.key === "ArrowLeft") stepModule(-1);
    else if (/^[1-5]$/.test(e.key)) showModule(MODULES[Number(e.key) - 1]);
  });
  window.addEventListener("blur", () => {
    // In Tauri the focus event from Rust handles this; in a browser preview, use blur.
    if (!("__TAURI_INTERNALS__" in window)) collapse();
  });
}
