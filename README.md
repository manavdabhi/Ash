# Ash

A quiet, alive pill at the top centre of your screen. Two glowing eyes that blink, follow your cursor and react to what's happening on your PC. It keeps you updated without being a chatbot. Ashley's sibling.

- **Fully offline.** No network calls, no cloud, no accounts. Everything is stored in `%APPDATA%\Ash`.
- **Light.** Event-driven Rust core; the UI only renders state that is pushed to it. Nothing animates at rest.
- **Purple and black.** Black glass, purple glow. Red only ever means a real alert.

![Ash: idle, hover, a banner, and the five cards (browser preview with demo data)](design/preview.png)

| State | What it does |
|---|---|
| Idle | Small pill, two eyes that blink every 3–7 s and glance around. A tiny equaliser while music plays. |
| Hover | Springs wider, light sweeps across, eyes follow the cursor, a live line shows the song or app + focus time. |
| Click / **F3** | Morphs into the card: **Today · Inbox · Activity · Media · Shelf · Salah · System** (keys 1–7). Esc or click outside to close. |
| Scroll on it | Sets a focus timer (scroll to choose minutes, click or wait to start). |
| Live Activities | Song change, salah time, battery, Wi-Fi, downloads, files copied, break nudge: one at a time, 3–5 s. |
| Messages | WhatsApp, Discord, Telegram, Teams, Phone Link…: sender, preview, codes to copy, meetings to join, calls. |
| Drag onto it | Opens wide to catch files, links, text or images onto the shelf. |
| Right-click | Settings. |

---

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
# → target\release\bundle\nsis\Ash_0.1.0_x64-setup.exe   (per-user install, no admin)
# → target\release\bundle\msi\Ash_0.1.0_x64_en-US.msi
```

Every push also builds both installers on GitHub Actions: open the repo's **Actions** tab, pick the latest **build** run and download **ash-windows-installers**. Pushing a tag like `v0.1.0` creates a draft release with them attached.

The installers aren't code-signed, so Windows SmartScreen will say "Windows protected your PC". Click **More info → Run anyway**.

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

**3. Media.** Play something in Spotify, YouTube (any browser) or VLC. Equaliser beside the eyes, glow tinted by the album art, a banner on each track change. Card → Media: art, progress, play/pause/next/prev.

**4. Activity.** Use a few apps for a while. Card → Activity: today's screen time, top apps with icons, focus time, the 7-day chart. "Pause tracking" stops recording. After 90 min without a 5-minute break: "Take a short break".

**5. Shelf and clipboard**
- Drag a file from Explorer onto the pill: it opens wide ("Drop to keep on the shelf"), catches it and the eyes look happy. Also try a link, selected text and an image from a browser.
- Card → Shelf: drag a file tile back out into Explorer or a chat app; double-click shows it in Explorer.
- Copy text, a link, a colour like `#8B5CF6`, an image (Win+Shift+S): Card → Shelf → Clipboard lists them; click to copy again, pin with the pin icon.
- Copy something from KeePass / Bitwarden / 1Password: it is **not** recorded.

**6. System pulse.** Card → System: battery ring (an orbiting dot while charging), network, live CPU/RAM, disk. Turn Wi-Fi off: "Wi-Fi dropped" banner; back on: "Back online". Save a file into Downloads: "Download finished". Banners at 20 %/10 % battery and "Fully charged" at 100 %.

**7. Salah.** Card → Salah: next prayer, live countdown, the sun arc with all times and the sun's position. Tick "Prayed" (only once a prayer's time has come); "This week" shows the record. A heads-up 10 min before each prayer, then "It's time for …" with a soft chime (Settings → Salah → Preview).

Default: Surat (21.1702° N, 72.8311° E, Asia/Kolkata), University of Islamic Sciences Karachi, Hanafi Asr. Change the city with the offline search in Settings → Salah, or type coordinates.

**8. Messages.** Have someone message you on WhatsApp / Discord / Telegram (desktop app or web). A taller banner shows the sender, their picture and the text; the eyes glance at it. Click it to open the chat. Card → Inbox (key 2) lists recent conversations. Send yourself an OTP by SMS through Phone Link: "551 204 · Copy". Settings → Messages has per-app choices. If Settings → Messages says it can't read Windows notifications, the reason is in the log.

