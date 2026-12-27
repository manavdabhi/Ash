# Developing Ash

For using Ash, see the [README](README.md). This is about building it and how it works.

## Run it on Windows

You need these once:

```powershell
# 1. Visual Studio Build Tools with the "Desktop development with C++" workload (MSVC linker)
winget install Microsoft.VisualStudio.2022.BuildTools --override "--quiet --wait --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
# 2. Rust (MSVC toolchain)
winget install Rustlang.Rustup
# 3. Node.js 22 LTS
winget install OpenJS.NodeJS.LTS
# WebView2 is already part of Windows 11.
```

Open a **new** PowerShell window (so the PATH updates), then:

```powershell
git clone -b ash-v1 https://github.com/zainshaikh4105-sketch/ash C:\Ash
cd C:\Ash
npm ci
npm run tauri dev
```

The first build compiles the Rust side and takes a few minutes; after that it's quick. Dev builds never touch autostart.

### Installers

```powershell
cd C:\Ash
npm run tauri build
# → target\release\bundle\nsis\Ash_1.4.0_x64-setup.exe   (per-user install, no admin)
# → target\release\bundle\msi\Ash_1.4.0_x64_en-US.msi
$env:ASH_INSTALLER = (Resolve-Path target\release\bundle\nsis\Ash_1.4.0_x64-setup.exe)
cargo build --release -p ash-setup
# → target\release\ash-setup.exe   (one double-click: installs the one above and starts Ash)
```

Every push also builds it on GitHub Actions: open the repo's **Actions** tab, pick the latest **build** run, download **ash-setup**, unzip it and double-click **Ash Setup**. It closes a running Ash, installs without questions, keeps your settings and starts the new one. Pushing a tag like `v1.0.0` creates a draft release.

It isn't code-signed, so Windows SmartScreen will say "Windows protected your PC". Click **More info → Run anyway**.

---

## Checking each part

Run `npm run tauri dev`, then go through these. Logs are in `%APPDATA%\Ash\logs\ash.log` (`notepad $env:APPDATA\Ash\logs\ash.log`).

**1. Window, pill, eyes, hover, morph, hotkey, fullscreen-hide**
- A small black pill appears at the top centre, a few px below the edge. No taskbar button, not in Alt-Tab.
- Clicks pass straight through everywhere except the pill itself (try clicking a browser tab right next to it).
- The eyes blink every few seconds and drift. Bring the cursor close: they look at it. Hover: the pill springs wider, a light sweeps across, a live line appears; move away and it settles back after ~0.4 s.
- Click (or press **F3**): it morphs into the card. Esc, F3 or clicking anywhere else closes it and gives focus back to your app.
- Play a fullscreen video (F11 in a browser) or a game on the main screen: Ash hides, then comes back when you leave fullscreen.
- Autostart: only in the installed app (Settings → General → Start with Windows). It's a per-user `Run` registry entry; no admin needed.

**2. Moods and Live Activity banners**
- Leave the PC alone for 5 minutes: the eyes get sleepy (half-closed). After midnight too.
- Spend 25+ minutes in VS Code / a terminal: the eyes narrow into "focused".
- Test the Ashley moods: `powershell -ExecutionPolicy Bypass -File scripts\ashley-test.ps1 thinking` (also `listening`, `working`). It ends with `done`, which makes the eyes happy for a moment.
- Banners queue one at a time; skipping several songs quickly gives just one banner.

**3. Media.** Play something in Spotify, YouTube (any browser) or VLC. Equaliser beside the eyes, glow tinted by the album art, a banner on each track change. Card → Music: art, progress, lyrics, play/pause/next/prev, 10 seconds back and on. Change the volume with the keyboard: the bar appears.

**4. Activity.** Use a few apps for a while. Card → Activity: today's screen time, top apps with icons, the 7-day chart. "Pause tracking" stops recording. After 90 min without a 5-minute break: "Take a short break".

**5. Shelf and clipboard**
- Drag a file from Explorer onto the pill: it opens wide ("Let go, I'll take it"), catches it and the eyes look happy. Also try a link, selected text and an image from a browser.
- Card → Tray: drag a file tile back out into Explorer or a chat app; double-click shows it in Explorer.
- Copy text, a link, a colour like `#8B5CF6`, an image (Win+Shift+S): Card → Clips lists them; click to copy again, pin with the pin icon.
- Copy something from KeePass / Bitwarden / 1Password: it is **not** recorded.

