// Demo data for the Apps, Music and Video cards (browser preview only).

import type { HostedApp } from "@/bindings/HostedApp";
import type { Library } from "@/bindings/Library";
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
const video = (id: string, title: string): Video => ({ id, kind: "web", src: "", title, url: `https://example.test/${id}` });

export function createMockRooms(emit: (event: string, payload: unknown) => void, log: (line: string) => void) {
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
    ],
    videos: [],
    layout: "stage",
    main: "",
    heard: [],
    recentApps: ["Notepad", "Google Chrome", "Obsidian"],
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

  const run = (cmd: string, a: Record<string, never>): unknown => {
    switch (cmd) {
      case "library":
        return lib;
      case "music_add":
        if (!/spotify|youtu/.test(a.link)) throw "That's not a YouTube or Spotify link to something that plays.";
        return save({ music: [song(`n${next++}`, "youtube", "playlist", "Fresh finds", "You", "#a855f7", "#0ea5e9"), ...lib.music] });
      case "music_save_open":
        log(`save:${a.site}`);
        return save({ music: [song(`n${next++}`, a.site, "playlist", "What was open", "You", "#22c55e", "#0ea5e9"), ...lib.music] });
      case "music_remove":
        return save({ music: lib.music.filter((m) => m.id !== a.id) });
      case "music_play":
        log(`play:${a.what}`);
        return lib.music.find((m) => m.id === a.what)?.service ?? (String(a.what).includes("spotify") ? "spotify" : "youtube");
      case "video_add": {
        const link = a.link as string;
        if (!/youtu|twitch|vimeo/.test(link)) throw "Ash can play YouTube, Twitch and Vimeo links, and links to video files.";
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
