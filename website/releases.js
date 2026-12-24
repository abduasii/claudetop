window.RELEASES = [
  {
    "version": "0.10.2",
    "date": "2026-12-24",
    "file": "https://github.com/abduasii/claudetop/releases/download/v0.10.2/claudetop-Setup-0.10.2.exe",
    "linux": {
      "appimage": "https://github.com/abduasii/claudetop/releases/download/v0.10.2/claudetop-0.10.2-x86_64.AppImage",
      "deb": "https://github.com/abduasii/claudetop/releases/download/v0.10.2/claudetop-0.10.2-amd64.deb",
      "arch": "https://github.com/abduasii/claudetop/releases/download/v0.10.2/claudetop-0.10.2-x86_64.pkg.tar.xz"
    },
    "android": "https://github.com/abduasii/claudetop/releases/download/v0.10.2/claudetop-0.10.2.apk",
    "size": 74332439,
    "sha256": "f79be2d44bcb43485bb979953284f65dd8a118b09e40f3e4599d1cf2280cb527",
    "notes": [
      "Multi-agent support for Antigravity, Qwen Code, DeepSeek Harness (dsh), Hermes Agent, and Bionic",
      "Four-edge spider walk mode (Walk on all four edges) with edge-aligned bubbles, shadows, and music notes",
      "Keep moving and climbing edges while listening to music, staying at bottom only while watching TV/movies",
      "External desktop video player detection (VLC, mpv, media players) via SMTC PlaybackType and WASAPI audio probing",
      "Fixed Windows auto-hide taskbar tracking across mixed-DPI multi-monitor setups",
      "Resource optimizations: low-RAM native C# watcher, on-demand Bionic watcher, smart idle tick pacing, throttled winter snow, and slimmed en-US package"
    ]
  },
  {
    "version": "0.10.1",
    "date": "2026-11-09",
    "file": "https://github.com/benceandrastoth-ply/claudetop/releases/download/v0.10.1/claudetop-Setup-0.10.1.exe",
    "linux": {
      "appimage": "https://github.com/benceandrastoth-ply/claudetop/releases/download/v0.10.1/claudetop-0.10.1-x86_64.AppImage",
      "deb": "https://github.com/benceandrastoth-ply/claudetop/releases/download/v0.10.1/claudetop-0.10.1-amd64.deb",
      "arch": "https://github.com/benceandrastoth-ply/claudetop/releases/download/v0.10.1/claudetop-0.10.1-x86_64.pkg.tar.xz"
    },
    "android": "https://github.com/benceandrastoth-ply/claudetop/releases/download/v0.10.1/claudetop-0.10.1.apk",
    "size": 82016539,
    "sha256": "36ed81473dbbdec04195de95438f7e5c861367035561fb8d29c2ecdcb5884afc",
    "notes": [
      "Fixed: with Walk on top of windows on, Claude could get stuck in mid-air on a window hidden behind a maximized one (for example after you dragged it up and let go). Maximized and fullscreen windows now hide what's behind them.",
      "Only windows in front of the one Claude stands on block its way now."
    ]
  },
  {
    "version": "0.10.0",
    "date": "2026-11-09",
    "file": "https://github.com/benceandrastoth-ply/claudetop/releases/download/v0.10.0/claudetop-Setup-0.10.0.exe",
    "linux": {
      "appimage": "https://github.com/benceandrastoth-ply/claudetop/releases/download/v0.10.0/claudetop-0.10.0-x86_64.AppImage",
      "deb": "https://github.com/benceandrastoth-ply/claudetop/releases/download/v0.10.0/claudetop-0.10.0-amd64.deb",
      "arch": "https://github.com/benceandrastoth-ply/claudetop/releases/download/v0.10.0/claudetop-0.10.0-x86_64.pkg.tar.xz"
    },
    "android": "https://github.com/benceandrastoth-ply/claudetop/releases/download/v0.10.0/claudetop-0.10.0.apk",
    "size": 82015929,
    "sha256": "2218aa8e425e959c2d918fd2de234d2fe35bfbf4e16d43d7978d79706d710829",
    "notes": [
      "New: Walk on top of windows (right-click menu). Claude gets the whole screen, jumps up onto windows that aren't maximized, walks along their tops, rides along when you drag one and falls off the edge.",
      "Hyprland support: claudetop floats and pins itself on every workspace without a border, stands on a bottom bar like waybar, and sees Wayland apps, so it knows when you're in your terminal and Lock-in mode works in any browser.",
      "With no taskbar or panel, Claude stands on the bottom edge of the screen.",
      "If Electron is set to run on Wayland, claudetop restarts itself through XWayland, which it needs."
    ]
  },
  {
    "version": "0.9.1",
    "date": "2026-11-08",
    "file": "https://github.com/benceandrastoth-ply/claudetop/releases/download/v0.9.1/claudetop-Setup-0.9.1.exe",
    "linux": {
      "appimage": "https://github.com/benceandrastoth-ply/claudetop/releases/download/v0.9.1/claudetop-0.9.1-x86_64.AppImage",
      "deb": "https://github.com/benceandrastoth-ply/claudetop/releases/download/v0.9.1/claudetop-0.9.1-amd64.deb",
      "arch": "https://github.com/benceandrastoth-ply/claudetop/releases/download/v0.9.1/claudetop-0.9.1-x86_64.pkg.tar.xz"
    },
    "android": "https://github.com/benceandrastoth-ply/claudetop/releases/download/v0.9.1/claudetop-0.9.1.apk",
    "size": 82007918,
    "sha256": "b9d9f26f2fd0ba04f384fea4d375fb1b3d445cb31b0625964d5de256c7c0bb8d",
    "notes": [
      "New: an Arch Linux package (claudetop-0.9.1-x86_64.pkg.tar.xz). Install it with sudo pacman -U, and see the Linux guide on the site for the steps.",
      "On Linux, the first launch now gives the install command for missing extra tools in your distribution's terms (apt, pacman or dnf)."
    ]
  },
  {
    "version": "0.9.0",
    "date": "2026-11-02",
    "file": "https://github.com/benceandrastoth-ply/claudetop/releases/download/v0.9.0/claudetop-Setup-0.9.0.exe",
    "linux": {
      "appimage": "https://github.com/benceandrastoth-ply/claudetop/releases/download/v0.9.0/claudetop-0.9.0-x86_64.AppImage",
      "deb": "https://github.com/benceandrastoth-ply/claudetop/releases/download/v0.9.0/claudetop-0.9.0-amd64.deb"
    },
    "android": "https://github.com/benceandrastoth-ply/claudetop/releases/download/v0.9.0/claudetop-0.9.0.apk",
    "size": 82007655,
    "sha256": "6fd30354ff3771c73535291943c8845c4dd79b2eabb68aed3e9e3b787b7b1e76",
    "notes": [
      "New: claudetop for Android. The little Claude floats along the bottom of your phone's screen and follows Claude Code on your PC over your Wi-Fi.",
      "Your phone gets a notification when Claude Code needs you or is done while you're away from the PC.",
      "On the PC, pair a phone from the right-click menu: Android phone, then Pair a phone."
    ]
  },
  {
    "version": "0.8.3",
    "date": "2026-10-25",
    "file": "https://github.com/benceandrastoth-ply/claudetop/releases/download/v0.8.3/claudetop-Setup-0.8.3.exe",
    "linux": {
      "appimage": "https://github.com/benceandrastoth-ply/claudetop/releases/download/v0.8.3/claudetop-0.8.3-x86_64.AppImage",
      "deb": "https://github.com/benceandrastoth-ply/claudetop/releases/download/v0.8.3/claudetop-0.8.3-amd64.deb"
    },
    "size": 82004619,
    "sha256": "05dec23629000fcb1f84f1189446dfac65298d040160bf3a369f717b3c798741",
    "notes": [
      "The extra Claudes for your other sessions now each wear a hat of their own. Scroll over one to change it.",
      "A chef has something to say when Agent 47 shows up in his chef disguise."
    ]
  },
  {
    "version": "0.8.2",
    "date": "2026-10-25",
    "file": "https://github.com/benceandrastoth-ply/claudetop/releases/download/v0.8.2/claudetop-Setup-0.8.2.exe",
    "linux": {
      "appimage": "https://github.com/benceandrastoth-ply/claudetop/releases/download/v0.8.2/claudetop-0.8.2-x86_64.AppImage",
      "deb": "https://github.com/benceandrastoth-ply/claudetop/releases/download/v0.8.2/claudetop-0.8.2-amd64.deb"
    },
    "size": 82004145,
    "sha256": "54d44232fb35d5ead8e50116f289d95f1acd21db951ac03700b04e85d66650da",
    "notes": [
      "Double-click Claude to pet it (but don't click ten times in a row).",
      "Scroll over Claude to change hats.",
      "Snooze sounds for an hour from the menu, and see your record day under the daily recap.",
      "While resting, Claude now reads the paper, juggles or snores now and then.",
      "Claude starts where it last stood."
    ]
  },
  {
    "version": "0.8.1",
    "date": "2026-10-25",
    "file": "https://github.com/benceandrastoth-ply/claudetop/releases/download/v0.8.1/claudetop-Setup-0.8.1.exe",
    "linux": {
      "appimage": "https://github.com/benceandrastoth-ply/claudetop/releases/download/v0.8.1/claudetop-0.8.1-x86_64.AppImage",
      "deb": "https://github.com/benceandrastoth-ply/claudetop/releases/download/v0.8.1/claudetop-0.8.1-amd64.deb"
    },
    "size": 82002249,
    "sha256": "a5403e33a6a4dd4a747c7fa4cda7853699104b20e59758181ab5e8b4f31714bd",
    "notes": [
      "Redrawn cowboy hat, pirate hat (with bandana and eyepatch), astronaut helmet (with visor and suit) and ninja hood."
    ]
  },
  {
    "version": "0.8.0",
    "date": "2026-10-25",
    "file": "https://github.com/benceandrastoth-ply/claudetop/releases/download/v0.8.0/claudetop-Setup-0.8.0.exe",
    "linux": {
      "appimage": "https://github.com/benceandrastoth-ply/claudetop/releases/download/v0.8.0/claudetop-0.8.0-x86_64.AppImage",
      "deb": "https://github.com/benceandrastoth-ply/claudetop/releases/download/v0.8.0/claudetop-0.8.0-amd64.deb"
    },
    "size": 82001911,
    "sha256": "b3ab13784bd29b3ab86a9a0c177739b28a74260813a40e0adabd4177daa16f31",
    "notes": [
      "Seven new hats, each with its own way of getting around and its own lock-in move: cowboy (horse, lasso), wizard (teleport, frog), pirate (boat, cannon), astronaut (low gravity, jetpack), ninja (dash, throwing star), crown (royal walk, a guard), chef (meatball, pie)."
    ]
  },
  {
    "version": "0.7.0",
    "date": "2026-10-25",
    "file": "https://github.com/benceandrastoth-ply/claudetop/releases/download/v0.7.0/claudetop-Setup-0.7.0.exe",
    "linux": {
      "appimage": "https://github.com/benceandrastoth-ply/claudetop/releases/download/v0.7.0/claudetop-0.7.0-x86_64.AppImage",
      "deb": "https://github.com/benceandrastoth-ply/claudetop/releases/download/v0.7.0/claudetop-0.7.0-amd64.deb"
    },
    "size": 81996262,
    "sha256": "78ead2b570b4699bdd3c31dbdc9f5309a3a26fee9e62625ade5d8f0bd2e52355",
    "notes": [
      "Sounds: a jingle when work is done, a ping when Claude Code needs you.",
      "Do not disturb: switch it on yourself, or it turns on by itself while you're on a call.",
      "Daily recap in the tray, and achievements (some of them hidden).",
      "Late at night Claude wears a nightcap and tells you to go to bed. Set your birthday for a party.",
      "You can pick Claude up, drop it, or throw it.",
      "Hitman: 47 cheers you on while you play and takes a bow when you quit."
    ]
  },
  {
    "version": "0.6.0",
    "date": "2026-10-25",
    "file": "https://github.com/benceandrastoth-ply/claudetop/releases/download/v0.6.0/claudetop-Setup-0.6.0.exe",
    "linux": {
      "appimage": "https://github.com/benceandrastoth-ply/claudetop/releases/download/v0.6.0/claudetop-0.6.0-x86_64.AppImage",
      "deb": "https://github.com/benceandrastoth-ply/claudetop/releases/download/v0.6.0/claudetop-0.6.0-amd64.deb"
    },
    "size": 81990493,
    "sha256": "d4b9aa25ceee8f16a5d9f524c5d0a3bebce06e053b5a4dffbf1818b24dfa46b6",
    "notes": [
      "Start any Hitman game and Claude suits up as Agent 47. Quit it and the usual hat comes back (right-click menu to turn off).",
      "Agent 47 now joins in on seasonal hats too."
    ]
  },
  {
    "version": "0.5.0",
    "date": "2026-10-25",
    "file": "https://github.com/benceandrastoth-ply/claudetop/releases/download/v0.5.0/claudetop-Setup-0.5.0.exe",
    "linux": {
      "appimage": "https://github.com/benceandrastoth-ply/claudetop/releases/download/v0.5.0/claudetop-0.5.0-x86_64.AppImage",
      "deb": "https://github.com/benceandrastoth-ply/claudetop/releases/download/v0.5.0/claudetop-0.5.0-amd64.deb"
    },
    "size": 81989823,
    "sha256": "0a6405eab7c8ea9f26d3cc3afb2e49d9bd820bf98d7eb6ee70132bb379af0d08",
    "notes": [
      "Click the little Claude to jump straight to its Claude Code window.",
      "Running several sessions? Each one gets its own little Claude, in its own colour.",
      "Claude holds a magnifying glass, pencil, terminal or book depending on what Claude Code is doing. Long tasks get a coffee, very long ones a sleeping bag.",
      "Game mode: Claude hides on the screen of a fullscreen game, and plays along on your other screen.",
      "Three failed attempts in a row? Claude flips a table.",
      "Seasonal surprises, some of them Hungarian.",
      "Agent 47: disguises, and a mission rating after every job.",
      "Fix: status updates could occasionally get lost on Windows."
    ]
  },
  {
    "version": "0.4.0",
    "date": "2026-10-25",
    "file": "https://github.com/benceandrastoth-ply/claudetop/releases/download/v0.4.0/claudetop-Setup-0.4.0.exe",
    "linux": {
      "appimage": "https://github.com/benceandrastoth-ply/claudetop/releases/download/v0.4.0/claudetop-0.4.0-x86_64.AppImage",
      "deb": "https://github.com/benceandrastoth-ply/claudetop/releases/download/v0.4.0/claudetop-0.4.0-amd64.deb"
    },
    "size": 81980229,
    "sha256": "e0831f4404f5992f8cc65dd6e1f13f8ef36df174881f7a9a15699fc3a76e0a6b",
    "notes": [
      "The propeller lock-in now ends in a proper crash: Claude tumbles down, lands flat, and the hat flutters down onto its head.",
      "Open ChatGPT, Gemini or another AI and Claude cries for a few seconds (right-click menu to turn off).",
      "New state: Tokens are back. When your usage limit resets, Claude lights up again. Hover while out of credits to see when."
    ]
  },
  {
    "version": "0.3.0",
    "date": "2026-10-25",
    "file": "https://github.com/benceandrastoth-ply/claudetop/releases/download/v0.3.0/claudetop-Setup-0.3.0.exe",
    "linux": {
      "appimage": "https://github.com/benceandrastoth-ply/claudetop/releases/download/v0.3.0/claudetop-0.3.0-x86_64.AppImage",
      "deb": "https://github.com/benceandrastoth-ply/claudetop/releases/download/v0.3.0/claudetop-0.3.0-amd64.deb"
    },
    "size": 81977069,
    "sha256": "81646fe03adc3bd408e853d00d80cf80d5f2b20c9a668bfc4626bed7c075aca2",
    "notes": [
      "Now on Linux: AppImage and .deb.",
      "Runs under WSL too."
    ]
  },
  {
    "version": "0.2.1",
    "date": "2026-10-25",
    "file": "https://github.com/benceandrastoth-ply/claudetop/releases/download/v0.2.1/claudetop-Setup-0.2.1.exe",
    "size": 81972124,
    "sha256": "d41ddf53d5a5e1fdbe6cb6c2ebd825efa57cd6b9181c4822eac8d6270a180ecb",
    "notes": [
      "Agent 47 can be picked while installing.",
      "He does not panic. Ever."
    ]
  },
  {
    "version": "0.2.0",
    "date": "2026-10-25",
    "notes": [
      "Agent 47 has arrived.",
      "The miner learned to check before he jumps."
    ]
  },
  {
    "version": "0.1.9",
    "date": "2026-10-25",
    "notes": [
      "New hat: the miner's helmet. He doesn't walk much."
    ]
  },
  {
    "version": "0.1.8",
    "date": "2026-10-25",
    "notes": [
      "Claude watches videos with you now. Mostly."
    ]
  },
  {
    "version": "0.1.7",
    "date": "2026-10-25",
    "notes": [
      "Roam across all your screens.",
      "The propeller has a weakness."
    ]
  },
  {
    "version": "0.1.6",
    "date": "2026-10-25",
    "notes": [
      "Better aim.",
      "Hat changes and screen changes are animated.",
      "Fixed a jump while fetching a hat."
    ]
  },
  {
    "version": "0.1.5",
    "date": "2026-10-25",
    "notes": [
      "Every hat handles lock-in its own way.",
      "YouTube Music counts as music.",
      "Hops between monitors."
    ]
  },
  {
    "version": "0.1.4",
    "date": "2026-10-25",
    "notes": [
      "Propeller beanie.",
      "Music makes it move."
    ]
  },
  {
    "version": "0.1.3",
    "date": "2026-10-25",
    "notes": [
      "Panic mode.",
      "Hard hat."
    ]
  },
  {
    "version": "0.1.2",
    "date": "2026-10-25",
    "notes": [
      "Lock-in mode."
    ]
  },
  {
    "version": "0.1.1",
    "date": "2026-10-25",
    "notes": [
      "Pick which monitor it lives on."
    ]
  },
  {
    "version": "0.1.0",
    "date": "2026-10-25",
    "notes": [
      "First release."
    ]
  }
];
