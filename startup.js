'use strict';
const fs = require('fs');
const path = require('path');

/* Launch-at-login for Leo.
 * Windows uses app.setLoginItemSettings(); Linux uses the per-user XDG autostart directory.
 * Registration is restricted to packaged apps and every change is read back and verified.
 */
const NAME = 'Leo';

function createStartup({ app, getPref, setPref, log, platform = process.platform }) {
  const isLinux = () => platform === 'linux';
  const supported = () =>
    app.isPackaged && (platform === 'win32' || isLinux());
  // Portable builds run from a temp folder; PORTABLE_EXECUTABLE_FILE is the real .exe to register.
  const opts = () => ({ name: NAME, path: process.env.PORTABLE_EXECUTABLE_FILE || process.execPath, args: ['--autostart'] });

  function linuxEntryPath() {
    return path.join(app.getPath('appData'), 'autostart', 'leo.desktop');
  }

  function linuxEntryContents() {
    const executable = process.env.APPIMAGE || process.execPath;
    const quotedExecutable = '"' +
      executable.replace(/(["\\`$])/g, '\\$1').replace(/%/g, '%%') +
      '"';

    return [
      '[Desktop Entry]',
      'Type=Application',
      'Name=Leo',
      'Comment=Start Leo Desktop Pet',
      'Exec=' + quotedExecutable + ' --autostart',
      'Terminal=false',
      'X-GNOME-Autostart-enabled=true',
      ''
    ].join('\n');
  }

  function readLinux() {
    try {
      const registered =
        fs.readFileSync(linuxEntryPath(), 'utf8') === linuxEntryContents();
      return { registered, willLaunch: registered };
    } catch (e) {
      if (e.code !== 'ENOENT') {
        log('startup: Linux read failed: ' + e.message);
      }
      return { registered: false, willLaunch: false };
    }
  }

  function setLinux(enabled) {
    try {
      const entry = linuxEntryPath();

      if (enabled) {
        fs.mkdirSync(path.dirname(entry), { recursive: true });
        const temp = entry + '.' + process.pid + '.tmp';
        fs.writeFileSync(temp, linuxEntryContents(), { mode: 0o644 });
        fs.renameSync(temp, entry);
      } else {
        try {
          fs.unlinkSync(entry);
        } catch (e) {
          if (e.code !== 'ENOENT') throw e;
        }
      }
    } catch (e) {
      log('startup: Linux set(' + enabled + ') failed: ' + e.message);
      return { ok: false, reason: 'error', error: e.message };
    }

    const r = readLinux();
    const ok = enabled ? r.registered : !r.registered;
    if (!ok) {
      log('startup: Linux set(' + enabled + ') did not stick');
      return { ok: false, reason: 'verify-failed' };
    }

    setPref(!!enabled);
    log('startup: Linux ' + (enabled ? 'enabled' : 'disabled'));
    return { ok: true };
  }

  function read() {
    if (isLinux()) return readLinux();

    try {
      const s = app.getLoginItemSettings(opts());
      return { registered: !!s.openAtLogin, willLaunch: s.executableWillLaunchAtLogin !== false };
    } catch (e) {
      log('startup: read failed: ' + e.message);
      return { registered: false, willLaunch: false };
    }
  }

  // "On" means registered AND not switched off in Task Manager > Startup apps.
  function isEnabled() {
    if (!supported()) return false;
    const r = read();
    return r.registered && r.willLaunch;
  }

  function set(enabled) {
    if (!supported()) return { ok: false, reason: 'not-installed' };
    if (isLinux()) return setLinux(enabled);

    try {
      app.setLoginItemSettings({ openAtLogin: !!enabled, enabled: !!enabled, ...opts() });
    } catch (e) {
      log('startup: set(' + enabled + ') threw: ' + e.message);
      return { ok: false, reason: 'error', error: e.message };
    }
    const r = read();
    const ok = enabled ? (r.registered && r.willLaunch) : !r.registered;
    if (!ok) { log('startup: set(' + enabled + ') did not stick: ' + JSON.stringify(r)); return { ok: false, reason: 'verify-failed' }; }
    setPref(!!enabled);
    log('startup: ' + (enabled ? 'enabled' : 'disabled'));
    return { ok: true };
  }

  // Run at every launch: first run of the installed app turns it on (default), later runs repair
  // a registration that went stale (app moved/updated) or remove one the user switched off.
  function reconcile() {
    if (!supported()) return;
    const pref = getPref();
    if (pref === null || pref === undefined) { set(true); return; }
    const r = read();
    if (pref && !r.registered) set(true);
    else if (!pref && r.registered) set(false);
  }

  return { supported, isEnabled, set, reconcile };
}

module.exports = { createStartup, NAME };
