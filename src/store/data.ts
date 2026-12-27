// Live data pushed from Rust. Components select slices; nothing here fetches on render.

import { create } from "zustand";
import type { ActivityNow } from "@/bindings/ActivityNow";
import type { MediaState } from "@/bindings/MediaState";
import type { Mood } from "@/bindings/Mood";
import type { ResourceSample } from "@/bindings/ResourceSample";
import type { Settings } from "@/bindings/Settings";
import type { Snapshot } from "@/bindings/Snapshot";
import type { SystemState } from "@/bindings/SystemState";
import type { BtDevice } from "@/bindings/BtDevice";
import type { AppsState } from "@/bindings/AppsState";
import type { Accounts } from "@/bindings/Accounts";
import type { PageState } from "@/bindings/PageState";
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
  /** Pages inside Ash (websites, music, videos), by key. */
  pages: Record<string, PageState>;
  /** Who is signed in on them. */
  accounts: Accounts;
  volume: VolumeState;
  bluetooth: BtDevice[];
  lyrics: Lyrics | null;
  phone: PhoneShare | null;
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
  repeat: null,
  shuffle: null,
  upNext: null,
};

export const emptyLibrary: Library = { music: [], videos: [], layout: "stage", main: "", heard: [], recentApps: [], sites: [], repeat: "off", shuffle: false, playing: "" };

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
  pages: {},
  accounts: { google: [], spotify: false, signingIn: false },
  volume: { level: 0, muted: false },
  bluetooth: [],
  lyrics: null,
  phone: null,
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
      unread: s.unread,
      visible: s.visible,
    }),
}));
