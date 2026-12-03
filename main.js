
'use strict';

const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  Notification,
  ipcMain,
  screen,
  nativeImage
} = require('electron');

const path = require('path');
const fs = require('fs');
const { performance } = require('perf_hooks');
const { createStartup } = require('./startup.js');
const atlas = require('./assets/leo-atlas.js');
const { createBrain } = require('./brain.js');

// ---- Persisted settings ----------------------------------------------------

const SETTINGS_FILE = () =>
  path.join(app.getPath('userData'), 'leo-settings.json');

const MEMORY_FILE = () =>
  path.join(app.getPath('userData'), 'leo-memory.json');

const settings = {
  scale: 0.8,
  follow: false,
  radius: 180,
  startup: null
};

const defaultMemory = {
  version: 1,
  interactions: 0,
  plays: 0,
  explorations: 0,
  jumps: 0,
  affection: 0,
  mood: 'curious',
  favoriteActivity: 'explore',
  createdAt: Date.now(),
  updatedAt: Date.now()
};

let leoMemory = { ...defaultMemory };
let memorySaveTimer = null;

function loadSettings() {
  try {
    Object.assign(
      settings,
      JSON.parse(fs.readFileSync(SETTINGS_FILE(), 'utf8'))
    );
  } catch (_) {}

  settings.scale = Math.min(
    1.5,
    Math.max(0.4, Number(settings.scale) || 0.8)
  );

  settings.radius = Math.min(
    600,
    Math.max(60, Number(settings.radius) || 180)
  );

  settings.follow = !!settings.follow;

  settings.startup =
    typeof settings.startup === 'boolean'
      ? settings.startup
      : null;
}

function saveSettings() {
  try {
    fs.writeFileSync(
      SETTINGS_FILE(),
      JSON.stringify(settings, null, 2)
    );
  } catch (e) {
    log('settings save failed: ' + (e && e.stack || e));
  }
}

function loadLeoMemory() {
  try {
    const saved = JSON.parse(
      fs.readFileSync(MEMORY_FILE(), 'utf8')
    );

    leoMemory = {
      ...defaultMemory,
      ...saved,
      version: 1
    };

    for (const key of [
      'interactions',
      'plays',
      'explorations',
      'jumps'
    ]) {
      const value = Number(leoMemory[key]);
      leoMemory[key] = Number.isFinite(value)
        ? Math.max(0, value)
        : 0;
    }

    leoMemory.affection = Math.min(
      100,
      Math.max(0, Number(leoMemory.affection) || 0)
    );

    if (typeof leoMemory.createdAt !== 'number') {
      leoMemory.createdAt = Date.now();
    }
  } catch (_) {
    leoMemory = { ...defaultMemory };
  }
}

function saveLeoMemory() {
  try {
    leoMemory.updatedAt = Date.now();

    const file = MEMORY_FILE();
    const temp = file + '.tmp';

    fs.writeFileSync(
      temp,
      JSON.stringify(leoMemory, null, 2),
      'utf8'
    );

    fs.renameSync(temp, file);
  } catch (e) {
    log('memory save failed: ' + (e && e.stack || e));
  }
}

function scheduleMemorySave(memory) {
  if (!memory || typeof memory !== 'object') return;

  leoMemory = {
    ...leoMemory,
    ...memory,
    version: 1
  };

  clearTimeout(memorySaveTimer);
  memorySaveTimer = setTimeout(saveLeoMemory, 1200);
}

// ---- Logging ---------------------------------------------------------------

function log(msg) {
  try {
    const f = path.join(app.getPath('userData'), 'leo.log');

    try {
      if (fs.statSync(f).size > 200000) {
        fs.renameSync(f, f + '.old');
      }
    } catch (_) {}

    fs.appendFileSync(
      f,
      new Date().toISOString() + ' ' + msg + '\n'
    );
  } catch (_) {}
}

process.on('uncaughtException', e => {
  log('uncaughtException: ' + (e && e.stack || e));
});

process.on('unhandledRejection', e => {
  log('unhandledRejection: ' + (e && e.stack || e));
});

const AUTOSTART = process.argv.includes('--autostart');

const startup = createStartup({
  app,
  log,
  getPref: () => settings.startup,
  setPref: v => {
    settings.startup = v;
    saveSettings();
  }
});

// ---- Single instance -------------------------------------------------------

const gotLock = app.requestSingleInstanceLock();

if (!gotLock) app.quit();

// ---- State -----------------------------------------------------------------

const views = new Map();

let brain = null;
let tray = null;
let loopTimer = null;
let syncTimer = null;
let topTimer = null;

