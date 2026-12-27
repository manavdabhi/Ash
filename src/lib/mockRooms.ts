// Demo data for the Apps, Music and Video cards (browser preview only).

import type { HostedApp } from "@/bindings/HostedApp";
import type { Library } from "@/bindings/Library";
import type { Accounts } from "@/bindings/Accounts";
import type { PageState } from "@/bindings/PageState";
import type { SavedSite } from "@/bindings/SavedSite";
import type { SavedMusic } from "@/bindings/SavedMusic";
import type { Video } from "@/bindings/Video";

function picture(c1: string, c2: string, letter = "", round = 0, size = 96): string {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  const grad = g.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, c1);
  grad.addColorStop(1, c2);
  g.fillStyle = grad;
  g.beginPath();
  g.roundRect(0, 0, size, size, round);
  g.fill();
  g.fillStyle = "rgba(255,255,255,0.92)";
  g.font = `bold ${size * 0.5}px Segoe UI, sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(letter, size / 2, size * 0.54);
  return c.toDataURL("image/png");
}

const APPS: [string, string, string][] = [
  ["Calculator", "#475569", "#1e293b"],
  ["Calendar", "#2563eb", "#1e40af"],
  ["Camera", "#64748b", "#334155"],
  ["Discord", "#5865f2", "#4048b8"],
  ["Excel", "#16a34a", "#14532d"],
  ["File Explorer", "#fbbf24", "#d97706"],
  ["Figma", "#f472b6", "#9333ea"],
  ["Google Chrome", "#ea4335", "#4285f4"],
  ["Microsoft Edge", "#0ea5e9", "#0f766e"],
  ["Notepad", "#38bdf8", "#0369a1"],
  ["Obsidian", "#7c3aed", "#4c1d95"],
  ["Paint", "#f97316", "#be185d"],
  ["Photos", "#3b82f6", "#1d4ed8"],
  ["PowerPoint", "#ea580c", "#9a3412"],
  ["Settings", "#64748b", "#475569"],
  ["Spotify", "#1db954", "#0f7a36"],
  ["Terminal", "#334155", "#0f172a"],
  ["Visual Studio Code", "#2563eb", "#0c4a8a"],
  ["VLC media player", "#fb923c", "#ea580c"],
  ["Word", "#1d4ed8", "#1e3a8a"],
];

const song = (id: string, service: SavedMusic["service"], kind: string, title: string, by: string, a: string, b: string): SavedMusic => ({
  id, service, kind, title, by, cover: picture(a, b), url: `https://example.test/${id}`, first: null,
});
const video = (id: string, title: string): Video => ({ id, kind: "web", src: "", title, url: `https://example.test/${id}`, color: "#8b5cf6" });
const website = (id: string, name: string, color: string, c2: string): SavedSite => ({ id, name, url: `https://${id}/`, icon: picture(color, c2, name[0], 22), color, plain: false });

