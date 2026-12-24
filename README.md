# Ash

A quiet, alive island at the top of your screen. Two glowing eyes that blink, follow your cursor and react to what's happening on your PC. Ashley's sibling.

- **Yours.** Everything is stored in `%APPDATA%\Ash`. No account, no tracking. **Ask** answers with a model on this PC. The one thing Ash itself sends online is a song's title and artist, to find its **lyrics** (you can turn that off). See [Privacy](#privacy).
- **Light.** Event-driven Rust core; the UI only renders state that is pushed to it.
- **Purple and black.** Black glass, purple glow. Red only ever means a real alert.

![Ash: the island and its cards (browser preview with demo data)](design/preview.png)

| State | What it does |
|---|---|
| Resting | The eyes, with what's going on beside them: the song, the timer, or what Claude is doing. A second thing gets its own bubble. |
| Hover | Springs wider, eyes follow the cursor, a live line shows the details. |
| Click / **F3** | Opens the card: **Home · Claude · Music · Ask · Focus · Inbox · Calendar · Tray · Clips** (keys 1–9), then Notes · Activity · Devices · System. Start typing to ask. Esc or a click outside closes it. |
| Hold and slide | Moves it: floating, a notch at the edge, or tucked away (below). |
| Scroll on it | Sets a focus timer (scroll to choose minutes, click or wait to start). |
| Live Activities | Claude finished, song change, Bluetooth device connected, battery, Wi-Fi, downloads, files copied, break nudge: one at a time. The volume bar shows when the volume changes. |
| Messages | WhatsApp, Discord, Telegram, Teams, Phone Link…: sender, preview, codes to copy, meetings to join, calls. |
| Drag onto it | Opens wide to catch files, links, text or images into the tray. |
| Right-click | Settings. |

### Floating, notch, tucked away

Press the island, hold, and slide:

| Slide | It becomes |
|---|---|
| Up a little | a **notch** hanging from the top edge |
| Up to the edge | **tucked away** above the screen, so it never covers tabs or title bars. Only a hair of light marks its place, and clicks there go to the app below. |
| Down | back out; pull a notch down and it **floats** again |

While it's tucked, rest the cursor at the very top of the screen, at its place, and it peeks out. Move away and it goes back. Messages, reminders and Claude's questions still come out; songs and other small news don't. The same choices are in Settings → General.

---

## AI apps on the island

Open the **Claude** card and press **Connect** next to the desktop apps you use: **Claude**, **ChatGPT** (with Codex), **Gemini**, **Antigravity**. When one of them asks for permission (run a command, use a connector, accept an edit, commit), the island opens with the question and that app's own buttons: "Allow once", "Deny", "Commit"… Your answer presses the button in the app, even if its window is covered or minimised. **Open Claude** (or whichever it is) takes you there instead.

**How, and what Ash sees.** These apps don't tell other programs about their questions. So while a connected app is working, Ash looks through Windows' accessibility interface (what screen readers use) for a yes button and a no button side by side, and then reads the text of that card. This is the one place where Ash looks inside a window; it does so only for the apps you connect, keeps nothing and sends nothing. Before pressing anything it checks that the very same question is still there. A covered or minimised app stops telling Windows what it shows; Ash then asks it what is at one point of its window, as a screen reader does under the mouse, which makes it catch up.

**Limits.** An app update can rename its buttons; then the question stays in the app until Ash learns the new words. Ash shows nothing if it can't read what the question is about. Some editors notice the accessibility interface: if Antigravity asks about a screen reader, choose No.

## Claude Code on the island

Using Claude Code too, in a terminal or in the Claude app's Code tab? Press **Connect it too** in the **Claude** card once. From then on, in every project, the island shows what Claude reads, edits and runs as it happens: the file, the changed lines, the command and its output, and four steps that tick off (Read, Edit, Run, Done). When it finishes, the eyes cheer and a card shows Claude's closing words. Several sessions at once each get their own tab.