let cursor = { x: 0, y: 0 };
let previousCursor = null;

let lastPointerAt = 0;
let dragCursorAtLastPointer = null;

// ---- Overlay windows -------------------------------------------------------

function overlayRect(d) {
  return {
    x: d.bounds.x,
    y: d.bounds.y,
    width: d.bounds.width,
    height: d.bounds.height - 1
  };
}

function setLeoAlwaysOnTop(win) {
  if (process.platform === 'linux') {
    win.setAlwaysOnTop(true);
  } else {
    win.setAlwaysOnTop(true, 'screen-saver');
  }
}

function fitWindow(win, rect, tries = 3) {
  win.setBounds(rect);

  const b = win.getBounds();

  if (
    tries > 1 &&
    (
      b.x !== rect.x ||
      b.y !== rect.y ||
      b.width !== rect.width ||
      b.height !== rect.height
    )
  ) {
    setTimeout(() => {
      if (!win.isDestroyed()) {
        fitWindow(win, rect, tries - 1);
      }
    }, 80);
  }
}

function createView(d) {
  const rect = overlayRect(d);

  const win = new BrowserWindow({
    ...rect,
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    hasShadow: false,
    alwaysOnTop: true,
    resizable: false,
    movable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    focusable: false,
    show: false,

    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
      spellcheck: false
    }
  });

  setLeoAlwaysOnTop(win);
  win.setIgnoreMouseEvents(true);

  win.loadFile(path.join(__dirname, 'index.html'));

  win.webContents.on('render-process-gone', (_e, details) => {
    log('overlay renderer gone: ' + details.reason);

    setTimeout(() => {
      if (!win.isDestroyed()) win.reload();
    }, 1000);
  });

  win.webContents.on('did-fail-load', (_e, code, desc) => {
    log('overlay failed to load: ' + desc);

    setTimeout(() => {
      if (!win.isDestroyed()) {
        win.loadFile(path.join(__dirname, 'index.html'));
      }
    }, 2000);
  });

  win.once('ready-to-show', () => {
    win.showInactive();
    fitWindow(win, rect);
  });

  const v = {
    id: d.id,
    win,
    bounds: rect,
    ignore: true,
    lastKey: '',
    visible: false
  };

  win.on('closed', () => {
    if (views.get(d.id) === v) {
      views.delete(d.id);
    }
  });

  views.set(d.id, v);
  fitWindow(win, rect);
}

function syncDisplays() {
  const ds = screen.getAllDisplays();

  for (const [id, v] of [...views]) {
    if (!ds.find(d => d.id === id)) {
      views.delete(id);

      if (!v.win.isDestroyed()) {
        v.win.destroy();
      }
    }
  }

  for (const d of ds) {
    const v = views.get(d.id);
    const rect = overlayRect(d);

    if (!v) {
      createView(d);
    } else {
      v.bounds = rect;
      v.lastKey = '';
      fitWindow(v.win, rect);
    }
  }

  if (brain) {
    brain.setDisplays(
      ds.map(d => ({
        id: d.id,
        bounds: d.bounds,
        workArea: d.workArea
      })),
      screen.getPrimaryDisplay().id
    );
  }
}

function scheduleSync() {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(syncDisplays, 250);
}

function send(v, channel, payload) {
  if (
    v.win &&
    !v.win.isDestroyed() &&
    !v.win.webContents.isDestroyed()
  ) {
    v.win.webContents.send(channel, payload);
  }
}

const overlaps = (r, b) =>
  b.x0 < r.x + r.width &&
  b.x1 > r.x &&
  b.y0 < r.y + r.height &&
  b.y1 > r.y;

// ---- Main loop -------------------------------------------------------------

function loop() {
  let delay = 100;

  try {
    delay = loopBody();
  } catch (e) {
    log('loop error: ' + (e && e.stack || e));
  }

  loopTimer = setTimeout(loop, delay);
}

