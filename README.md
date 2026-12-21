# claudetop

A little pixel Claude that lives on your screen edges and shows what your AI coding agents are doing (Claude Code, Antigravity, Qwen Code, DeepSeek Harness, Hermes Agent, and Bionic).

See [CHANGELOG.md](CHANGELOG.md) for the `0.10.2` release notes and version history.

| State | What Claude does |
|---|---|
| **Working** | walks around (or taps away in place) with a "Working…" bubble |
| **Needs you** | bounces and waves: an agent is waiting on a permission or question |
| **Done** | hops and says "Done! ✓" until you've seen it (see below) |
| **Out of credits** | turns grey and deflates (billing / usage-limit errors); hover to see when the limit resets |
| **Tokens are back** | when that reset time passes: a jolt of colour, then it glows with charge until you look |
| **Resting** | sits down and snoozes |

**When "Done" goes back to resting:** if you're already in the active agent window when it
finishes, after 10 seconds. If you're somewhere else, it keeps saying "Done!" until you switch to
it, then rests 5 seconds later. Both CLI sessions (Claude Code, Qwen Code, `dsh`, Hermes, Bionic)
and desktop agent windows (including Antigravity and DeepSeek Harness) are detected automatically.

## Multi-agent support

Right-click Claude (or the tray icon) and check **AI agents / hooks** to connect or inspect all
detected agents:

- **Claude Code** (`hooks/report.js` via `~/.claude/settings.json`)
- **Antigravity** (`hooks/report.js` via `~/.gemini/config/hooks.json`)
- **Qwen Code** (`hooks/report.js` via `~/.qwen/settings.json`)
- **DeepSeek Harness (`dsh`)** (`hooks/dsh-plugin.mjs` in `~/.dsh/plugins/`)
- **Hermes Agent** (`hooks/hermes-plugin/` in `~/.hermes/plugins/`)
- **Bionic** (`hooks/bionic-watch.js` watcher)

## Extras (right-click menu)

- **Panic when done**: when Claude finishes while you're elsewhere, the little Claude sprints back
  and forth across all your monitors, wide-eyed and sweating, until you open Claude Code. Then it
  sighs with relief (dropping and picking up its hard hat, if it has one) and walks home.
- **Hat**: none, a yellow hard hat, a propeller beanie whose propeller spins while it moves, or a
  miner hat with a headlamp: a miner digs down and tunnels instead of walking long distances.
  Or go full **Agent 47**: black suit, red tie, barcode, sneaking at 47 px/s, and his own lines
  ("On a contract…", "Mission accomplished.").
- **Watch TV when you watch videos**: while a video plays (browser or desktop video players such as VLC and mpv, separated from music via SMTC `PlaybackType` and WASAPI audio probing), Claude drops down to the bottom and sits in front of a little TV. If an agent finishes mid-show, it jumps up and kicks the TV across all your screens.
- **Dance to music**: when music plays (Spotify and other music apps), Claude puts on headphones, dances with colourful notes floating around, and keeps walking/climbing (including along all four edges when spider walk is enabled). Only watching TV/movies grounds it on the bottom.
- **Cry when you open another AI**: switch to ChatGPT, Gemini, Copilot, Perplexity, Grok, DeepSeek
  or friends (browser tab or app) and Claude bursts into tears for a few seconds. Once a minute at most.
- **Click to jump**: click the little Claude to bring up the terminal or editor its session runs in.
- **One Claude per session**: other active sessions get smaller Claudes of their own colour; click
  one to jump to that session. Each wears a hat of its own (scroll over it for another).
- **Props**: while working, Claude holds a magnifying glass (searching), a pencil (editing), a little
  terminal (running commands) or a book (reading). After 10 minutes on one task it drinks coffee,
  after 30 it crawls into a sleeping bag.
- **Rage quit**: three failed tool calls in a row and Claude flips a table (then puts it back).
- **Game mode**: a fullscreen window hides Claude on that screen; on another screen, Claude grabs a
  controller and plays along.
