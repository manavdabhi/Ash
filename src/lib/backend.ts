// The UI's only door to Rust: typed commands (UI → Rust) and events (Rust → UI).
// Outside Tauri (plain browser, `npm run dev`) a demo backend stands in, so the
// UI can be previewed and screenshot-tested without Windows.

import type { ActivityStats } from "@/bindings/ActivityStats";
import type { Accounts } from "@/bindings/Accounts";
import type { ClaudeState } from "@/bindings/ClaudeState";
import type { Lyrics } from "@/bindings/Lyrics";
import type { LyricsHit } from "@/bindings/LyricsHit";
import type { Note } from "@/bindings/Note";
import type { PermissionChoice } from "@/bindings/PermissionChoice";
import type { PhoneShare } from "@/bindings/PhoneShare";
import type { DefaultState } from "@/bindings/DefaultState";
import type { FileInfo } from "@/bindings/FileInfo";
import type { OtherApp } from "@/bindings/OtherApp";
import type { PlainSheet } from "@/bindings/PlainSheet";
import type { RecentFile } from "@/bindings/RecentFile";
import type { HostedApp } from "@/bindings/HostedApp";
import type { InstalledApp } from "@/bindings/InstalledApp";
import type { PageState } from "@/bindings/PageState";
import type { Shield } from "@/bindings/Shield";
import type { Library } from "@/bindings/Library";
import type { OpenWindow } from "@/bindings/OpenWindow";
import type { WallLayout } from "@/bindings/WallLayout";
import type { VolumeState } from "@/bindings/VolumeState";
import type { ClearScope } from "@/bindings/ClearScope";
import type { AskStatus } from "@/bindings/AskStatus";
import type { AskTurn } from "@/bindings/AskTurn";
import type { ClipItem } from "@/bindings/ClipItem";
import type { LoopMode } from "@/bindings/LoopMode";
import type { MediaAction } from "@/bindings/MediaAction";
import type { NewReminder } from "@/bindings/NewReminder";
import type { NotifApp } from "@/bindings/NotifApp";
import type { NotifItem } from "@/bindings/NotifItem";
import type { NotifStatus } from "@/bindings/NotifStatus";
import type { Rect } from "@/bindings/Rect";
import type { Reminder } from "@/bindings/Reminder";
import type { Settings } from "@/bindings/Settings";
import type { ShelfItem } from "@/bindings/ShelfItem";
import type { Snapshot } from "@/bindings/Snapshot";

export const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

type Unlisten = () => void;

interface Backend {
  call<T>(cmd: string, args?: Record<string, unknown>): Promise<T>;
  on<T>(event: string, cb: (payload: T) => void): Unlisten;
  /** Bytes as they are, with a few words about them. */
  send<T>(cmd: string, bytes: Uint8Array, about: Record<string, string>): Promise<T>;
}

let backend: Backend | null = null;

async function load(): Promise<Backend> {
  if (backend) return backend;
  if (isTauri) {
    const core = await import("@tauri-apps/api/core");
    const ev = await import("@tauri-apps/api/event");
    backend = {
      call: (cmd, args) => core.invoke(cmd, args),
      send: (cmd, bytes, about) => core.invoke(cmd, bytes, { headers: Object.fromEntries(Object.entries(about).map(([k, v]) => [k, encodeURIComponent(v)])) }),
      on: (event, cb) => {
        let off: Unlisten | null = null;
        let cancelled = false;
        ev.listen(event, (e) => cb(e.payload as never)).then((u) => {
          if (cancelled) u();
          else off = u;
        });
        return () => {
          cancelled = true;
          off?.();
        };
      },
    };
  } else if (import.meta.env.DEV) {
    // A browser preview with demo data; not part of the app people install.
    const mock = await import("./mock");
    backend = mock.createMockBackend();
  } else {
    throw new Error("Ash runs in its own window, not in a browser");
  }
  return backend;
}

const ready = load();

export async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  return (await ready).call<T>(cmd, args);
}

async function send<T>(cmd: string, bytes: Uint8Array, about: Record<string, string>): Promise<T> {
  return (await ready).send<T>(cmd, bytes, about);
}

/** Subscribe to a Rust event; returns an unsubscribe function. */
export function on<T>(event: string, cb: (payload: T) => void): Unlisten {
  let off: Unlisten | null = null;
  let cancelled = false;
  ready.then((b) => {
    if (!cancelled) off = b.on(event, cb);
  });
  return () => {
    cancelled = true;
    off?.();
  };
}

