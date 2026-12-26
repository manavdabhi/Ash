// Demo messages for the browser preview: a small in-memory inbox that behaves
// like the Rust notifications service, plus `__ash.message(kind)` to fake an
// incoming WhatsApp / Discord message, a code, a meeting, a call, the away
// summary, or Ashley asking to confirm a send.

import type { Banner } from "@/bindings/Banner";
import type { NotifApp } from "@/bindings/NotifApp";
import type { NotifItem } from "@/bindings/NotifItem";
import { makeBanner } from "@/overlay/banners";

type Emit = (event: string, payload: unknown) => void;

const APPS: Record<string, { key: string; name: string; accent: string }> = {
  whatsapp: { key: "whatsapp", name: "WhatsApp", accent: "#25D366" },
  discord: { key: "discord", name: "Discord", accent: "#5865F2" },
  telegram: { key: "telegram", name: "Telegram", accent: "#2AABEE" },
  teams: { key: "teams", name: "Teams", accent: "#7B83EB" },
  phonelink: { key: "phonelink", name: "Phone Link", accent: "#4CC2FF" },
};

function avatar(color: string, letter: string): string {
  const c = document.createElement("canvas");
  c.width = c.height = 72;
  const g = c.getContext("2d")!;
  const grad = g.createLinearGradient(0, 0, 72, 72);
  grad.addColorStop(0, color);
  grad.addColorStop(1, "#1a1826");
  g.fillStyle = grad;
  g.fillRect(0, 0, 72, 72);
  g.fillStyle = "rgba(255,255,255,0.92)";
  g.font = "600 34px Segoe UI, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(letter, 36, 39);
  return c.toDataURL("image/png");
}

function spaced(code: string) {
  return code.length === 6 ? `${code.slice(0, 3)} ${code.slice(3)}` : code;
}

/** Same shapes as `banner_for` in Rust. */
export function bannerFor(i: NotifItem): Banner {
  const accent = i.accent;
  switch (i.kind) {
    case "code":
      return makeBanner({
        key: `code:${i.id}`,
        kind: "code",
        title: spaced(i.code ?? ""),
        subtitle: `Code from ${i.sender} · click to copy`,
        badge: i.appName,
        accent,
        priority: "high",
        durationMs: 15000,
        actions: [{ id: "copy", label: "Copy", primary: true }],
        click: "copy",
      });
    case "meeting":
      return makeBanner({
        key: `meet:${i.id}`,
        kind: "meeting",
        title: i.sender,
        subtitle: `${i.lines[i.lines.length - 1] ?? "Starting soon"} · ${i.appName}`,
        badge: i.appName,
        accent,
        priority: "high",
        durationMs: 12000,
        actions: i.joinUrl ? [{ id: "join", label: "Join", primary: true }] : [],
        click: i.joinUrl ? "join" : "open",
      });
    case "call":
      return makeBanner({
        key: `call:${i.id}`,
        kind: "call",
        title: `${i.sender} is calling`,
        subtitle: i.appName,
        badge: i.appName,
        image: i.avatar,
        accent,
        priority: "high",
        durationMs: 15000,
        actions: [{ id: "open", label: "Open", primary: true }],
        click: "open",
      });
    case "missedCall":
      return makeBanner({
        key: `call:${i.id}`,
        kind: "missedCall",
        title: i.count > 1 ? `${i.count} missed calls` : "Missed call",
        subtitle: `${i.sender} · ${i.appName}`,
        badge: i.appName,
        image: i.avatar,
        accent,
        durationMs: 8000,
        actions: [{ id: "open", label: "Call back", primary: true }],
        click: "open",
      });
    default: {
      const latest = i.lines[i.lines.length - 1] ?? null;
      const discord = i.app === "discord" && i.group;
      return makeBanner({
        key: `msg:${i.id}`,
        kind: "message",
        title: discord ? `${i.sender} · ${i.group}` : i.sender,
        subtitle: discord ? null : i.group ?? (latest ? null : i.count > 1 ? `${i.count} new messages` : "New message"),
        body: latest,
        badge: i.appName,
        count: i.count,
        image: i.avatar,
        accent,
        durationMs: i.reply || i.chat ? Math.min(11000, 7000 + (latest?.length ?? 0) * 35) : Math.min(9000, 5000 + (latest?.length ?? 0) * 35),
        actions: i.reply || i.chat ? [{ id: "reply", label: "Reply", primary: true }] : [],
        click: "open",
      });
    }
  }
}

