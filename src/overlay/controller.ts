// The overlay's behaviour: hover intent, open/close, the banner queue, Claude's
// permission prompts, the volume bar, sliding the island between floating,
// notch and tucked, drag-catching, and reporting the clickable area to Rust.
// Components stay presentational; they call the small API exported here.

import type { Banner } from "@/bindings/Banner";
import type { AppsState } from "@/bindings/AppsState";
import type { Accounts } from "@/bindings/Accounts";
import type { ClaudeState } from "@/bindings/ClaudeState";
import type { CursorEvent } from "@/bindings/CursorEvent";
import type { FileInfo } from "@/bindings/FileInfo";
import type { HostedApp } from "@/bindings/HostedApp";
import type { Library } from "@/bindings/Library";
import type { DropEvent } from "@/bindings/DropEvent";
import type { PageState } from "@/bindings/PageState";
import type { NotifItem } from "@/bindings/NotifItem";
import type { Settings } from "@/bindings/Settings";
import type { VolumeState } from "@/bindings/VolumeState";
import { api, EV, on } from "@/lib/backend";
import { mixHex, parseHex } from "@/lib/format";
import { PHASES } from "@/personality/ambient";
import { startPersonality } from "@/personality/director";
import { usePersonality } from "@/personality/store";
import { useData } from "@/store/data";
import { openAll } from "@/viewer/store";
import { MODULES, useUi, type Mode, type ModuleId, type MusicView } from "@/store/ui";
import { pendingAsk, putAside, type Ask } from "./asks";
import { dequeue, enqueue, makeBanner, type Queued } from "./banners";
import { applyZone, DRAG_START, zoneFor, type DockState } from "./dock";
import { BUBBLE, BUBBLE_GAP, CAN_FILL, cardSize, catchRect, edgeRect, hitRect, isRichBanner, sizeFor, withDock } from "./layout";
import { DONE_MS, liveKinds, liveSession } from "./live";
import { isHidden } from "./sight";

const HOVER_INTENT_MS = 80;
const LEAVE_DELAY_MS = 400;
const BANNER_GAP_MS = 380;
/** Resting at the very edge this long brings a tucked island out. */
const PEEK_INTENT_MS = 170;
const HUD_MS = 1500;
/** Tucked with nothing going on for this long: the whole UI goes to sleep. */
const DOZE_MS = 5000;

let queue: Queued[] = [];
let hoverTimer: number | undefined;
let leaveTimer: number | undefined;
let bannerTimer: number | undefined;
let bannerRemaining = 0;
let bannerStartedAt = 0;
let catchTimer: number | undefined;
let pumpTimer: number | undefined;
let hudTimer: number | undefined;
let modeBeforeCatch: Mode = "collapsed";
let bannerSeq = 0;

const ui = () => useUi.getState();
const setUi = (patch: Parameters<ReturnType<typeof useUi.getState>["set"]>[0]) => ui().set(patch);

function clear(t: number | undefined) {
  if (t !== undefined) window.clearTimeout(t);
}

// ───────────── settings the island itself changes ─────────────

/** Change settings at once here, and save them. */
export function patchSettings(fn: (s: Settings) => void) {
  const cur = useData.getState().settings;
  if (!cur) return;
  const next = structuredClone(cur);
  fn(next);
  useData.setState({ settings: next });
  api.saveSettings(next).catch(() => useData.setState({ settings: cur }));
}

function dockState(): DockState {
  const g = useData.getState().settings?.general;
  return { dock: g?.dock ?? "floating", tucked: g?.tucked ?? false };
}

/** Out of sight right now (tucked and not peeking or saying anything). */
export { isHidden };

// ───────────── public API for components ─────────────

export function expand(module?: ModuleId) {
  clear(hoverTimer);
  clear(leaveTimer);
  clear(hudTimer);
  pauseBanner();
  // Ashley's "about to send" card must not get lost: show it again after.
  const b = ui().banner;
  if (b && ui().mode === "banner" && b.kind === "ashleyConfirm") {
    queue = enqueue(queue, { ...b, durationMs: Math.max(3000, bannerRemaining) }, Date.now());
  }
  const patch: Parameters<typeof setUi>[0] = { mode: "expanded", banner: null, reply: null };
  if (module) patch.module = module;
  setUi(patch);
  api.setExpanded(true).catch(() => {});
}