**9. Ashley confirm.** `powershell -ExecutionPolicy Bypass -File scripts\ashley-confirm.ps1` → "To Family · Sending in 6s" with Cancel / Send now. Hovering the pill holds the countdown. The script prints your decision and then shows "Sent ✓".

**10. Settings, Ashley hook.** Right-click the pill. Every change saves and applies instantly. Data → Export JSON, clear data, open the data folder. Ashley & About shows the hook and Quit.

No special Windows permissions are needed for any of this. Ash never asks for admin.

---

## Personality

Ash reacts to you. Each reaction is just the eyes and the pill moving, and each one has a cooldown so it stays rare enough to be charming.

| Do this | Ash does |
|---|---|
| Stroke the pill back and forth | Happy eyes and a blush. Keep going: heart eyes and sparkles |
| Circle the cursor around the eyes | Spiral eyes and a wobble, then it shakes it off |
| Dart the cursor at it, fast | Jumps, wide-eyed |
| Shake the cursor near it | `>_<` and a little head-shake |
| Rest the cursor on it | Looks away, blushing, then peeks back |
| Press and hold the pill | Squeezed `>_<`; let go and it bounces back (a squeeze never opens the card) |

It also has moments of its own:
- Eyes open slowly when Windows starts, and it looks around.
- A once-a-day greeting ("Good morning, Zain").
- Blinks awake and stretches when you come back from a break.
- Yawns (with Zz) when sleepy.
- A gulp when it catches a file, a soft bloom when you tick a prayer, a spark when you plug in the charger.
- Notes float off when music starts, and it nods along while music plays.

The glow follows the time of day (dawn lilac, golden hour, deep night violet), using your prayer times. After two hours without a break, the eyes look a little tired.

Settings → **Personality** turns each of these on or off, sets your name and how lively Ash is. Reduce motion (Settings → Appearance) keeps the expressions but drops the bouncing.

In the browser preview, `__ashReact("love" | "dizzy" | "shy" | "yawn" | "bloom" | …)` plays any reaction by hand.

---

## Today, focus timer, reminders

**Today** is the first card: the date and Hijri date, the next prayer, screen time and focus time so far, battery, the focus timer, and your reminders and countdowns.

**Focus timer.**
- Hover over the pill and scroll up to choose minutes (it starts at 25 and moves in 5-minute steps). Click, or just stop scrolling, to start.
- The compact pill shows a small ring and the minutes left. Scroll on it to add or remove 5 minutes. Pause and stop are in the Today card.
- While it runs, the eyes look focused. Quiet banners (songs, downloads, nudges) wait until you're done; prayer times, reminders and battery alerts still come through.
- At the end: a soft chime, a happy face and "Focus done". Every session is recorded locally.

**Reminders & countdowns.** Type them into the Today card. Plain rules (no AI) understand phrases like:

| You type | Ash makes |
|---|---|
| `call Ammi at 6pm` | a reminder today at 6:00 PM (a bare `at 6` means the evening) |
| `drink water in 20 min`, `stand up in an hour` | a reminder that many minutes from now |
| `stretch every day at 11am`, `jummah prep friday 12:30pm` | a daily or weekday reminder |
| `exam on 20 Nov`, `trip Dec 3rd`, `results 15/12` | a countdown ("in 13 days"); on the day: "Today: Exam" at 9 AM |
| `Ali's birthday 3 March yearly` | a countdown that comes back every year |

A preview under the box shows what Ash understood before you press Enter. If the PC was off when a reminder was due, it shows "Missed at 6:00 PM" the next time Ash runs. Settings → **Focus & reminders** has the default minutes, banner holding, chimes and the countdown hour.

---

## Messages from other apps

