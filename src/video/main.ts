// The video wall (its own window, see chats.rs): all videos keep playing; the
// one you watch takes the mouse, a click on any other switches to it.

import type { Library } from "@/bindings/Library";
import type { Video } from "@/bindings/Video";
import { api, EV, isTauri, on } from "@/lib/backend";
import "@/styles/tokens.css";
import "./video.css";
import { player, type Player } from "./players";
import { arrange } from "./wall";

interface Tile {
  el: HTMLElement;
  title: HTMLElement;
  ear: HTMLButtonElement;
  cover: HTMLButtonElement;
  player: Player;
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
  const p = player(v, !!lib?.heard.includes(v.id), fileUrl);
  const cover = button("cover", "Watch this one", "", () => api.videoFocus(v.id).catch(() => {}));
  box.append(p.el, cover);
  el.append(bar, box);
  return { el, title, ear, cover, player: p };
}

function draw() {
  if (!lib) return;
  const { videos, main, layout, heard } = lib;
  for (const [id, t] of tiles) {
    if (videos.some((v) => v.id === id)) continue;
    t.player.gone();
    t.el.remove();
    tiles.delete(id);
  }
  const places = arrange(videos.map((v) => v.id), main, layout, wall.clientWidth, wall.clientHeight);
  videos.forEach((v, i) => {
    let t = tiles.get(v.id);
    if (!t) {
      t = make(v);
      tiles.set(v.id, t);
      if (!seen) t.player.rest(true);
      // Never moved in the page afterwards: a frame that is starts over.
      wall.append(t.el);
    }
    const p = places[i];
    const hears = heard.includes(v.id);
    const first = v.id === main;
    t.title.textContent = v.title;
    t.title.title = v.title;
    t.el.classList.toggle("is-main", first && videos.length > 1);
    t.cover.hidden = first;
    if (t.ear.dataset.on !== String(hears)) {
      t.ear.dataset.on = String(hears);
      t.ear.innerHTML = hears ? ICON.on : ICON.off;
      t.ear.title = hears ? "Mute" : "Hear this one too";
      t.player.sound(hears);
    }
    Object.assign(t.el.style, { left: `${p.x}px`, top: `${p.y}px`, width: `${p.w}px`, height: `${p.h}px` });
  });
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
    for (const t of tiles.values()) t.player.rest(!s);
  });
  lib = await api.library();
  draw();
}

window.addEventListener("resize", draw);
window.addEventListener("contextmenu", (e) => e.preventDefault());
window.addEventListener("keydown", (e) => {
  const v = lib?.videos[Number(e.key) - 1];
  if (/^[1-9]$/.test(e.key) && v) api.videoFocus(v.id).catch(() => {});
});
start().catch((e) => {
  wall.textContent = String(e);
});