function loopBody() {
  cursor = screen.getCursorScreenPoint();

  const cursorMoved =
    !previousCursor ||
    cursor.x !== previousCursor.x ||
    cursor.y !== previousCursor.y;

  previousCursor = {
    x: cursor.x,
    y: cursor.y
  };

  brain.tick();

  const under = screen.getDisplayNearestPoint(cursor).id;
  const dragging = brain.isDragging();
  const pressing = brain.isPressing();

  for (const v of views.values()) {
    const want =
      dragging ||
      pressing ||
      (brain.isHover() && v.id === under);

    if (v.ignore === want) {
      v.ignore = !want;

      if (!v.win.isDestroyed()) {
        v.win.setIgnoreMouseEvents(!want);
      }
    }
  }

  // Drag failsafe if mouse-up was lost.
  if (
    dragging &&
    Date.now() - lastPointerAt > 1500 &&
    dragCursorAtLastPointer &&
    Math.hypot(
      cursor.x - dragCursorAtLastPointer.x,
      cursor.y - dragCursorAtLastPointer.y
    ) > 30
  ) {
    brain.pointerCancel();
  }

  const snap = brain.snapshot();
  const bb = brain.bbox();

  for (const v of views.values()) {
    if (!overlaps(v.bounds, bb)) {
      if (v.visible) {
        v.visible = false;
        v.lastKey = '';
        send(v, 'leo:frame', { vis: false });
      }

      continue;
    }

    const x = Math.round(
      (snap.px - v.bounds.x) * 4
    ) / 4;

    const y = Math.round(
      (snap.py - v.bounds.y) * 4
    ) / 4;

    const key = [
      x,
      y,
      snap.row,
      snap.frame,
      snap.flip,
      snap.sx,
      snap.jumpY,
      snap.gx,
      snap.gy,
      snap.scale,
      snap.track
    ].join('|');

    if (key === v.lastKey) continue;

    v.lastKey = key;
    v.visible = true;

    send(v, 'leo:frame', {
      vis: true,
      x,
      y,
      row: snap.row,
      frame: snap.frame,
      flip: snap.flip,
      sx: snap.sx,
      jumpY: snap.jumpY,
      scale: snap.scale,
      gx: snap.gx,
      gy: snap.gy,
      track: snap.track
    });
  }

  for (const ev of brain.drainEvents()) {
    for (const v of views.values()) {
      if (
        ev.x > v.bounds.x - 20 &&
        ev.x < v.bounds.x + v.bounds.width + 20 &&
        ev.y > v.bounds.y - 60 &&
        ev.y < v.bounds.y + v.bounds.height + 20
      ) {
        send(v, 'leo:heart', {
          x: ev.x - v.bounds.x,
          y: ev.y - v.bounds.y
        });
      }
    }
  }

  const brainDelay = brain.nextDelay();

  if (
    cursorMoved ||
    brain.isHover() ||
    brain.isPressing() ||
    brain.isDragging() ||
    settings.follow
  ) {
    return Math.min(brainDelay, 16);
  }

  return Math.min(brainDelay, 33);
}

// ---- Tray menu -------------------------------------------------------------

function buildMenu() {
  const sizes = [
    ['Small', 0.6],
    ['Medium', 0.8],
    ['Large', 1.0],
    ['Extra large', 1.25]
  ];

  const radii = [
    ['Close (100 px)', 100],
    ['Normal (180 px)', 180],
    ['Wide (280 px)', 280],
    ['Very wide (400 px)', 400]
  ];

  return Menu.buildFromTemplate([
    { label: 'Leo', enabled: false },
    { type: 'separator' },

    {
      label: 'Follow my mouse',
      type: 'checkbox',
      checked: settings.follow,
      click: item => {
        settings.follow = item.checked;
        saveSettings();

        brain.command({
          type: 'follow',
          value: settings.follow
        });
      }
    },

    {
      label: 'Play with Leo',
      click: () => brain.command({ type: 'play' })
    },
    {
      label: 'Make Leo run',
      click: () => brain.command({ type: 'run' })
    },
    {
      label: 'Make Leo jump',
      click: () => brain.command({ type: 'jump' })
    },
    {
      label: 'Let Leo sleep',
      click: () => brain.command({ type: 'sleep' })
    },
    {
      label: 'Wake Leo',
      click: () => brain.command({ type: 'wake' })
    },
    {
      label: 'Stretch',
      click: () => brain.command({ type: 'stretch' })
    },

    {
      label: 'Size',
      submenu: sizes.map(([label, value]) => ({
        label,
        type: 'radio',
        checked: Math.abs(settings.scale - value) < 0.01,
        click: () => {
          settings.scale = value;
          saveSettings();
          brain.setSettings({ scale: value });
        }
      }))
    },

    {
      label: 'Reaction distance',
      submenu: radii.map(([label, value]) => ({
        label,
        type: 'radio',
        checked: settings.radius === value,
        click: () => {
          settings.radius = value;
          saveSettings();
          brain.setSettings({ radius: value });
        }
      }))
    },

    { type: 'separator' },

    startup.supported()
      ? {
          label: process.platform === 'win32'
            ? 'Launch Leo at Windows Startup'
            : 'Launch Leo at System Startup',
          type: 'checkbox',
          checked: startup.isEnabled(),
          click: item => {
            const r = startup.set(item.checked);

            if (!r.ok) {
              notify(
                'Leo could not change the startup setting (' +
                r.reason +
                '). See leo.log in ' +
                app.getPath('userData')
              );
            }
          }
        }
      : {
            label: 'Launch Leo at System Startup (installed app only)',
          enabled: false
        },

    {
      label: 'Quit Leo',
      click: () => app.quit()
    }
  ]);
}

