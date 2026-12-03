# Leo - desktop pet

    npm install
    npm start

Right-click Leo (or the tray icon): follow my mouse, play, run, jump, sleep, stretch, size, reaction distance, start at login, quit.

## Build packages

- Windows installer: `npm run dist`
- Linux packages: `npm run dist:linux` (AppImage, DEB, and RPM; AppImage is recommended for sharing across distributions)

Linux packages use `assets/icon.png`. App data (settings, memory, and logs) remains in Electron's per-user `userData` directory and is not stored in the install directory or removed by these package configurations.

## Launch at login

Tray icon (or right-click Leo) -> **Launch Leo at Windows Startup** or **Launch Leo at System Startup** (tick = on). The preference is saved in `leo-settings.json`.

The setting is available in packaged installs only. On Windows, `npm run dist` builds the NSIS installer; the first run of the installed app enables startup by default. On Linux, Leo writes a per-user XDG autostart entry under `~/.config/autostart`; the first packaged run enables it by default. In development (`npm start`) startup registration is disabled.

On Wayland, desktop restrictions can prevent global cursor tracking, reliable window positioning, and multi-monitor overlay behavior. Leo warns when it detects Wayland; use an X11 session for full desktop-pet behavior. System-tray availability also depends on the desktop environment.

Logs are in `leo.log` inside Electron's `userData` directory (on Windows, `%APPDATA%\Leo`).

## Files
- `main.js`      - one transparent click-through overlay per monitor, tray/menu, main loop, mouse-capture switching
- `brain.js`     - all behaviour: states, global-cursor tracking, proximity/hover, click reactions, cooldowns, multi-monitor movement
- `renderer.js`  - per-monitor view: draws Leo, head tracking, forwards raw pointer events
- `startup.js`   - launch-at-login (verified Windows and XDG autostart, installed app only)
- `preload.js`, `index.html`, `style.css`, `build/installer.nsh` (uninstall cleanup)
- `assets/`      - sprite sheet, generated atlas (`tools/build-atlas.py`), tray icon
- `tools/simulate.js`, `tools/startup-test.js` - behavior and startup tests (`npm test`)

Tuning: `CFG` at the top of `brain.js` (speeds, interaction radius, cooldown-related timings).
