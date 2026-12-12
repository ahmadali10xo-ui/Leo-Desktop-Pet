const { createStartup } = require('../startup.js');
const fs = require('fs');
const os = require('os');
const path = require('path');
let fails = [], logs = [];
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails.push(m); };

// Linux XDG autostart entry uses the installed executable/AppImage and leaves app data alone.
const linuxRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'leo-linux-startup-'));
const priorAppImage = process.env.APPIMAGE;
process.env.APPIMAGE = '/tmp/Leo Pet.AppImage';
let linuxPref = null;
const linuxApp = { isPackaged: true, getPath: () => linuxRoot };
const linuxStartup = createStartup({
  app: linuxApp,
  getPref: () => linuxPref,
  setPref: value => { linuxPref = value; },
  log: message => logs.push(message),
  platform: 'linux'
});
const linuxEntry = path.join(linuxRoot, 'autostart', 'leo.desktop');
const userMemory = path.join(linuxRoot, 'leo-memory.json');
fs.writeFileSync(userMemory, '{"interactions":7}');
ok(linuxStartup.supported(), 'supported in packaged Linux app');
linuxStartup.reconcile();
ok(linuxPref === true && linuxStartup.isEnabled(), 'Linux first run enables and verifies XDG autostart');
ok(fs.readFileSync(linuxEntry, 'utf8').includes('Exec="/tmp/Leo Pet.AppImage" --autostart'), 'Linux entry quotes AppImage path with spaces');
process.env.APPIMAGE = '/tmp/Leo 50% Pet.AppImage';
ok(linuxStartup.set(true).ok && fs.readFileSync(linuxEntry, 'utf8').includes('Exec="/tmp/Leo 50%% Pet.AppImage" --autostart'), 'Linux entry escapes percent field codes in AppImage paths');
ok(linuxStartup.set(false).ok && !fs.existsSync(linuxEntry), 'Linux autostart can be disabled');
linuxStartup.reconcile();
ok(!linuxStartup.isEnabled() && !fs.existsSync(linuxEntry), 'Linux restart preserves the disabled preference');
ok(fs.readFileSync(userMemory, 'utf8') === '{"interactions":7}', 'disabling autostart leaves user memory intact');
ok(!createStartup({
  app: { isPackaged: false, getPath: () => linuxRoot },
  getPref: () => null,
  setPref: () => {},
  log: message => logs.push(message),
  platform: 'linux'
}).supported(), 'Linux development mode does not register autostart');
if (priorAppImage === undefined) delete process.env.APPIMAGE;
else process.env.APPIMAGE = priorAppImage;
fs.rmSync(linuxRoot, { recursive: true, force: true });

// fake Windows registry-backed app
function fakeApp({ packaged = true, throwOnSet = false, ignoreSet = false, taskMgrDisabled = false } = {}) {
  const st = { reg: null, calls: [] };
  return { st, isPackaged: packaged,
    setLoginItemSettings(o) { st.calls.push(['set', o]); if (throwOnSet) throw new Error('registry access denied'); if (ignoreSet) return; st.reg = o.openAtLogin ? { path: o.path, args: o.args, name: o.name } : null; },
    getLoginItemSettings(o) { st.calls.push(['get', o]); const match = st.reg && st.reg.path === o.path && st.reg.name === o.name && JSON.stringify(st.reg.args) === JSON.stringify(o.args);
      return { openAtLogin: !!match, executableWillLaunchAtLogin: match ? !taskMgrDisabled : false }; } };
}
Object.defineProperty(process, 'platform', { value: 'win32' });
let pref = null; const mk = (app) => createStartup({ app, getPref: () => pref, setPref: v => { pref = v; }, log: m => logs.push(m) });

let app = fakeApp(); let s = mk(app);
ok(s.supported(), 'supported in packaged Windows app');
s.reconcile(); ok(pref === true && s.isEnabled(), 'first run of installed app: enabled by default and saved');
ok(app.st.reg.args[0] === '--autostart' && app.st.reg.name === 'Leo', 'registers name "Leo" with --autostart');
ok(s.set(false).ok && !s.isEnabled() && pref === false && app.st.reg === null, 'user can disable: registry cleared, preference saved false');
ok(s.set(true).ok && s.isEnabled() && pref === true, 'user can re-enable');
// persistence across restarts: new process, same saved pref + registry
let s2 = mk(app); s2.reconcile(); ok(s2.isEnabled() && pref === true, 'restart keeps it enabled');
// stale registration repaired (e.g. app moved/updated -> registry lost)
app.st.reg = null; s2.reconcile(); ok(s2.isEnabled(), 'pref=true but registry missing -> repaired on launch');
// pref false but stale entry present -> removed
pref = false; app.st.reg = { path: process.execPath, args: ['--autostart'], name: 'Leo' }; s2.reconcile(); ok(!s2.isEnabled() && app.st.reg === null, 'pref=false with stale entry -> removed');
// disabled in Task Manager
pref = true; app = fakeApp({ taskMgrDisabled: true }); s = mk(app); app.st.reg = { path: process.execPath, args: ['--autostart'], name: 'Leo' };
ok(!s.isEnabled(), 'disabled in Task Manager is shown as off');
// failures are reported, not thrown
pref = null; app = fakeApp({ throwOnSet: true }); s = mk(app); let r; try { r = s.set(true); } catch (e) { r = 'THREW'; }
ok(r && r.ok === false && r.reason === 'error' && pref === null, 'set() throwing -> {ok:false}, preference NOT changed');
app = fakeApp({ ignoreSet: true }); s = mk(app); r = s.set(true); ok(r.ok === false && r.reason === 'verify-failed' && pref === null, 'silent no-op detected by read-back');
// dev mode never registers electron.exe
app = fakeApp({ packaged: false }); s = mk(app); s.reconcile(); r = s.set(true);
ok(!s.supported() && !r.ok && app.st.calls.length === 0, 'npm start (unpackaged): nothing registered');
// portable build uses the real exe path
process.env.PORTABLE_EXECUTABLE_FILE = 'C:\\Users\\me\\Leo-portable.exe'; app = fakeApp(); s = mk(app); pref = null; s.reconcile();
ok(app.st.reg && app.st.reg.path === 'C:\\Users\\me\\Leo-portable.exe', 'portable build registers PORTABLE_EXECUTABLE_FILE');
console.log(fails.length ? 'FAILS: ' + fails.length : 'ALL STARTUP CHECKS PASSED');
if (fails.length) process.exitCode = 1;
