// Demo Claude Code sessions, answers, volume, lyrics and phone sharing for the
// browser preview: `__ash.claude("run" | "ask" | "second" | "off")`.

import type { AppQuestion } from "@/bindings/AppQuestion";
import type { ClaudeSession } from "@/bindings/ClaudeSession";
import type { ClaudeState } from "@/bindings/ClaudeState";
import type { Lyrics } from "@/bindings/Lyrics";
import type { Note } from "@/bindings/Note";
import type { PhoneShare } from "@/bindings/PhoneShare";
import { makeBanner } from "@/overlay/banners";

type Emit = (event: string, payload: unknown) => void;

const fresh = (): ClaudeSession => ({
  id: "s1",
  project: "travel-app",
  phase: "working",
  step: "think",
  didRead: false,
  didEdit: false,
  didRun: false,
  action: "Thinking",
  prompt: "Add a dark mode switch to the header",
  startedAt: Date.now(),
  updatedAt: Date.now(),
  edit: null,
  run: null,
  message: null,
  permission: null,
});

export function createMockClaude(emit: Emit) {
  let state: ClaudeState = { connected: true, sessions: [] };
  let volume = { level: 46, muted: false };
  let phone: PhoneShare | null = null;
  let notes: Note[] = [
    { id: 1, text: "Ideas for Ash\n- notch mode\n- Claude on the island\n- calculator", updatedAt: Date.now() - 400_000 },
    { id: 2, text: "Wi-Fi at the library: ask at the desk", updatedAt: Date.now() - 90_000_000 },
  ];
  let noteSeq = 10;
  const timers: number[] = [];
  const log: string[] = [];
  const push = () => emit("ash://claude", structuredClone(state));
  const set = (patch: Partial<ClaudeSession>, id = "s1") => {
    state = { ...state, sessions: state.sessions.map((s) => (s.id === id ? { ...s, ...patch, updatedAt: Date.now() } : s)) };
    push();
  };
  const later = (ms: number, fn: () => void) => timers.push(window.setTimeout(fn, ms));

  const run = () => {
    timers.splice(0).forEach((t) => window.clearTimeout(t));
    state = { connected: true, sessions: [fresh(), ...state.sessions.filter((s) => s.id !== "s1")] };
    push();
    later(500, () => set({ step: "read", action: "Reading Header.tsx" }));
    later(1500, () =>
      set({
        didRead: true,
        step: "edit",
        action: "Editing Header.tsx",
        edit: {
          file: "Header.tsx",
          path: "src/components/Header.tsx",
          lines: [
            { kind: " ", no: 6, text: "    <header>" },
            { kind: "-", no: 7, text: "      <h1>{title}</h1>" },
            { kind: "+", no: 7, text: "      <h1>{title}</h1>" },
            { kind: "+", no: 8, text: "      <ThemeSwitch />" },
            { kind: " ", no: 9, text: "    </header>" },
          ],
        },
      }),
    );
    later(2700, () => set({ didEdit: true, step: "run", action: "Run the tests", run: { command: "npm test", output: [], ok: null } }));
    later(4300, () => set({ didRun: true, run: { command: "npm test", output: ["PASS src/components/Header.test.tsx", "Tests: 48 passed, 48 total"], ok: true } }));
    later(5000, () => {
      set({ phase: "done", action: "Done", message: "Done. The switch is in the header and all 48 tests pass." });
      emit("ash://mood", "happy");
      later(2600, () => emit("ash://mood", "calm"));
    });
  };

  const claude = (what: string) => {
    if (what === "run") run();
    else if (what === "ask") {
      if (!state.sessions.some((s) => s.id === "s1")) state = { ...state, sessions: [fresh(), ...state.sessions] };
      set({ phase: "waiting", action: "Waiting for you", permission: { id: Math.floor(Math.random() * 1e9), title: "Claude wants to run a command", detail: "npm install stripe", always: "npm install *" } });
    } else if (what === "second") {
      state = { ...state, sessions: [...state.sessions, { ...fresh(), id: "s2", project: "portfolio", action: "Reading index.html", step: "read" }] };
      push();
    } else if (what === "off") {
      state = { connected: false, sessions: [] };
      push();
    } else if (what === "clear") {
      state = { connected: true, sessions: [] };
      push();
    }
  };

  const LINES = ["Streetlights hum a quiet tune", "Paper boats beneath the moon", "We were running out of night", "Chasing every little light", "Midnight city, carry me", "Over rooftops, over sea", "Midnight city, hold me near", "Nothing but the evening here"];
  let online = true;
  const lyricsFor = (key: string): Lyrics => ({ key, searching: false, synced: true, lines: online ? LINES.concat(LINES, LINES, LINES).map((text, i) => ({ atMs: 70_000 + i * 4200, text })) : [] });

  let askTimer = 0;
  let mode = "ok";
  const askMode = (m: string) => {
    mode = m;
  };
  const call = (cmd: string, a: Record<string, unknown>): { handled: boolean; value?: unknown } => {
    const ok = (value?: unknown) => ({ handled: true, value });
    switch (cmd) {
      case "claude_connect":
      case "claude_disconnect":
        state = { ...state, connected: cmd === "claude_connect" };
        push();
        return ok(structuredClone(state));
      case "claude_decide":
        log.push(`${a.choice}`);
        set({ permission: null, phase: "working", action: a.choice === "deny" ? "Thinking" : "Installing stripe", step: a.choice === "deny" ? "think" : "run", run: a.choice === "deny" ? null : { command: "npm install stripe", output: [], ok: null } });
        return ok(true);
      case "claude_forget":
        state = { ...state, sessions: state.sessions.filter((s) => s.id !== a.id) };
        push();
        return ok();
      case "ask_warm":
        log.push("warm");
        return ok();
      case "ask_status":
        return ok({ installed: mode !== "noollama", running: mode !== "noollama", hasModel: mode === "ok", models: mode === "ok" ? ["llama3.2:3b", "qwen3:4b"] : [] });
      case "ask_pull": {
        let p = 0;
        const step = window.setInterval(() => {
          p += 10;
          const done = p > 100;
          if (done) {
            window.clearInterval(step);
            mode = "ok";
          }
          emit("ash://model", { model: "llama3.2:3b", percent: Math.min(p, 100), done, error: null });
        }, 120);
        return ok();
      }
      case "get_ollama":
        log.push("get_ollama");
        return ok();
      case "ask": {
        log.push(`ask:${a.prompt}|earlier:${(a.history as unknown[]).length}`);
        if (mode !== "ok") {
          const none = mode === "noollama";
          emit("ash://ask", { id: a.id, text: "", done: true, error: none ? "Ollama isn't installed on this PC yet. It's free: ollama.com/download" : "llama3.2:3b isn't downloaded yet.", need: none ? "ollama" : "model" });
          return ok();
        }
        const words = "Rayleigh scattering: sunlight hits air molecules, and short blue waves bounce around far more than long red ones, so blue reaches your eyes from every direction.".split(" ");
        let i = 0;
        window.clearInterval(askTimer);
        askTimer = window.setInterval(() => {
          const done = i >= words.length;
          emit("ash://ask", { id: a.id, text: done ? "" : (i ? " " : "") + words[i++], done, error: null, need: null });
          if (done) window.clearInterval(askTimer);
        }, 45);
        return ok();
      }
      case "ask_stop":
        window.clearInterval(askTimer);
        return ok();
      case "set_volume":
        volume = a.volume as typeof volume;
        emit("ash://volume", volume);
        return ok();
      case "lyrics":
        return ok(lyricsFor("Midnight City Lights\u0001Nova Lane"));
      case "app_decide":
        log.push(`app:${a.choice}`);
        window.setTimeout(() => emit("ash://apps", { open: ["claude"], questions: [] }), 120);
        return ok();
      case "app_open":
        log.push("app_open");
        return ok();
      case "lyrics_search":
        log.push(`lyrics_search:${a.query}`);
        return ok([
          { id: 11, title: "Midnight City Lights", artist: "Nova Lane", secs: 214, synced: true },
          { id: 12, title: "Midnight City Lights (Live)", artist: "Nova Lane", secs: 251, synced: false },
        ]);
      case "lyrics_pick":
        log.push(`lyrics_pick:${a.id}`);
        emit("ash://lyrics", { ...lyricsFor("Midnight City Lights\u0001Nova Lane"), synced: a.id === 11 });
        return ok();
      case "save_settings":
        online = (a.settings as { media: { findLyrics: boolean } }).media.findLyrics;
        return { handled: false };
      case "phone_share": {
        const n = 25;
        let path = "";
        for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (corner(x, y, n) ?? (x * 7 + y * 13 + x * y) % 3 === 0) path += `M${x} ${y}h1v1h-1z`;
        phone = { active: true, url: "http://192.168.1.20:50123/demo/", qrPath: path, qrSize: n, names: ["Project brief.pdf"], opened: false, downloads: 0, expiresAt: Date.now() + 3_600_000 };
        emit("ash://phone", phone);
        return ok(phone);
      }
      case "phone_stop":
        phone = null;
        emit("ash://phone", null);
        return ok();
      case "notes_list":
        return ok(notes);
      case "note_save": {
        const n = { id: (a.id as number) || ++noteSeq, text: a.text as string, updatedAt: Date.now() };
        notes = [n, ...notes.filter((x) => x.id !== n.id)];
        return ok(n);
      }
      case "note_delete":
        notes = notes.filter((x) => x.id !== a.id);
        return ok();
      case "write_clipboard":
        log.push(`copy:${a.text}`);
        return ok(true);
      case "last_copied":
        return ok("Teh report is redy, plese chek it befor Friday.");
      default:
        return { handled: false };
    }
  };

  const done = () =>
    emit(
      "ash://banner",
      makeBanner({ key: "claude:s1", kind: "claude", title: "travel-app · done", body: "Done. The switch is in the header and all 48 tests pass.", accent: "#D97757", priority: "high", durationMs: 7000, actions: [{ id: "claude", label: "View", primary: true }], click: "claude" }),
    );
  // Questions as the desktop apps ask them, with their own words on the buttons.
  const QUESTIONS: Record<string, Omit<AppQuestion, "id">> = {
    run: { app: "claude", title: "Claude wants to run a command", detail: "npm install && npm test", yes: "Allow once", no: "Deny", always: "Always allow" },
    gmail: { app: "chatgpt", title: "Allow ChatGPT to use Gmail?", detail: "Search messages: “invoice from:studio” in your inbox", yes: "Allow", no: "Decline", always: null },
    commit: { app: "antigravity", title: "Commit changes to main?", detail: "3 files changed: LoginForm.tsx, api.ts, README.md", yes: "Commit", no: "Cancel", always: null },
    gemini: { app: "gemini", title: "Gemini wants to add an event to your calendar", detail: "Dentist, Tuesday 15:00", yes: "Allow once", no: "Don't allow", always: "Always allow" },
  };
  let questionId = 0;
  const app = (what: string) => {
    const q = QUESTIONS[what];
    emit("ash://apps", { open: ["claude", "chatgpt", "gemini", "antigravity"], questions: q ? [{ ...q, id: ++questionId }] : [] });
  };
  return {
    call,
    app,
    claude,
    done,
    log,
    askMode,
    state: () => state,
    volume: (level?: number) => {
      if (level !== undefined) {
        volume = { level, muted: false };
        emit("ash://volume", volume);
      }
      return volume;
    },
  };
}

function corner(x: number, y: number, n: number): boolean | null {
  for (const [cx, cy] of [
    [0, 0],
    [n - 7, 0],
    [0, n - 7],
  ]) {
    const dx = x - cx;
    const dy = y - cy;
    if (dx >= -1 && dx <= 7 && dy >= -1 && dy <= 7) {
      const d = Math.max(Math.abs(dx - 3), Math.abs(dy - 3));
      return d === 3 || d <= 1;
    }
  }
  return null;
}
