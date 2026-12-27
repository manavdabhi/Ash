// The video wall (its own window, see services/pages.rs): all videos keep
// playing; the one you watch takes the mouse, a click on any other switches to
// it. A video that only plays on its own page is a window Ash lays over its
// place here. With #play= this page is a single file in one of its own frames.

import type { Library } from "@/bindings/Library";
import type { Video } from "@/bindings/Video";
import { api, EV, isTauri, on } from "@/lib/backend";
import "@/styles/tokens.css";
import "./video.css";
import { address, Player, type Said } from "./players";
import { arrange, BAR } from "./wall";

interface Tile {
  el: HTMLElement;
  title: HTMLElement;
  ear: HTMLButtonElement;
  box: HTMLElement;
  kind: Video["kind"];
  /** Null: it has a window of its own. */
  player: Player | null;
}

const wall = document.getElementById("wall")!;
const tiles = new Map<string, Tile>();
let lib: Library | null = null;
let seen = true;
let fileUrl = (path: string) => path;

const EAR = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H2v6h4l5 4z" fill="currentColor"/>';
const ICON = {
  on: `${EAR}<path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/></svg>`,
  off: `${EAR}<path d="m16 9 6 6M22 9l-6 6"/></svg>`,
  x: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
};

function button(cls: string, title: string, html: string, press: () => void) {
  const b = document.createElement("button");
  b.className = cls;
  b.title = title;
  b.innerHTML = html;
  b.addEventListener("click", press);
  return b;
}

function make(v: Video): Tile {
  const el = document.createElement("section");
  const bar = document.createElement("header");
  const title = document.createElement("b");
  const ear = button("ear", "", "", () => api.videoHear(v.id, !lib?.heard.includes(v.id)).catch(() => {}));
  bar.append(title, ear, button("close", "Take it off the wall", ICON.x, () => api.videoRemove(v.id).catch(() => {})));
  bar.addEventListener("dblclick", () => api.videoFocus(v.id).catch(() => {}));
  const box = document.createElement("div");
  box.className = "box";
  box.style.setProperty("--c", v.color || "#8b5cf6");
  // While its page loads there's no player yet to say it was clicked.
  box.addEventListener("click", () => v.id !== lib?.main && api.videoFocus(v.id).catch(() => {}));
  const heard = (what: Said, on: boolean) => {
    if (what === "staged" || what === "stuck") box.classList.add("is-ready");
    if (what === "stuck") api.videoOnPage(v.id).catch(() => {});
    if (what === "focus") api.videoFocus(v.id).catch(() => {});
    if (what === "hear") api.videoHear(v.id, on).catch(() => {});
    if (what === "full") api.videoFull().catch(() => {});
  };
  const src = address(v, fileUrl);
  const p = src === null ? null : new Player(src, heard);
  if (p) {
    box.append(p.el);
    // Sites Ash's script can't help with show themselves.
    window.setTimeout(() => box.classList.add("is-ready"), 9000);
  }
  const wait = document.createElement("i");
  wait.className = "wait";
  box.append(wait);
  el.append(bar, box);
  return { el, title, ear, box, player: p, kind: v.kind };
}

function draw() {
  if (!lib) return;
  const { videos, main, layout, heard } = lib;
  for (const [id, t] of tiles) {
    if (videos.some((v) => v.id === id && v.kind === t.kind)) continue;
    t.player?.gone();
    t.el.remove();
    tiles.delete(id);
  }
  const places = arrange(videos.map((v) => v.id), main, layout, wall.clientWidth, wall.clientHeight);
  videos.forEach((v, i) => {
    let t = tiles.get(v.id);
    if (!t) {
      t = make(v);
      tiles.set(v.id, t);
      t.player?.order({ rest: !seen });
      // Never moved in the page afterwards: a frame that is starts over.
      wall.append(t.el);
    }
    const p = places[i];
    const hears = heard.includes(v.id);
    const first = v.id === main;
    t.title.textContent = v.title;
    t.title.title = v.title;
    t.el.classList.toggle("is-main", first && videos.length > 1);
    if (t.ear.dataset.on !== String(hears)) {
      t.ear.dataset.on = String(hears);
      t.ear.innerHTML = hears ? ICON.on : ICON.off;
      t.ear.title = hears ? "Mute" : "Hear this one too";
    }
    t.player?.order({ sound: hears, large: first });
    Object.assign(t.el.style, { left: `${p.x}px`, top: `${p.y}px`, width: `${p.w}px`, height: `${p.h}px` });
  });
  // Where the windows go: under the title, a little inside the round corners.
  const rects = videos.flatMap((v, i) => (v.kind === "page" ? [{ id: v.id, rect: { x: places[i].x + 1, y: places[i].y + BAR, w: places[i].w - 2, h: places[i].h - BAR - 1 } }] : []));
  api.videoPlaces(rects).catch(() => {});
}

/** One file, in a frame of the wall. */
function playFile(src: string) {
  const v = document.createElement("video");
  v.autoplay = true;
  v.src = src;
  v.addEventListener("error", () => {
    wall.className = "sorry";
    wall.textContent = "Ash can't play this: it's gone, or in a format Windows' web view doesn't know.";
  });
  wall.append(v);
}

async function start() {
  if (isTauri) {
    const { convertFileSrc } = await import("@tauri-apps/api/core");
    fileUrl = (path) => convertFileSrc(path);
  }
  on<Library>(EV.library, (l) => {
    lib = l;
    draw();
  });
  on<boolean>(EV.seen, (s) => {
    seen = s;
    // Out of sight: they wait where they are.
    for (const t of tiles.values()) t.player?.order({ rest: !s });
  });
  lib = await api.library();
  draw();
}

window.addEventListener("contextmenu", (e) => e.preventDefault());
const file = location.hash.match(/^#play=(.+)$/);
if (file) playFile(decodeURIComponent(file[1]));
else {
  window.addEventListener("resize", draw);
  window.addEventListener("keydown", (e) => {
    const v = lib?.videos[Number(e.key) - 1];
    if (/^[1-9]$/.test(e.key) && v) api.videoFocus(v.id).catch(() => {});
  });
  start().catch((e) => {
    wall.textContent = String(e);
  });
}
