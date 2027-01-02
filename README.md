# Ash

A quiet, alive island at the top of your Windows screen. Two glowing eyes that blink, follow your cursor, move with your music and keep you posted: songs, messages, reminders, your earbuds, and the questions your AI apps ask. Apps, websites, videos, saved music and every kind of file open right inside it, and there is a board to draw on.

**[Download Ash Setup.exe](https://github.com/manavdabhi/Ash/releases/latest)** · Windows 11, 64-bit · about 9 MB · version 1.4.2

![Ash: the island and its cards (demo data)](design/preview.png)

**In this guide:** [Install](#install) · [First five minutes](#first-five-minutes) · [Move it](#floating-notch-tucked-away) · [Cards](#the-cards) · [Music](#music) · [Typewriter](#typewriter) · [Artboard](#artboard) · [Viewer](#viewer-any-file-in-ash) · [Messages and replies](#messages-from-other-apps) · [Apps and websites](#apps-and-websites-inside-ash) · [Ad blocker](#ad-blocker) · [Video](#videos-from-any-link) · [Accounts](#your-accounts-once) · [Reminders](#reminders-and-countdowns) · [AI apps](#ai-apps-on-the-island) · [Ask](#ask-a-model-on-this-pc) · [Bluetooth](#bluetooth-devices) · [Personality](#personality) · [Privacy](#privacy) · [Troubleshooting](#troubleshooting) · [Update or remove](#update-or-remove-it)

---

## Install

1. Open the [latest release](https://github.com/manavdabhi/Ash/releases/latest) and, under **Assets**, download **Ash.Setup.exe**.
2. Open the setup wizard, review the Apache 2.0 agreement, and choose your installation folder. The installer runs under your Windows account.
3. Windows may say **"Windows protected your PC"**, because Ash isn't code-signed. Click **More info**, then **Run anyway**. Only do this with the file from this page.
4. A few seconds later Ash says hello and asks what to call you. That's it.

Ash starts with Windows from then on (Settings → General → *Start with Windows* turns that off).

| You need | For |
|---|---|
| Windows 11, 64-bit | everything. Windows 10 should work, but hasn't been tried; there the setup may download Microsoft's WebView2 first |
| [Ollama](https://ollama.com/download/windows) and about 2 GB for its model | only the **Ask** card |
| Claude, ChatGPT, Gemini or Antigravity on this PC | only their questions on the island |
| A Google or Spotify account | only your own playlists, mail and so on. YouTube links play without one |

## First five minutes

1. **Point at it.** It grows and shows what's going on.
2. **Click it, or press F3.** The cards open. Keys **1–9** switch between them, **Esc** closes.
3. **Play a song.** Its edge turns liquid in the colour of the cover and moves with the beat.
4. **Paste a link.** A song in Music → Saved, a film in Video, any website in Apps.
5. **Drop a file on it.** It goes into the tray, and from there to your phone if you like. With the Viewer open, the file opens there.
6. **In the way? Hold it and slide it up.** It tucks itself away; rest the mouse at the top edge to get it back.
7. **Right-click it** for the settings. The icon beside the clock has *Open*, *Settings*, *Pause tracking* and *Quit*.

| State | What it does |
|---|---|
| Resting | The eyes, with what's going on beside them: the song, or what Claude is doing. A second thing gets its own bubble. |
| Hover | Springs wider, eyes follow the cursor, a live line shows the details. |
| Click / **F3** | Opens the card: **Home · Connect · Music · Ask · Inbox · Calendar · Tray · Clips · Typewriter** (keys 1–9), then Artboard · Apps · Viewer · Video · Activity · Devices · System. The bar under the card switches between them: click, or turn the wheel on it. Start typing to ask. Esc or a click outside closes it. |
| Hold and slide | Moves it: floating, a notch at the edge, or tucked away (below). |
| Live Activities | Claude finished, song change, Bluetooth device connected, battery, Wi-Fi, downloads, files copied, break nudge: one at a time. The volume bar shows when the volume changes. |
| Messages | WhatsApp, Discord, Telegram, Teams, Phone Link…: sender, preview, a **Reply** button, codes to copy, meetings to join, calls. |
| Drag onto it | Opens wide to catch files, links, text or images into the tray. |
| Right-click | Settings. |

## Floating, notch, tucked away

Press the island, hold, and slide:

| Slide | It becomes |
|---|---|
| Up a little | a **notch** hanging from the top edge |
| Up to the edge | **tucked away** above the screen, so it never covers tabs or title bars. Only a hair of light marks its place, and clicks there go to the app below. |
| Down | back out; pull a notch down and it **floats** again |

While it's tucked, rest the cursor at the very top of the screen, at its place, and it peeks out. Move away and it goes back. Messages, reminders and Claude's questions still come out; songs and other small news don't. The same choices are in Settings → General.

## The cards

- **Home** has four looks: clock, dials, colours, all apps. The palette icon in the bar chooses.
- **Connect** holds your AI apps: when one of them asks something, it asks here; [more below](#ai-apps-on-the-island).
- **Music** shows the song, its lyrics and the buttons, and keeps your saved music; [more below](#music).
- **Calendar** shows your reminders and countdowns by week or month. It doesn't connect to Google or Outlook.
- **Tray** keeps what you drop. **Send to phone** shows a QR code: the phone downloads straight from this PC over your Wi-Fi. The link has a random address and closes after an hour or when you press Stop. It's plain HTTP, so use it on a network you trust. Windows Firewall may ask the first time: allow *private networks*.
- **Clips** is your clipboard history as cards: click to copy, pin, or send to the tray.
- **Typewriter** is for longer writing, with sound; [more below](#typewriter).
- **Artboard** is a whiteboard, greenboard or blackboard; [more below](#artboard).
- **Viewer** opens your files, and changes them; [more below](#viewer-any-file-in-ash).
- **Apps** runs any app or website inside Ash; [more below](#apps-and-websites-inside-ash).
- **Video** plays any video link, several at once; [more below](#videos-from-any-link).

## Music

![The liquid edge and the Music card (demo song)](design/music.png)

Play something in Spotify, YouTube in any browser, VLC or any other player Windows knows.

- **The edge** takes the colour of the cover. Every beat sends a wave around it: a soft beat barely stirs it, a hard one makes a real wave. It follows what your speakers really play, so in silence it lies still. A song without a cover is purple.
- **The buttons**, from the left: shuffle, previous, 10 seconds back, play/pause, 10 seconds on, next, repeat. Quick presses add up: three times is 30 seconds. A grey button means the player doesn't offer it.
- **Repeat** has three steps: off, everything, this song only. Both modes work in Ash's own music and in any player that offers them to Windows (Spotify does, a browser often doesn't).
- **Lyrics** follow the song by themselves. None, or the wrong ones? Point at them, press the magnifier and pick them yourself; Ash remembers. They come from `.lrc` files in `%APPDATA%\Ash\lyrics`, or from lrclib.net.

### Saved music

![Saved music in the Music card (demo data)](design/saved.png)

**Saved**, at the top of the Music card, is your own shelf of music.

- **Add**: copy a link to a song, album or playlist (YouTube, YouTube Music, Spotify, SoundCloud or any other site) and press Ctrl+V there. It stays as a tile with its cover and title.
- **Play**: tap the tile. No website shows up; the song starts under **Now**, with its cover, lyrics, buttons and the liquid edge. It goes on when the card closes.
- **One after the other**: **Play all** starts your saved music from the top, and the next one follows by itself, in the order of the tiles. With repeat on *everything* it starts over at the end; with shuffle it plays them mixed, each once before any comes again. An album or playlist plays through before the next tile.
- **Your likes**: *Liked songs*, *Liked music* and *Liked videos* appear by themselves once you've [added your account](#your-accounts-once).
- **Spotify** needs you signed in, and plays whole songs with Premium. With a free account, Spotify decides what you may play.
- If something won't play, Ash says why and offers to open its page in Apps.

## Typewriter

![Ash typing on its own rail](design/typewriter.png)

Open the cards and pick the keyboard icon. Ash hops onto a rail under your line, lights the page with its eyes and strikes every letter itself. Older lines roll up, as on paper.

- **Sound**: keys, space bar, carriage return, and the bell shortly before a line is full. The speaker icon turns it off; the lamp icon turns the light off.
- **Full size**: the arrows at the top right, or **F11**. **Esc** makes it small again, and once more closes it.
- **Paper**: night, violet or white.
- **Sheets**: the button at the top left. Everything saves itself, up to 20,000 characters a sheet.
- **Out of Ash**: the share icon copies everything or saves a text file (or **Ctrl+S**).

## Artboard

![A greenboard with chalk and a whiteboard with markers](design/artboard.png)

The brush in the bar opens a board to draw on: a **whiteboard** with markers, or a **greenboard** or **blackboard** with chalk that has its grain and leaves dust. Change your mind at any time: the drawing stays, and turns from chalk into ink.

| Tool | Key | |
|---|---|---|
| Marker / Chalk | P | Hold still at the end of a stroke and it becomes a clean line, box or circle. |
| Fine pen / Sharp chalk | F | for small writing |
| Highlighter / Side of the chalk | H | broad and see-through |
| Eraser | E | rubs out exactly where you go |
| Duster | D | wipes wide; on green and black it leaves a little dust, like the real one |
| Shapes | S | line, arrow, box, circle, triangle, star; empty or filled |
| Text | T | click and type |
| Move and resize | V | also turns the colour and size of what's there; Ctrl+D copies it |
| Laser pointer | L | glows and fades, draws nothing |

- **Colours and sizes** are on the ledge under the board, with a wheel for any other colour; **1–4** change the size.
- **Paper**: plain, squares, lines or dots printed on the board. The wheel with Ctrl zooms.
- **Pictures**: paste one with Ctrl+V, or use the picture button.
- **Several boards** stand at the right: add, name, copy and sort them, one for each step of a task. The play button draws a board again before your eyes, from the first stroke.
- **Save one as an image**: **Image**, or Ctrl+S.
- **Save several as one PDF**: press **PDF**, tick the boards you want, and save. One page each, in the order shown.

Everything saves itself.

## Viewer: any file in Ash

![A comic, a table with a chart, a Word file being written in, and a PDF with notes](design/viewer.png)

The open book in the bar is Ash's own viewer. Press **Open**, drop a file on the card, or open a file from an app or website running inside Ash. Each file gets a tab, and the shelf (the books at the left) shows what you had open lately, with how far you've read.

### Comics and books

- **Every page fits itself.** Chapters often mix page sizes. As a page of another size scrolls in, it grows or shrinks to the card by itself, wide double pages use the full width, and the next one goes back. You never have to zoom.
- **Reading by itself**: Space scrolls slowly on and stops again.
- **The next chapter** is offered at the end: press **N**. Ash finds it in the same folder by its number (Chapter 9 → Chapter 10).
- Ash remembers the page you were on, for every file.
- *How it's shown* also has the whole page at once, two pages side by side, as large as on paper, and right to left for manga.
- Opens PDF, CBZ, CBR, CB7, CBT and EPUB. Books have their own letters, width, and night, warm or white paper.

### What you can do with each kind

| File | Look | Change |
|---|---|---|
| **PDF** | search, copy, links, chapters, read aloud, night colours | highlight, draw, write on it, fill in forms; turn, move, remove pages, add pages of other PDFs and pictures, save some as a new PDF |
| **Excel, CSV** | sheets, formulas, filter, sort, sum and average of what you select, bars and lines of it | type in cells, formulas (they're worked out on the spot), copy and paste; save as Excel or CSV |
| **Word** | as on paper, search, read aloud | write in it, bold, italic, underlined, find and replace. Pictures, tables and styles stay as they are |
| **PowerPoint** | slides, notes, full-screen presenting (F5) | the words on the slides |
| **Text, code, Markdown** | colours for the language, Markdown and web pages beside their text, tidy up JSON | everything |
| **Pictures** | zoom, the next in the folder | crop, turn, mirror, light and colour, draw on it in the Artboard |
| **Sound and film** | speed, small window, over and over | take a frame to the Artboard |
| **ZIP, RAR, 7z** | open files right out of it | take them out |
| Older ones (XLS, ODS, RTF…) and fonts | yes | save tables as Excel |

**Ask** on any of them hands the file's words, or what you've selected, to the [Ask](#ask-a-model-on-this-pc) card.

**Your file is safe.** Nothing is saved until you press **Save** (Ctrl+S). Ash keeps the version from before; *More → Back to before I saved* brings it back. If another program changed the file meanwhile, Ash asks first.

### Make Ash the app that opens your files

Files you open on **websites** inside Ash come to the Viewer by themselves. When you open a file in an **app** (inside Ash or not), Windows decides who gets it, and only you can tell Windows to choose Ash:

1. Viewer → the shelf → **Choose in Windows**. Windows' settings open at Ash.
2. Pick the kinds you want, for example `.pdf`, and choose **Ash**.

After that, a switch appears on the shelf. *Also from apps outside Ash* **on**: double-clicking such a file anywhere opens it in Ash. **Off**: only files opened from an app running inside Ash come to the Viewer; all others go to the app they used to go to.

For a single file: right-click it → **Open with** → **Ash**.

**Limits.** Of very old formats (`.doc`, `.ppt`) the Viewer only shows the preview Windows has, if any, and a button that opens their own app. In Word and PowerPoint files you can change words, not the layout; charts in Excel files are kept, but not drawn. Films play if Windows' Edge could play them. PDFs whose owner has forbidden changes can be read, but not saved over.

## Messages from other apps

Ash shows messages from the chat apps on your PC in its own way: WhatsApp, Discord, Telegram, Teams, Phone Link (your phone's SMS and calls), Instagram, Messenger, Slack, Signal and others, including their web versions in Chrome, Edge, Brave or Firefox. Apps you install later work too.

**How.** Every app's notifications go into Windows' notification centre. Once a second Ash asks that store whether anything new was written, and only then reads the new entries, **read-only** (`%LOCALAPPDATA%\Microsoft\Windows\Notifications\wpndatabase.db`). No hooks into other apps, no screen reading, no network.

| Arrives | Ash shows |
|---|---|
| A message | Sender, picture and a two-line preview; more from the same chat stack up ("Ammi · 3"). Click: opens the app (or the site, for web chats). |
| A sign-in code (OTP) | "551 204" with **Copy**. The copy is kept out of Windows' clipboard history (and Ash's) and wiped after about a minute if it's still there. |
| A meeting starting (Teams, Zoom, Outlook, Google Calendar) | The meeting name with **Join**. Only links to known meeting hosts are ever opened. |
| A call / missed call | "Sara is calling" (jumps the queue) / "Missed call · Abbu" with **Call back**. |
| Messages while you're away | Idle, locked, or in a fullscreen game or film: Ash collects them and shows one card when you're back: "While you were away · 5 messages from Family, Sara +1 · 1 missed call". |

A small dot on the pill means something is unread; the Inbox card (key 5) has the last 100 conversations. The inbox is kept in memory only and is empty after a restart.

**Reply from Ash.** Press **Reply** on a message, or in the Inbox, and answer without leaving what you're doing:

- If the app's own Windows notification has a reply box, you type on the island and press Enter. Ash hands the text to that app exactly as Windows would, and the app sends it.
- Otherwise the chat opens in a tab of Apps: WhatsApp, Instagram, Telegram, Messenger, Discord and others, as their own web app. Sign in there once and pick the conversation.
- If an app refuses the text, Ash says so and offers to open the chat. Apps with neither a reply box nor a web version (Signal, for example) have no Reply button.

**Per app** (Settings → Messages): *Sender + message*, *Sender only* (no text shown), *Codes, meetings & calls*, or *Off*. Known chat apps start on *Sender + message*, mail and calendar on *Codes, meetings & calls*, and every other app **off**. An app that's off isn't even read; it's only listed so you can turn it on.

**Double pop-ups.** Windows still shows its own pop-up too. To see only Ash's: Windows Settings → System → Notifications → the app → turn off *Show notification banners*, but keep *Show notifications in notification centre* on (that's where Ash reads them). Settings → Messages has a button that opens the page.

**Limits.** Ash can only see what an app puts in its notification: if WhatsApp is set to hide message previews, Ash gets "New message" too. If Windows ever changes the store's format, Ash says so in Settings → Messages and simply stops showing messages; nothing else is affected.

## Apps and websites inside Ash

![Choosing an app or website (demo data)](design/apps.png)

The window icon in the bar opens **Apps**: every app installed on this PC, and any website. Each one gets a tab.

**Websites.** Copy a link and press Ctrl+V, or type an address like `mail.google.com`. The site opens on the card with no browser around it: dark, with Ash's font and colours, glowing in the site's own colour. It's kept as a tile, so next time it's one click.

- **Its own looks**: some pages don't go well with Ash's. The sparkles button at the top gives a site its own looks back, and Ash remembers. Settings → Web & accounts turns this off for all.
- **Links** open in the same tab. A site that opens a new window for signing in may do so; other pop-ups are stopped, and Ash offers to open them if you did want one.
- **Back, reload, open in your browser** are at the top right.
- **Unread** messages on chat and mail sites show as a number on the tab.
- A site that plays sound goes on when the card closes. Out of sight and silent for 15 minutes, it's put to sleep to free memory; its tab stays and loads again when you open it. A site needs as much memory as in any browser.

**Apps.** Pick one and it runs on the card, not on your desktop, and without a button in the taskbar.

- **Find**: just type. Enter opens the first one found.
- **Already open?** *Open on your desktop* lists your windows; a click brings one in.
- **To the desktop** gives the window back as it was. The **×** on its tab closes the app, and it may ask about unsaved work first.
- Closing the card hides the apps; they keep running. When Ash quits, every window goes back to the desktop. If Ash is ever ended by force, they come back when it starts again.
- It's the real app, with its real window. So a few things can't work: apps running as administrator, and games that take the whole screen. An app that is already running usually opens in its old window: bring that one in from the list.

**For both:** the arrows at the top right fill the screen, and the pin keeps the card open while you work elsewhere. An app that can't get as small as the card makes it fill the screen by itself.

## Ad blocker

It works on everything you open inside Ash: websites, music and videos. It stops ads, trackers, cookie questions and unwanted pop-ups with the same public lists many browsers' blockers use (EasyList, EasyPrivacy, uBlock Origin's). The lists come by themselves and are renewed every few days. Settings → Web & accounts shows how much was stopped, and has the switch.

**No blocker catches everything.** Ads that are part of the stream itself stay: Twitch live streams and free Spotify, for example. YouTube changes its ads often, so now and then one may slip through until the lists catch up. If a site refuses to work with a blocker, switch it off for a moment, or open the site in your browser.

## Videos from any link

The clapperboard icon in the bar opens the video wall. Up to nine videos play side by side, all in Ash's own player.

- **Add**: copy a link and press Ctrl+V, or press **From this PC** for your own films. YouTube, Twitch, Vimeo, Dailymotion, Streamable, Loom, TikTok and video files play directly; for any other site, Ash opens the page and shows only its video.
- **The player** takes a touch of the place the video comes from: red for YouTube, violet for Twitch, blue for Vimeo, another site's own colour. Move the mouse over it for play, 10 seconds back and on, the time line, volume, speed, subtitles and full size.
- **Keys**, once you've clicked a video: Space, ← →, ↑ ↓, M, F, and **1–9** to switch.
- **Switch**: click a small video and it becomes the big one, with the sound. The others play on, muted. The speaker on a video lets you hear it as well.
- **Layout**: one large and the rest beside it, or all the same size.
- Close the card and they pause; open it and they go on. The list stays until you remove a video.

What can't work: films with copy protection on some services (Netflix and the like may refuse), and videos whose owner allows them only on their own site; those say so. Each video needs about as much power as a browser tab playing it, so nine at once make a laptop warm.

## Your accounts, once

**Settings → Web & accounts → Google → Sign in.** Google's own window opens; sign in there, and from then on every website, song and video you open inside Ash knows you: YouTube, YouTube Music, Gmail, Drive and the rest. On other sites, *Sign in with Google* then takes one click. You can add more than one account. Spotify works the same way.

- Ash never sees your password, and the sign-ins stay on this PC. *Sign out everywhere* deletes them.
- It covers what you open **inside Ash as a website, song or video**. Apps installed on Windows (Spotify's own app, Chrome …) keep their own sign-in; Windows gives no other app a say in that.
- Google sometimes refuses to sign in outside its own browser. If it says *This browser may not be secure*, that's Google's decision; everything that doesn't need an account still works.

## Reminders and countdowns

Type them into the Calendar card. Plain rules (no AI) understand phrases like:

| You type | Ash makes |
|---|---|
| `call Ammi at 6pm` | a reminder today at 6:00 PM (a bare `at 6` means the evening) |
| `drink water in 20 min`, `stand up in an hour` | a reminder that many minutes from now |
| `stretch every day at 11am`, `gym friday 6:30pm` | a daily or weekday reminder |
| `exam on 20 Nov`, `trip Dec 3rd`, `results 15/12` | a countdown ("in 13 days"); on the day: "Today: Exam" at 9 AM |
| `Ali's birthday 3 March yearly` | a countdown that comes back every year |

A preview under the box shows what Ash understood before you press Enter. If the PC was off when a reminder was due, it shows "Missed at 6:00 PM" the next time Ash runs. Settings → **Reminders** has the chime and the countdown hour.

## AI apps on the island

Open the **Connect** card and press **Connect** next to the desktop apps you use: **Claude**, **ChatGPT** (with Codex), **Gemini**, **Antigravity**. When one of them asks for permission (run a command, use a connector, accept an edit, commit), the island opens with the question and that app's own buttons: "Allow once", "Deny", "Commit"… Your answer presses the button in the app, even if its window is covered or minimised. **Open Claude** (or whichever it is) takes you there instead.

**How, and what Ash sees.** These apps don't tell other programs about their questions. So while a connected app is working, Ash looks through Windows' accessibility interface (what screen readers use) for a yes button and a no button side by side, and then reads the text of that card. This is the one place where Ash looks inside a window; it does so only for the apps you connect, keeps nothing and sends nothing. Before pressing anything it checks that the very same question is still there. A covered or minimised app stops telling Windows what it shows; Ash then asks it what is at one point of its window, as a screen reader does under the mouse, which makes it catch up.

**Limits.** An app update can rename its buttons; then the question stays in the app until Ash learns the new words. Ash shows nothing if it can't read what the question is about. Some editors notice the accessibility interface: if Antigravity asks about a screen reader, choose No.

## Claude Code on the island

Using Claude Code too, in a terminal or in the Claude app's Code tab? Press **Connect it too** in the **Connect** card once. From then on, in every project, the island shows what Claude reads, edits and runs as it happens: the file, the changed lines, the command and its output, and four steps that tick off (Read, Edit, Run, Done). When it finishes, the eyes cheer and a card shows Claude's closing words. Several sessions at once each get their own tab.

**Allow or Deny.** When Claude Code asks for permission, the island opens with the exact command or file and **Allow**, **Deny**, **Always allow** and **Answer there**. Claude Code asks as well; whichever you answer first counts. *Always allow* only saves the rule Claude Code itself suggests. If Ash is hidden or closed, the terminal asks as usual.

**How.** Connecting adds entries to Claude Code's own *hooks* in `%USERPROFILE%\.claude\settings.json` (your other settings stay, and a backup `settings.json.before-ash` is kept). For each event Claude Code starts `ash.exe --claude-hook`, which hands it to the running Ash over 127.0.0.1 with a private token and exits. When Ash isn't running it exits silently, so Claude Code isn't affected. Settings → Claude → **Disconnect** removes the entries. If you move or reinstall Ash to another folder, connect again.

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
- A once-a-day greeting ("Good morning, Sam").
- Blinks awake and stretches when you come back from a break.
- Yawns (with Zz) when sleepy.
- A gulp when it catches a file, a spark when you plug in the charger.
- Notes float off when music starts, and it nods along while music plays.

The glow follows the time of day (dawn lilac, golden hour, deep night violet). After two hours without a break, the eyes look a little tired.

Settings → **Personality** turns each of these on or off, sets your name and how lively Ash is. Reduce motion (Settings → Appearance) keeps the expressions but drops the bouncing.

## Light on the PC

Ash is meant to sit there all day, on battery too. Left alone it takes about 0.4 % of one processor core and 70 MB of memory; when it saves power, 14–21 MB. While music plays it does more.

- **It sleeps when it can't be seen**: tucked away, behind a fullscreen app or game, on the lock screen, or with the display off. The whole UI is suspended; Windows shows the small light at the edge as a still picture. Hovering, F3, a message or Claude wakes it.
- **It listens to the music only while bars are on screen**, and stops the moment the song does. If the sound card's driver only hands out silence while something plays, it listens to the apps instead (never the microphone).
- **Settings → System → Save power**: fewer frames, blinks and glances, but nothing freezes. *Automatic* (the default) means in Windows' battery saver and on PCs with little memory; or always, or never.

Numbers and how they were measured: [DEVELOPING.md](DEVELOPING.md#light-on-the-pc).

## Privacy

| Data | Stored | Never stored |
|---|---|---|
| Activity | app name, exe, time spent, window title (can be turned off) | keystrokes, screenshots, window contents |
| Clipboard | last N entries, pins | anything a password manager marks private, copies from excluded apps |
| Shelf | file *references*; copies of dropped text/images | — |
| Typewriter pages, reminders, boards | what you type and draw | — |
| Viewer | which files you opened, the page you were on and a small cover; the version before the last save. *Forget them* on the shelf deletes both | anything else of what's in them; files never leave this PC |
| Claude Code | nothing (sessions are in memory only) | code, commands, output |
| AI desktop apps you connect | nothing (the open question is in memory only) | questions, answers, anything else in the window |
| Saved music, videos and websites | the links, titles, covers and icons you saved, in `library.json` | what you listen to, watch or read |
| Apps inside Ash | the names of the last few you opened there; while one is held, where its window was | anything in their windows |
| Music | nothing | sound (it's turned into bar heights as it plays; the microphone is never used) |
| Ask | nothing (the conversation is in memory only) | questions, answers |
| Bluetooth | nothing (names and charge are in memory only) | sound, addresses |
| Lyrics | lyrics that were found, as `.lrc` or `.txt` files | — |
| Websites, music and videos inside Ash | their sign-ins and stored files, in a browser profile of their own (`%LOCALAPPDATA%\dev.zainshaikh.ash\chats`) | what you read or write there. On the page, Ash restyles it, hides ads and finds the player; from it, Ash learns only its title, unread count, icon and colour |
| Accounts | the e-mail addresses signed in, in `accounts.json`, to show them in Settings | passwords |
| Messages | nothing (the inbox is in memory only); your per-app choices in `settings.json` | message text, senders, codes |

Everything lives in `%APPDATA%\Ash` (`ash.db`, `settings.json`, `clips\`, `shelf\`, `icons\`, `lyrics\`, `boards\`, `logs\`).

**What goes online.** Only this:
- **Lyrics**: with the Music card open, the song's title and artist go to lrclib.net. Turn it off in Settings → System → Music.
- **Ask with Claude Code**, if you choose it (Settings → Ask), sends your question to Claude through your installed Claude Code. With the local model, the default, questions stay on this PC. *Download it* makes Ollama fetch the model from ollama.com.
- **What you open inside Ash** (websites, music, videos) talks to its own servers, as in a browser. Nothing is loaded before you open it.
- **Saving a link** asks that site for its title and picture.
- **The ad blocker** fetches its lists from easylist.to and ublockorigin.github.io. What you open is compared with them on this PC and never sent anywhere.

*Send to phone* stays inside your own network. Ash's "online / offline" status comes from Windows' own connectivity check, and WebView2's background networking is switched off.

## Troubleshooting

- **"Windows protected your PC".** Normal for an app without a paid signature: **More info → Run anyway**. If your antivirus holds the file back, allow it there.
- **I can't find Ash.** It's at the top centre of your main screen, perhaps tucked away: rest the mouse at the very top edge, or press F3. It also hides behind fullscreen apps and games.
- **Nothing happens on F3.** Another app may own F3. Pick another key in Settings → General; the log says if a key couldn't be registered. F3 is also "Find next" in browsers and editors while Ash holds it.
- **The pill is in the wrong place after changing displays.** It follows the *primary* monitor; this updates on display changes. Settings → General has vertical/horizontal offsets.
- **No media.** Ash sees whatever appears in Windows' own media flyout (volume keys). If that flyout doesn't show the player, Ash can't either.
- **No messages show up.** Settings → Messages says whether Ash can read Windows' notification centre. The app must be allowed to send notifications in Windows (System → Notifications), and *Show notifications in notification centre* must stay on for it. Apps Ash doesn't know start *Off*: turn them on in Settings → Messages once they've posted something.
- **Reply says the app didn't take it.** Some apps ignore replies while they're closed or signed out. Open the app once, or press *Open … in Ash*.
- **A website inside Ash doesn't load.** Ash says so on the card: press *Try again*, or reload at the top right. If it goes on, *Open in your browser* works too.
- **A website looks wrong.** Press the sparkles button above it for its own looks. If something is missing, switch the ad blocker off (Settings → Web & accounts) and reload.
- **A saved song doesn't start.** Ash says why under *Now*. Most often the site wants you signed in: Settings → Web & accounts.
- **An app doesn't come into Ash.** It may run as administrator, or have opened in a window you already had. Look under *Open on your desktop* in the Apps section.
- **A file opens in another app, not in Ash.** Windows still has another app for that kind: see [Make Ash the app that opens your files](#make-ash-the-app-that-opens-your-files).
- **A file looks different than in Word, Excel or PowerPoint.** The Viewer draws them itself. *More → Open in another app* opens the real program.
- **Repeat or shuffle is grey.** The player that's running doesn't offer it to other apps. In Ash's own music it always works.
- **Google won't let you sign in.** See [Your accounts, once](#your-accounts-once). YouTube still plays, and saved links work without an account.
- **A desktop app asks, but the island doesn't.** Is it connected in the Connect card? Ash needs a yes button, a no button and readable text. With `ASH_LOG=debug` the log says when a question was noticed.
- **The bars don't match the music.** They follow the *default* speakers. Wireless headphones play a little late, so the bars wait 180 ms; change `media.wirelessDelay` in `settings.json` if yours differ. If nothing can be heard, they move to a made-up rhythm and the edge stays still.
- **Claude Code doesn't show up.** Restart the Claude Code session after connecting. If the log says it cannot listen on the port, pick another in Settings → Claude and restart Ash.
- **"Ollama isn't installed" in Ask.** Install it from [ollama.com/download](https://ollama.com/download/windows), then press *Try again*.
- **Ask is slow.** The first answer loads the model. If every answer is slow, the PC is short on memory: try `llama3.2:1b` in Settings → Ask.
- **Earbuds show one number, or none.** They don't send left/right/case in a way Ash knows, or another program is using that channel (their Windows app). The log says what was tried.
- **The phone can't open the link.** It must be on the same Wi-Fi, and Windows Firewall must allow Ash on private networks. Guest Wi-Fi often blocks devices from seeing each other.
- **Something else.** The log is `%APPDATA%\Ash\logs\ash.log` (paste that into the Run box, Win+R).

## Update or remove it

**Update:** download the newer *Ash Setup.exe* and double-click it. It closes the running Ash, keeps your settings, saved links, typewriter pages, boards and reminders, and starts the new one.

**Remove:**
1. If you connected Claude Code: Settings → AI apps → **Disconnect**, so nothing is left in its settings.
2. Right-click the icon beside the clock → **Quit Ash**.
3. Windows Settings → Apps → Installed apps → **Ash** → Uninstall. Files go back to the apps that opened them before.
4. Your data stays in `%APPDATA%\Ash`, and websites' sign-ins in `%LOCALAPPDATA%\dev.zainshaikh.ash`. Delete those folders too if you want everything gone.

## For developers

How to build it, how it works inside, and the hook for the Ashley voice agent: [DEVELOPING.md](DEVELOPING.md).

Choose a palette or custom color under **Settings → Appearance**. The island's glass, control surfaces, and lighting follow the theme. Glow intensity adjusts the breathing light and pointer highlight. Reduce motion stops the breathing animation.

At rest, the Underline readouts show CPU and GPU percentages above slim load bars. In Settings → Appearance, choose each side independently from CPU, GPU, memory, free disk space, battery, volume, local time, or Off. The clock underline tracks seconds through the minute. Adjust resting width from 200 to 360 px and choose one of six eye shapes. The eyes follow the pointer across the display. The **System** card also shows temperatures in °C, refreshed every 30 seconds while open. CPU and GPU sensors can come from a running LibreHardwareMonitor or OpenHardwareMonitor WMI provider. Ash also checks Windows graphics drivers for GPU temperature, Windows storage reliability counters for drive temperature, and ACPI for thermal zones. Each tile reports the hottest available sensor in that category. Unsupported or inaccessible sensors show **Unavailable**.

## License

[Apache License, Version 2.0](LICENSE).

## Credits

Lyrics: [LRCLIB](https://lrclib.net). Icons: [Lucide](https://lucide.dev) (ISC). File viewing: [PDF.js](https://github.com/mozilla/pdf.js) (Apache 2.0), [pdf-lib](https://github.com/cantoo-scribe/pdf-lib) (MIT), [docx-preview](https://github.com/VolodymyrBaydalka/docxjs) (Apache 2.0), [CodeMirror](https://codemirror.net) (MIT). Typewriter font: [Courier Prime](https://github.com/quoteunquoteapps/CourierPrime) (SIL OFL 1.1). Ad blocking: [adblock-rust](https://github.com/brave/adblock-rust) by Brave (MPL 2.0), with the lists of [EasyList](https://easylist.to) and [uBlock Origin](https://github.com/uBlockOrigin/uAssets). Discord, WhatsApp and the other names belong to their owners; Ash isn't connected with them.
