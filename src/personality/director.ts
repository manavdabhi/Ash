// The personality "director": watches the cursor, the data Rust pushes and the
// clock, and decides which little reaction Ash plays, with cooldowns so it
// stays charming rather than busy. Everything here is presentation only:
// the mood itself still comes from Rust.

import type { Stroke } from "@/lib/typesound";
import type { Banner } from "@/bindings/Banner";
import type { DropEvent } from "@/bindings/DropEvent";
import { reactions, type ReactionName } from "@/components/eyes/reactions";
import type { EyesEngine } from "@/components/eyes/engine";
import { EV, isTauri, on } from "@/lib/backend";
import { mixHex, parseHex, fmtDate } from "@/lib/format";
import { unwatched } from "@/overlay/sight";
import { useData } from "@/store/data";
import { makeBanner } from "@/overlay/banners";
import { useUi } from "@/store/ui";
import { greeting, PHASES, phaseAt, tiredness } from "./ambient";
import { GestureRecognizer } from "./gestures";
import { playFx, spawn, usePersonality, type FxName, type ParticleKind } from "./store";

let engine: EyesEngine | null = null;
let localBanner: ((b: Banner) => void) | null = null;

const COOLDOWN: Partial<Record<ReactionName, number>> = {
  love: 8000,
  dizzy: 5000,
  startled: 45000,
  annoyed: 4000,
  shy: 25000,
  wakeUp: 15000,
  musicStart: 30000,
  charge: 10000,
  notice: 2500,
  cheer: 4000,
};
const lastPlayed = new Map<ReactionName, number>();

/** A reaction can't be cut short by a less important one. */
const PRIORITY: Record<ReactionName, number> = {
  pet: 1,
  musicStart: 2,
  notice: 2,
  cheer: 4,
  shy: 2,
  yawn: 2,
  annoyed: 3,
  startled: 3,
  wakeUp: 3,
  greet: 3,
  gulp: 3,
  bloom: 3,
  charge: 3,
  love: 4,
  dizzy: 4,
  boot: 5,
  squeeze: 5,
  release: 5,
};
const NOTICE = new Set<Banner["kind"]>(["message", "code", "meeting", "call", "missedCall", "away", "ashleyConfirm", "bluetooth"]);

let current: { name: ReactionName; id: number } | null = null;
let playSeq = 0;
/** Browser preview only: which reactions played (for tests). */
const log: ReactionName[] = [];

/** Gesture-driven reactions need "playful" on; event reactions don't. */
const PLAYFUL: ReactionName[] = ["pet", "love", "dizzy", "startled", "annoyed", "shy", "squeeze", "release"];

const FX_FOR: Partial<Record<ReactionName, FxName>> = {
  pet: "squish",
  love: "bounce",
  dizzy: "wobble",
  startled: "jump",
  annoyed: "headshake",
  squeeze: "squeeze",
  release: "unsqueeze",
  yawn: "stretchY",
  wakeUp: "stretchX",
  gulp: "squish",
  charge: "jump",
  greet: "bounce",
  notice: "bounce",
  cheer: "jump",
};

const PARTICLES_FOR: Partial<Record<ReactionName, [ParticleKind, number]>> = {
  love: ["heart", 3],
  yawn: ["z", 3],
  gulp: ["spark", 3],
  bloom: ["spark", 4],
  charge: ["zap", 1],
  musicStart: ["note", 2],
  release: ["spark", 2],
  cheer: ["spark", 6],
};

function settings() {
  return useData.getState().settings;
}

function reduceMotion() {
  return settings()?.appearance.reduceMotion ?? false;
}

/** Play a reaction (if allowed right now). Returns whether it played. */
export function react(name: ReactionName, arg?: number): boolean {
  if (!engine) return false;
  const s = settings();
  const { visible, mood } = useData.getState();
  if (!visible || mood === "alert") return false;
  if (PLAYFUL.includes(name) && s && !s.personality.playful) return false;
  if (current && engine.reacting && PRIORITY[current.name] > PRIORITY[name]) return false;
  const now = Date.now();
  const cd = COOLDOWN[name];
  if (cd && now - (lastPlayed.get(name) ?? 0) < cd) return false;
  lastPlayed.set(name, now);
  const fn = name === "shy" ? reactions.shy(arg ?? 0) : reactions[name as Exclude<ReactionName, "shy">]();
  const id = ++playSeq;
  current = { name, id };
  if (!isTauri) log.push(name);
  engine.play(fn).then(() => {
    if (current?.id === id) current = null;
  });
  if (!reduceMotion()) {
    const fx = FX_FOR[name];
    if (fx) playFx(fx);
    const p = PARTICLES_FOR[name];
    if (p) spawn(p[0], p[1]);
  }
  return true;
}

// ───────────── cursor gestures ─────────────

const recognizer = new GestureRecognizer(() => eyesCenter());
const petTimes: number[] = [];
let stareTimer: number | undefined;
let shyThisHover = false;

