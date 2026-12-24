# Changelog

## [0.10.2] - 2026-12-21
### Added
- Multi-agent hook and watcher support for Antigravity, Qwen Code, DeepSeek Harness (`dsh`), Hermes Agent, and Bionic alongside Claude Code (`hooks/report.js`, `hooks/dsh-plugin.mjs`, `hooks/hermes-plugin/`, `hooks/bionic-watch.js`, `src/hooks-setup.js`).
- Four-edge spider walk mode (`Walk on all four edges (spider)` in the right-click menu) so Claude crawls up the screen edges and across the ceiling with corner rotations and edge-aligned bubbles, shadows, and music notes.
- External desktop video player detection (VLC, mpv, media players) using Windows SMTC `PlaybackType` and WASAPI audio probing (`src/focus-watch.ps1`) to separate video playback from music.
- Android release build workflow (`.github/workflows/android.yml`) alongside Linux and Windows installers.

### Changed
- Listening to music (`dancing`) keeps Claude walking and climbing along all four edges when spider walk is enabled (or across the floor), dropping down to stay stationary at the bottom only while watching TV/movies.
- Updated installer prompts, tray status, and session labels to cover all detected AI agents.
- Reduced RAM, CPU, and disk footprint: lightweight precompiled C# Windows watcher (`src/focus-watch.cs`, falling back to `focus-watch.ps1`), on-demand Bionic watcher spawning only while Bionic runs, Electron in-process GPU & low-heap settings, smart idle tick pacing / throttled winter snow, and `en-US`-only packaged locales (`scripts/slim-pack.js`).

### Fixed
- Windows auto-hide taskbar tracking (`Taskbar::Snapshot`) across mixed-DPI multi-monitor setups (`DISPLAY1`/`DISPLAY2`) and fullscreen states (`QUNS=5`) so Claude rises and lowers smoothly with the taskbar.

## [0.10.1] - 2026-11-09
- Fixed: with Walk on top of windows on, Claude could get stuck in mid-air on a window hidden behind a maximized one. Maximized and fullscreen windows now hide what's behind them.
- Only windows in front of the one Claude stands on block its way now.

## [0.10.0] - 2026-11-09
- New: Walk on top of windows (right-click menu). Claude jumps up onto non-maximized windows, walks along their tops, rides along when you drag one, and falls off the edge.
- Hyprland support: floats and pins on every workspace, stands on a bottom bar like waybar, sees Wayland apps, and falls back through XWayland if needed.
- With no taskbar or panel, Claude stands on the bottom edge of the screen.

## [0.9.1] - 2026-11-08
- New: Arch Linux package (`claudetop-0.9.1-x86_64.pkg.tar.xz`).
- First launch lists install commands tailored for `apt`, `pacman`, or `dnf`.

## [0.9.0] - 2026-11-02
- New: `claudetop` companion Android app (`claudetop-0.9.0.apk`) over Wi-Fi with notifications when Claude needs you or is done.

## [0.8.3] - 2026-10-25
- Buddy Claudes each wear a hat of their own (scroll to change); chef Claude reacts to Agent 47 in chef disguise.

## [0.8.2] - 2026-10-25
- Double-click to pet Claude, scroll to change hats, snooze sounds for an hour, record day recap, idle resting animations, and saved last position.

## [0.8.1] - 2026-10-25
- Redrawn cowboy, pirate, astronaut, and ninja hats.

## [0.8.0] - 2026-10-25
- Seven new hats with custom travel and lock-in moves (cowboy, wizard, pirate, astronaut, ninja, crown, chef).

## [0.7.0] - 2026-10-25
- 8-bit sounds, Do Not Disturb (manual + mic detection), daily recap, achievements, night owl, birthday party, drag/throw physics, and Hitman cheers/bow.

## [0.6.0] - 2026-10-25
- Automatic Agent 47 suit while Hitman runs + seasonal hats.

## [0.5.0] - 2026-10-25
- Click to jump to session, multi-session buddy Claudes, tool props/coffee/sleeping bag, Game mode, rage quit table flip, seasonal surprises, Agent 47 disguises & rating, and Windows status-update fix.

## [0.4.0] - 2026-10-25
- Propeller lock-in crash, Cry on other AI tools, and Tokens are back state.

## [0.3.0] - 2026-10-25
- Added Linux AppImage and `.deb` packages + WSL support.

## [0.2.1] - 2026-10-25
- Installer option for Agent 47; Agent 47 never panics.

## [0.2.0] - 2026-10-25
- Agent 47 arrived; miner checks before jumping.

## [0.1.9] - 2026-10-25
- Miner helmet hat (digs instead of walking long trips).

## [0.1.8] - 2026-10-25
- Watch TV when videos play.

## [0.1.7] - 2026-10-25
- Roam across all screens; propeller weakness.

## [0.1.6] - 2026-10-25
- Better aim, animated hat/screen transitions, and jump fix.

## [0.1.5] - 2026-10-25
- Hat-specific lock-in moves, YouTube Music detection, and multi-monitor hops.

## [0.1.4] - 2026-10-25
- Propeller beanie and music dancing.

## [0.1.3] - 2026-10-25
- Panic mode and Hard hat.

## [0.1.2] - 2026-10-25
- Lock-in mode.

## [0.1.1] - 2026-10-25
- Monitor selector.

## [0.1.0] - 2026-10-25
- Initial release.