**6. System pulse.** Card → System: battery ring (an orbiting dot while charging), network, live CPU/RAM, disk. Turn Wi-Fi off: "Wi-Fi dropped" banner; back on: "Back online". Save a file into Downloads: "Download finished". Banners at 20 %/10 % battery and "Fully charged" at 100 %.

**7. AI apps.** Card → Connect → Connect the Claude app and ask it for something that needs permission: the island asks, and your answer goes to the app. For Claude Code, press *Connect it too*, then start `claude` in any project and ask for a small change. The island shows the steps; when it asks to run something, answer on the island. 

**8. Ask and Bluetooth.** With Ollama installed: Card → Ask, ask something. Connect your earbuds: the island shows their charge within a few seconds; click it for the Devices card.

**9. Messages.** Have someone message you on WhatsApp / Discord / Telegram (desktop app or web). A taller banner shows the sender, their picture and the text; the eyes glance at it. Click it to open the chat. Card → Inbox (key 5) lists recent conversations. Send yourself an OTP by SMS through Phone Link: "551 204 · Copy". Settings → Messages has per-app choices. If Settings → Messages says it can't read Windows notifications, the reason is in the log.

**10. Ashley confirm.** `powershell -ExecutionPolicy Bypass -File scripts\ashley-confirm.ps1` → "To Family · Sending in 6s" with Cancel / Send now. Hovering the pill holds the countdown. The script prints your decision and then shows "Sent ✓".

**11. Settings, Ashley hook.** Right-click the pill. Every change saves and applies instantly. Data → Export JSON, clear data, open the data folder. Ashley & About shows the hook and Quit.

No special Windows permissions are needed for any of this. Ash never asks for admin.

---

## Light on the PC

Ash is meant to sit there all day, on battery too.

| On Windows, left alone | 0.2 | 0.4 | 0.4 saving power |
|---|---|---|---|
| Wake-ups per second, pill showing | 752 | 312 | 12–26 |
| Wake-ups per second, tucked away | 445 | – | 0–0.5 |
| CPU (of one core), pill showing | 0.5 % | 0.4 % | 0.3–0.5 % |
| CPU (of one core), tucked away | 0.9 % | – | 0–0.1 % |
| Memory in RAM, pill showing | 72 MB | 69 MB | 14–21 MB (once 49) |
| Memory in RAM, tucked away | 73 MB | – | 15–18 MB |

Measured by `scripts/measure.ps1` on GitHub's Windows machine (no real graphics card), `ash.exe` and its WebView2 processes together. That machine is small, so Ash saves power on it by itself; the middle column is with *Save power* off, which is what most PCs get (tucked away wasn't measured that way). Each wake-up pulls the processor out of its power-saving sleep, so on a laptop that number matters most. Roughly 100 MB is reserved in total, as before. While music plays, or a connected AI app is working, Ash does more: watching a busy app costs 1–2 % of one core.

- **It sleeps when it can't be seen**: tucked away, behind a fullscreen app or game, on the lock screen, or with the display off. The whole UI is suspended; Windows shows the small light at the edge as a still picture. Hovering, F3, a message or Claude wakes it.
- **It waits instead of asking.** The mouse, volume, media, files, battery and network are reported by Windows. Only the window title and fullscreen check still look, every 2 seconds, every 10 once you stop using the PC, and never while the screen is off.
- **It listens to the music only while bars are on screen**, and stops the moment the song does. If the sound card's driver only hands out silence while something plays, it listens to the apps instead (never the microphone).
- **When saving power and left alone for 30 seconds**, it asks Windows for the efficient cores and gives memory back. Never while music plays or a card is open.
- **Settings → System → Save power**: fewer frames, blinks and glances, but nothing freezes. *Automatic* (the default) means in Windows' battery saver and on PCs with little memory; or always, or never.

To see it on your PC, let Ash rest for a minute, then run `powershell -ExecutionPolicy Bypass -File scripts\measure.ps1`. Task Manager works too: expand *Ash* under Processes.

It can't be as small as a tool like TranslucentTB, which has no interface to draw. Ash draws its island with WebView2, the browser engine built into Windows, and most of its memory is that engine. The local model in *Ask* is separate: Ollama holds it in memory (about 3 GB) while you use it and for 3 minutes after.

