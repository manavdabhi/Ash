// Is the island really there after Ash was called out of its sleep? Asks the
// running UI itself, through WebView2's debugging port. Used by CI:
//   $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = '--remote-debugging-port=9222'
//   node scripts/wake-check.mjs hover|open|look
const want = process.argv[2] ?? "look";
const pages = await (await fetch("http://127.0.0.1:9222/json")).json();
const page = pages.find((p) => p.type === "page" && !p.url.includes("settings"));
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((ok, no) => ((ws.onopen = ok), (ws.onerror = no)));
let id = 0;
const evaluate = (expression) =>
  new Promise((ok) => {
    const n = ++id;
    ws.addEventListener("message", (m) => {
      const d = JSON.parse(m.data);
      if (d.id === n) ok(d.result?.result?.value ?? d);
    });
    ws.send(JSON.stringify({ id: n, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } }));
  });
const state = await Promise.race([
  evaluate(`(async () => {
    let frames = 0; const f = () => { frames++; requestAnimationFrame(f); }; requestAnimationFrame(f);
    await new Promise((r) => setTimeout(r, 500));
    const i = document.querySelector(".isle"), b = i?.getBoundingClientRect();
    return { visibility: document.visibilityState, frames, isle: i?.className, top: b?.top, height: b?.height };
  })()`),
  new Promise((r) => setTimeout(() => r("no answer"), 8000)),
]);
console.log(want, JSON.stringify(state));
ws.close();
const mode = { hover: "isle--hover", open: "isle--expanded" }[want];
if (mode && !(state.isle?.includes(mode) && state.top >= 0)) {
  console.log(`::error::Ash did not come out (${want})`);
  process.exitCode = 1;
}