**Allow or Deny.** When Claude Code asks for permission, the island opens with the exact command or file and **Allow**, **Deny**, **Always allow** and **Answer there**. Claude Code asks as well; whichever you answer first counts. *Always allow* only saves the rule Claude Code itself suggests. If Ash is hidden or closed, the terminal asks as usual.

**How.** Connecting adds entries to Claude Code's own *hooks* in `%USERPROFILE%\.claude\settings.json` (your other settings stay, and a backup `settings.json.before-ash` is kept). For each event Claude Code starts `ash.exe --claude-hook`, which hands it to the running Ash over 127.0.0.1 with a private token and exits. When Ash isn't running it exits silently, so Claude Code isn't affected. Settings → Claude → **Disconnect** removes the entries. If you move or reinstall Ash to another folder, connect again.

---

## Ask: a model on this PC

Type a question in the Ask card, or use *Explain*, *Check spelling*, *Translate* or *Summarize* on what you last copied. It's answered by **`llama3.2:3b`** through [Ollama](https://ollama.com/download/windows): nothing leaves the PC and it works offline.

- Install Ollama once. Ash starts it by itself if it isn't running, and loads the model as you start typing. The first answer after a while takes a few seconds longer.
- If the model isn't there yet, the card offers **Download it** (about 2 GB, once). In a terminal that's `ollama pull llama3.2:3b`.
- Settings → Ask: choose any other Ollama model, or your Claude Code (`claude` command, counts towards your plan, no access to your files).
- A 3B model is quick but small: good for short explanations, fixing and rewriting text; check facts that matter. Its Hindi is good, casual Hinglish less so.
- Sums (`1500 × 12%`) are worked out on the spot, without a model.

## Bluetooth devices

When a paired device connects, the island shows it with its charge. The **Devices** card has the details and connects or disconnects your sound devices. *Disconnect* ends the whole link, not just the sound, and checks for a few seconds that it stays down; if the device keeps calling back, Ash says so.

| Device | What Ash can show |
| --- | --- |
| Earbuds with Google Fast Pair (many boAt, realme, OnePlus, Nothing, JBL, Sony, Pixel models) | left, right and case charge, charging; time left and firmware if they send it |
| Samsung Galaxy Buds | left, right and case charge, which one is in your ear |
| AirPods and some Beats | left, right and case charge in steps of 10, charging, in ear |
| Everything else (headphones, mice, keyboards, controllers, …) | the one number Windows knows, if the device tells it |

The case only reports while it's open or holding a bud, so its last value stays until the device reconnects. When a device doesn't say how long it lasts, Ash works it out once the charge has dropped a few percent. You get one warning at 20 % and one at 10 %. The switches are in Settings → System → Bluetooth. If your earbuds' own Windows app can't connect while Ash runs, turn off *Read left, right and case*.

## The cards

- **Home** has four looks: clock, dials, colours, all apps. The palette icon at the top right chooses.
- **Music** takes its colour from the album art. Ash's edge turns liquid in that colour: every beat sends a wave around it, and the bars and the eyes move along, all from what your speakers really play. Silence stops the edge. The arrows with a 10 skip ten seconds back or on in the same song or video, if the player allows it. Lyrics follow the song: from `.lrc` files in `%APPDATA%\Ash\lyrics`, or found on lrclib.net, also when a browser only reports a video's title. None, or the wrong ones? Point at them and press the magnifier to pick them yourself; Ash remembers.
- **Focus** has a dial to turn, quick presets, and the time you'll be done.
- **Calendar** shows your reminders and countdowns by week or month. It doesn't connect to Google or Outlook.
- **Tray** keeps what you drop. **Send to phone** shows a QR code: the phone downloads straight from this PC over your Wi-Fi. The link has a random address and closes after an hour or when you press Stop. It's plain HTTP, so use it on a network you trust. Windows Firewall may ask the first time: allow *private networks*.
- **Clips** is your clipboard history as cards: click to copy, pin, or send to the tray.
- **Notes** save as you type.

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
# → target\release\bundle\nsis\Ash_0.4.1_x64-setup.exe   (per-user install, no admin)
# → target\release\bundle\msi\Ash_0.4.1_x64_en-US.msi
$env:ASH_INSTALLER = (Resolve-Path target\release\bundle\nsis\Ash_0.4.1_x64-setup.exe)
cargo build --release -p ash-setup
# → target\release\ash-setup.exe   (one double-click: installs the one above and starts Ash)
```

Every push also builds it on GitHub Actions: open the repo's **Actions** tab, pick the latest **build** run, download **ash-setup**, unzip it and double-click **Ash Setup**. It closes a running Ash, installs without questions, keeps your settings and starts the new one. Pushing a tag like `v0.4.1` creates a draft release.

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

**4. Activity.** Use a few apps for a while. Card → Activity: today's screen time, top apps with icons, focus time, the 7-day chart. "Pause tracking" stops recording. After 90 min without a 5-minute break: "Take a short break".

**5. Shelf and clipboard**
- Drag a file from Explorer onto the pill: it opens wide ("Let go, I'll take it"), catches it and the eyes look happy. Also try a link, selected text and an image from a browser.
- Card → Tray: drag a file tile back out into Explorer or a chat app; double-click shows it in Explorer.
- Copy text, a link, a colour like `#8B5CF6`, an image (Win+Shift+S): Card → Clips lists them; click to copy again, pin with the pin icon.
- Copy something from KeePass / Bitwarden / 1Password: it is **not** recorded.