---

## Ashley hook

Ash listens on `ws://127.0.0.1:47653` (loopback only). One JSON object per message; Ash answers each with `{"ok":true}` or `{"ok":false,"error":"…"}`.

| Ashley sends | Ash does |
|---|---|
| `{"state": "listening"}` (`listening` · `thinking` · `working` · `done` · `idle`) | The eyes follow along. `done` gives a short happy look. If Ashley goes quiet for 2 minutes mid-state, the eyes return to normal by themselves. |
| `{"confirm": {"id": "m1", "title": "Family", "text": "Reached home", "app": "WhatsApp", "timeout_ms": 6000}}` | Shows "To Family · Sending in 6s" with the text, **Cancel** and **Send now**. Hovering holds the countdown. When you decide (or it runs out), Ash sends `{"confirm_result": {"id": "m1", "decision": "send"}}` on the same connection. `decision` is `send`, `cancel`, or `unseen` (Ash is hidden behind a fullscreen app, or you never saw it: ask out loud instead). `timeout_ms` is 2,000–30,000 (default 5,000). |
| `{"done": {"id": "m1", "ok": true, "text": "Message to Family"}}` | "Sent ✓" and a happy gulp (`"ok": false` → a calm "Couldn't send"). |
| `{"notify": {"title": "Timer set", "text": "10 minutes"}}` | A plain Ashley banner. |
| `{"get": "messages"}` | `{"ok": true, "messages": [{"app", "from", "group", "lines", "count", "kind", "at", "unread"}, …]}`, the last 20 conversations, so Ashley can answer "what did I miss?". Only when Settings → Messages → *Let Ashley read recent messages* is on (off by default). |

Ash does the showing and confirming; actually sending the message is Ashley's job. So "Ashley, tell Family I reached home" becomes: Ashley works out the chat, sends `confirm`, waits for `send`, sends the message, then `done`. Connections that carry a browser `Origin` header are refused, so web pages can't use the hook. `scripts\ashley-confirm.ps1` walks through the confirm round-trip.

```python
# Python: pip install websocket-client
from websocket import create_connection
ash = create_connection("ws://127.0.0.1:47653")
ash.send('{"state": "thinking"}'); print(ash.recv())

# Confirm before sending, then report back.
import json
ash.send(json.dumps({"confirm": {"id": "m1", "title": "Family", "text": "Reached home", "app": "WhatsApp"}}))
print(ash.recv())                                   # {"ok":true}
while "confirm_result" not in (msg := ash.recv()):  # wait for the click / countdown
    pass
if json.loads(msg)["confirm_result"]["decision"] == "send":
    # … send it in WhatsApp …
    ash.send(json.dumps({"done": {"id": "m1", "ok": True, "text": "Message to Family"}})); ash.recv()
```

---

## How it's built

Tauri 2 (Rust) + React 19 + TypeScript + Vite, Motion for springs, Zustand for UI state, SQLite (`rusqlite`), the `windows` crate.