function eyesCenter() {
  const c = engine?.center();
  return c ?? { x: window.innerWidth / 2, y: 24 };
}

function playfulMode() {
  const m = useUi.getState().mode;
  return m === "collapsed" || m === "hover" || m === "banner";
}

function onCursor(cursor: { x: number; y: number } | null, inside: boolean) {
  window.clearTimeout(stareTimer);
  if (!inside) shyThisHover = false;
  if (!cursor || !playfulMode() || pressing) return;
  const g = recognizer.push({ t: performance.now(), x: cursor.x, y: cursor.y, inside });
  if (g === "pet") {
    const now = Date.now();
    petTimes.push(now);
    while (petTimes.length && now - petTimes[0] > 6000) petTimes.shift();
    if (petTimes.length >= 3 && react("love")) petTimes.length = 0;
    else react("pet");
  } else if (g === "circle") react("dizzy");
  else if (g === "shake") react("annoyed");
  else if (g === "rush") react("startled");

  // Resting the cursor on the pill for a while makes Ash shy.
  if (inside && !shyThisHover) {
    const at = cursor;
    stareTimer = window.setTimeout(() => {
      const ui = useUi.getState();
      if (ui.inside && ui.mode === "hover" && !engine?.reacting) {
        shyThisHover = react("shy", at.x - eyesCenter().x);
      }
    }, 2600);
  }
}

// ───────────── press & hold (squeeze), scroll (glance) ─────────────

let pressing = false;
let squeezing = false;
let pressTimer: number | undefined;
let suppressClick = false;

export function onPressStart() {
  if (!playfulMode()) return;
  pressing = true;
  if (!reduceMotion()) playFx("press");
  window.clearTimeout(pressTimer);
  pressTimer = window.setTimeout(() => {
    if (pressing && react("squeeze")) {
      squeezing = true;
      suppressClick = true;
    }
  }, 380);
}

export function onPressEnd() {
  const wasPressing = pressing;
  pressing = false;
  window.clearTimeout(pressTimer);
  if (squeezing) {
    squeezing = false;
    lastPlayed.delete("release");
    react("release");
  } else if (wasPressing && !reduceMotion()) {
    playFx("unpress");
  }
}

/** The press turned into a slide: no squeeze. */
export function cancelPress() {
  onPressEnd();
}

/** A click right after a squeeze shouldn't open the card. */
export function consumeSuppressedClick(): boolean {
  const s = suppressClick;
  suppressClick = false;
  return s;
}

let wheelLookY = 0;
let wheelReset: number | undefined;

/** Scrolling on the pill sets the focus timer; the eyes glance up/down with it. */
export function glanceWithWheel(dy: number) {
  if (!engine || !playfulMode()) return;
  wheelLookY = Math.max(-0.8, Math.min(0.8, wheelLookY + Math.sign(dy) * 0.25));
  engine.setGaze(0, wheelLookY);
  window.clearTimeout(wheelReset);
  wheelReset = window.setTimeout(() => {
    wheelLookY = 0;
    engine?.setGaze(0, 0);
  }, 900);
}

// ───────────── ambient (time of day, tiredness) ─────────────

function updateAmbient() {
  const { settings: s, activity, media } = useData.getState();
  const ambientOn = s?.personality.ambient ?? true;
  const phase = ambientOn ? phaseAt(Date.now()) : "day";
  const tired = ambientOn ? tiredness(activity.idle ? 0 : activity.continuousSecs) : 0;
  usePersonality.setState({ phase, tired });
  if (!engine) return;
  const look = PHASES[phase];
  // Eyes glow: purple, nudged towards the time of day, then the album art.
  let hex = mixHex("#a78bfa", look.tint, 0.4);
  if (media.playing && media.accent) hex = mixHex(hex, media.accent, 0.3);
  if (useData.getState().claude.sessions.some((c) => c.phase === "working" || c.phase === "waiting")) hex = "#f0a070";
  engine.glowColor = parseHex(hex) ?? [167, 139, 250];
  engine.glowIntensity = (s?.appearance.glowIntensity ?? 1) * look.glow;
  engine.reduceMotion = reduceMotion();
  if (engine.tired !== tired) {
    engine.tired = tired;
    engine.applyMood();
  }
  engine.wake();
}

/** Blink/drift interval multipliers for the eyes' idle life. */
export function tempo() {
  const look = PHASES[usePersonality.getState().phase];
  const lively = settings()?.personality.liveliness ?? 1;
  return { blink: look.blink, drift: look.drift / lively, yawn: 1 / lively };
}

// ───────────── yawns while sleepy ─────────────

let yawnTimer: number | undefined;

function scheduleYawn() {
  window.clearTimeout(yawnTimer);
  if (useData.getState().mood !== "sleepy") return;
  const wait = (45_000 + Math.random() * 45_000) * tempo().yawn;
  yawnTimer = window.setTimeout(() => {
    const { mood, system } = useData.getState();
    if (mood === "sleepy" && !unwatched() && !system.saving && useUi.getState().mode === "collapsed") react("yawn");
    scheduleYawn();
  }, wait);
}

