# Leo - desktop pet

    npm ci
    npm start

Right-click Leo (or the tray icon): follow my mouse, play, run, jump, sleep, stretch, size, reaction distance, start at login, quit.

## Build packages

- Windows x64 installer (build on Windows): `npm run dist`
  - Output: `dist/Leo-Setup-1.0.0-Windows-x64.exe`
- Linux x64 AppImage (build independently): `npm run dist:linux:appimage`
  - Output: `dist/appimage/Leo-1.0.0-Linux-x64.AppImage`
- Linux x64 DEB (build independently): `npm run dist:linux:deb`
  - Output: `dist/deb/Leo-1.0.0-Linux-x64.deb`
- Run both Linux builds in sequence: `npm run dist:linux`
- Artifact names use the version in `package.json`. RPM is not included in the 1.0.0 release.

Linux packages use `assets/icon.png`. App data (settings, memory, and logs) remains in Electron's per-user `userData` directory and is not stored in the install directory or removed by these package configurations.

## Continuous integration and releases

The workflow in `.github/workflows/build-release.yml` installs from `package-lock.json` with `npm ci`, runs `npm test`, and builds on native Windows and Linux x64 runners. AppImage and DEB are built in separate steps and both exact output files are checked before upload. A manual workflow run uploads build artifacts. Pushing a version tag such as `v1.0.0` additionally publishes the Windows installer and Linux packages to that GitHub Release; the repository must allow GitHub Actions to create releases. To sign Windows builds, set the Actions secrets `WINDOWS_CERTIFICATE` (PFX data or URL) and `WINDOWS_CERTIFICATE_PASSWORD`; without them, the installer is unsigned.

## Launch at login

Tray icon (or right-click Leo) -> **Launch Leo at Windows Startup** or **Launch Leo at System Startup** (tick = on). The preference is saved in `leo-settings.json`.

The setting is available in packaged installs only. On Windows, `npm run dist` builds the NSIS installer; the first run of the installed app enables startup by default. On Linux, Leo writes a per-user XDG autostart entry under `~/.config/autostart`; the first packaged run enables it by default. In development (`npm start`) startup registration is disabled.

On Wayland, desktop restrictions can prevent global cursor tracking, reliable window positioning, and multi-monitor overlay behavior. Leo warns when it detects Wayland; use an X11 session for full desktop-pet behavior. System-tray availability also depends on the desktop environment; Leo logs tray initialization failures and remains available through the pet's right-click menu.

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