```
crates/ash-core/     Everything that doesn't need Windows; unit-tested on any OS
  settings.rs        typed settings, defaults, clamping (settings.json)
  db/                SQLite: migrations + one file per feature
  mood.rs            rule-based mood engine (priorities, pulses, Ashley states)
  activity.rs        screen-time sessions, focus, idle, break nudge
  reminders.rs       reminder/countdown scheduling (repeats, missed, "Today: …")
  claude.rs          Claude Code events → sessions, permission replies, hooks in settings.json
  ollama.rs          the local model: chat, model list, download
  bluetooth.rs       what earbuds send: Fast Pair, AirPods, Galaxy Buds
  approvals.rs       recognising an app's "Allow?": which buttons, what about
  sound.rs           what the speakers play → bands and beats
  relay.rs           the messenger Claude Code starts (`ash.exe --claude-hook`)
  lyrics.rs  qr.rs   finding and reading lyrics, QR codes
  notifications.rs   toast XML parsing, app recognition, codes/meetings/calls, inbox threads
  rest.rs            when Ash may sleep, and what waits for it
  sites.rs           websites: names, colours, chat apps' addresses, what a page may load
  library.rs         saved music, videos and websites; which player a link gets
  queue.rs           what saved music plays next: in order, mixed, repeated
  files.rs           kinds of files, the next chapter, which are offered to Windows
  adblock.rs         the filter lists and the engine that reads them
  wpn.rs             read-only reader for Windows' notification store
  clipboard.rs  imaging.rs  ashley.rs  types.rs (IPC types → src/bindings/*.ts)
src-tauri/src/
  lib.rs             startup: plugins, services, windows
  overlay.rs         the overlay window, DPI placement, click-through cursor watch
  rest.rs            puts the UI to sleep when it can't be seen, turns down when left alone
  services/          one per feature: mood, activity, media, clipboard, shelf, system, volume, ask, bluetooth, claude, apps, sound, lyrics, phone, reminders, notifications, pages, guard (ads), accounts, library, hosted, files (Viewer), boards (Artboard), ashley
  win/               Win32/WinRT wrappers: msgloop (event thread), foreground, smtc,
                     clipboard, drop (OLE drop target), icons, power, network, resources, sound, shell,
                     webview (sleep, efficient cores), glint (the tucked light),
                     loopback (what the speakers play), uia (the AI apps' questions),
                     reply (answers a toast through its app), assoc (which app opens which file)
  commands.rs  events.rs  hotkey.rs  tray.rs  settings_window.rs
src-tauri/agent/     what runs inside the pages Ash hosts: base, ads, site (looks), music, player
src/
  overlay/           controller (hover, banners, catch, hit area), dock (notch/float/tuck), live (what shows at rest), layout
  components/        Pill, PillFx (body language + particles), eyes/ (engine, renderer, reactions, moods), card/, modules/
  personality/       gesture recognizer, time-of-day ambient, the director that picks reactions
  board/             the Artboard: strokes, chalk and ink, shapes, PDF of several boards
  viewer/            the Viewer: one "room" per kind of file; each loads only when needed
  today/             reminder phrase parser, calendar
  settings/          settings window
  lib/               typed backend bridge (+ demo backend for browser previews)
```

**Event flow.** Windows events (foreground hook, a slow tick, clipboard listener, power, display, lock) arrive on one hidden window's thread. SMTC and network changes come in as WinRT callbacks. Each service updates its state, writes to SQLite and emits a typed event. The React stores render it. The UI → Rust direction is a handful of typed commands.

**Click-through.** The overlay is a fixed 1040×680 transparent window, so it never resizes mid-animation. Only a full-size card makes it cover the screen: the UI fades out for a moment, the window changes, the card springs open. A cursor-watch thread switches mouse capture on only inside the area the UI reports. It reads the cursor while the mouse moves (~120 Hz near the pill, ~16 Hz far away) and sleeps while it rests.

**Pages inside Ash.** Each website is a WebView2 window of its own (`services/pages.rs`), owned by the overlay and laid over the card's pane once the card has stopped moving. It uses a separate browser profile and can't call Ash's commands. The overlay loses focus to it without closing; hiding it lowers its memory target, and 15 silent minutes close it (the tab stays). It stays DWM-cloaked until the page reports its first paint, so Ash's own "Opening…" shows instead of an empty window; a failed load, a crash and a slow one all end up as text on the card. `scripts/try.ps1` waits for that first paint. Saved music plays in the same kind of window, which is never shown.

**The agent.** `src-tauri/agent/*.js` is put into every frame of these pages before the page's own scripts. It hides what the lists say to hide, answers YouTube's ad requests, gives sites Ash's looks, presses play for saved music, and puts Ash's player over the main video. It reports back only by `chrome.webview.postMessage`, and `pages.rs` treats all it says as untrusted. Requests are checked in `WebResourceRequested` (`win/webview.rs`) against Brave's `adblock` engine (`services/guard.rs`), which is unloaded when no page is open.

**Accounts.** `services/accounts.rs` opens Google's or Spotify's sign-in in the pages' profile, then asks Google's own `ListAccounts` which addresses are signed in. Nothing else is read.

**Apps inside Ash.** `services/hosted.rs` starts an app from the shell's AppsFolder, waits for its new window and lays it over the card (`win/host.rs`). The window stays a top-level window of its own process: no reparenting, no injection. Ash changes its frame, taskbar style, place and owner-less z-order, and notes the originals in `hosted.json`, so they're put back on release, on quit, or at the next start after a crash.

