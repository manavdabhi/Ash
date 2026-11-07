// Demo backend used when the UI runs in a plain browser (`npm run dev`), so
// the design can be previewed without Windows. It fakes Rust's events with
// sample data and exposes `window.__ash` to trigger states by hand:
//
//   __ash.banner("media" | "battery" | "salah" | "network" | "download" | "nudge")
//   __ash.mood("happy" | "sleepy" | "focused" | "alert" | "listening" | "thinking" | "working" | "calm")
//   __ash.drop("enter" | "drop" | "leave")
//   __ash.media(true | false)        // play / stop the demo track
//   __ash.message("whatsapp" | "discord" | "group" | "long" | "private" | "code" | "meeting"
//                 | "call" | "missed" | "away" | "confirm" | "sent")   // messages from other apps
//   __ashReact("pet" | "love" | "dizzy" | "startled" | "annoyed" | "shy" | "squeeze" | "release"
//              | "yawn" | "wakeUp" | "boot" | "gulp" | "bloom" | "charge" | "musicStart" | "greet")

import type { Banner } from "@/bindings/Banner";
import type { ClipItem } from "@/bindings/ClipItem";
import type { MediaState } from "@/bindings/MediaState";
import type { Mood } from "@/bindings/Mood";
import type { Rect } from "@/bindings/Rect";
import type { Reminder } from "@/bindings/Reminder";
import type { SalahDay } from "@/bindings/SalahDay";
import type { Settings } from "@/bindings/Settings";
import type { ShelfItem } from "@/bindings/ShelfItem";
import type { Snapshot } from "@/bindings/Snapshot";
import type { TimerState } from "@/bindings/TimerState";
import { makeBanner } from "@/overlay/banners";
import { createMockMessages } from "./mockMessages";

type Listener = (payload: unknown) => void;