export function collapse() {
  if (ui().mode === "reply") return closeReply();
  if (ui().mode !== "expanded") return;
  const wasFull = ui().full;
  setUi({ mode: "collapsed", choosingLook: false, pinned: false, full: false });
  api.setExpanded(false).catch(() => {});
  if (wasFull) shrinkWindow();
  if (ui().inside) scheduleHover();
  else setUi({ peek: false });
  schedulePump(BANNER_GAP_MS);
  syncPermit();
}

// ───────────── full size ─────────────

const pause = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));
const frames = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
let fullSeq = 0;

function readWindow() {
  const win = { w: window.innerWidth, h: Math.min(window.innerHeight, window.screen?.availHeight || window.innerHeight) };
  const cur = ui().win;
  if (cur.w !== win.w || cur.h !== win.h) setUi({ win });
}

/** Resize the window underneath, unseen: its content would jump sideways for a frame. */
async function resizeWindow(on: boolean) {
  setUi({ dim: true });
  await pause(75);
  const resized = new Promise<void>((r) => window.addEventListener("resize", () => r(), { once: true }));
  await api.setFull(on).catch(() => {});
  await Promise.race([resized, pause(220)]);
  readWindow();
  await frames();
}

/** Can this card fill the screen? */
export function fills(module: ModuleId) {
  return CAN_FILL.has(module);
}

/** Let the card fill the screen, or bring it back. */
export async function setFull(on: boolean) {
  const { mode, module, full } = ui();
  if (on === full || (on && (mode !== "expanded" || !fills(module)))) return;
  const seq = ++fullSeq;
  if (!on) {
    setUi({ full: false });
    shrinkWindow();
    return;
  }
  setUi({ moving: true });
  await resizeWindow(true);
  if (seq !== fullSeq) return;
  // Closed or switched meanwhile?
  if (ui().mode === "expanded" && fills(ui().module)) setUi({ full: true, dim: false, moving: false });
  else shrinkWindow(0);
}

/** Back to the small window, once the island has finished shrinking in it. */
async function shrinkWindow(after = 460) {
  const seq = ++fullSeq;
  setUi({ moving: true });
  await pause(after);
  if (seq !== fullSeq) return;
  await resizeWindow(false);
  if (seq === fullSeq) setUi({ dim: false, moving: false });
}

/** Keep the open card while you click elsewhere (a stream while you work). */
export function setPinned(on: boolean) {
  setUi({ pinned: on });
  api.setPinned(on).catch(() => {});
}

// ───────────── answering messages ─────────────

/** Open a website in a tab of Apps: a chat app's (by its key), a saved one, or a link. */
export async function openSite(what: string) {
  const p = await api.siteOpen(what);
  onPage(p);
  setUi({ tab: { page: p.key } });
  if (ui().mode === "expanded") showModule("apps");
  else expand("apps");
}

/** Answer a message: on the island, or in its chat inside Ash. */
export function startReply(item: NotifItem) {
  if (!item.reply) {
    if (item.chat) openSite(item.app).catch(() => {});
    else api.notificationOpen(item.id).catch(() => {});
    return;
  }
  clear(bannerTimer);
  bannerTimer = undefined;
  clear(hoverTimer);
  clear(leaveTimer);
  setUi({ mode: "reply", reply: item, banner: null });
  // Typing needs the keyboard.
  api.setExpanded(true).catch(() => {});
}

export function closeReply() {
  if (ui().mode !== "reply") return;
  setUi({ mode: ui().inside ? "hover" : "collapsed", reply: null, peek: ui().inside });
  api.setExpanded(false).catch(() => {});
  schedulePump(BANNER_GAP_MS);
  syncPermit();
}