- **Seasonal surprises**: snow in winter, a pumpkin for Halloween week, a Santa hat at Christmas,
  party hat and fireworks at New Year, and a cockade on Hungary's national days (with fireworks on
  20 August). Only when Claude has no hat of its own.
- **Become Agent 47 while Hitman runs**: start any Hitman game and Claude suits up; quit it and its
  usual hat comes back. Your saved hat isn't touched.
- **More hats**, each with its own way of getting around and its own lock-in move:
  - cowboy hat: rides a horse; lassos the tab ("Yeehaw!")
  - wizard hat: teleports on long trips; zaps the tab into a frog that hops away
  - pirate hat: sails a little boat; fires a cannon at the tab
  - astronaut helmet: low-gravity hops; jetpacks up and launches the tab into space
  - ninja headband: dashes in a blur; a throwing star slices the tab
  - crown: walks slowly in a royal cape; a guard runs in and spears the tab ("Off with its tab!")
  - chef hat: rolls along on a giant meatball; a cream pie to the tab
- **Sounds**: an 8-bit jingle when work is done, a ping when Claude Code needs you (Agent 47 gets
  lower ones).
- **Do not disturb**: switch it on by hand, or let it switch itself on while any app uses the
  microphone (calls, streams). No sounds, panic runs, tears, flipped tables or chatter meanwhile.
- **Daily recap**: hover the tray icon, or see the top of the menu: tasks finished today, time
  worked, tasks without a permission prompt.
- **Achievements**: 17 of them, some hidden; they pop up as Claude unlocks them. The list is in the
  right-click menu.
- **Night owl**: between midnight and 5 a.m. Claude wears a nightcap, yawns, and tells you to sleep.
- **Birthday**: set yours in the right-click menu for a party hat, confetti and wishes on the day.
- **Throw Claude**: drag it up to lift it, let go to drop it, fling it to watch it bounce off the
  edges.
- **Little things**: double-click to pet Claude (ten quick clicks is too many), scroll over it to
  change hats, "Snooze sounds for an hour" in the menu, the record day under the daily recap, and
  every few minutes of rest Claude reads the paper, juggles or snores. It starts where it last stood.
- **Hitman**: while a Hitman game runs, 47 cheers you on every so often; when it closes he bows.
- **Agent 47 extras**: disguises (a chef while editing, a mechanic while tests fail, and a rare
  flamingo), and a mission rating after each job: Silent Assassin if it needed no permission prompts.
- **Show on screen**: pick which monitor it lives on (it walks over).
- **Roam across all screens**: wander freely over every monitor, hopping across the edges.
- **Walk on top of windows**: the whole screen is Claude's. It jumps up onto windows that aren't
  maximized, walks along their tops, rides along when you drag one, bumps into taller ones, and
  falls off the edge (or when you close the window). Without a taskbar, it stands on the bottom
  edge of the screen.
- **Walk on all four edges (spider)**: toggle in the right-click menu to crawl up the left/right edges
  and upside down across the ceiling with corner turns and edge-oriented bubbles and notes.
- **Auto-hide taskbar & multi-monitor DPI tracking**: on Windows, Claude follows hiding taskbars smoothly up and down across mixed-DPI multi-display setups.

## Lock-in mode

Off by default; turn it on from the right-click menu. When the browser tab in front has an adult
site or keyword in its title, Claude closes that tab (Ctrl+W) and tells you to lock in. How
depends on the hat: no hat slashes a red line through the tab; a hard hat gets thrown at it (and
fetched afterwards); a propeller flies Claude up to bonk it, which knocks the hat off: Claude
tumbles down and lands flat, the hat flutters down and bonks it on the head, then it gets up, gets embarrassed, angry or sad, picks the hat up and flies back; a miner digs down, peeks
out of the ceiling upside down, whacks the tab with a shovel, falls spinning into a hole in the
floor and tunnels back; Agent 47 lobs a remote explosive rubber duck onto the tab and clicks.
It only reads window and tab titles, never what's on screen.

## Install

Run `claudetop-Setup-<version>.exe` (Windows 10/11). The wizard asks where to install and offers a
desktop shortcut, connecting your detected AI agents, and starting with Windows. Uninstalling from
Windows Settings removes the hooks again.