Ash shows messages from the chat apps on your PC in its own way: WhatsApp, Discord, Telegram, Teams, Phone Link (your phone's SMS and calls), Instagram, Messenger, Slack, Signal and others, including their web versions in Chrome, Edge, Brave or Firefox. Apps you install later work too.

**How.** Every app's notifications go into Windows' notification centre. Ash watches that store's folder and reads only the new entries, **read-only**, the moment Windows writes them (`%LOCALAPPDATA%\Microsoft\Windows\Notifications\wpndatabase.db`). No hooks into other apps, no screen reading, no network.

| Arrives | Ash shows |
|---|---|
| A message | Sender, picture and a two-line preview; more from the same chat stack up ("Ammi · 3"). Click: opens the app (or the site, for web chats). |
| A sign-in code (OTP) | "551 204" with **Copy**. The copy is kept out of Windows' clipboard history (and Ash's) and wiped after about a minute if it's still there. |
| A meeting starting (Teams, Zoom, Outlook, Google Calendar) | The meeting name with **Join**. Only links to known meeting hosts are ever opened. |
| A call / missed call | "Sara is calling" (jumps the queue) / "Missed call · Abbu" with **Call back**. |
| Messages while you're away | Idle, locked, or in a fullscreen game or film: Ash collects them and shows one card when you're back: "While you were away · 5 messages from Family, Sara +1 · 1 missed call". |

During a focus session, messages wait; codes, meetings and calls still come through. A small dot on the pill means something is unread; the Inbox card (key 2) has the last 100 conversations. The inbox is kept in memory only and is empty after a restart.

**Per app** (Settings → Messages): *Sender + message*, *Sender only* (no text shown), *Codes, meetings & calls*, or *Off*. Known chat apps start on *Sender + message*, mail and calendar on *Codes, meetings & calls*, and every other app **off**. An app that's off isn't even read; it's only listed so you can turn it on.

**Double pop-ups.** Windows still shows its own pop-up too. To see only Ash's: Windows Settings → System → Notifications → the app → turn off *Show notification banners*, but keep *Show notifications in notification centre* on (that's where Ash reads them). Settings → Messages has a button that opens the page.

**Limits.** Ash can only see what an app puts in its notification: if WhatsApp is set to hide message previews, Ash gets "New message" too. If Windows ever changes the store's format, Ash says so in Settings → Messages and simply stops showing messages; nothing else is affected.

---

## Privacy

| Data | Stored | Never stored |
|---|---|---|
| Activity | app name, exe, time spent, window title (can be turned off) | keystrokes, screenshots, window contents |
| Clipboard | last N entries, pins | anything a password manager marks private, copies from excluded apps |
| Shelf | file *references*; copies of dropped text/images | — |
| Salah | which prayers you ticked, when | — |
| Messages | nothing (the inbox is in memory only); your per-app choices in `settings.json` | message text, senders, codes |

