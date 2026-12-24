import fs from "node:fs";
const [what, arg] = process.argv.slice(2);
if (what === "song") {
  const rate = 44100, n = rate * 60, b = Buffer.alloc(44 + 2 * n);
  b.write("RIFF", 0); b.writeUInt32LE(36 + 2 * n, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(2 * n, 40);
  for (let i = 0; i < n; i++) { const s = (i % (rate / 2)) / rate; b.writeInt16LE(Math.round(30000 * (0.7 * Math.sin(2 * Math.PI * 60 * s) * Math.exp(-14 * s) + 0.05 * Math.sin(2 * Math.PI * 440 * s))), 44 + 2 * i); }
  fs.writeFileSync(arg, b);
  process.exit();
}
const list = await (await fetch("http://127.0.0.1:9222/json")).json();
console.log(list.map((t) => `${t.type} ${t.url}`).join("\n"));
const page = list.find((t) => t.type === "page" && !/settings/.test(t.url));
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0;
const waiting = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) waiting.get(d.id)?.(d.result ?? d.error); else if (/exception|entryAdded|consoleAPI/.test(d.method)) console.log(JSON.stringify(d.params).slice(0, 600)); };
const send = (method, params = {}) => new Promise((r) => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
const run = async (f) => { const r = await send("Runtime.evaluate", { expression: `(${f})()`, awaitPromise: true, returnByValue: true }); return r.result?.value ?? JSON.stringify(r).slice(0, 800); };
await send("Runtime.enable"); await send("Log.enable");
if (what === "look") {
  console.log(await run(async () => {
    const c = document.querySelector(".wave-rim");
    const eye = document.querySelector(".eyes-slot canvas");
    const about = (c) => { if (!c) return "none"; const x = c.getContext("2d"); const st = getComputedStyle(c); const r = c.getBoundingClientRect(); const lost = x.isContextLost?.(); const d = x.getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) n += d[i] > 0; return { cls: c.className, w: c.width, h: c.height, style: c.getAttribute("style"), painted: n, lost, opacity: st.opacity, display: st.display, visibility: st.visibility, rect: [r.x, r.y, r.width, r.height] }; };
    return JSON.stringify({ rim: about(c), rimLater: await new Promise((r) => setTimeout(() => r(about(c)), 300)), eyes: about(eye), dpr: devicePixelRatio, size: [innerWidth, innerHeight], ua: navigator.userAgent, calm: matchMedia("(prefers-reduced-motion: reduce)").matches, isle: document.querySelector(".isle").className, bar: document.querySelector(".eq span")?.outerHTML, ring: document.querySelector(".isle__rim").outerHTML }, null, 1);
  }));
  const shot = await send("Page.captureScreenshot", { format: "png" });
  if (shot.data) fs.writeFileSync("shots/page.png", Buffer.from(shot.data, "base64"));
  // Four ways to draw, below each other: red default, green processor-only, blue small, yellow fading in.
  await run(() => {
    const add = (y, color, w, h, opts, css) => { const c = document.createElement("canvas"); c.width = w; c.height = h; c.className = "try"; c.style.cssText = `position:fixed;left:20px;top:${y}px;z-index:99;${css}`; document.body.append(c); const x = c.getContext("2d", opts); const f = () => { x.clearRect(0, 0, w, h); x.fillStyle = color; x.fillRect(0, 0, w, h); requestAnimationFrame(f); }; f(); return c; };
    add(70, "red", 240, 96, undefined, "");
    add(170, "lime", 240, 96, { willReadFrequently: true }, "");
    add(70, "blue", 100, 60, undefined, "margin-left:260px");
    const y = add(170, "yellow", 240, 60, undefined, "margin-left:260px;opacity:0;transition:opacity .4s");
    setTimeout(() => (y.style.opacity = 1), 50);
  });
  await new Promise((r) => setTimeout(r, 1200));
} else {
  await run(() => { document.querySelectorAll(".try").forEach((e) => e.remove()); });
  console.log(await run(async () => { const c = document.querySelector(".wave-rim"); c.style.outline = "2px solid red"; await new Promise((r) => setTimeout(r, 500)); return document.elementsFromPoint(innerWidth / 2, 5).map((e) => e.className).join(" | "); }));
}
ws.close();
process.exit();
