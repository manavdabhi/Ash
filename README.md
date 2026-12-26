# Ash

A quiet, alive island at the top of your Windows screen. Two glowing eyes that blink, follow your cursor, move with your music and keep you posted: songs, messages, timers, your earbuds, and the questions your AI apps ask.

**[Download Ash Setup.exe](https://github.com/zainshaikh4105-sketch/ash/releases/latest)** · Windows 11, 64-bit · about 4 MB · version 1.2.0

![Ash: the island and its cards (demo data)](design/preview.png)

**In this guide:** [Install](#install) · [First five minutes](#first-five-minutes) · [Move it](#floating-notch-tucked-away) · [Cards](#the-cards) · [Music](#music) · [Typewriter](#typewriter) · [Messages and replies](#messages-from-other-apps) · [Discord](#discord-inside-ash) · [Apps](#apps-inside-ash) · [Video](#several-videos-at-once) · [Focus and reminders](#focus-timer-reminders) · [AI apps](#ai-apps-on-the-island) · [Ask](#ask-a-model-on-this-pc) · [Bluetooth](#bluetooth-devices) · [Personality](#personality) · [Privacy](#privacy) · [Troubleshooting](#troubleshooting) · [Update or remove](#update-or-remove-it)

---

## Install

1. Open the [latest release](https://github.com/zainshaikh4105-sketch/ash/releases/latest) and, under **Assets**, download **Ash.Setup.exe**.
2. Double-click it. It needs no administrator rights and asks no questions.
3. Windows may say **"Windows protected your PC"**, because Ash isn't code-signed. Click **More info**, then **Run anyway**. Only do this with the file from this page.
4. A few seconds later Ash says hello and asks what to call you. That's it.

Ash starts with Windows from then on (Settings → General → *Start with Windows* turns that off).

| You need | For |
|---|---|
| Windows 11, 64-bit | everything. Windows 10 should work, but hasn't been tried; there the setup may download Microsoft's WebView2 first |
| [Ollama](https://ollama.com/download/windows) and about 2 GB for its model | only the **Ask** card |
| Claude, ChatGPT, Gemini or Antigravity on this PC | only their questions on the island |
| A Discord, Google or Spotify account | only those pages. YouTube plays without one |

## First five minutes

1. **Point at it.** It grows and shows what's going on.
2. **Click it, or press F3.** The cards open. Keys **1–9** switch between them, **Esc** closes.
3. **Play a song.** Its edge turns liquid in the colour of the cover and moves with the beat.
4. **Scroll on it.** That sets a focus timer; click to start.
5. **Drop a file on it.** It goes into the tray, and from there to your phone if you like.
6. **In the way? Hold it and slide it up.** It tucks itself away; rest the mouse at the top edge to get it back.
7. **Right-click it** for the settings. The icon beside the clock has *Open*, *Settings*, *Pause tracking* and *Quit*.

| State | What it does |
|---|---|
| Resting | The eyes, with what's going on beside them: the song, the timer, or what Claude is doing. A second thing gets its own bubble. |
| Hover | Springs wider, eyes follow the cursor, a live line shows the details. |
| Click / **F3** | Opens the card: **Home · Claude · Music · Ask · Focus · Inbox · Calendar · Tray · Clips** (keys 1–9), then Notes · Typewriter · Discord · Apps · Video · Activity · Devices · System. The bar under the card switches between them: click, or turn the wheel on it. Start typing to ask. Esc or a click outside closes it. |
| Hold and slide | Moves it: floating, a notch at the edge, or tucked away (below). |
| Scroll on it | Sets a focus timer (scroll to choose minutes, click or wait to start). |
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
- **Music** shows the song, its lyrics and the buttons; [more below](#music).
- **Focus** has a dial to turn, quick presets, and the time you'll be done.
- **Calendar** shows your reminders and countdowns by week or month. It doesn't connect to Google or Outlook.
- **Tray** keeps what you drop. **Send to phone** shows a QR code: the phone downloads straight from this PC over your Wi-Fi. The link has a random address and closes after an hour or when you press Stop. It's plain HTTP, so use it on a network you trust. Windows Firewall may ask the first time: allow *private networks*.
- **Clips** is your clipboard history as cards: click to copy, pin, or send to the tray.
- **Notes** save as you type.
- **Typewriter** is for longer writing, with sound; [more below](#typewriter).
- **Discord** is all of Discord, inside Ash; [more below](#discord-inside-ash).

## Music

![The liquid edge and the Music card (demo song)](design/music.png)

Play something in Spotify, YouTube in any browser, VLC or any other player Windows knows.

- **The edge** takes the colour of the cover. Every beat sends a wave around it: a soft beat barely stirs it, a hard one makes a real wave. It follows what your speakers really play, so in silence it lies still. A song without a cover is purple.
- **The buttons**, from the left: previous, 10 seconds back, play/pause, 10 seconds on, next. Quick presses add up: three times is 30 seconds. A grey button means the player doesn't offer it.
- **Lyrics** follow the song by themselves. None, or the wrong ones? Point at them, press the magnifier and pick them yourself; Ash remembers. They come from `.lrc` files in `%APPDATA%\Ash\lyrics`, or from lrclib.net.

### Your playlists and favourites

![Saved playlists in the Music card (demo data)](design/saved.png)

Along the top of the Music card: **Now · Saved · YouTube · YT Music · Spotify**.

- **Sign in once** on the page of YouTube or Spotify, right in the card. Then your own playlists, likes and subscriptions are there, as in a browser. Ash can't see your password.
- **Save this**, at the top right of a page, keeps the playlist, album or song that's open. Or copy its link and paste it into **Saved** with Ctrl+V.
- **Saved** shows them as covers. One click opens the page and plays it. *Liked songs*, *Liked videos* and *Liked music* are always there; they need you signed in.
- The music goes on when the card closes, and the edge and the buttons under **Now** work with it.
- Spotify plays whole songs with Premium. With a free account, it decides what you may play.

## Typewriter

![Ash typing on its own rail](design/typewriter.png)

Open the cards and pick the keyboard icon. Ash hops onto a rail under your line, lights the page with its eyes and strikes every letter itself. Older lines roll up, as on paper.

- **Sound**: keys, space bar, carriage return, and the bell shortly before a line is full. The speaker icon turns it off; the lamp icon turns the light off.
- **Full size**: the arrows at the top right, or **F11**. **Esc** makes it small again, and once more closes it.
- **Paper**: night, violet or white.
- **Sheets**: the button at the top left. Everything saves itself, together with your Notes, up to 20,000 characters a sheet.
- **Out of Ash**: the share icon copies everything or saves a text file (or **Ctrl+S**).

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

During a focus session, messages wait; codes, meetings and calls still come through. A small dot on the pill means something is unread; the Inbox card (key 6) has the last 100 conversations. The inbox is kept in memory only and is empty after a restart.

**Reply from Ash.** Press **Reply** on a message, or in the Inbox, and answer without leaving what you're doing:

- If the app's own Windows notification has a reply box, you type on the island and press Enter. Ash hands the text to that app exactly as Windows would, and the app sends it.
- Otherwise the chat opens inside Ash: WhatsApp, Instagram, Telegram, Messenger, Discord and others, as their own web app. Sign in there once and pick the conversation.
- If an app refuses the text, Ash says so and offers to open the chat. Apps with neither a reply box nor a web version (Signal, for example) have no Reply button.

**Per app** (Settings → Messages): *Sender + message*, *Sender only* (no text shown), *Codes, meetings & calls*, or *Off*. Known chat apps start on *Sender + message*, mail and calendar on *Codes, meetings & calls*, and every other app **off**. An app that's off isn't even read; it's only listed so you can turn it on.

**Double pop-ups.** Windows still shows its own pop-up too. To see only Ash's: Windows Settings → System → Notifications → the app → turn off *Show notification banners*, but keep *Show notifications in notification centre* on (that's where Ash reads them). Settings → Messages has a button that opens the page.

**Limits.** Ash can only see what an app puts in its notification: if WhatsApp is set to hide message previews, Ash gets "New message" too. If Windows ever changes the store's format, Ash says so in Settings → Messages and simply stops showing messages; nothing else is affected.

## Discord inside Ash

The Discord section is the whole of Discord: servers, chats, voice and video calls, watching streams and sharing your own screen.

- **Sign in once**, right there. It's Discord's own web app; Ash can't see your password or your chats.
- **Full size**: the arrows at the top right, for streams and long chats.
- **Pin**: normally a click elsewhere closes the card. Press the pin and it stays while you work.
- A call or a stream you listen to goes on when the card closes. Once it has been out of sight and silent for 15 minutes, Ash closes it to free memory; the next time, it loads again.
- A dot in the bar means something is unread, as long as Discord is loaded. New messages always come as notifications if Discord's desktop app or your browser posts them.
- The first time takes a while to load. Until it's there, Ash says so; if it can't load, Ash says why and offers *Try again*.
- Links to other sites open in your browser.

Discord needs a few hundred megabytes of memory while it's open, as in any browser. **Settings → Messages → Sign out everywhere** signs you out of every page inside Ash, music too, and deletes what they stored.

## Apps inside Ash

![Choosing an app (demo data)](design/apps.png)

The window icon in the bar opens the apps installed on this PC. Pick one and it runs on the card, not on your desktop, and without a button in the taskbar.

- **Tabs**: open as many as you like and switch between them along the top. **+** opens another.
- **Find**: just type. Enter opens the first one found.
- **Already open?** *Open on your desktop* lists your windows; a click brings one in.
- **Full size**: the arrows at the top right. An app that can't get as small as the card makes the card fill the screen by itself.
- **To the desktop** gives the window back as it was. The **×** on its tab closes the app, and it may ask about unsaved work first.
- Closing the card hides the apps; they keep running. When Ash quits, every window goes back to the desktop. If Ash is ever ended by force, they come back when it starts again.

It's the real app, with its real window. So a few things can't work: apps running as administrator, and games that take the whole screen. An app that is already running usually opens in its old window: bring that one in from the list.

## Several videos at once

The clapperboard icon in the bar opens the video wall. Up to nine videos play side by side.

- **Add**: copy a link from YouTube, Twitch or Vimeo and press Ctrl+V, or press **From this PC** for your own films.
- **Switch**: click a video and it becomes the big one, with the sound. The others play on, muted. **1–9** does the same once you've clicked the wall.
- **Sound**: the speaker on a video lets you hear it as well.
- **Layout**: one large and the rest beside it, or all the same size.
- Close the card and they pause; open it and they go on. The list stays until you remove a video.

Some YouTube videos may not be played outside YouTube; those say so. Each video needs about as much power as a browser tab playing it, so nine at once make a laptop warm.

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

## AI apps on the island

Open the **Claude** card and press **Connect** next to the desktop apps you use: **Claude**, **ChatGPT** (with Codex), **Gemini**, **Antigravity**. When one of them asks for permission (run a command, use a connector, accept an edit, commit), the island opens with the question and that app's own buttons: "Allow once", "Deny", "Commit"… Your answer presses the button in the app, even if its window is covered or minimised. **Open Claude** (or whichever it is) takes you there instead.

**How, and what Ash sees.** These apps don't tell other programs about their questions. So while a connected app is working, Ash looks through Windows' accessibility interface (what screen readers use) for a yes button and a no button side by side, and then reads the text of that card. This is the one place where Ash looks inside a window; it does so only for the apps you connect, keeps nothing and sends nothing. Before pressing anything it checks that the very same question is still there. A covered or minimised app stops telling Windows what it shows; Ash then asks it what is at one point of its window, as a screen reader does under the mouse, which makes it catch up.

**Limits.** An app update can rename its buttons; then the question stays in the app until Ash learns the new words. Ash shows nothing if it can't read what the question is about. Some editors notice the accessibility interface: if Antigravity asks about a screen reader, choose No.

## Claude Code on the island

Using Claude Code too, in a terminal or in the Claude app's Code tab? Press **Connect it too** in the **Claude** card once. From then on, in every project, the island shows what Claude reads, edits and runs as it happens: the file, the changed lines, the command and its output, and four steps that tick off (Read, Edit, Run, Done). When it finishes, the eyes cheer and a card shows Claude's closing words. Several sessions at once each get their own tab.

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
| Notes, reminders | what you type | — |
| Claude Code | nothing (sessions are in memory only) | code, commands, output |
| AI desktop apps you connect | nothing (the open question is in memory only) | questions, answers, anything else in the window |
| Saved music and videos | the links, titles and covers you saved, in `library.json` | what you listen to or watch |
| Apps inside Ash | the names of the last few you opened there; while one is held, where its window was | anything in their windows |
| Music | nothing | sound (it's turned into bar heights as it plays; the microphone is never used) |
| Ask | nothing (the conversation is in memory only) | questions, answers |
| Bluetooth | nothing (names and charge are in memory only) | sound, addresses |
| Lyrics | lyrics that were found, as `.lrc` or `.txt` files | — |
| Pages inside Ash (chats, YouTube, Spotify) | their sign-ins and stored files, in a browser profile of their own (`%LOCALAPPDATA%\dev.zainshaikh.ash\chats`) | what you read or write there: Ash only reads the unread count in the title |
| Messages | nothing (the inbox is in memory only); your per-app choices in `settings.json` | message text, senders, codes |

Everything lives in `%APPDATA%\Ash` (`ash.db`, `settings.json`, `clips\`, `shelf\`, `icons\`, `lyrics\`, `logs\`).

**What goes online.** Only this:
- **Lyrics**: with the Music card open, the song's title and artist go to lrclib.net. Turn it off in Settings → System → Music.
- **Ask with Claude Code**, if you choose it (Settings → Ask), sends your question to Claude through your installed Claude Code. With the local model, the default, questions stay on this PC. *Download it* makes Ollama fetch the model from ollama.com.
- **Pages you open inside Ash** (Discord and other chats, YouTube, Spotify, videos) talk to their own servers, as in a browser. Nothing is loaded before you open one.
- **Saving a playlist or video** asks YouTube, Spotify or Vimeo for its title and picture.

*Send to phone* stays inside your own network. Ash's "online / offline" status comes from Windows' own connectivity check, and WebView2's background networking is switched off.

## Troubleshooting

- **"Windows protected your PC".** Normal for an app without a paid signature: **More info → Run anyway**. If your antivirus holds the file back, allow it there.
- **I can't find Ash.** It's at the top centre of your main screen, perhaps tucked away: rest the mouse at the very top edge, or press F3. It also hides behind fullscreen apps and games.
- **Nothing happens on F3.** Another app may own F3. Pick another key in Settings → General; the log says if a key couldn't be registered. F3 is also "Find next" in browsers and editors while Ash holds it.
- **The pill is in the wrong place after changing displays.** It follows the *primary* monitor; this updates on display changes. Settings → General has vertical/horizontal offsets.
- **No media.** Ash sees whatever appears in Windows' own media flyout (volume keys). If that flyout doesn't show the player, Ash can't either.
- **No messages show up.** Settings → Messages says whether Ash can read Windows' notification centre. The app must be allowed to send notifications in Windows (System → Notifications), and *Show notifications in notification centre* must stay on for it. Apps Ash doesn't know start *Off*: turn them on in Settings → Messages once they've posted something.
- **Reply says the app didn't take it.** Some apps ignore replies while they're closed or signed out. Open the app once, or press *Open … in Ash*.
- **A page inside Ash doesn't load.** Ash says so on the card: press *Try again*, or reload at the top right. If it goes on, *Open in your browser* works too.
- **An app doesn't come into Ash.** It may run as administrator, or have opened in a window you already had. Look under *Open on your desktop* in the Apps section.
- **Google won't let you sign in.** Google sometimes refuses to sign in inside other apps. YouTube still plays, and saved links work without an account.
- **A desktop app asks, but the island doesn't.** Is it connected in the Claude card? Ash needs a yes button, a no button and readable text. With `ASH_LOG=debug` the log says when a question was noticed.
- **The bars don't match the music.** They follow the *default* speakers. Wireless headphones play a little late, so the bars wait 180 ms; change `media.wirelessDelay` in `settings.json` if yours differ. If nothing can be heard, they move to a made-up rhythm and the edge stays still.
- **Claude Code doesn't show up.** Restart the Claude Code session after connecting. If the log says it cannot listen on the port, pick another in Settings → Claude and restart Ash.
- **"Ollama isn't installed" in Ask.** Install it from [ollama.com/download](https://ollama.com/download/windows), then press *Try again*.
- **Ask is slow.** The first answer loads the model. If every answer is slow, the PC is short on memory: try `llama3.2:1b` in Settings → Ask.
- **Earbuds show one number, or none.** They don't send left/right/case in a way Ash knows, or another program is using that channel (their Windows app). The log says what was tried.
- **The phone can't open the link.** It must be on the same Wi-Fi, and Windows Firewall must allow Ash on private networks. Guest Wi-Fi often blocks devices from seeing each other.
- **Something else.** The log is `%APPDATA%\Ash\logs\ash.log` (paste that into the Run box, Win+R).

## Update or remove it

**Update:** download the newer *Ash Setup.exe* and double-click it. It closes the running Ash, keeps your settings, notes and reminders, and starts the new one.

**Remove:**
1. If you connected Claude Code: Settings → AI apps → **Disconnect**, so nothing is left in its settings.
2. Right-click the icon beside the clock → **Quit Ash**.
3. Windows Settings → Apps → Installed apps → **Ash** → Uninstall.
4. Your data stays in `%APPDATA%\Ash`, and chat sign-ins in `%LOCALAPPDATA%\dev.zainshaikh.ash`. Delete those folders too if you want everything gone.

## For developers

How to build it, how it works inside, and the hook for the Ashley voice agent: [DEVELOPING.md](DEVELOPING.md).

## Credits

Lyrics: [LRCLIB](https://lrclib.net). Icons: [Lucide](https://lucide.dev) (ISC). Typewriter font: [Courier Prime](https://github.com/quoteunquoteapps/CourierPrime) (SIL OFL 1.1). Discord, WhatsApp and the other names belong to their owners; Ash isn't connected with them.