export function createMockRooms(emit: (event: string, payload: unknown) => void, log: (line: string) => void, played: (mode: object) => void) {
  const icon = (id: string) => {
    const a = APPS.find(([n]) => n === id);
    return a ? picture(a[1], a[2], a[0][0], 22) : null;
  };
  let hosted: HostedApp[] = [];
  let next = 1;
  let lib: Library = {
    music: [
      song("m1", "spotify", "playlist", "Late night drive", "Sam", "#7c3aed", "#db2777"),
      song("m2", "youtube", "playlist", "Lo-fi to study to", "Quiet Room", "#0ea5e9", "#1e3a8a"),
      song("m3", "spotify", "album", "After Hours", "Nova Lane", "#f59e0b", "#be123c"),
      song("m4", "ytmusic", "song", "Paper Moons", "The Sundays Club", "#10b981", "#134e4a"),
      song("m5", "youtube", "video", "Tin Rockets", "Harbour Lane", "#ef4444", "#7c2d12"),
    ],
    videos: [],
    layout: "stage",
    main: "",
    heard: [],
    recentApps: ["Notepad", "Google Chrome", "Obsidian"],
    sites: [website("mail.example", "Mail", "#f97316", "#be123c"), website("discord.com", "Discord", "#5865f2", "#4048b8"), website("news.example", "The Daily", "#0ea5e9", "#1e3a8a")],
    repeat: "off",
    shuffle: false,
    playing: "",
  };
  const save = (patch: Partial<Library>) => {
    lib = { ...lib, ...patch };
    emit("ash://library", lib);
    return lib;
  };
  const tell = () => emit("ash://hosted", [...hosted]);
  const add = (name: string, title: string, starting: boolean) => {
    const id = next++;
    hosted = [...hosted, { id, name, title, icon: icon(name), starting, tight: false }];
    tell();
    if (starting) window.setTimeout(() => ((hosted = hosted.map((h) => (h.id === id ? { ...h, starting: false } : h))), tell()), 500);
    return id;
  };

  // ── pages
  const pages: Record<string, PageState> = {};
  let how = "ok";
  let accounts: Accounts = { google: ["sam@example.com"], spotify: false, signingIn: false };
  const page = (key: string, patch: Partial<PageState>) => {
    pages[key] = { ...(pages[key] ?? { key, kind: "site", site: null, open: false, loading: false, ready: false, error: null, unread: 0, title: "", back: false, popup: null, signin: false }), ...patch };
    emit("ash://page", pages[key]);
    return pages[key];
  };
  const load = (key: string, ms: number, then: Partial<PageState> = {}) => {
    page(key, { open: true, loading: true, ready: false, error: null, signin: false });
    window.setTimeout(() => page(key, { loading: false, ready: how === "ok", error: how === "ok" ? null : "It didn't load. Are you online?", ...(how === "ok" ? then : {}) }), ms);
  };
  const siteFor = (what: string): SavedSite => {
    const known = lib.sites.find((s) => s.id === what || s.url === what);
    if (known) return known;
    if (!/^[\w-]+$/.test(what) && !/\./.test(what)) throw "That doesn't look like a link.";
    const chats: Record<string, string> = { whatsapp: "WhatsApp", telegram: "Telegram", discord: "Discord" };
    if (chats[what]) return lib.sites.find((s) => s.name === chats[what]) ?? { id: what, name: chats[what], url: `https://${what}.example/`, icon: null, color: "#8b5cf6", plain: false };
    const host = what.replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[/?#]/)[0];
    const name = host.split(".").at(-2) ?? host;
    return { id: host, name: name[0].toUpperCase() + name.slice(1), url: what, icon: null, color: "#8b5cf6", plain: false };
  };

  const run = (cmd: string, a: Record<string, never>): unknown => {
    switch (cmd) {
      case "library":
        return lib;
      case "music_add":
        if (!/\./.test(a.link)) throw "That doesn't look like a link.";
        return save({ music: [song(`n${next++}`, "youtube", "playlist", "Fresh finds", "You", "#a855f7", "#0ea5e9"), ...lib.music] });
      case "music_remove":
        return save({ music: lib.music.filter((m) => m.id !== a.id) });
      case "music_play":
        log(`play:${a.what}`);
        save({ playing: a.what });
        page("music", { kind: "music" });
        load("music", 500);
        return undefined;
      case "music_mode": {
        const mode = Object.fromEntries(Object.entries(a).filter(([, v]) => v !== undefined));
        log(`mode:${JSON.stringify(mode)}`);
        played(mode);
        return save(mode);
      }
      case "video_add": {
        const link = a.link as string;
        if (!/\./.test(link)) throw "That doesn't look like a link.";
        const v = video(link, `Video ${lib.videos.length + 1}`);
        return save({ videos: [...lib.videos, v], main: v.id, heard: [v.id] });
      }
      case "video_layout":
        return save({ layout: a.layout });
      case "video_focus":
        return save({ main: a.id, heard: [a.id] });
      case "video_hear":
        return save({ heard: [...lib.heard.filter((h) => h !== a.id), ...(a.on ? [a.id] : [])] });
      case "video_remove": {
        const videos = lib.videos.filter((v) => v.id !== a.id);
        return save({ videos, main: lib.main === a.id ? (videos[0]?.id ?? "") : lib.main });
      }
      case "pages":
        return Object.values(pages);
      case "page_show":
        log(`page:show:${a.key}:${JSON.stringify(a.rect)}`);
        if (a.key === "video") page(a.key, { kind: "wall" });
        if (!pages[a.key as string]?.open) load(a.key, 400, { title: "A page", unread: a.key === "site-discord.com" ? 3 : 0 });
        return undefined;
      case "page_reload":
        log(`page:reload:${a.key}`);
        load(a.key, 400);
        return undefined;
      case "page_close":
        log(`page:close:${a.key}`);
        delete pages[a.key as string];
        emit("ash://page-closed", a.key);
        return undefined;
      case "page_popup_seen":
        page(a.key, { popup: null });
        return undefined;
      case "page_hide":
      case "page_back":
      case "page_outside":
      case "pages_forget":
      case "shield_update":
      case "video_places":
      case "video_on_page":
        log(`${cmd}:${a.key ?? ""}`);
        return undefined;
      case "video_full":
        emit("ash://video-full", null);
        return undefined;
      case "site_open": {
        const s = siteFor(a.what);
        return page(`site-${s.id}`, { site: s });
      }
      case "site_add":
      case "site_keep": {
        const s = cmd === "site_keep" ? pages[a.key as string].site! : siteFor(a.link);
        return save({ sites: lib.sites.some((x) => x.id === s.id) ? lib.sites : [s, ...lib.sites] });
      }
      case "site_remove":
        return save({ sites: lib.sites.filter((s) => s.id !== a.id) });
      case "site_plain": {
        const s = { ...pages[a.key as string].site!, plain: a.plain as boolean };
        page(a.key, { site: s });
        return save({ sites: lib.sites.map((x) => (x.id === s.id ? { ...x, plain: s.plain } : x)) });
      }
      case "accounts":
        return accounts;
      case "account_open":
        log(`account:${a.which}:${a.out}`);
        accounts = a.which === "spotify" ? { ...accounts, spotify: !a.out } : { ...accounts, google: a.out ? [] : [...accounts.google, "second@example.com"] };
        window.setTimeout(() => emit("ash://accounts", accounts), 300);
        return undefined;
      case "shield":
        return { blocked: 1284, updated: Date.now() - 5 * 3_600_000, updating: false };
      case "apps_installed":
        return APPS.map(([name]) => ({ id: name, name }));
      case "apps_icons":
        return (a.ids as string[]).map(icon);
      case "apps_windows":
        return [
          { id: 101, title: "Holiday plan - Google Chrome", app: "Google Chrome", icon: icon("Google Chrome") },
          { id: 102, title: "Pictures", app: "File Explorer", icon: icon("File Explorer") },
        ];
      case "hosted":
        return hosted;
      case "hosted_launch":
        log(`launch:${a.id}`);
        return hosted.find((h) => h.name === a.name)?.id ?? add(a.name, a.name, true);
      case "hosted_bring":
        return add("Google Chrome", "Holiday plan - Google Chrome", false);
      case "hosted_show":
        log(`hosted:show:${a.id}:${JSON.stringify(a.rect)}`);
        return undefined;
      case "hosted_hide":
        log("hosted:hide");
        return undefined;
      case "hosted_close":
      case "hosted_release":
        log(`${cmd}:${a.id}`);
        hosted = hosted.filter((h) => h.id !== a.id);
        tell();
        return undefined;
      default:
        return NOT_MINE;
    }
  };
  const NOT_MINE = Symbol();
  return {
    /** "ok" | "broken": how pages load. */
    pages: (what: string) => void (how = what),
    /** Say something about a page. */
    page: (key: string, patch: Partial<PageState>) => page(key, patch),
    accounts: (a: Partial<Accounts>) => emit("ash://accounts", (accounts = { ...accounts, ...a })),
    /** Set the wall for a picture or a test. */
    library: (patch: Partial<Library>) => save(patch),
    /** An app says it can't get smaller, or opens another window. */
    tight: (id: number) => ((hosted = hosted.map((h) => (h.id === id ? { ...h, tight: true } : h))), tell()),
    second: () => add("Notepad", "Second window", false),
    call: (cmd: string, a: Record<string, never>): { handled: boolean; value?: unknown; error?: unknown } => {
      try {
        const value = run(cmd, a);
        return value === NOT_MINE ? { handled: false } : { handled: true, value };
      } catch (error) {
        return { handled: true, error };
      }
    },
  };
}