export function toggle() {
  if (ui().mode === "expanded") collapse();
  else expand();
}

export function showModule(id: ModuleId) {
  const cur = MODULES.indexOf(ui().module);
  const next = MODULES.indexOf(id);
  if (cur === next) return;
  if (ui().full && !fills(id)) setFull(false);
  setUi({ module: id, direction: next > cur ? 1 : -1, choosingLook: false });
}

export function stepModule(delta: 1 | -1) {
  const i = MODULES.indexOf(ui().module);
  const id = MODULES[(i + delta + MODULES.length) % MODULES.length];
  if (ui().full && !fills(id)) setFull(false);
  setUi({ module: id, direction: delta, choosingLook: false });
}

/** Click on the island opens the card for whatever it was showing. */
export function onPillClick() {
  const { mode, banner } = ui();
  if (mode === "expanded" || mode === "catch" || mode === "permit" || mode === "hud" || mode === "reply") return;
  if (mode === "banner" && banner) {
    // Ashley's confirm only answers to its buttons.
    if (banner.kind === "ashleyConfirm") return;
    if (banner.click) {
      runBannerAction(banner, banner.click);
      return;
    }
  }
  if (banner) {
    expand(moduleForBanner(banner));
    return;
  }
  const data = useData.getState();
  const live = liveKinds(data)[0];
  if (live === "claude") expand("claude");
  else expand(data.unread > 0 ? "inbox" : live === "media" ? "media" : undefined);
}

/** The small bubble beside the island. */
export function onBubbleClick() {
  const second = liveKinds(useData.getState())[1];
  if (second) expand(second);
}

/** A button on the current banner was clicked. */
export function onBannerAction(action: string) {
  const b = ui().banner;
  if (b && ui().mode === "banner") runBannerAction(b, action);
}

function runBannerAction(b: Banner, action: string) {
  // Banners made in the UI are answered in the UI.
  if (b.key === "caught") {
    if (action === "phone") {
      expand("shelf");
      api.phoneShare([]).catch((e) => localBanner({ key: "phone", kind: "info", title: "Couldn't share", subtitle: String(e) }));
    } else if (action === "shelf") expand("shelf");
    else finishBanner();
    return;
  }
  if (action === "claude" || action === "devices") {
    expand(action);
    return;
  }
  if (action === "reply") {
    const id = Number(b.key.split(":")[1]);
    pauseBanner();
    api
      .notificationsList()
      .then((all) => {
        const item = all.find((i) => i.id === id);
        if (item) startReply(item);
        else finishBanner();
      })
      .catch(finishBanner);
    return;
  }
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
  finishBanner();
}

