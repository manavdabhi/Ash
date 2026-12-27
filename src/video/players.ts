// Where each video plays: a site's own small player or a file, always in a
// frame. What's drawn over it (Ash's controls) and how it's told to be quiet,
// wait or fill the place is the work of the script Ash puts into every frame
// (src-tauri/agent/player.js); here it only gets its orders.

import type { Video } from "@/bindings/Video";

/** What the script in a frame says. */
export type Said = "here" | "staged" | "stuck" | "focus" | "hear" | "full";

export interface Orders {
  sound: boolean;
  /** The one being watched: takes the mouse for itself. */
  large: boolean;
  /** Out of sight: wait. */
  rest: boolean;
}

/** The address that plays it, or null: it needs a window of its own. */
export function address(v: Video, fileUrl: (path: string) => string, home = location.hostname): string | null {
  const enc = encodeURIComponent;
  switch (v.kind) {
    case "youtube":
      return `https://www.youtube.com/embed/${enc(v.src)}?autoplay=1&controls=0&rel=0&playsinline=1&iv_load_policy=3&disablekb=1&fs=0`;
    case "twitch": {
      const [what, id] = v.src.split("=");
      const more = `parent=${home}&autoplay=true&muted=false`;
      return what === "clip" ? `https://clips.twitch.tv/embed?clip=${enc(id)}&${more}` : `https://player.twitch.tv/?${enc(what)}=${enc(id)}&${more}`;
    }
    case "vimeo":
      return `https://player.vimeo.com/video/${enc(v.src)}?autoplay=1&dnt=1&controls=0`;
    case "embed":
      return v.src;
    case "web":
    case "file":
      return `video.html#play=${enc(v.kind === "file" ? fileUrl(v.src) : v.src)}`;
    case "page":
      return null;
  }
}

export class Player {
  readonly el: HTMLIFrameElement;
  private orders: Orders = { sound: false, large: true, rest: false };

  constructor(src: string, heard: (what: Said, on: boolean) => void) {
    const f = document.createElement("iframe");
    f.src = src;
    f.allow = "autoplay; encrypted-media; fullscreen; picture-in-picture";
    f.allowFullscreen = true;
    f.referrerPolicy = "strict-origin-when-cross-origin";
    this.el = f;
    this.listen = (e) => {
      const what = e.source === f.contentWindow ? (e.data as { ash?: Said } | null)?.ash : undefined;
      if (!what) return;
      if (what === "here") this.tell();
      heard(what, !!(e.data as { on?: boolean }).on);
    };
    window.addEventListener("message", this.listen);
  }

  private listen: (e: MessageEvent) => void;

  private tell() {
    this.el.contentWindow?.postMessage({ ash: "order", what: "all", ...this.orders }, "*");
  }

  order(o: Partial<Orders>) {
    const next = { ...this.orders, ...o };
    if (next.sound === this.orders.sound && next.large === this.orders.large && next.rest === this.orders.rest) return;
    this.orders = next;
    this.tell();
  }

  gone() {
    window.removeEventListener("message", this.listen);
  }
}