function art(c1: string, c2: string): string {
  const c = document.createElement("canvas");
  c.width = c.height = 160;
  const g = c.getContext("2d")!;
  const grad = g.createLinearGradient(0, 0, 160, 160);
  grad.addColorStop(0, c1);
  grad.addColorStop(1, c2);
  g.fillStyle = grad;
  g.fillRect(0, 0, 160, 160);
  g.fillStyle = "rgba(255,255,255,0.85)";
  g.beginPath();
  g.arc(80, 80, 34, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = c2;
  g.beginPath();
  g.arc(80, 80, 9, 0, Math.PI * 2);
  g.fill();
  return c.toDataURL("image/png");
}

function appIcon(color: string, letter: string): string {
  const c = document.createElement("canvas");
  c.width = c.height = 48;
  const g = c.getContext("2d")!;
  g.fillStyle = color;
  g.beginPath();
  g.roundRect(0, 0, 48, 48, 11);
  g.fill();
  g.fillStyle = "#fff";
  g.font = "bold 26px Segoe UI, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(letter, 24, 26);
  return c.toDataURL("image/png");
}

const defaultSettings: Settings = {
  general: { autostart: true, hotkey: "F3", offsetY: 8, offsetX: 0, showTrayIcon: true, hideInFullscreen: true, lateNightSleepy: true },
  appearance: { glassOpacity: 0.92, glowIntensity: 1, pillScale: 1, reduceMotion: false },
  activity: { enabled: true, trackTitles: true, excludeApps: [], workApps: ["Code.exe", "WindowsTerminal.exe"], idleMinutes: 5, breakNudge: true, breakMinutes: 90, focusMinutes: 25 },
  clipboard: { enabled: true, historySize: 50, excludeApps: ["KeePass.exe", "1Password.exe", "Bitwarden.exe"], keepAfterRestart: true },
  salah: {
    enabled: true,
    city: "Surat, India",
    latitude: 21.1702,
    longitude: 72.8311,
    timezone: "Asia/Kolkata",
    method: "Karachi",
    madhab: "hanafi",
    highLatitudeRule: "recommended",
    adjustments: { fajr: 0, sunrise: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0 },
    reminderEnabled: true,
    reminderMinutes: 10,
    atTimeBanner: true,
    sound: true,
  },
  system: { batteryBanners: true, networkBanners: true, downloadBanners: true, diskWarning: true, mediaBanners: true, clipboardFileBanners: true },
  ashley: { enabled: true, port: 47653 },
  personality: { name: "Zain", playful: true, greet: true, ambient: true, vibeToMusic: true, liveliness: 1 },
  focus: { defaultMinutes: 25, holdBanners: true, chime: true },
  reminders: { chime: true, countdownHour: 9 },
  notifications: { enabled: true, rules: [], codes: true, meetings: true, calls: true, awaySummary: true, shareWithAshley: false },
};

function todayAt(h: number, m: number): number {
  const d = new Date();
  d.setHours(h, m, 0, 0);
  return d.getTime();
}

export function createMockBackend() {
  const listeners = new Map<string, Set<Listener>>();
  const emit = (event: string, payload: unknown) => listeners.get(event)?.forEach((l) => l(payload));
  const messages = createMockMessages(emit);
  let settings: Settings = structuredClone(defaultSettings);
  let hit: Rect = { x: 260, y: 5, w: 126, h: 38 };
  let catchRect: Rect = { x: 120, y: 2, w: 400, h: 140 };
  let live = false;
  const icons = [appIcon("#2563eb", "C"), appIcon("#16a34a", "S"), appIcon("#ea580c", "F"), appIcon("#7c3aed", "O")];

  const media: MediaState = {
    active: true,
    playing: true,
    source: "Spotify",
    title: "Midnight City Lights",
    artist: "Nova Lane",
    album: "After Hours",
    positionMs: 84_000,
    durationMs: 214_000,
    sampledAt: Date.now(),
    rate: 1,
    art: art("#7c3aed", "#db2777"),
    accent: "#b04fe0",
    canPrev: true,
    canNext: true,
    canToggle: true,
  };

  const prayed: Record<string, number | null> = { fajr: todayAt(6, 3), dhuhr: todayAt(13, 1), asr: null, maghrib: null, isha: null };
  const salah = (): SalahDay => {
    const slots = [
      ["fajr", 5, 57],
      ["sunrise", 7, 16],
      ["dhuhr", 12, 43],
      ["asr", 16, 33],
      ["maghrib", 18, 8],
      ["isha", 19, 27],
    ].map(([p, h, m]) => ({ prayer: p as never, at: todayAt(h as number, m as number), prayedAt: prayed[p as string] ?? null }));
    return {
      date: new Date().toISOString().slice(0, 10),
      city: settings.salah.city,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      slots,
      nextFajr: todayAt(29, 57),
      sunset: todayAt(18, 5),
      prayedCount: Object.values(prayed).filter(Boolean).length,
    };
  };

  let clips: ClipItem[] = [
    { id: 1, kind: "link", preview: "https://github.com/zainshaikh4105-sketch/ash", color: null, thumb: null, sourceApp: "chrome.exe", createdAt: Date.now() - 60_000, pinned: true, length: 44 },
    { id: 2, kind: "color", preview: "#8b5cf6", color: "#8b5cf6", thumb: null, sourceApp: "Figma.exe", createdAt: Date.now() - 300_000, pinned: false, length: 7 },
    { id: 3, kind: "text", preview: "Remember to send the report before Asr, and check the build logs on CI.", color: null, thumb: null, sourceApp: "Code.exe", createdAt: Date.now() - 900_000, pinned: false, length: 72 },
    { id: 4, kind: "image", preview: "Image · 1920×1080", color: null, thumb: art("#0ea5e9", "#6366f1"), sourceApp: "SnippingTool.exe", createdAt: Date.now() - 3_600_000, pinned: false, length: 0 },
    { id: 5, kind: "files", preview: "invoice-oct.pdf, notes.txt", color: null, thumb: null, sourceApp: "explorer.exe", createdAt: Date.now() - 7_200_000, pinned: false, length: 2 },
  ];
  let shelf: ShelfItem[] = [
    { id: 1, kind: "file", name: "Project brief.pdf", path: "C:\\Users\\Zain\\Documents\\Project brief.pdf", text: null, thumb: appIcon("#dc2626", "P"), size: 1_240_000, exists: true, createdAt: Date.now() - 100_000 },
    { id: 2, kind: "image", name: "Image 14:02", path: "C:\\Users\\Zain\\AppData\\Roaming\\Ash\\shelf\\image.png", text: null, thumb: art("#f59e0b", "#7c3aed"), size: 384_000, exists: true, createdAt: Date.now() - 200_000 },
    { id: 3, kind: "link", name: "tauri.app", path: null, text: "https://tauri.app/start/", thumb: null, size: null, exists: true, createdAt: Date.now() - 300_000 },
    { id: 4, kind: "text", name: "Shopping: dates, milk, bread", path: null, text: "Shopping: dates, milk, bread", thumb: null, size: null, exists: true, createdAt: Date.now() - 400_000 },
  ];

  // ── focus timer
  let timer: TimerState = {
    active: false,
    paused: false,
    label: "",
    startedAt: 0,
    endsAt: 0,
    totalMs: 0,
    remainingMs: 0,
    focusTodaySecs: 50 * 60,
    sessionsToday: 2,
  };
  let timerEnd: number | undefined;
  const pushTimer = () => emit("ash://timer", { ...timer });
  const armTimer = () => {
    window.clearTimeout(timerEnd);
    if (timer.active && !timer.paused) {
      timerEnd = window.setTimeout(() => {
        timer = { ...timer, active: false, focusTodaySecs: timer.focusTodaySecs + timer.totalMs / 1000, sessionsToday: timer.sessionsToday + 1 };
        pushTimer();
        emit("ash://mood", "happy");
        emit("ash://banner", { key: "focus", kind: "focus", title: "Focus done", subtitle: `${Math.round(timer.totalMs / 60000)} min of focus — nice work`, image: null, accent: null, priority: "high", durationMs: 5500 });
        window.setTimeout(() => emit("ash://mood", "calm"), 2600);
      }, Math.max(0, timer.endsAt - Date.now()));
    }
    emit("ash://mood", timer.active && !timer.paused ? "focused" : "calm");
  };

  // ── reminders & countdowns
  const midnight = (days: number) => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days).getTime();
  };
  let reminderSeq = 10;
  let reminders: Reminder[] = [
    { id: 1, kind: "reminder", title: "Drink water", dueAt: Date.now() + 18 * 60_000, repeat: "none", done: false },
    { id: 2, kind: "reminder", title: "Call Ammi", dueAt: Date.now() + 3 * 3_600_000, repeat: "none", done: false },
    { id: 3, kind: "countdown", title: "Exam", dueAt: midnight(13), repeat: "none", done: false },
    { id: 4, kind: "countdown", title: "Ali's birthday", dueAt: midnight(40), repeat: "yearly", done: false },
  ];

  const snapshot = (): Snapshot => ({
    settings,
    mood: "calm",
    media,
    activity: {
      tracking: true,
      paused: false,
      idle: false,
      app: { id: 1, name: "Visual Studio Code", exe: "Code.exe" },
      focusSecs: 42 * 60,
      continuousSecs: 70 * 60,
      todaySecs: 5 * 3600 + 12 * 60,
      sampledAt: Date.now(),
    },
    system: { battery: { percent: 76, charging: true, plugged: true, minutesLeft: null }, network: { online: true, connected: true, wifi: true }, disk: { drive: "C:", freeBytes: 121e9, totalBytes: 476e9 } },
    salah: salah(),
    timer,
    unread: messages.unread(),
    visible: true,
    version: "0.1.0-preview",
  });

  // Browser cursor → Rust-style cursor events.
  let inside = false;
  let buttons = 0;
  window.addEventListener("mousemove", (e) => {
    buttons = e.buttons;
    const x = e.clientX;
    const y = e.clientY;
    const r = hit;
    const isIn = x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
    const dx = Math.max(r.x - x, 0, x - (r.x + r.w));
    const dy = Math.max(r.y - y, 0, y - (r.y + r.h));
    const near = Math.hypot(dx, dy) < 220;
    if (isIn !== inside || near) {
      inside = isIn;
      emit("ash://cursor", { x, y, inside: isIn, near, dragging: false });
    }
  });
  window.addEventListener("mouseleave", () => {
    inside = false;
    emit("ash://cursor", { x: -999, y: -999, inside: false, near: false, dragging: false });
  });
  void buttons;
  void catchRect;

  window.setInterval(() => {
    if (live) emit("ash://resources", { cpu: 8 + Math.random() * 30, ramUsed: 9.4e9 + Math.random() * 4e8, ramTotal: 16e9 });
  }, 1000);

  const banners: Record<string, Banner> = {
    media: makeBanner({ key: "media", kind: "media", title: "Midnight City Lights", subtitle: "Nova Lane", image: media.art, accent: media.accent, priority: "low", durationMs: 3500 }),
    battery: makeBanner({ key: "battery", kind: "batteryLow", title: "Battery very low", subtitle: "10% — plug in soon", image: null, accent: "#EF4444", priority: "alert", durationMs: 5000 }),
    salah: makeBanner({ key: "salah", kind: "salah", title: "It's time for Maghrib", subtitle: "Surat, India", image: null, accent: null, priority: "high", durationMs: 5000 }),
    network: makeBanner({ key: "network", kind: "networkDown", title: "Wi-Fi dropped", subtitle: "Ash keeps working offline", image: null, accent: null, priority: "high", durationMs: 4500 }),
    download: makeBanner({ key: "dl", kind: "download", title: "Download finished", subtitle: "setup-2.4.1.exe", image: null, accent: null, priority: "normal", durationMs: 4000 }),
    nudge: makeBanner({ key: "nudge", kind: "nudge", title: "Take a short break", subtitle: "1h 30m on screen — rest your eyes for a minute", image: null, accent: null, priority: "normal", durationMs: 6000 }),
  };

  (window as unknown as { __ash: unknown }).__ash = {
    banner: (k: string) => emit("ash://banner", banners[k] ?? banners.download),
    mood: (m: Mood) => emit("ash://mood", m),
    drop: (phase: "enter" | "drop" | "leave") =>
      emit("ash://drop", { phase, x: 320, y: 30, kinds: ["files"], caught: phase === "drop" ? 3 : 0 }),
    media: (playing: boolean) => {
      media.playing = playing;
      media.active = true;
      media.sampledAt = Date.now();
      emit("ash://media", { ...media });
    },
    cursor: (x: number, y: number, isIn: boolean) => emit("ash://cursor", { x, y, inside: isIn, near: true, dragging: false }),
    hit: () => hit,
    message: (kind: string) => messages.message(kind),
    actions: () => messages.actions,
  };

  return {
    call: async <T>(cmd: string, args?: Record<string, unknown>): Promise<T> => {
      const a = (args ?? {}) as Record<string, never>;
      const m = messages.call(cmd, a);
      if (m.handled) return m.value as T;
      switch (cmd) {
        case "get_snapshot":
          return snapshot() as T;
        case "set_hit_rect":
          hit = a.rect;
          if (a.catch) catchRect = a.catch;
          return undefined as T;
        case "activity_stats":
          return {
            todaySecs: 5 * 3600 + 12 * 60,
            topApps: [
              { app: { id: 1, name: "Visual Studio Code", exe: "Code.exe" }, secs: 2 * 3600 + 40 * 60 },
              { app: { id: 2, name: "Spotify", exe: "Spotify.exe" }, secs: 58 * 60 },
              { app: { id: 3, name: "Figma", exe: "Figma.exe" }, secs: 44 * 60 },
              { app: { id: 4, name: "Obsidian", exe: "Obsidian.exe" }, secs: 21 * 60 },
            ],
            week: Array.from({ length: 7 }, (_, i) => {
              const d = new Date();
              d.setDate(d.getDate() - (6 - i));
              return { date: d.toISOString().slice(0, 10), secs: [4.1, 6.2, 5.0, 7.4, 3.2, 2.1, 5.2][i] * 3600 };
            }),
            longestFocusSecs: 80 * 60,
            focusSecs: 42 * 60,
            focusApp: { id: 1, name: "Visual Studio Code", exe: "Code.exe" },
          } as T;
        case "app_icon":
          return (icons[((a.appId as number) - 1) % icons.length] ?? null) as T;
        case "media_control":
          if (a.action === "toggle") {
            media.playing = !media.playing;
            media.sampledAt = Date.now();
            emit("ash://media", { ...media });
          }
          return undefined as T;
        case "clipboard_list":
          return clips as T;
        case "clipboard_pin":
          clips = clips.map((c) => (c.id === a.id ? { ...c, pinned: a.pinned } : c));
          emit("ash://clipboard", null);
          return undefined as T;
        case "clipboard_delete":
          clips = clips.filter((c) => c.id !== a.id);
          emit("ash://clipboard", null);
          return undefined as T;
        case "clipboard_copy":
        case "shelf_copy":
          return true as T;
        case "shelf_list":
          return shelf as T;
        case "shelf_remove":
          shelf = shelf.filter((s) => s.id !== a.id);
          emit("ash://shelf", null);
          return undefined as T;
        case "shelf_clear":
          shelf = [];
          emit("ash://shelf", null);
          return undefined as T;
        case "system_live":
          live = !!a.on;
          return undefined as T;
        case "salah_mark":
          prayed[a.prayer as string] = a.prayed ? Date.now() : null;
          emit("ash://salah", salah());
          if (a.prayed) emit("ash://mood", "happy");
          return undefined as T;
        case "salah_history":
          return Array.from({ length: 7 }, (_, i) => {
            const d = new Date();
            d.setDate(d.getDate() - (6 - i));
            return { date: d.toISOString().slice(0, 10), prayed: [0, 1, 2, 3, 4].map((k) => (i * 7 + k * 3) % 5 !== 0) };
          }) as T;
        case "city_search":
          return [
            { name: "Surat", country: "India", latitude: 21.1959, longitude: 72.8302, timezone: "Asia/Kolkata", population: 4591246 },
            { name: "Surabaya", country: "Indonesia", latitude: -7.2492, longitude: 112.7508, timezone: "Asia/Jakarta", population: 2374658 },
          ] as T;
        case "get_settings":
          return settings as T;
        case "save_settings":
          settings = a.settings;
          emit("ash://settings", settings);
          return settings as T;
        case "timer_start": {
          const total = (a.minutes as number) * 60_000;
          const now = Date.now();
          timer = { ...timer, active: true, paused: false, label: (a.label as string) || "Focus", startedAt: now, endsAt: now + total, totalMs: total, remainingMs: total };
          armTimer();
          pushTimer();
          return undefined as T;
        }
        case "timer_pause":
          timer = { ...timer, paused: true, remainingMs: Math.max(0, timer.endsAt - Date.now()) };
          armTimer();
          pushTimer();
          return undefined as T;
        case "timer_resume":
          timer = { ...timer, paused: false, endsAt: Date.now() + timer.remainingMs };
          armTimer();
          pushTimer();
          return undefined as T;
        case "timer_stop":
          timer = { ...timer, active: false, paused: false };
          armTimer();
          pushTimer();
          return undefined as T;
        case "timer_add": {
          const delta = (a.minutes as number) * 60_000;
          const ref = timer.paused ? timer.endsAt - timer.remainingMs : Date.now();
          const remaining = Math.max(60_000, timer.endsAt - ref + delta);
          const change = remaining - (timer.endsAt - ref);
          timer = { ...timer, endsAt: timer.endsAt + change, totalMs: timer.totalMs + change, remainingMs: timer.paused ? remaining : timer.remainingMs };
          armTimer();
          pushTimer();
          return undefined as T;
        }
        case "reminders_list":
          return [...reminders].sort((x, y) => x.dueAt - y.dueAt) as T;
        case "reminder_add": {
          const r = a.reminder as unknown as Omit<Reminder, "id" | "done">;
          const saved: Reminder = { ...r, id: ++reminderSeq, done: false };
          reminders = [...reminders, saved];
          emit("ash://reminders", null);
          return saved as T;
        }
        case "reminder_delete":
          reminders = reminders.filter((r) => r.id !== a.id);
          emit("ash://reminders", null);
          return undefined as T;
        case "app_info":
          return { version: "0.1.0-preview", dataDir: "C:\\Users\\Zain\\AppData\\Roaming\\Ash", ashleyPort: 47653, trackingPaused: false } as T;
        default:
          return undefined as T;
      }
    },
    on: <T>(event: string, cb: (p: T) => void) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(cb as Listener);
      return () => listeners.get(event)?.delete(cb as Listener);
    },
  };
}