export const EV = {
  cursor: "ash://cursor",
  visibility: "ash://visibility",
  toggle: "ash://toggle",
  files: "ash://files",
  wake: "ash://wake",
  focus: "ash://focus",
  mood: "ash://mood",
  banner: "ash://banner",
  media: "ash://media",
  activity: "ash://activity",
  system: "ash://system",
  resources: "ash://resources",
  claude: "ash://claude",
  apps: "ash://apps",
  page: "ash://page",
  pageClosed: "ash://page-closed",
  pageOpen: "ash://page-open",
  accounts: "ash://accounts",
  shield: "ash://shield",
  videoFull: "ash://video-full",
  library: "ash://library",
  hosted: "ash://hosted",
  seen: "ash://seen",
  ask: "ash://ask",
  model: "ash://model",
  bluetooth: "ash://bluetooth",
  volume: "ash://volume",
  phone: "ash://phone",
  lyrics: "ash://lyrics",
  sound: "ash://sound",
  clipboard: "ash://clipboard",
  shelf: "ash://shelf",
  drop: "ash://drop",
  settings: "ash://settings",
  reminders: "ash://reminders",
  inbox: "ash://inbox",
} as const;

export interface AppInfo {
  version: string;
  dataDir: string;
  ashleyPort: number;
  trackingPaused: boolean;
}