**6. System pulse.** Card → System: battery ring (an orbiting dot while charging), network, live CPU/RAM, disk. Turn Wi-Fi off: "Wi-Fi dropped" banner; back on: "Back online". Save a file into Downloads: "Download finished". Banners at 20 %/10 % battery and "Fully charged" at 100 %.

**7. AI apps.** Card → Claude → Connect the Claude app and ask it for something that needs permission: the island asks, and your answer goes to the app. For Claude Code, press *Connect it too*, then start `claude` in any project and ask for a small change. The island shows the steps; when it asks to run something, answer on the island. 

**8. Ask and Bluetooth.** With Ollama installed: Card → Ask, ask something. Connect your earbuds: the island shows their charge within a few seconds; click it for the Devices card.

**9. Messages.** Have someone message you on WhatsApp / Discord / Telegram (desktop app or web). A taller banner shows the sender, their picture and the text; the eyes glance at it. Click it to open the chat. Card → Inbox (key 6) lists recent conversations. Send yourself an OTP by SMS through Phone Link: "551 204 · Copy". Settings → Messages has per-app choices. If Settings → Messages says it can't read Windows notifications, the reason is in the log.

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
- A gulp when it catches a file, a spark when you plug in the charger.
- Notes float off when music starts, and it nods along while music plays.

The glow follows the time of day (dawn lilac, golden hour, deep night violet). After two hours without a break, the eyes look a little tired.

Settings → **Personality** turns each of these on or off, sets your name and how lively Ash is. Reduce motion (Settings → Appearance) keeps the expressions but drops the bouncing.

In the browser preview, `__ashReact("love" | "dizzy" | "shy" | "yawn" | "bloom" | …)` plays any reaction by hand.

---

## Focus timer, reminders

**Focus timer.**
- Hover over the pill and scroll up to choose minutes (it starts at 25 and moves in 5-minute steps). Click, or just stop scrolling, to start.
- The compact pill shows a small ring and the minutes left. Scroll on it to add or remove 5 minutes. Pause and stop are in the Focus card.
- While it runs, the eyes look focused. Quiet banners (songs, downloads, nudges) wait until you're done; reminders and battery alerts still come through.
- At the end: a soft chime, a happy face and "Focus done". Every session is recorded locally.

**Reminders & countdowns.** Type them into the Calendar card. Plain rules (no AI) understand phrases like:

| You type | Ash makes |
|---|---|
| `call Ammi at 6pm` | a reminder today at 6:00 PM (a bare `at 6` means the evening) |
| `drink water in 20 min`, `stand up in an hour` | a reminder that many minutes from now |
| `stretch every day at 11am`, `gym friday 6:30pm` | a daily or weekday reminder |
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

