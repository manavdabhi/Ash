// Live data pushed from Rust. Components select slices; nothing here fetches on render.

import { create } from "zustand";
import type { ActivityNow } from "@/bindings/ActivityNow";
import type { MediaState } from "@/bindings/MediaState";
import type { Mood } from "@/bindings/Mood";
import type { ResourceSample } from "@/bindings/ResourceSample";
import type { Settings } from "@/bindings/Settings";
import type { Snapshot } from "@/bindings/Snapshot";
import type { SystemState } from "@/bindings/SystemState";
import type { TimerState } from "@/bindings/TimerState";
import type { BtDevice } from "@/bindings/BtDevice";
import type { AppsState } from "@/bindings/AppsState";
import type { ChatState } from "@/bindings/ChatState";
import type { HostedApp } from "@/bindings/HostedApp";
import type { Library } from "@/bindings/Library";
import type { ClaudeState } from "@/bindings/ClaudeState";
import type { Lyrics } from "@/bindings/Lyrics";
import type { PhoneShare } from "@/bindings/PhoneShare";
import type { VolumeState } from "@/bindings/VolumeState";

export interface DataState {
  ready: boolean;
  version: string;
  settings: Settings | null;
  mood: Mood;
  media: MediaState;
  activity: ActivityNow;
  system: SystemState;
  resources: ResourceSample | null;
  claude: ClaudeState;
  apps: AppsState;
  /** Apps running inside Ash. */
  hosted: HostedApp[];
  /** Saved music and the video wall. */
  library: Library;
  /** Pages open inside Ash (chats, music, videos), by key. */
  chats: Record<string, ChatState>;
  volume: VolumeState;
  bluetooth: BtDevice[];
  lyrics: Lyrics | null;
  phone: PhoneShare | null;
  timer: TimerState;
  /** False while a fullscreen app hides Ash. */
  visible: boolean;
  /** Bumped when clipboard / shelf contents change (lists refetch). */
  clipVersion: number;
  shelfVersion: number;
  remindersVersion: number;
  /** Unread messages in the inbox. */
  unread: number;
  /** Bumped whenever the inbox changes (the Inbox card refetches). */
  inboxVersion: number;
  applySnapshot: (s: Snapshot) => void;
}

export const emptyMedia: MediaState = {
  active: false,
  playing: false,
  source: "",
  title: "",
  artist: "",
  album: "",
  positionMs: 0,
  durationMs: 0,
  sampledAt: 0,
  rate: 1,
  art: null,
  accent: null,
  canPrev: false,
  canNext: false,
  canToggle: false,
  canSeek: false,
};

export const emptyLibrary: Library = { music: [], videos: [], layout: "stage", main: "", heard: [], recentApps: [] };

export const emptyActivity: ActivityNow = {
  tracking: true,
  paused: false,
  idle: false,
  app: null,
  focusSecs: 0,
  continuousSecs: 0,
  todaySecs: 0,
  sampledAt: 0,
};

export const emptyTimer: TimerState = {
  active: false,
  paused: false,
  label: "",
  startedAt: 0,
  endsAt: 0,
  totalMs: 0,
  remainingMs: 0,
  focusTodaySecs: 0,
  sessionsToday: 0,
};

export const useData = create<DataState>((set) => ({
  ready: false,
  version: "",
  settings: null,
  mood: "calm",
  media: emptyMedia,
  activity: emptyActivity,
  system: { battery: null, network: { online: true, connected: true, wifi: false }, disk: null, saving: false },
  resources: null,
  claude: { connected: false, sessions: [] },
  apps: { open: [], questions: [] },
  hosted: [],
  library: emptyLibrary,
  chats: {},
  volume: { level: 0, muted: false },
  bluetooth: [],
  lyrics: null,
  phone: null,
  timer: emptyTimer,
  visible: true,
  clipVersion: 0,
  shelfVersion: 0,
  remindersVersion: 0,
  unread: 0,
  inboxVersion: 0,
  applySnapshot: (s) =>
    set({
      ready: true,
      version: s.version,
      settings: s.settings,
      mood: s.mood,
      media: s.media,
      activity: s.activity,
      system: s.system,
      claude: s.claude,
      apps: s.apps,
      volume: s.volume,
      bluetooth: s.bluetooth,
      timer: s.timer,
      unread: s.unread,
      visible: s.visible,
    }),
}));