function notify(message) {
  log('notify: ' + message);

  try {
    if (tray && typeof tray.displayBalloon === 'function') {
      tray.displayBalloon({
        title: 'Leo',
        content: message
      });
      return;
    }

    if (Notification.isSupported()) {
      new Notification({ title: 'Leo', body: message }).show();
      return;
    }

    log('notification unavailable: ' + message);
  } catch (e) {
    log('notification failed: ' + (e && e.stack || e));
  }
}

function createTray() {
  tray = new Tray(
    nativeImage.createFromPath(
      path.join(__dirname, 'assets', 'tray.png')
    )
  );

  tray.setToolTip('Leo');
  tray.setContextMenu(buildMenu());
  tray.on('click', () => {
    tray.popUpContextMenu(buildMenu());
  });
}

// ---- Pointer events -------------------------------------------------------

ipcMain.on('leo:pointer', (e, m) => {
  lastPointerAt = Date.now();

  dragCursorAtLastPointer = {
    x: cursor.x,
    y: cursor.y
  };

  if (!brain || !m) return;

  if (m.type === 'down') {
    if (m.button === 2) {
      if (brain.isHover()) {
        buildMenu().popup({
          window: BrowserWindow.fromWebContents(e.sender)
        });
      }
    } else if (m.button === 0) {
      brain.pointerDown();
    }
  } else if (m.type === 'up') {
    if (m.button === 0) {
      brain.pointerUp();
    }
  } else if (m.type === 'move') {
    if (
      m.buttons === 0 &&
      (brain.isDragging() || brain.isPressing())
    ) {
      brain.pointerCancel();
    }
  } else if (m.type === 'cancel') {
    brain.pointerCancel();
  }
});

// ---- Boot ------------------------------------------------------------------

function boot() {
  loadSettings();
  loadLeoMemory();

  cursor = screen.getCursorScreenPoint();

  brain = createBrain({
    atlas,
    getCursor: () => cursor,
    now: () => performance.now(),
    memory: leoMemory,
    onMemoryChange: scheduleMemorySave
  });

  brain.setSettings(settings);

  syncDisplays();
  try {
    createTray();
  } catch (e) {
    tray = null;
    log('system tray unavailable: ' + (e && e.stack || e));
    notify('The system tray is unavailable. Use Leo’s right-click menu; details are in leo.log.');
  }

  const wayland =
    process.platform === 'linux' &&
    (
      String(process.env.XDG_SESSION_TYPE || '').toLowerCase() === 'wayland' ||
      !!process.env.WAYLAND_DISPLAY
    );

  if (wayland) {
    notify('Wayland restricts global mouse tracking and window positioning. Leo may not follow the cursor or span monitors correctly; use an X11 session for full behavior.');
  }

  screen.on('display-added', scheduleSync);
  screen.on('display-removed', scheduleSync);
  screen.on('display-metrics-changed', scheduleSync);

  topTimer = setInterval(() => {
    for (const v of views.values()) {
      if (!v.win.isDestroyed()) {
        setLeoAlwaysOnTop(v.win);
      }
    }
  }, 15000);

  loop();

  startup.reconcile();

  if (AUTOSTART) {
    setTimeout(scheduleSync, 8000);
  }

  log(
    'Leo started' +
    (AUTOSTART ? ' (autostart)' : '') +
    ', displays: ' +
    screen.getAllDisplays().length
  );
}

// ---- App lifecycle ---------------------------------------------------------

if (gotLock) {
  app.on('second-instance', () => {
    if (brain) {
      brain.command({ type: 'jump' });
    }
  });

  app.whenReady().then(() => {
    setTimeout(() => {
      try {
        boot();
      } catch (e) {
        log('boot failed: ' + (e && e.stack || e));

        if (!process.argv.includes('--retry')) {
          app.relaunch({
            args: process.argv.slice(1).concat('--retry')
          });

          app.exit(0);
        } else {
          app.exit(1);
        }
      }
    }, AUTOSTART ? 3500 : 0);
  });
}

app.on('window-all-closed', () => {
  // Tray application: displays may come and go.
});

app.on('before-quit', () => {
  clearTimeout(loopTimer);
  clearTimeout(syncTimer);
  clearInterval(topTimer);
  clearTimeout(memorySaveTimer);

  saveLeoMemory();
});