function finishBanner() {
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

export function localBanner(b: Parameters<typeof makeBanner>[0]) {
  onBanner(makeBanner(b));
}

// ───────────── scrolling on the volume bar ─────────────

let wheelAcc = 0;

export function onPillWheel(deltaY: number) {
  if (ui().mode !== "hud") return;
  // Touchpads send many small deltas; a mouse notch is ~100.
  wheelAcc += deltaY;
  if (Math.abs(wheelAcc) < 40) return;
  const dir = wheelAcc < 0 ? 1 : -1; // scroll up = more
  wheelAcc = 0;
  const v = useData.getState().volume;
  changeVolume({ level: Math.max(0, Math.min(100, v.level + dir * 4)), muted: false });
}

function moduleForBanner(b: Banner): ModuleId | undefined {
  switch (b.kind) {
    case "media":
      return "media";
    case "claude":
      return "claude";
    case "nudge":
      return "activity";
    case "reminder":
    case "countdown":
      return "calendar";
    case "clipboard":
      return "clips";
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

// ───────────── sliding the island by hand ─────────────

let slideFrom: { x: number; y: number; state: DockState } | null = null;
let slid = false;

export function onSlideStart(x: number, y: number) {
  if (ui().mode === "expanded" || ui().mode === "catch" || ui().mode === "reply") return;
  slideFrom = { x, y, state: dockState() };
  slid = false;
}

/** Returns true once this press is a slide (so it isn't a click or a squeeze). */
export function onSlideMove(y: number): boolean {
  if (!slideFrom) return false;
  const dy = y - slideFrom.y;
  if (!slid && Math.abs(dy) < DRAG_START) return false;
  slid = true;
  clear(leaveTimer);
  const zone = zoneFor(slideFrom.state, dy, y);
  const cur = ui().slide;
  if (cur?.dy !== dy || cur.zone !== zone) setUi({ slide: { dy, zone } });
  return true;
}

/** Let go. Returns whether it was a slide. */
export function onSlideEnd(cancel = false): boolean {
  const from = slideFrom;
  const s = ui().slide;
  slideFrom = null;
  if (!from || !slid) return false;
  slid = false;
  const next = cancel || !s ? from.state : applyZone(from.state, s.zone);
  if (next.dock !== from.state.dock || next.tucked !== from.state.tucked) {
    patchSettings((x) => {
      x.general.dock = next.dock;
      x.general.tucked = next.tucked;
    });
  }
  if (next.tucked) {
    clear(hoverTimer);
    // Go in right away, even though the cursor is still there.
    const quiet = ui().mode === "hover" || ui().mode === "collapsed";
    setUi({ slide: null, peek: false, ...(quiet ? { mode: "collapsed" as Mode } : {}) });
  } else setUi({ slide: null, peek: false });
  reportHitRect();
  return true;
}

export function setDock(next: DockState) {
  patchSettings((x) => {
    x.general.dock = next.dock;
    x.general.tucked = next.tucked;
  });
}

// ───────────── hover intent ─────────────

function scheduleHover() {
  clear(hoverTimer);
  hoverTimer = window.setTimeout(
    () => {
      if (ui().inside && ui().mode === "collapsed" && !ui().slide) setUi({ mode: "hover", peek: true });
    },
    dockState().tucked && !ui().peek ? PEEK_INTENT_MS : HOVER_INTENT_MS,
  );
}

function onCursor(e: CursorEvent) {
  const wasInside = ui().inside;
  setUi({ inside: e.inside, gaze: { x: e.x, y: e.y }, cursor: e.near || e.inside ? { x: e.x, y: e.y } : null });
  if (e.inside === wasInside) return;
  const mode = ui().mode;
  if (e.inside) {
    clear(leaveTimer);
    if (mode === "collapsed") scheduleHover();
    if (mode === "banner") pauseBanner();
    if (mode === "hud") clear(hudTimer);
  } else {
    clear(hoverTimer);
    if (mode === "hover") {
      leaveTimer = window.setTimeout(() => {
        if (!ui().inside && ui().mode === "hover" && !ui().slide) {
          setUi({ mode: "collapsed", peek: false });
          schedulePump(BANNER_GAP_MS);
        }
      }, LEAVE_DELAY_MS);
    }
    if (mode === "banner") resumeBanner();
    if (mode === "hud") hudTimer = window.setTimeout(endHud, 700);
  }
}

// ───────────── volume bar ─────────────

export function changeVolume(v: VolumeState) {
  useData.setState({ volume: v });
  api.setVolume(v).catch(() => {});
}

function onVolume(v: VolumeState) {
  const { settings, visible } = useData.getState();
  useData.setState({ volume: v });
  const { mode, slide } = ui();
  if (!visible || slide || !(settings?.system.volumeHud ?? true) || dockState().tucked) return;
  if (mode !== "collapsed" && mode !== "hover" && mode !== "hud") return;
  clear(hudTimer);
  setUi({ mode: "hud" });
  if (!ui().inside || mode !== "hud") hudTimer = window.setTimeout(endHud, HUD_MS);
}

function endHud() {
  if (ui().mode !== "hud") return;
  setUi({ mode: ui().inside ? "hover" : "collapsed" });
  schedulePump(BANNER_GAP_MS);
}

// ───────────── yes or no? ─────────────

function syncPermit() {
  const p = pendingAsk();
  const { mode, module } = ui();
  if (p) {
    if (mode === "permit" || mode === "catch" || mode === "reply") return;
    // With the card open, the Claude tab shows it.
    if (mode === "expanded") {
      if (module !== "claude") showModule("claude");
      return;
    }
    clear(hoverTimer);
    clear(leaveTimer);
    clear(hudTimer);
    if (mode === "banner" && ui().banner) {
      pauseBanner();
      queue = enqueue(queue, { ...ui().banner!, durationMs: Math.max(2500, bannerRemaining) }, Date.now());
    }
    setUi({ mode: "permit", banner: null });
  } else if (mode === "permit") {
    setUi({ mode: ui().inside ? "hover" : "collapsed", peek: ui().inside });
    schedulePump(BANNER_GAP_MS);
  }
}

/** "Not here": it stays open in the terminal or the app. */
export function putOff(ask: Ask) {
  putAside(ask);
  syncPermit();
}

function onApps(apps: AppsState) {
  useData.setState({ apps });
  syncPermit();
}

let doneTimer: number | undefined;

function onClaude(claude: ClaudeState) {
  useData.setState({ claude });
  syncPermit();
  // A finished session leaves the island after a while.
  clear(doneTimer);
  const ends = claude.sessions.filter((s) => s.phase === "done" || s.phase === "failed").map((s) => s.updatedAt + DONE_MS - Date.now());
  const next = Math.min(...ends.filter((t) => t > 0));
  if (Number.isFinite(next)) doneTimer = window.setTimeout(() => useData.setState({}), next + 30);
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
  // Tucked away: only things worth coming out for.
  if (dockState().tucked && b.priority === "low") return;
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

function pump() {
  const { mode, inside, slide } = ui();
  if (slide || !useData.getState().visible) return;
  // Urgent banners show even while the cursor rests on the pill (and wait for it).
  const first = queue[0]?.banner;
  const canInterrupt = !!first && urgent(first) && mode === "hover";
  if ((mode !== "collapsed" || inside) && !canInterrupt) return;
  const [next, rest] = dequeue(queue, Date.now());
  queue = rest;
  if (!next) return;
  setUi({ mode: "banner", banner: { ...next, id: ++bannerSeq } });
  startBannerTimer(next.durationMs);
}

function startBannerTimer(ms: number) {
  clear(bannerTimer);
  bannerTimer = undefined;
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
  setUi({ mode: ui().inside ? "hover" : "collapsed", banner: null, peek: ui().inside });
  schedulePump(BANNER_GAP_MS);
}

// ───────────── drag & drop catching ─────────────

function onDrop(e: DropEvent) {
  const mode = ui().mode;
  // A page takes its own files; ours would only flicker on the way there.
  if (mode === "expanded" && ["apps", "video"].includes(ui().module) && (e.phase === "enter" || e.phase === "leave")) {
    modeBeforeCatch = "expanded";
    return;
  }
  // The Viewer opens what's dropped on it.
  if (mode === "expanded" && ui().module === "files" && (e.kinds.includes("files") || ui().over)) {
    if (e.phase === "enter") setUi({ over: true });
    else if (e.phase !== "over") setUi({ over: false });
    return;
  }
  switch (e.phase) {
    case "enter":
      clear(catchTimer);
      if (mode !== "catch") modeBeforeCatch = mode === "expanded" ? "expanded" : "collapsed";
      if (mode === "reply") api.setExpanded(false).catch(() => {});
      if (mode === "banner") pauseBanner();
      setUi({ mode: "catch", drag: { kinds: e.kinds, caught: 0 } });
      break;
    case "leave":
      if (mode === "catch") {
        setUi({ mode: modeBeforeCatch, drag: null });
        schedulePump(BANNER_GAP_MS);
      }
      break;
    case "drop": {
      const files = ui().drag?.kinds.includes("files") ?? false;
      setUi({ drag: { kinds: ui().drag?.kinds ?? [], caught: e.caught } });
      clear(catchTimer);
      catchTimer = window.setTimeout(() => {
        setUi({ mode: modeBeforeCatch, drag: null, ...(modeBeforeCatch === "expanded" ? { module: "shelf" as ModuleId } : {}) });
        if (modeBeforeCatch !== "expanded" && e.caught > 0) {
          localBanner({
            key: "caught",
            kind: "shelf",
            title: e.caught === 1 ? "Got it" : `Got all ${e.caught}`,
            subtitle: files ? "What do you want to do with it?" : "Kept on the shelf",
            priority: "high",
            durationMs: files ? 7000 : 3200,
            actions: files
              ? [
                  { id: "phone", label: "To your phone", primary: true },
                  { id: "keep", label: "Keep", primary: false },
                ]
              : [],
            click: "shelf",
          });
        } else schedulePump(BANNER_GAP_MS);
      }, 900);
      break;
    }
    default:
      break;
  }
}

// ───────────── pages and apps inside Ash ─────────────

export function setMusic(view: MusicView) {
  setUi({ music: view });
}

/** Play something from Saved. Its page stays out of sight. */
export async function playSaved(m: NonNullable<ReturnType<typeof ui>["starting"]>) {
  setUi({ starting: m, music: "now" });
  try {
    await api.musicPlay(m.what);
  } catch (e) {
    const p = useData.getState().pages.music;
    useData.setState((s) => ({ pages: { ...s.pages, music: { ...(p ?? NO_PAGE), key: "music", kind: "music", error: String(e) } } }));
  }
}

const NO_PAGE: PageState = { key: "", kind: "site", site: null, open: false, loading: false, ready: false, error: null, unread: 0, title: "", back: false, popup: null, signin: false };

function onHosted(all: HostedApp[]) {
  const before = new Set(useData.getState().hosted.map((a) => a.id));
  useData.setState({ hosted: all });
  const { tab } = ui();
  // One that opened by itself (an app's second window) comes forward.
  const fresh = all.filter((a) => !before.has(a.id)).at(-1);
  if (fresh && tab) setUi({ tab: { app: fresh.id } });
  else if (tab && "app" in tab && !all.some((a) => a.id === tab.app)) setUi({ tab: lastTab() });
}

/** Where to go when the tab on the card is gone. */
function lastTab() {
  const { hosted, pages } = useData.getState();
  const app = hosted.at(-1);
  const page = Object.values(pages).filter((p) => p.kind === "site").at(-1);
  return app ? { app: app.id } : page ? { page: page.key } : null;
}

let startedTimer: number | undefined;

function onPage(p: PageState) {
  useData.setState((s) => ({ pages: { ...s.pages, [p.key]: p } }));
  if (p.key === "music" && p.ready && ui().starting) {
    // Windows hears of the song a moment after it starts.
    clear(startedTimer);
    startedTimer = window.setTimeout(() => useData.getState().pages.music?.ready && setUi({ starting: null }), 1600);
  }
}

function onPageClosed(key: string) {
  useData.setState((s) => {
    const { [key]: _gone, ...pages } = s.pages;
    return { pages };
  });
  const { tab } = ui();
  if (tab && "page" in tab && tab.page === key) setUi({ tab: lastTab() });
}

/** A longer message needs a second line above the box. */
export function isTallReply(item: NotifItem | null): boolean {
  return !!item && (item.lines.length > 1 || (item.lines[0]?.length ?? 0) > 62);
}

// ───────────── hit area ─────────────

let lastRect = "";

function reportHitRect() {
  const { mode, peek, slide, banner, module, cardHeights, music, full, win, reply } = ui();
  const data = useData.getState();
  const { dock, tucked } = dockState();
  const scale = data.settings?.appearance.pillScale ?? 1;
  const y = dock === "notch" ? 0 : (data.settings?.general.offsetY ?? 8);
  const hidden = isHidden(mode, peek, tucked, !!slide);
  const live = liveKinds(data);
  const size = sizeFor({ islandWidth: data.settings?.appearance.islandWidth, mode, scale, dock, live: live[0] ?? null, rich: isRichBanner(banner), card: cardSize(module, { heights: cardHeights, music, win, scale, full }), tall: isTallReply(reply) });
  const bubble = live[1] && (mode === "collapsed" || mode === "hover") ? (BUBBLE + BUBBLE_GAP) * scale : 0;
  const rect = hidden ? edgeRect(win.w) : hitRect(mode === "expanded" ? withDock(size, scale) : size, y, bubble, tucked, win.w);
  const key = JSON.stringify([rect, hidden]);
  if (key === lastRect) return;
  lastRect = key;
  api.setHitRect(rect, catchRect(y, win.w), hidden).catch(() => {});
}

// ───────────── dozing ─────────────

let dozeTimer: number | undefined;
let dozing = false;

/** Tucked, nobody near, nothing to say and nothing running. */
function canDoze() {
  const { cursor, inside, mode, peek, slide } = ui();
  const data = useData.getState();
  const tucked = isHidden(mode, peek, dockState().tucked, !!slide);
  return tucked && data.visible && !cursor && !inside && queue.length === 0 && !liveSession(data);
}

/** The light Windows keeps showing for us while we sleep. */
export function glintColor(): string {
  const { settings, unread } = useData.getState();
  const accent = settings?.appearance.accent ?? "#8b5cf6";
  return unread ? mixHex(accent, "#ffffff", 0.55) : accent === "#8b5cf6" ? mixHex(accent, PHASES[usePersonality.getState().phase].tint, 0.5) : accent;
}

function considerDozing() {
  if (!canDoze()) {
    clear(dozeTimer);
    dozeTimer = undefined;
    dozing = false;
    return;
  }
  if (dozing || dozeTimer !== undefined) return;
  dozeTimer = window.setTimeout(() => {
    dozeTimer = undefined;
    if (!canDoze()) return;
    dozing = true;
    api
      .doze(parseHex(glintColor()) ?? [139, 92, 246])
      .then((ok) => {
        if (ok) return;
        dozing = false;
        considerDozing();
      })
      .catch(() => {});
  }, DOZE_MS);
}

// ───────────── startup ─────────────

let started = false;

export function startOverlay() {
  if (started) return;
  started = true;
  const data = useData.getState;

  // A reloaded webview starts collapsed; make Rust agree.
  api.setExpanded(false).catch(() => {});
  api.setFull(false).catch(() => {});
  readWindow();
  window.addEventListener("resize", readWindow);
  api
    .pages()
    .then((all) => all?.forEach(onPage))
    .catch(() => {});
  api
    .accounts()
    .then((accounts) => accounts && useData.setState({ accounts }))
    .catch(() => {});
  api
    .library()
    .then((library) => library && useData.setState({ library }))
    .catch(() => {});
  api
    .hosted()
    .then((hosted) => hosted && useData.setState({ hosted }))
    .catch(() => {});
  api
    .snapshot()
    .then((s) => {
      data().applySnapshot(s);
      reportHitRect();
      syncPermit();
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
      if (ui().mode === "reply") closeReply();
      else if (ui().mode !== "expanded" && ui().mode !== "permit") setUi({ mode: "collapsed", banner: null, peek: false });
    } else schedulePump(600);
  });
  on(EV.wake, () => {
    dozing = false;
    clear(dozeTimer);
    dozeTimer = undefined;
    considerDozing();
  });
  on<boolean>(EV.toggle, (expanded) => (expanded ? expand() : collapse()));
  on<boolean>(EV.focus, (focused) => {
    if (!focused) collapse();
  });
  on<Banner>(EV.banner, onBanner);
  on<DropEvent>(EV.drop, onDrop);
  on<ClaudeState>(EV.claude, onClaude);
  on<AppsState>(EV.apps, onApps);
  on<VolumeState>(EV.volume, onVolume);
  on<PageState>(EV.page, onPage);
  on<string>(EV.pageClosed, onPageClosed);
  on<string>(EV.pageOpen, (key) => ui().mode === "expanded" && ui().module === "apps" && setUi({ tab: { page: key } }));
  const opened = async (files: FileInfo[]) => {
    if (!files.length) return;
    // The kinds are read (a little) before the card moves, so it opens on them.
    await openAll(files);
    if (ui().mode === "expanded") showModule("files");
    else expand("files");
  };
  on<FileInfo[]>(EV.files, opened);
  api.filesWaiting().then(opened).catch(() => {});
  on<Accounts>(EV.accounts, (accounts) => useData.setState({ accounts }));
  on(EV.videoFull, () => ui().module === "video" && setFull(!ui().full));
  on<HostedApp[]>(EV.hosted, onHosted);
  on<Library>(EV.library, (library) => {
    const before = data().library.playing;
    useData.setState({ library });
    // The next song comes by itself.
    const m = library.playing !== before && ui().starting?.what !== library.playing && library.music.find((x) => x.id === library.playing);
    if (m) setUi({ starting: { what: m.id, title: m.title, by: m.by, cover: m.cover, url: m.url } });
  });
  on(EV.phone, (phone) => useData.setState({ phone: phone as never }));
  on(EV.lyrics, (lyrics) => useData.setState({ lyrics: lyrics as never }));
  on(EV.bluetooth, (bluetooth) => useData.setState({ bluetooth: bluetooth as never }));
  on(EV.mood, (mood) => useData.setState({ mood: mood as never }));
  on(EV.media, (media) => useData.setState({ media: media as never }));
  on(EV.activity, (activity) => useData.setState({ activity: activity as never }));
  on(EV.system, (system) => useData.setState({ system: system as never }));
  on(EV.resources, (resources) => useData.setState({ resources: resources as never }));
  on<Settings>(EV.settings, (settings) => useData.setState({ settings }));
  on(EV.reminders, () => useData.setState((s) => ({ remindersVersion: s.remindersVersion + 1 })));
  on<number>(EV.inbox, (unread) => useData.setState((s) => ({ unread, inboxVersion: s.inboxVersion + 1 })));
  on(EV.clipboard, () => useData.setState((s) => ({ clipVersion: s.clipVersion + 1 })));
  on(EV.shelf, () => useData.setState((s) => ({ shelfVersion: s.shelfVersion + 1 })));

  useUi.subscribe(considerDozing);
  useData.subscribe(considerDozing);
  useUi.subscribe((s, prev) => {
    if (s.mode !== prev.mode || s.banner !== prev.banner || s.module !== prev.module || s.cardHeights !== prev.cardHeights || s.music !== prev.music || s.full !== prev.full || s.win !== prev.win || s.reply !== prev.reply || s.peek !== prev.peek) {
      reportHitRect();
    }
  });
  useData.subscribe(reportHitRect);

  window.addEventListener("keydown", (e) => {
    if (ui().mode !== "expanded") return;
    // Typing in a field mustn't switch cards.
    if ((e.target as HTMLElement | null)?.closest?.("input, textarea, select, [contenteditable]:not([contenteditable=false])")) return;
    if (e.key === "Escape") {
      if (ui().full) setFull(false);
      else collapse();
    }
    else if (e.key === "ArrowRight") stepModule(1);
    else if (e.key === "ArrowLeft") stepModule(-1);
    else if (ui().module === "ask" && e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
      // The Ask bar is on its way in: don't lose what's typed meanwhile.
      e.preventDefault();
      setUi({ askDraft: (ui().askDraft ?? "") + e.key });
    } else if (/^[1-9]$/.test(e.key)) showModule(MODULES[Number(e.key) - 1]);
    else if (["apps", "board", "files", "video"].includes(ui().module)) {
      // Meant for the page or app on the card, not for Ask.
    } else if (e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.altKey && !e.metaKey) {
      // Just start typing: it lands in the Ask bar.
      e.preventDefault();
      setUi({ askDraft: e.key });
      showModule("ask");
    }
  });
  window.addEventListener("blur", () => {
    // In Tauri the focus event from Rust handles this; in a browser preview, use blur.
    if (!("__TAURI_INTERNALS__" in window)) collapse();
  });
}