/** Typed command wrappers (argument names are camelCase on this side). */
export const api = {
  snapshot: () => call<Snapshot>("get_snapshot"),
  setHitRect: (rect: Rect, catchRect?: Rect, ghost = false) => call<void>("set_hit_rect", { rect, catch: catchRect ?? null, ghost }),
  setExpanded: (expanded: boolean) => call<void>("set_expanded", { expanded }),
  setInternalDrag: (active: boolean) => call<void>("set_internal_drag", { active }),
  openSettings: () => call<void>("open_settings"),
  media: (action: MediaAction) => call<void>("media_control", { action }),
  activityStats: () => call<ActivityStats>("activity_stats"),
  appIcon: (appId: number) => call<string | null>("app_icon", { appId }),
  setTrackingPaused: (paused: boolean) => call<void>("set_tracking_paused", { paused }),
  clipboardList: () => call<ClipItem[]>("clipboard_list"),
  clipboardCopy: (id: number) => call<boolean>("clipboard_copy", { id }),
  clipboardPin: (id: number, pinned: boolean) => call<void>("clipboard_pin", { id, pinned }),
  clipboardDelete: (id: number) => call<void>("clipboard_delete", { id }),
  clipboardClear: () => call<void>("clipboard_clear"),
  shelfList: () => call<ShelfItem[]>("shelf_list"),
  shelfRemove: (id: number) => call<void>("shelf_remove", { id }),
  shelfClear: () => call<void>("shelf_clear"),
  shelfCopy: (id: number) => call<boolean>("shelf_copy", { id }),
  shelfReveal: (id: number) => call<void>("shelf_reveal", { id }),
  /** Let the UI sleep while tucked (`false`: not now). */
  doze: (color: [number, number, number]) => call<boolean>("doze", { color }),
  temperatures: () => call<Record<"cpu" | "gpu" | "storage" | "zone", number | null>>("temperatures"),
  systemLive: (on: boolean) => call<void>("system_live", { on }),
  claudeConnect: () => call<ClaudeState>("claude_connect"),
  claudeDisconnect: () => call<ClaudeState>("claude_disconnect"),
  appDecide: (id: number, choice: PermissionChoice) => call<void>("app_decide", { id, choice }),
  appOpen: (id: number) => call<void>("app_open", { id }),
  claudeDecide: (id: number, choice: PermissionChoice) => call<boolean>("claude_decide", { id, choice }),
  claudeForget: (id: string) => call<void>("claude_forget", { id }),
  ask: (id: number, prompt: string, history: AskTurn[]) => call<void>("ask", { id, prompt, history }),
  askWarm: () => call<void>("ask_warm"),
  askStatus: () => call<AskStatus>("ask_status"),
  askPull: () => call<void>("ask_pull"),
  getOllama: () => call<void>("get_ollama"),
  btConnect: (id: string, on: boolean) => call<void>("bt_connect", { id, on }),
  btRefresh: () => call<void>("bt_refresh"),
  openBluetoothSettings: () => call<void>("open_bluetooth_settings"),
  askStop: () => call<void>("ask_stop"),
  setVolume: (volume: VolumeState) => call<void>("set_volume", { volume }),
  soundLive: (on: boolean) => call<void>("sound_live", { on }),
  lyricsSearch: (query: string) => call<LyricsHit[]>("lyrics_search", { query }),
  lyricsPick: (id: number) => call<void>("lyrics_pick", { id }),
  lyrics: (retry = false) => call<Lyrics>("lyrics", { retry }),
  phoneShare: (ids: number[]) => call<PhoneShare>("phone_share", { ids }),
  phoneStop: () => call<void>("phone_stop"),
  notesList: () => call<Note[]>("notes_list"),
  noteSave: (id: number, text: string) => call<Note>("note_save", { id, text }),
  noteDelete: (id: number) => call<void>("note_delete", { id }),
  copyText: (text: string) => call<boolean>("write_clipboard", { text }),
  lastCopied: () => call<string | null>("last_copied"),
  getSettings: () => call<Settings>("get_settings"),
  saveSettings: (settings: Settings) => call<Settings>("save_settings", { settings }),
  clearData: (scope: ClearScope) => call<void>("clear_data", { scope }),
  exportData: () => call<string | null>("export_data"),
  appInfo: () => call<AppInfo>("app_info"),
  openDataFolder: () => call<void>("open_data_folder"),
  previewChime: () => call<void>("preview_chime"),
  remindersList: () => call<Reminder[]>("reminders_list"),
  reminderAdd: (reminder: NewReminder) => call<Reminder>("reminder_add", { reminder }),
  reminderDelete: (id: number) => call<void>("reminder_delete", { id }),
  notificationsList: () => call<NotifItem[]>("notifications_list"),
  notificationsRead: () => call<void>("notifications_read"),
  notificationRemove: (id: number) => call<void>("notification_remove", { id }),
  notificationsClear: () => call<void>("notifications_clear"),
  notificationOpen: (id: number) => call<boolean>("notification_open", { id }),
  notificationCopy: (id: number) => call<boolean>("notification_copy", { id }),
  notificationJoin: (id: number) => call<boolean>("notification_join", { id }),
  notificationsApps: () => call<NotifApp[]>("notifications_apps"),
  notificationsStatus: () => call<NotifStatus>("notifications_status"),
  bannerAction: (key: string, action: string) => call<void>("banner_action", { key, action }),
  openNotificationSettings: () => call<void>("open_notification_settings"),
  notificationReply: (id: number, text: string) => call<void>("notification_reply", { id, text }),
  setFull: (on: boolean) => call<void>("set_full", { on }),
  setPinned: (on: boolean) => call<void>("set_pinned", { on }),
  /** `null`: cancelled; otherwise the name it was saved under. */
  saveFile: (name: string, bytes: Uint8Array) => send<string | null>("save_file", bytes, { name }),
  boardsList: () => call<string[]>("boards_list"),
  boardSave: (id: string, text: string) => call<void>("board_save", { id, text }),
  boardDelete: (id: string) => call<void>("board_delete", { id }),
  boardsOrder: (ids: string[]) => call<void>("boards_order", { ids }),
  filesPick: () => call<FileInfo[]>("files_pick"),
  filesWaiting: () => call<FileInfo[]>("files_waiting"),
  /** The Viewer is on the card: files dropped on it are for it. */
  filesHere: (on: boolean) => call<void>("files_here", { on }),
  filesRecent: () => call<RecentFile[]>("files_recent"),
  /** Without a path: all of them. */
  filesForget: (path: string | null) => call<void>("files_forget", { path }),
  fileAgain: (path: string) => call<FileInfo>("file_again", { path }),
  fileRead: (id: number, from: number, len: number) => call<ArrayBuffer>("file_read", { id, from, len }),
  /** Fails with "changed" if something else wrote to it since it was read. */
  fileSave: (id: number, bytes: Uint8Array, anyway: boolean) => send<FileInfo>("file_save", bytes, { id: String(id), anyway: anyway ? "1" : "" }),
  fileSaveAs: (id: number, name: string, bytes: Uint8Array) => send<FileInfo | null>("file_save_as", bytes, { id: String(id), name }),
  fileUndo: (id: number) => call<FileInfo>("file_undo", { id }),
  fileTemp: (name: string, bytes: Uint8Array) => send<FileInfo>("file_temp", bytes, { name }),
  fileMark: (id: number, mark: string | null, cover: string | null, read: number) => call<void>("file_mark", { id, mark, cover, read }),
  /** `look`: only what it is, without opening it. */
  fileNext: (id: number, step: number, look: boolean) => call<FileInfo | null>("file_next", { id, step, look }),
  fileClose: (id: number) => call<void>("file_close", { id }),
  fileReveal: (id: number) => call<void>("file_reveal", { id }),
  fileApps: (id: number) => call<OtherApp[]>("file_apps", { id }),
  fileOpenWith: (id: number, appId: string | null) => call<void>("file_open_with", { id, appId }),
  fileTray: (id: number) => call<void>("file_tray", { id }),
  /** An address the page can play it from. */
  fileStream: async (id: number) => {
    const path = await call<string>("file_stream", { id });
    return isTauri ? (await import("@tauri-apps/api/core")).convertFileSrc(path) : path;
  },
  fileSheets: (id: number) => call<PlainSheet[]>("file_sheets", { id }),
  fileUnpack: (id: number) => call<[string, number][]>("file_unpack", { id }),
  fileUnpacked: (id: number, name: string) => call<ArrayBuffer>("file_unpacked", { id, name }),
  filePicture: (id: number) => call<ArrayBuffer>("file_picture", { id }),
  filesDefault: (everywhere: boolean | null = null) => call<DefaultState>("files_default", { everywhere }),
  filesDefaultOpen: () => call<void>("files_default_open"),
  saveText: (name: string, text: string) => call<boolean>("save_text", { name, text }),
  pages: () => call<PageState[]>("pages"),
  pageShow: (key: string, rect: Rect, zoom: number, focus: boolean) => call<void>("page_show", { key, rect, zoom, focus }),
  pageHide: () => call<void>("page_hide"),
  pageBack: (key: string) => call<void>("page_back", { key }),
  pageReload: (key: string) => call<void>("page_reload", { key }),
  pageClose: (key: string) => call<void>("page_close", { key }),
  pageOutside: (key: string) => call<void>("page_outside", { key }),
  pagePopupSeen: (key: string) => call<void>("page_popup_seen", { key }),
  pagesForget: () => call<void>("pages_forget"),
  /** A tab for a saved website, a chat app's website (by its key), or a link. */
  siteOpen: (what: string) => call<PageState>("site_open", { what }),
  siteAdd: (link: string) => call<Library>("site_add", { link }),
  siteKeep: (key: string) => call<Library>("site_keep", { key }),
  siteRemove: (id: string) => call<Library>("site_remove", { id }),
  /** Ash's looks for a tab's website, or its own. */
  sitePlain: (key: string, plain: boolean) => call<Library>("site_plain", { key, plain }),
  accounts: () => call<Accounts>("accounts"),
  accountOpen: (which: "google" | "spotify", out = false) => call<void>("account_open", { which, out }),
  shield: () => call<Shield>("shield"),
  shieldUpdate: () => call<void>("shield_update"),
  library: () => call<Library>("library"),
  musicAdd: (link: string) => call<Library>("music_add", { link }),
  musicRemove: (id: string) => call<Library>("music_remove", { id }),
  /** Play something saved, or a link, out of sight. */
  musicPlay: (what: string) => call<void>("music_play", { what }),
  /** Repeat and shuffle, for whatever plays. */
  musicMode: (mode: { repeat?: LoopMode; shuffle?: boolean }) => call<Library>("music_mode", mode),
  videoAdd: (link: string) => call<Library>("video_add", { link }),
  videoFiles: () => call<Library | null>("video_files"),
  videoRemove: (id: string) => call<Library>("video_remove", { id }),
  videoFocus: (id: string) => call<Library>("video_focus", { id }),
  /** Its small player refuses: play it on its own page. */
  videoOnPage: (id: string) => call<Library>("video_on_page", { id }),
  /** Where the videos with a window of their own go on the wall. */
  videoPlaces: (places: { id: string; rect: Rect }[]) => call<void>("video_places", { places }),
  videoFull: () => call<void>("video_full"),
  videoHear: (id: string, on: boolean) => call<Library>("video_hear", { id, on }),
  videoLayout: (layout: WallLayout) => call<Library>("video_layout", { layout }),
  appsInstalled: () => call<InstalledApp[]>("apps_installed"),
  appsIcons: (ids: string[]) => call<(string | null)[]>("apps_icons", { ids }),
  appsWindows: () => call<OpenWindow[]>("apps_windows"),
  hosted: () => call<HostedApp[]>("hosted"),
  hostedLaunch: (id: string, name: string) => call<number>("hosted_launch", { id, name }),
  hostedBring: (window: number) => call<number>("hosted_bring", { window }),
  hostedShow: (id: number, rect: Rect, focus: boolean) => call<void>("hosted_show", { id, rect, focus }),
  hostedHide: () => call<void>("hosted_hide"),
  hostedRelease: (id: number) => call<void>("hosted_release", { id }),
  hostedClose: (id: number) => call<void>("hosted_close", { id }),
  quit: () => call<void>("quit"),
};