// ───────────── the daily greeting ─────────────

const GREET_KEY = "ash.greeted";

function greetedToday(): boolean {
  try {
    return localStorage.getItem(GREET_KEY) === new Date().toDateString();
  } catch {
    return false;
  }
}

function maybeGreet() {
  const { settings: s, activity, visible } = useData.getState();
  if (!s?.personality.greet || !visible || activity.idle || greetedToday() || !localBanner) return;
  try {
    localStorage.setItem(GREET_KEY, new Date().toDateString());
  } catch {
    /* private mode: greet anyway */
  }
  const now = Date.now();
  const date = fmtDate(new Date(now), { weekday: "short", day: "numeric", month: "short" });
  localBanner(
    makeBanner({
      key: "greeting",
      kind: "greeting",
      title: greeting(now, s.personality.name),
      subtitle: date,
      durationMs: 4500,
    }),
  );
  react("greet");
}

// ───────────── wiring ─────────────

/** The Eyes component registers its engine here. */
/** A key on the typewriter: Ash looks at the letter and hits it. */
export function typed(stroke: Stroke) {
  if (!engine || engine.reacting || reduceMotion()) return;
  const wander = stroke === "return" ? -0.7 : Math.random() * 0.5 - 0.15;
  engine.setGaze(wander, -0.62);
  engine.kick("scale", stroke === "key" ? -1.9 : -2.8);
  engine.kick("glow", 1.6);
}

export function attachEyes(e: EyesEngine) {
  engine = e;
  updateAmbient();
  return () => {
    if (engine === e) engine = null;
  };
}

let started = false;

export function startPersonality(opts: { banner: (b: Banner) => void }) {
  if (started) return;
  started = true;
  localBanner = opts.banner;

  useUi.subscribe((s, prev) => {
    if (s.cursor !== prev.cursor || s.inside !== prev.inside) onCursor(s.cursor, s.inside);
    if (s.mode !== prev.mode) recognizer.reset();
    // Someone messaged (or another one arrived in the thread on screen): notice it.
    const b = s.banner;
    if (b && b !== prev.banner && NOTICE.has(b.kind) && (b.id !== prev.banner?.id || b.count > (prev.banner?.count ?? 0))) {
      react("notice");
    }
    if (b && b !== prev.banner && b.kind === "ashley" && b.title.startsWith("Sent")) react("gulp");
  });

  useData.subscribe((s, prev) => {
    if (s.mood !== prev.mood) scheduleYawn();
    // Back from a break or the lock screen.
    if (prev.activity.idle && !s.activity.idle) {
      react("wakeUp");
      window.setTimeout(maybeGreet, 1500);
    }
    if (s.media.playing && !prev.media.playing && s.media.title) react("musicStart");
    if (s.system.battery?.plugged && prev.system.battery && !prev.system.battery.plugged) react("charge");
    // Claude finished (cheer), or needs an answer (look up).
    if (s.claude !== prev.claude) {
      const was = new Map(prev.claude.sessions.map((c) => [c.id, c]));
      for (const c of s.claude.sessions) {
        const b = was.get(c.id);
        if (c.phase === "done" && b && b.phase !== "done" && c.updatedAt - c.startedAt > 4000) react("cheer");
        if (c.permission && b?.permission?.id !== c.permission.id) react("notice");
      }
      updateAmbient();
    }
    // A focus session ran to the end (not stopped early): a proud little bloom.
    if (prev.timer.active && !s.timer.active && s.timer.sessionsToday > prev.timer.sessionsToday) {
      const ranOut = prev.timer.endsAt - Date.now() < 5000;
      if (ranOut) react("bloom");
    }
    if (
      s.settings !== prev.settings ||
      s.media.accent !== prev.media.accent ||
      s.media.playing !== prev.media.playing ||
      Math.abs(s.activity.continuousSecs - prev.activity.continuousSecs) > 300 ||
      s.activity.idle !== prev.activity.idle
    ) {
      updateAmbient();
    }
  });

  on<DropEvent>(EV.drop, (e) => {
    if (e.phase === "drop" && e.caught > 0) react("gulp");
  });

  // Time of day moves on by itself.
  window.setInterval(updateAmbient, 60_000);

  // Waking up with Windows: open the eyes slowly, then say hello.
  window.setTimeout(() => {
    updateAmbient();
    react("boot");
    window.setTimeout(maybeGreet, 2600);
    scheduleYawn();
  }, 300);

  // Browser preview: let me trigger any reaction by hand.
  if (!isTauri) {
    const w = window as unknown as { __ashReact: (n: ReactionName) => boolean; __ashLog: ReactionName[] };
    w.__ashReact = (n) => {
      lastPlayed.delete(n);
      return react(n, 1);
    };
    w.__ashLog = log;
  }
}
