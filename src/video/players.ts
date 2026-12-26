// The players of YouTube, Twitch and Vimeo in frames, and plain video files:
// one way to start, mute and pause them all. The frames are told by messages,
// the way each site documents for its own embeds; no script of theirs runs here.

import type { Video } from "@/bindings/Video";

export interface Player {
  el: HTMLElement;
  sound(on: boolean): void;
  /** Stop for now, or go on if it was playing before. */
  rest(on: boolean): void;
  gone(): void;
}

const YT = "https://www.youtube.com";
const TWITCH = "https://player.twitch.tv";
const VIMEO = "https://player.vimeo.com";
/** Twitch's own numbers for its player's commands. */
const T = { pause: 2, play: 3, mute: 10 };

function frame(src: string): HTMLIFrameElement {
  const f = document.createElement("iframe");
  f.src = src;
  f.allow = "autoplay; encrypted-media; fullscreen; picture-in-picture; clipboard-write";
  f.allowFullscreen = true;
  f.referrerPolicy = "strict-origin-when-cross-origin";
  return f;
}

/** A player in a frame, by what it's told and how its answers are read. */
function framed(src: string, origin: string, say: { sound: (on: boolean) => unknown; play: unknown; pause: unknown; hello?: unknown }, playing: (data: unknown) => boolean | null): Player {
  const el = frame(src);
  let on = false;
  let runs = true;
  let resting = false;
  const post = (what: unknown) => el.contentWindow?.postMessage(what, origin);
  const heard = (e: MessageEvent) => {
    if (e.source !== el.contentWindow || e.origin !== origin) return;
    const p = playing(e.data);
    if (p !== null && !resting) runs = p;
  };
  window.addEventListener("message", heard);
  const timers: number[] = [];
  el.addEventListener("load", () => {
    // The player inside comes to life a little after its page.
    for (const ms of [300, 1200, 3000])
      timers.push(
        window.setTimeout(() => {
          if (say.hello) post(say.hello);
          post(say.sound(on));
          if (resting) post(say.pause);
        }, ms),
      );
  });
  return {
    el,
    sound(v) {
      on = v;
      post(say.sound(v));
    },
    rest(v) {
      if (v === resting) return;
      resting = v;
      if (v) post(say.pause);
      else if (runs) post(say.play);
    },
    gone() {
      window.removeEventListener("message", heard);
      timers.forEach(window.clearTimeout);
    },
  };
}

const parsed = (d: unknown): Record<string, never> | null => {
  if (typeof d !== "string") return d as never;
  try {
    return JSON.parse(d);
  } catch {
    return null;
  }
};

function youtube(id: string, on: boolean): Player {
  const q = new URLSearchParams({ autoplay: "1", mute: on ? "0" : "1", enablejsapi: "1", playsinline: "1", rel: "0", origin: location.origin });
  const cmd = (func: string) => JSON.stringify({ event: "command", func, args: "" });
  return framed(
    `${YT}/embed/${encodeURIComponent(id)}?${q}`,
    YT,
    { sound: (v) => cmd(v ? "unMute" : "mute"), play: cmd("playVideo"), pause: cmd("pauseVideo"), hello: JSON.stringify({ event: "listening", id }) },
    (d) => {
      const state = (parsed(d)?.info as { playerState?: number } | undefined)?.playerState;
      return state === undefined ? null : state === 1 || state === 3;
    },
  );
}

function twitch(src: string, on: boolean): Player {
  const [what, id = ""] = src.split("=");
  const q = new URLSearchParams({ [what]: what === "video" ? `v${id.replace(/^v/, "")}` : id, parent: location.hostname, autoplay: "true", muted: String(!on) });
  if (what === "clip") {
    // Clips take no orders: they start over with or without sound.
    const el = frame(`https://clips.twitch.tv/embed?${q}`);
    let now = on;
    return {
      el,
      sound(v) {
        if (v === now) return;
        now = v;
        q.set("muted", String(!v));
        el.src = `https://clips.twitch.tv/embed?${q}`;
      },
      rest(v) {
        el.src = v ? "about:blank" : `https://clips.twitch.tv/embed?${q}`;
      },
      gone() {},
    };
  }
  const cmd = (eventName: number, params?: unknown) => ({ eventName, params, namespace: "twitch-embed-player-proxy" });
  return framed(`${TWITCH}/?${q}`, TWITCH, { sound: (v) => cmd(T.mute, !v), play: cmd(T.play), pause: cmd(T.pause) }, (d) => {
    const p = (d as { params?: { playback?: string } })?.params?.playback;
    return p ? p !== "Idle" && p !== "Ended" : null;
  });
}

function vimeo(id: string, on: boolean): Player {
  const cmd = (method: string, value?: unknown) => JSON.stringify({ method, value });
  return framed(
    `${VIMEO}/video/${encodeURIComponent(id)}?autoplay=1&muted=${on ? 0 : 1}&dnt=1`,
    VIMEO,
    { sound: (v) => cmd("setMuted", !v), play: cmd("play"), pause: cmd("pause"), hello: cmd("addEventListener", "pause") },
    (d) => (parsed(d)?.event === "pause" ? false : null),
  );
}

function file(src: string, on: boolean): Player {
  const el = document.createElement("div");
  el.className = "file";
  const v = document.createElement("video");
  v.controls = true;
  v.autoplay = true;
  v.muted = !on;
  if (src) v.src = src;
  const says = document.createElement("p");
  v.addEventListener("error", () => {
    says.textContent = "Ash can't play this file: it's gone, or in a format Windows' web view doesn't know.";
    el.append(says);
  });
  el.append(v);
  let runs = false;
  return {
    el,
    sound(s) {
      v.muted = !s;
    },
    rest(r) {
      if (r) {
        runs = !v.paused;
        v.pause();
      } else if (runs) v.play().catch(() => {});
    },
    gone() {
      v.pause();
      v.removeAttribute("src");
      v.load();
    },
  };
}

export function player(v: Video, on: boolean, fileUrl: (path: string) => string): Player {
  switch (v.kind) {
    case "youtube":
      return youtube(v.src, on);
    case "twitch":
      return twitch(v.src, on);
    case "vimeo":
      return vimeo(v.src, on);
    case "web":
      return file(v.src, on);
    case "file":
      return file(fileUrl(v.src), on);
  }
}