During a focus session, messages wait; codes, meetings and calls still come through. A small dot on the pill means something is unread; the Inbox card (key 6) has the last 100 conversations. The inbox is kept in memory only and is empty after a restart.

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
| Notes, reminders | what you type | — |
| Claude Code | nothing (sessions are in memory only) | code, commands, output |
| AI desktop apps you connect | nothing (the open question is in memory only) | questions, answers, anything else in the window |
| Music | nothing | sound (it's turned into bar heights as it plays; the microphone is never used) |
| Ask | nothing (the conversation is in memory only) | questions, answers |
| Bluetooth | nothing (names and charge are in memory only) | sound, addresses |
| Lyrics | lyrics that were found, as `.lrc` or `.txt` files | — |
| Messages | nothing (the inbox is in memory only); your per-app choices in `settings.json` | message text, senders, codes |

Everything lives in `%APPDATA%\Ash` (`ash.db`, `settings.json`, `clips\`, `shelf\`, `icons\`, `lyrics\`, `logs\`).

**What goes online.** Only this:
- **Lyrics**: with the Music card open, the song's title and artist go to lrclib.net. Turn it off in Settings → System → Music.
- **Ask with Claude Code**, if you choose it (Settings → Ask), sends your question to Claude through your installed Claude Code. With the local model, the default, questions stay on this PC. *Download it* makes Ollama fetch the model from ollama.com.

*Send to phone* stays inside your own network. Ash's "online / offline" status comes from Windows' own connectivity check, and WebView2's background networking is switched off.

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
  claude.rs          Claude Code events → sessions, permission replies, hooks in settings.json
  ollama.rs          the local model: chat, model list, download
  bluetooth.rs       what earbuds send: Fast Pair, AirPods, Galaxy Buds
  approvals.rs       recognising an app's "Allow?": which buttons, what about
  sound.rs           what the speakers play → bands and beats
  relay.rs           the messenger Claude Code starts (`ash.exe --claude-hook`)
  lyrics.rs  qr.rs   finding and reading lyrics, QR codes
  notifications.rs   toast XML parsing, app recognition, codes/meetings/calls, inbox threads
  rest.rs            when Ash may sleep, and what waits for it
  wpn.rs             read-only reader for Windows' notification store
  clipboard.rs  imaging.rs  ashley.rs  types.rs (IPC types → src/bindings/*.ts)
src-tauri/src/
  lib.rs             startup: plugins, services, windows
  overlay.rs         the overlay window, DPI placement, click-through cursor watch
  rest.rs            puts the UI to sleep when it can't be seen, turns down when left alone
  services/          one per feature: mood, activity, media, clipboard, shelf, system, volume, ask, bluetooth, claude, apps, sound, lyrics, phone, timer, reminders, notifications, ashley
  win/               Win32/WinRT wrappers: msgloop (event thread), foreground, smtc,
                     clipboard, drop (OLE drop target), icons, power, network, resources, sound, shell,
                     webview (sleep, efficient cores), glint (the tucked light),
                     loopback (what the speakers play), uia (the AI apps' questions)
  commands.rs  events.rs  hotkey.rs  tray.rs  settings_window.rs
src/
  overlay/           controller (hover, banners, catch, hit area), dock (notch/float/tuck), live (what shows at rest), layout
  components/        Pill, PillFx (body language + particles), eyes/ (engine, renderer, reactions, moods), card/, modules/
  personality/       gesture recognizer, time-of-day ambient, the director that picks reactions
  today/             reminder phrase parser, calendar
  settings/          settings window
  lib/               typed backend bridge (+ demo backend for browser previews)
```

**Event flow.** Windows events (foreground hook, a slow tick, clipboard listener, power, display, lock) arrive on one hidden window's thread. SMTC and network changes come in as WinRT callbacks. Each service updates its state, writes to SQLite and emits a typed event. The React stores render it. The UI → Rust direction is a handful of typed commands.

**Click-through.** The overlay is a fixed 960×560 transparent window, so it never resizes mid-animation. A cursor-watch thread switches mouse capture on only inside the area the UI reports. It reads the cursor while the mouse moves (~120 Hz near the pill, ~16 Hz far away) and sleeps while it rests.

**Motion.** The island's width, height, corner radius and position are springs that keep their momentum, so a change of mind mid-animation never jumps (`src/lib/springs.ts`). Content is laid out at its final size and revealed as the island grows, so text never reflows. There is one pair of eyes, and it flies to its place on each card.

The eyes are a small canvas drawn from spring-driven parameters (openness, lid shape, tilt, gaze, glow), stepped by real frame time, so they run at the screen's full refresh rate (e.g. 144 Hz). That lets a mood morph round → flat lid → ^ ^, and nothing is redrawn at rest.

### Tests and previews

```powershell
cargo test -p ash-core      # core unit tests
npm test                    # UI logic (banner queue, gestures, slide zones, calculator, calendar, reminder phrases)
npm run typecheck
npm run dev                 # UI in a normal browser with a demo backend: http://127.0.0.1:1420
```

In the browser preview, the console has `__ash.claude("run" | "ask" | "second" | "off")`, `__ash.bluetooth("buds" | "one" | "low" | "off" | "none")`, `__ash.ask("ok" | "nomodel" | "noollama")`, `__ash.volume(0–100)`, `__ash.timer(25)`, `__ash.banner("media" | "battery" | "network" | "download" | "nudge")`, `__ash.mood("happy" | "sleepy" | "focused" | "alert" | "thinking" | …)`, `__ash.drop("enter" | "drop")`, `__ash.media(true | false)` and `__ash.message("whatsapp" | "discord" | "group" | "long" | "private" | "code" | "meeting" | "call" | "missed" | "away" | "confirm" | "sent")`.

Helpers: `cargo run -p ash-core --example hooks -- settings <path to ash.exe>` (prints what Connect adds), `scripts/make-chime.py` (the chime), `design/icon.svg` (app icon; `npx tauri icon design/icon.png -o src-tauri/icons`).

---

## Troubleshooting

- **Nothing happens on F3.** Another app may own F3. Pick another key in Settings → General; the log says if a key couldn't be registered. F3 is also "Find next" in browsers and editors while Ash holds it.
- **The pill is in the wrong place after changing displays.** It follows the *primary* monitor; this updates on display changes. Settings → General has vertical/horizontal offsets.
- **No media.** Ash sees whatever appears in Windows' own media flyout (volume keys). If that flyout doesn't show the player, Ash can't either.
- **No messages show up.** Settings → Messages says whether Ash can read Windows' notification centre. The app must be allowed to send notifications in Windows (System → Notifications), and *Show notifications in notification centre* must stay on for it. Apps Ash doesn't know start *Off*: turn them on in Settings → Messages once they've posted something.
- **A desktop app asks, but the island doesn't.** Is it connected in the Claude card? Ash needs a yes button, a no button and readable text. With `ASH_LOG=debug` the log says when a question was noticed.
- **The bars don't match the music.** They follow the *default* speakers. Wireless headphones play a little late, so the bars wait 180 ms; change `media.wirelessDelay` in `settings.json` if yours differ. If nothing can be heard, they move to a made-up rhythm and the edge stays still.
- **Claude Code doesn't show up.** Restart the Claude Code session after connecting. If the log says it cannot listen on the port, pick another in Settings → Claude and restart Ash.
- **"Ollama isn't installed" in Ask.** Install it from [ollama.com/download](https://ollama.com/download/windows), then press *Try again*.
- **Ask is slow.** The first answer loads the model. If every answer is slow, the PC is short on memory: try `llama3.2:1b` in Settings → Ask.
- **Earbuds show one number, or none.** They don't send left/right/case in a way Ash knows, or another program is using that channel (their Windows app). The log says what was tried.
- **The phone can't open the link.** It must be on the same Wi-Fi, and Windows Firewall must allow Ash on private networks. Guest Wi-Fi often blocks devices from seeing each other.

## Credits

Lyrics: [LRCLIB](https://lrclib.net). Icons: [Lucide](https://lucide.dev) (ISC).