The installer isn't code-signed, so Windows SmartScreen may say "Windows protected your PC":
click **More info → Run anyway**.

## Linux

AppImage, `.deb` and Arch Linux (`.pkg.tar.xz`) builds are attached to every release (built by `.github/workflows/linux.yml`
when a release is published). See `website/linux.html` for install steps. It works best on X11
and on Hyprland, which tells claudetop about every window (`src/platform-hyprland.js`, over its
IPC socket): there it floats and pins itself on every workspace and stands on a bottom bar like
waybar. On other Wayland desktops and WSL it can't see other apps' windows, so "done" times out
instead of waiting. `.github/workflows/test.yml` tests the Hyprland code against a fake Hyprland
socket and runs walking on windows on a virtual X server.

## Android

`claudetop-<version>.apk` on every release is a companion app: Claude Code stays on your PC, and
the phone follows it over your Wi-Fi. The little Claude floats along the bottom of the phone's
screen over other apps (it's the same page as on the desktop, `src/renderer.js`, in a WebView), and
a notification comes when Claude Code needs you or is done while you're not looking at it on the PC.

Pair it from the PC's right-click menu: **Android phone → Pair a phone…** shows a 6-digit code; the
app finds the PC on the network (or takes its address) and asks for the code. See
`website/android.html` for the user guide.

How it works: `src/phone-bridge.js` runs only while a phone is paired or pairing is open. It answers
UDP broadcasts on port 47048 and serves the sessions over HTTP on port 47047 (`/pair` with the code,
then server-sent events on `/events` with the phone's token). Only the window-in-front's title is
held back unless it looks like Claude Code's. The Android project is in `android/` (plain Java, no
libraries); its build copies `src/index.html`, `renderer.js` and `style.css` in and puts
`android/app/src/main/assets/claude/android-shim.js` in front of them in place of Electron.

```sh
npm run dist:android    # -> dist/claudetop-<version>.apk (needs the Android SDK and the release key)
```

The release key (`android/claudetop-release.jks` and `android/keystore.properties`) is not in the
repository. Release builds are also automated via `.github/workflows/android.yml` when a release is
published. Keep a backup of your keystore: phones only take updates signed with the same key.

## Build the installer

```sh
npm install
npm run dist            # -> dist/claudetop Setup <version>.exe
```

If the build fails with "Cannot create symbolic link", turn on Windows Developer Mode, or extract
`%LOCALAPPDATA%\electron-builder\Cache\winCodeSign\*.7z` into a `winCodeSign-2.6.0` folder next to it
(the failing symlinks are macOS-only files).

## Website

Live at https://abduasii.github.io/claudetop/ (GitHub Pages; `website/` is published
by `.github/workflows/pages.yml` on every push that changes it).

- **Branding:** name, tagline, colours, your name and links all live in `website/brand.js`.
- **Publishing a release:**
  1. Bump `version` in `package.json`, then `npm run dist`.
  2. `npm run release -- --notes "First change; Second change"`: creates the GitHub Release with
     the installer attached and puts the version at the top of `website/releases.json` (the newest
     one is what the big download buttons point to).
  3. Commit and push; the site updates by itself.

## Develop

```sh
npm install
npm run install-hooks   # points the hooks at this checkout via node
npm start
```

## Using it

- **Hover** over Claude to see each session's status.
- **Drag** to move it. In "Stay in place" mode, the spot is remembered.
- **Right-click** (or use the tray icon) to switch Walk/Stay in place, preview states, start with Windows, or quit.

## How it works

Agent hooks and watchers (`hooks/report.js`, `hooks/dsh-plugin.mjs`, `hooks/hermes-plugin/`,
`hooks/bionic-watch.js`) write one small JSON file per session to `~/.claude/claudetop/sessions/`.
The Electron app watches that folder and picks the most important state across all active sessions:
needs you > working > latest of (out of credits / done / error) > resting.

Remove the hooks with `npm run uninstall-hooks`.