**The video wall.** `video.html` is a page of its own window, with one frame per video: the site's own small player, or `video.html#play=…` for a file. A video on any other page gets a page window of its own, laid over its tile (`place_tiles`). The controls are the agent's (`player.js`) everywhere; the wall only tells each frame to be loud, large or to wait (`src/video/players.ts`). Scripts in the frames don't run in Ash's page, and Tauri refuses commands from their origins. Tiles are never moved in the DOM, as that restarts a frame.

**The Viewer.** `services/files.rs` hands out numbers for files the user opened; the page can only read and save those. A second start of `ash.exe` with a path sends it to the running one. `win/assoc.rs` registers the ProgID `Ash.File` and the capabilities under `HKCU` at start; `ash.exe --unregister` (run by the uninstaller through `installer.nsh`) removes them. Saving writes a file beside the old one and swaps them, after keeping the old one in `backups\`. PDFs are drawn by PDF.js and changed with pdf-lib; Word, Excel and PowerPoint files are changed in their own XML, so everything Ash doesn't know stays. Pages keep their place while their sizes are found out: `pages/room.ts` holds the reading spot as page + part of it, not as pixels. Files' own scripts never run: Markdown is cleaned, web pages sit in a sandboxed frame.

**The Artboard.** A board is a list of strokes in a 1920×1080 space, so it can be redrawn as chalk or ink, at any size, and played back. Ink sits on a canvas of its own above the board, which is why the eraser never takes the board with it.

**Music in order.** Ash's queue (`ash-core/src/queue.rs`) decides; the agent in the page (`agent/music.js`) only says "ended", "next" or "prev", and is told whether to loop the song. For other players the buttons go to Windows' media session.

**Replies.** A toast with a text box names the arguments to send back. `win/reply.rs` finds the class the app registered for its toasts (registry, Start menu entry, package manifest or shortcut) and calls `INotificationActivationCallback::Activate`, as Windows does. `scripts/fake-chat.ps1` is a stand-in app that `scripts/try.ps1` answers on the build machine.

**The typewriter.** `lib/paper.ts` breaks the text into lines and finds the caret; a hidden text field keeps Windows' own typing, undo and input methods. `lib/typesound.ts` makes the sounds from noise and tones. The eyes on the carriage are the island's one pair, following `lib/typer.ts`.

**Motion.** The island's width, height, corner radius and position are springs that keep their momentum, so a change of mind mid-animation never jumps (`src/lib/springs.ts`). Content is laid out at its final size and revealed as the island grows, so text never reflows. There is one pair of eyes, and it flies to its place on each card.

The eyes are a small canvas drawn from spring-driven parameters (openness, lid shape, tilt, gaze, glow), stepped by real frame time, so they run at the screen's full refresh rate (e.g. 144 Hz). That lets a mood morph round → flat lid → ^ ^, and nothing is redrawn at rest.

### Tests and previews

```powershell
cargo test -p ash-core      # core unit tests
npm test                    # UI logic (banner queue, the typewriter's lines, card sizes, the board, tables and formulas, Word and slides, gestures, slide zones, calculator, calendar, reminder phrases)
npm run typecheck
npm run dev                 # UI in a normal browser with a demo backend: http://127.0.0.1:1420
```

In the browser preview, the console has `__ash.claude("run" | "ask" | "second" | "off")`, `__ash.bluetooth("buds" | "one" | "low" | "off" | "none")`, `__ash.ask("ok" | "nomodel" | "noollama")`, `__ash.volume(0–100)`, `__ash.banner("media" | "battery" | "network" | "download" | "nudge")`, `__ash.mood("happy" | "sleepy" | "focused" | "alert" | "thinking" | …)`, `__ash.drop("enter" | "drop")`, `__ash.media(true | false)` and `__ash.message("whatsapp" | "discord" | "group" | "long" | "private" | "code" | "meeting" | "call" | "missed" | "away" | "confirm" | "sent")`.

Helpers: `cargo run -p ash-core --example hooks -- settings <path to ash.exe>` (prints what Connect adds), `scripts/make-chime.py` (the chime), `design/icon.svg` (app icon; `npx tauri icon design/icon.png -o src-tauri/icons`).


In the browser preview, `__ashReact("love" | "dizzy" | "shy" | "yawn" | "bloom" | …)` plays any reaction by hand.