Everything lives in `%APPDATA%\Ash` (`ash.db`, `settings.json`, `clips\`, `shelf\`, `icons\`, `logs\`). Ash makes no network requests. Its "online / offline" status comes from Windows' own connectivity check. WebView2's background networking is switched off too.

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
  focus.rs           focus-timer state machine
  reminders.rs       reminder/countdown scheduling (repeats, missed, "Today: …")
  salah/             Rust port of the Adhan prayer-time algorithm
  cities.rs          offline city search (data/cities.tsv)
  notifications.rs   toast XML parsing, app recognition, codes/meetings/calls, inbox threads
  wpn.rs             read-only reader for Windows' notification store
  clipboard.rs  imaging.rs  ashley.rs  types.rs (IPC types → src/bindings/*.ts)
src-tauri/src/
  lib.rs             startup: plugins, services, windows
  overlay.rs         the overlay window, DPI placement, click-through cursor watch
  services/          one per feature: mood, activity, media, clipboard, shelf, system, salah, timer, reminders, notifications, ashley
  win/               Win32/WinRT wrappers: msgloop (event thread), foreground, smtc,
                     clipboard, drop (OLE drop target), icons, power, network, resources, sound, shell
  commands.rs  events.rs  hotkey.rs  tray.rs  settings_window.rs
src/
  overlay/           controller (hover intent, banners queue, catch, hit area), layout
  components/        Pill, PillFx (body language + particles), eyes/ (engine, renderer, reactions, moods), card/, modules/
  personality/       gesture recognizer, time-of-day ambient, the director that picks reactions
  today/             reminder phrase parser
  settings/          settings window
  lib/               typed backend bridge (+ demo backend for browser previews)
```

**Event flow.** Windows events (foreground hook, 1 s tick, clipboard listener, power, display, lock) arrive on one hidden window's thread. SMTC and network changes come in as WinRT callbacks. Each service updates its state, writes to SQLite and emits a typed event. The React stores render it. The UI → Rust direction is a handful of typed commands.

**Click-through.** The overlay is a fixed 800×480 transparent window, so it never resizes mid-animation. A cursor-watch thread polls the cursor (~120 Hz near the pill, ~16 Hz far away) and switches mouse capture on only inside the area the UI reports.

**Motion.** The pill is one element morphing size and corner radius with Motion's transform-based layout springs, tuned against a frame-by-frame reading of a reference island UI:
- The shape reaches ~90 % of its new size in ~75 ms and settles by ~170 ms with about 1 % overshoot (`src/lib/springs.ts`). Collapsing is firmer, with no bounce.
- Content fades in from a soft blur *while* the shape is still growing, then the filter is removed so text stays crisp at rest. With Reduce motion it's a plain quick fade.
- Each card has its own size (Media and System are compact, the Inbox grows with its conversations). Switching fades the old card out in ~70 ms, the island resizes, and the new card blurs in.
- Pressing the pill lifts and dims it for a beat before it opens.
- A wash of colour sits behind the content: the album art on the Media card and while hovering with music on, and the app's colour on message banners.

The eyes are a small canvas drawn from spring-driven parameters (openness, lid shape, tilt, gaze, glow), stepped by real frame time, so they run at the screen's full refresh rate (e.g. 144 Hz). That lets a mood morph round → flat lid → ^ ^, and nothing is redrawn at rest.

### Tests and previews

```powershell
cargo test -p ash-core      # core unit tests, incl. prayer times vs adhan-js (2,766 days, to the second)
npm test                    # UI logic (banner queue, gestures, time-of-day phases, reminder phrases)
npm run typecheck
npm run dev                 # UI in a normal browser with a demo backend: http://127.0.0.1:1420
```

In the browser preview, the console has `__ash.banner("media" | "battery" | "salah" | "network" | "download" | "nudge")`, `__ash.mood("happy" | "sleepy" | "focused" | "alert" | "thinking" | …)`, `__ash.drop("enter" | "drop")`, `__ash.media(true | false)` and `__ash.message("whatsapp" | "discord" | "group" | "long" | "private" | "code" | "meeting" | "call" | "missed" | "away" | "confirm" | "sent")`.

Data helpers: `scripts/build-cities.py` (city list), `scripts/gen-salah-fixtures.mjs` (prayer-time reference data), `scripts/make-chime.py` (the chime), `design/icon.svg` (app icon; `npx tauri icon design/icon.png -o src-tauri/icons`).

---

## Troubleshooting

- **Nothing happens on F3.** Another app may own F3. Pick another key in Settings → General; the log says if a key couldn't be registered. F3 is also "Find next" in browsers and editors while Ash holds it.
- **The pill is in the wrong place after changing displays.** It follows the *primary* monitor; this updates on display changes. Settings → General has vertical/horizontal offsets.
- **No media.** Ash sees whatever appears in Windows' own media flyout (volume keys). If that flyout doesn't show the player, Ash can't either.
- **No messages show up.** Settings → Messages says whether Ash can read Windows' notification centre. The app must be allowed to send notifications in Windows (System → Notifications), and *Show notifications in notification centre* must stay on for it. Apps Ash doesn't know start *Off*: turn them on in Settings → Messages once they've posted something.
- **Prayer times differ from the mosque.** Check the method and Asr setting, then use the per-prayer minute adjustments.

## Credits

Prayer times: a Rust port of the [Adhan](https://github.com/batoulapps/adhan-js) algorithm (MIT, Batoul Apps). City data: [GeoNames](https://www.geonames.org) (CC BY 4.0) via `geonamescache`. Icons: [Lucide](https://lucide.dev) (ISC).