export function createMockMessages(emit: Emit) {
  let seq = 10;
  const now = Date.now();
  const mk = (p: Partial<NotifItem> & Pick<NotifItem, "app" | "sender">): NotifItem => {
    const app = APPS[p.app] ?? APPS.whatsapp;
    return {
      id: ++seq,
      appName: app.name,
      accent: app.accent,
      kind: "message",
      group: null,
      lines: [],
      count: 1,
      code: null,
      joinUrl: null,
      avatar: null,
      at: Date.now(),
      unread: true,
      // WhatsApp's toasts have a reply box; the others open their chat.
      reply: app.key === "whatsapp" || app.key === "telegram",
      chat: app.key !== "phonelink",
      ...p,
    };
  };
  let items: NotifItem[] = [
    mk({ app: "whatsapp", sender: "Family", lines: ["Abbu: Dinner at 9 tonight", "Ammi: Bring milk on the way 🥛"], count: 2, at: now - 26 * 60_000, unread: false }),
    mk({ app: "discord", sender: "zayd", group: "#general, Code Club", lines: ["who's up for a match later?"], at: now - 64 * 60_000, unread: false }),
    mk({ app: "phonelink", sender: "Abbu", kind: "missedCall", at: now - 2.2 * 3_600_000, unread: false }),
  ];
  const actions: string[] = [];

  const unread = () => items.filter((i) => i.unread).reduce((n, i) => n + i.count, 0);
  const changed = () => emit("ash://inbox", unread());

  const add = (n: NotifItem): NotifItem => {
    const at = Date.now();
    if (n.kind === "message") {
      const t = items.find((i) => i.kind === "message" && i.app === n.app && i.sender === n.sender && i.group === n.group && at - i.at < 30 * 60_000);
      if (t) {
        const merged: NotifItem = { ...t, count: t.count + 1, at, unread: true, lines: [...t.lines, ...n.lines].slice(-4) };
        items = [merged, ...items.filter((i) => i.id !== t.id)];
        changed();
        return merged;
      }
    }
    items = [n, ...items].slice(0, 100);
    changed();
    return n;
  };

  const demos: Record<string, () => NotifItem | Banner> = {
    whatsapp: () => mk({ app: "whatsapp", sender: "Ammi", lines: ["Beta, did you eat? Dinner is getting cold 🍲"], avatar: avatar("#25D366", "A") }),
    discord: () => mk({ app: "discord", sender: "zayd", group: "#general, Code Club", lines: ["gg! rematch in 10?"] }),
    group: () => mk({ app: "whatsapp", sender: "Family", lines: ["Ali: Reached home safely, thanks everyone"] }),
    long: () =>
      mk({
        app: "telegram",
        sender: "Sara",
        lines: ["Sending the notes for tomorrow's exam now — chapters 4 to 7, plus the formula sheet. Check the last page, there's a typo in question 3!"],
        avatar: avatar("#2AABEE", "S"),
      }),
    private: () => mk({ app: "whatsapp", sender: "Ali" }),
    code: () => mk({ app: "phonelink", sender: "VM-HDFCBK", kind: "code", code: "551204", lines: ["OTP is 551204 for your login. Do not share it."] }),
    meeting: () => mk({ app: "teams", sender: "Design review", kind: "meeting", lines: ["Starting now"], joinUrl: "https://teams.microsoft.com/l/meetup-join/demo" }),
    call: () => mk({ app: "whatsapp", sender: "Sara", kind: "call", lines: ["Incoming voice call"], avatar: avatar("#25D366", "S") }),
    missed: () => mk({ app: "phonelink", sender: "Abbu", kind: "missedCall" }),
    away: () =>
      makeBanner({
        key: "away",
        kind: "away",
        title: "While you were away",
        subtitle: "5 messages from Family, Sara +1 · 1 missed call",
        badge: "",
        count: 6,
        durationMs: 9000,
        actions: [{ id: "inbox", label: "Open inbox", primary: true }],
        click: "inbox",
      }),
    confirm: () =>
      makeBanner({
        key: `ashley:m${++seq}`,
        kind: "ashleyConfirm",
        title: "To Family",
        body: "Reached home, will call after Isha",
        badge: "WhatsApp",
        priority: "high",
        durationMs: 6000,
        actions: [
          { id: "cancel", label: "Cancel", primary: false },
          { id: "send", label: "Send now", primary: true },
        ],
      }),
    sent: () => makeBanner({ key: "ashley", kind: "ashley", title: "Sent ✓", subtitle: "Message to Family", durationMs: 3200 }),
  };

  const message = (kind: string) => {
    const made = (demos[kind] ?? demos.whatsapp)();
    if ("key" in made) {
      emit("ash://banner", made);
      return made.key;
    }
    const item = add(made);
    emit("ash://banner", bannerFor(item));
    return bannerFor(item).key;
  };

  const apps: NotifApp[] = [
    { key: "whatsapp", name: "WhatsApp", accent: "#25D366", category: "chat", known: true, mode: "full", defaultMode: "full", seen: true },
    { key: "discord", name: "Discord", accent: "#5865F2", category: "chat", known: true, mode: "full", defaultMode: "full", seen: true },
    { key: "phonelink", name: "Phone Link", accent: "#4CC2FF", category: "phone", known: true, mode: "full", defaultMode: "full", seen: true },
    { key: "telegram", name: "Telegram", accent: "#2AABEE", category: "chat", known: true, mode: "full", defaultMode: "full", seen: false },
    { key: "teams", name: "Teams", accent: "#7B83EB", category: "chat", known: true, mode: "full", defaultMode: "full", seen: false },
    { key: "instagram", name: "Instagram", accent: "#C13584", category: "chat", known: true, mode: "full", defaultMode: "full", seen: false },
    { key: "outlook", name: "Outlook", accent: "#0F78D4", category: "mail", known: true, mode: "important", defaultMode: "important", seen: false },
    { key: "Microsoft.WindowsStore_8wekyb3d8bbwe!App", name: "Microsoft Store", accent: "#A78BFA", category: "other", known: false, mode: "off", defaultMode: "off", seen: true },
  ];

  const call = (cmd: string, a: Record<string, unknown>): { handled: boolean; value?: unknown } => {
    switch (cmd) {
      case "notifications_list":
        return { handled: true, value: items };
      case "notifications_read":
        items = items.map((i) => ({ ...i, unread: false }));
        changed();
        return { handled: true };
      case "notification_remove":
        items = items.filter((i) => i.id !== a.id);
        changed();
        return { handled: true };
      case "notifications_clear":
        items = [];
        changed();
        return { handled: true };
      case "notification_open":
      case "notification_join":
      case "notification_copy":
        actions.push(`${cmd}:${a.id}`);
        return { handled: true, value: true };
      case "notification_reply":
        actions.push(`reply:${a.id}:${a.text}`);
        if (String(a.text).includes("fail")) return { handled: true, value: Promise.reject("The app didn't take the reply") };
        items = items.map((i) => (i.id === a.id ? { ...i, unread: false } : i));
        changed();
        return { handled: true, value: new Promise((r) => window.setTimeout(r, 250)) };
      case "notifications_apps":
        return { handled: true, value: apps };
      case "notifications_status":
        return { handled: true, value: { enabled: true, available: true, message: "" } };
      case "open_notification_settings":
        actions.push(cmd);
        return { handled: true };
      case "banner_action": {
        const key = String(a.key);
        const action = String(a.action);
        actions.push(`${key}:${action}`);
        if (key.startsWith("ashley:")) {
          if (action === "send") emit("ash://banner", makeBanner({ key, kind: "ashley", title: "Sending…", durationMs: 2500 }));
          if (action === "cancel") emit("ash://banner", makeBanner({ key, kind: "ashley", title: "Cancelled", subtitle: "Nothing was sent", durationMs: 1800 }));
        } else if (action === "copy") {
          emit("ash://banner", makeBanner({ key, kind: "code", title: "Code copied", subtitle: "551204 · clears in a minute or so", durationMs: 1600 }));
        } else if (action === "open" || action === "inbox") {
          items = items.map((i) => ({ ...i, unread: false }));
          changed();
        }
        return { handled: true };
      }
      default:
        return { handled: false };
    }
  };

  return { message, call, actions, unread };
}
