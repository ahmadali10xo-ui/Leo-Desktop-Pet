
'use strict';

/*
 * Leo Smart Cat Brain
 * Pure JavaScript: no Electron, no DOM.
 *
 * Global screen DIP coordinates.
 * Persistent behavioural memory.
 * Independent cat personality.
 * Manual sleep mode.
 * Multi-monitor movement with jump transitions.
 */

function createBrain(opts) {
  const ATLAS = opts.atlas;
  const getCursor = opts.getCursor;
  const nowMs = opts.now || (() => Date.now());
  const rnd = opts.random || Math.random;

  // ---- Configuration -------------------------------------------------------

  const CFG = {
    scale: 0.8,
    walkSpeed: 105,
    runSpeed: 280,
    jumpHeight: 90,
    jumpTime: 0.9,
    turnTime: 0.12,
    followMin: 12,
    followMax: 24,
    alwaysFollow: false,
    interactionRadius: 180,
    gazeRange: 1100,
    dragThreshold: 4,
    catchEvery: [25, 60],

    personality: 'real',
    sleepMode: 'manual'
  };

  const ROW = {};

  ATLAS.order.forEach((n, i) => {
    ROW[n] = i;
  });

  const range = n =>
    Array.from({ length: n }, (_, i) => i);

  const rand = (a, b) =>
    a + rnd() * (b - a);

  const clamp = (v, a, b) =>
    Math.max(a, Math.min(b, v));

  // ---- Persistent memory ---------------------------------------------------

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

  const memory = {
    ...defaultMemory,
    ...(opts.memory || {}),
    version: 1
  };

  const onMemoryChange =
    typeof opts.onMemoryChange === 'function'
      ? opts.onMemoryChange
      : () => {};

  function remember(changes = {}) {
    Object.assign(memory, changes);

    memory.updatedAt = Date.now();

    try {
      onMemoryChange({ ...memory });
    } catch (_) {}
  }

  function rememberInteraction() {
    remember({
      interactions: memory.interactions + 1,
      affection: clamp(
        Number(memory.affection || 0) + 0.5,
        0,
        100
      ),
      mood: 'social'
    });
  }

  function rememberPlay() {
    remember({
      plays: memory.plays + 1,
      favoriteActivity: 'play',
      mood: 'playful'
    });
  }

  function rememberExplore() {
    remember({
      explorations: memory.explorations + 1,
      favoriteActivity: 'explore',
      mood: 'curious'
    });
  }

  function rememberJump() {
    remember({
      jumps: memory.jumps + 1,
      mood: 'excited'
    });
  }

  function rememberCalm() {
    remember({ mood: 'relaxed' });
  }

  // ---- Animations ----------------------------------------------------------

  const ANIMS = {
    idle: {
      row: 'idle',
      seq: [0, 1, 2, 5, 6, 7, 8, 7, 6, 5, 2, 1],
      fps: 2,
      loop: true,
      face: 0
    },

    blink: {
      row: 'idle',
      seq: [3, 4, 4, 3],
      fps: 10,
      loop: false,
      face: 0
    },

    sit: {
      row: 'sit',
      seq: [0, 1, 2, 3, 4, 3, 2, 1],
      fps: 2,
      loop: true,
      face: 0
    },

    observe: {
      row: 'sit',
      seq: [4, 5, 6, 7, 8, 8, 8, 8, 7, 6, 5, 4],
      fps: 3.5,
      loop: false,
      face: 1
    },

    walk: {
      row: 'walk',
      seq: range(8),
      fps: 9,
      loop: true,
      face: 1
    },

    run: {
      row: 'run',
      seq: range(7),
      fps: 14,
      loop: true,
      face: 1
    },

    stalk: {
      row: 'stretch',
      seq: range(8),
      fps: 7,
      loop: true,
      face: 1
    },

    sleepIn: {
      row: 'sleep',
      seq: [0, 1, 2, 3, 4],
      fps: 2.5,
      loop: false,
      face: -1
    },

    sleep: {
      row: 'sleep',
      seq: [4, 5, 6, 7, 6, 5],
      fps: 1.6,
      loop: true,
      face: -1
    },

    wake: {
      row: 'sleep',
      seq: [5, 4, 3, 2, 1, 0],
      fps: 4,
      loop: false,
      face: -1
    },

    stretch: {
      row: 'stretch',
      seq: range(8),
      fps: 5,
      loop: false,
      face: 1
    },

    jump: {
      row: 'jump',
      seq: range(8),
      fps: 8 / CFG.jumpTime,
      loop: false,
      face: 1
    },

    held: {
      row: 'jump',
      seq: [4],
      fps: 1,
      loop: true,
      face: 1
    },

    play: {
      row: 'play',
      seq: range(9),
      fps: 7,
      loop: true,
      face: 1
    }
  };

  // ---- Hit masks -----------------------------------------------------------

  const masks = ATLAS.masks.map(row =>
    row.map(b64 => {
      const bin = Buffer.from(b64, 'base64');
      const out = new Uint8Array(
        ATLAS.maskW * ATLAS.maskH
      );

      for (let i = 0; i < out.length; i++) {
        out[i] =
          (bin[i >> 3] >> (7 - (i & 7))) & 1;
      }

      return out;
    })
  );

  // ---- State ---------------------------------------------------------------

  const c0 = getCursor();

  const S = {
    init: false,

    px: 0,
    py: 0,
    vx: 0,
    vy: 0,
    blocked: 0,

    facing: 1,
    oldFacing: 1,
    turnT: 0,

    state: 'idle',
    stateT: 0,
    last: 'idle',

    anim: ANIMS.idle,
    animName: 'idle',
    animT: 0,
    ended: false,
    onEnd: null,

    jumpY: 0,
    moving: false,

    t: 0,
    lastMs: nowMs(),

    cur: {
      x: c0.x,
      y: c0.y,
      sx: c0.x,
      sy: c0.y,
      inst: 0,
      speed: 0,
      movedAt: -99
    },

    hover: false,
    inZone: false,
    press: null,
    drag: null,

    gx: 0,
    gy: 0,

    awake: 0,
    clicks: [],
    cds: {},
    nextCatch: 0,

    rects: [],
    hw: 0,
    headRoom: 0,
    nearCursor: false
  };

  const events = [];

  // ---- Geometry / multiple monitors ---------------------------------------

  function recomputeMetrics() {
    S.hw = ATLAS.cellW * CFG.scale * 0.4;
    S.headRoom = 150 * CFG.scale;
  }

  recomputeMetrics();

  function pointIn(x, y) {
    for (const r of S.rects) {
      if (
        x >= r.x &&
        x <= r.x + r.width &&
        y >= r.y &&
        y <= r.y + r.height
      ) {
        return true;
      }
    }

    return false;
  }

  function valid(x, y) {
    const hw = S.hw;

    return (
      pointIn(x, y) &&
      pointIn(x - hw, y) &&
      pointIn(x + hw, y) &&
      pointIn(x, y - S.headRoom)
    );
  }

  function nearestValid(x, y) {
    if (!S.rects.length || valid(x, y)) {
      return { x, y };
    }

    let best = null;
    let bd = Infinity;

    for (const r of S.rects) {
      if (
        r.width < 2 * S.hw + 2 ||
        r.height < S.headRoom + 2
      ) {
        continue;
      }

      const cx = clamp(
        x,
        r.x + S.hw,
        r.x + r.width - S.hw
      );

      const cy = clamp(
        y,
        r.y + S.headRoom,
        r.y + r.height
      );

      const d = Math.hypot(cx - x, cy - y);

      if (d < bd && valid(cx, cy)) {
        bd = d;
        best = { x: cx, y: cy };
      }
    }

    return best || {
      x: S.px,
      y: S.py
    };
  }

  function rectAt(x, y) {
    let best = S.rects[0];
    let bd = Infinity;

    for (const r of S.rects) {
      const dx = Math.max(
        r.x - x,
        0,
        x - (r.x + r.width)
      );

      const dy = Math.max(
        r.y - y,
        0,
        y - (r.y + r.height)
      );

      const d = Math.hypot(dx, dy);

      if (d < bd) {
        bd = d;
        best = r;
      }
    }

    return best;
  }

  function setDisplays(list, primaryId) {
    S.rects = list.map(d => ({
      id: d.id,
      x: d.bounds.x,
      y: d.bounds.y,
      width: d.bounds.width,

      height: Math.max(
        50,
        (d.workArea.y + d.workArea.height) - d.bounds.y
      )
    }));

    if (!S.init && S.rects.length) {
      const p =
        S.rects.find(r => r.id === primaryId) ||
        S.rects[0];

      const n = nearestValid(
        p.x + p.width - S.hw - 120,
        p.y + p.height - 2
      );

      S.px = n.x;
      S.py = n.y;
      S.init = true;

      S.nextCatch =
        nowMs() / 1000 +
        rand(
          CFG.catchEvery[0],
          CFG.catchEvery[1]
        );

      return;
    }

    if (!S.drag) {
      const n = nearestValid(S.px, S.py);
      S.px = n.x;
      S.py = n.y;
    }
  }

  // ---- Cooldowns / interruption -------------------------------------------

  function cdReady(name) {
    return (S.cds[name] || 0) <= S.t;
  }

  function cd(name, sec) {
    if (!cdReady(name)) return false;

    S.cds[name] = S.t + sec;
    return true;
  }

  function interruptible() {
    if (S.drag || S.state === 'held') return false;

    if (
      S.state === 'jump' ||
      S.state === 'stretch'
    ) {
      return false;
    }

    if (
      S.state === 'sleep' &&
      ST.sleep.phase !== 'loop'
    ) {
      return false;
    }

    return true;
  }

  function request(name, o) {
    if (!interruptible()) return false;

    setState(name, o);
    return true;
  }

  // ---- Animation helpers ---------------------------------------------------

  function play(name, onEnd) {
    S.anim = ANIMS[name];
    S.animName = name;
    S.animT = 0;
    S.ended = false;
    S.onEnd = onEnd || null;
  }

  function setFacing(f) {
    if (f === S.facing) return;

    S.oldFacing = S.facing;
    S.facing = f;

    if (S.state !== 'sleep') {
      S.turnT = CFG.turnTime;
    }
  }

  function visualFacing() {
    return S.turnT > CFG.turnTime / 2
      ? S.oldFacing
      : S.facing;
  }

  function frameNow() {
    const a = S.anim;
    const i = Math.floor(S.animT * a.fps);

    return a.loop
      ? a.seq[i % a.seq.length]
      : a.seq[Math.min(i, a.seq.length - 1)];
  }

  // ---- Movement ------------------------------------------------------------

  function steer(tx, ty, speed, dt) {
    const dx = tx - S.px;
    const dy = ty - S.py;
    const d = Math.hypot(dx, dy);

    if (Math.abs(dx) > 10) {
      setFacing(dx > 0 ? 1 : -1);
    }

    if (d < 5) {
      S.vx = 0;
      S.vy = 0;
      S.blocked = 0;
      return true;
    }

    const sp = speed * Math.max(
      0.3,
      Math.min(1, d / 70)
    );

    const wx = dx / d * sp;
    const wy = dy / d * sp;

    const acc = speed * 10 * dt;

    S.vx += clamp(wx - S.vx, -acc, acc);
    S.vy += clamp(wy - S.vy, -acc, acc);

    let nx = S.px + S.vx * dt;
    let ny = S.py + S.vy * dt;

    if (Math.hypot(nx - S.px, ny - S.py) >= d) {
      nx = tx;
      ny = ty;
    }

    if (!valid(nx, ny)) {
      if (valid(nx, S.py)) {
        ny = S.py;
        S.vy = 0;
      } else if (valid(S.px, ny)) {
        nx = S.px;
        S.vx = 0;
      } else {
        nx = S.px;
        ny = S.py;
        S.vx = 0;
        S.vy = 0;
      }
    }

    const moved = Math.hypot(
      nx - S.px,
      ny - S.py
    );

    S.blocked = moved < 0.05
      ? S.blocked + dt
      : 0;

    S.px = nx;
    S.py = ny;
    S.moving = true;

    return d < 5 || S.blocked > 0.6;
  }

  function wanderTarget() {
    const rs = S.rects.filter(r =>
      r.width >= 2 * S.hw + 2 &&
      r.height >= S.headRoom + 2
    );

    if (!rs.length) {
      return { x: S.px, y: S.py };
    }

    const here = rectAt(S.px, S.py);
    let r;

    if (rs.length > 1 && rnd() < 0.35) {
      const others = rs.filter(o => o !== here);

      r = others[
        Math.floor(rnd() * others.length)
      ];
    } else {
      r = here && rs.includes(here)
        ? here
        : rs[0];
    }

    let tx = rand(
      r.x + S.hw,
      r.x + r.width - S.hw
    );

    if (r === here && rs.length === 1) {
      if (
        S.px < r.x + S.hw + 120
      ) {
        tx = rand(
          S.px + 160,
          r.x + r.width - S.hw
        );
      } else if (
        S.px > r.x + r.width - S.hw - 120
      ) {
        tx = rand(
          r.x + S.hw,
          S.px - 160
        );
      }
    }

    const floor = r.y + r.height - 2;

    const ty = rnd() < 0.7
      ? floor
      : rand(
          Math.max(
            r.y + S.headRoom,
            floor - r.height * 0.4
          ),
          floor
        );

    return nearestValid(
      clamp(
        tx,
        r.x + S.hw,
        r.x + r.width - S.hw
      ),
      ty
    );
  }

  function awayFromCursorTarget() {
    let best = null;
    let bd = -1;

    for (let i = 0; i < 6; i++) {
      const t = wanderTarget();

      const d = Math.hypot(
        t.x - S.cur.x,
        t.y - S.cur.y
      );

      if (d > bd) {
        bd = d;
        best = t;
      }
    }

    return best;
  }

  function bodyPoint() {
    return {
      x: S.px,
      y: S.py - 55 * CFG.scale
    };
  }

  function cursorDist() {
    const b = bodyPoint();

    return Math.hypot(
      S.cur.x - b.x,
      S.cur.y - b.y
    );
  }

  function heart() {
    events.push({
      type: 'heart',
      x: S.px,
      y: S.py - 105 * CFG.scale
    });
  }

  // ---- States --------------------------------------------------------------

  const ST = {};

  ST.idle = {
    enter() {
      play('idle');
      this.t = rand(3, 8);
      this.blink = rand(1.2, 3.5);
    },

    update(dt) {
      this.t -= dt;
      this.blink -= dt;

      if (
        this.blink <= 0 &&
        S.animName === 'idle'
      ) {
        play('blink', () => play('idle'));
        this.blink = rand(2, 5.5);
      }

      if (this.t <= 0) {
        pickNext();
      }
    }
  };

  ST.walk = {
    enter(o) {
      o = o || {};

      this.run = !!o.run;
      this.tg = o.target || wanderTarget();
      this.life = 20;

      S.blocked = 0;

      rememberExplore();

      play(this.run ? 'run' : 'walk');
    },

    update(dt) {
      this.life -= dt;

      if (
        !this.run &&
        rnd() < 0.05 * dt &&
        Math.hypot(
          this.tg.x - S.px,
          this.tg.y - S.py
        ) > 400
      ) {
        this.run = true;
        play('run');
      }

      const target = this.tg;
      const targetDisplay = rectAt(
        target.x,
        target.y
      );

      const currentDisplay = rectAt(
        S.px,
        S.py
      );

      const reached = steer(
        target.x,
        target.y,
        this.run
          ? CFG.runSpeed
          : CFG.walkSpeed,
        dt
      );

      // If the target is on another monitor and
      // the physical route is blocked, jump there.
      if (
        reached &&
        S.blocked > 0.6 &&
        targetDisplay &&
        currentDisplay &&
        targetDisplay.id !== currentDisplay.id &&
        valid(target.x, target.y)
      ) {
        setState('jump', {
          target: {
            x: target.x,
            y: target.y
          }
        });

        return;
      }

      if (reached || this.life <= 0) {
        S.blocked = 0;

        setState(
          rnd() < 0.35
            ? 'observe'
            : 'idle'
        );
      }
    }
  };

  ST.jump = {
    enter(o) {
      o = o || {};

      this.t = 0;
      this.then = o.then || null;

      const dx = o.dx != null
        ? o.dx
        : S.facing * rand(60, 150);

      if (Math.abs(dx) > 10) {
        setFacing(dx > 0 ? 1 : -1);
      }

      this.x0 = S.px;
      this.y0 = S.py;

      const destination = o.target
        ? nearestValid(
            o.target.x,
            o.target.y
          )
        : nearestValid(
            S.px + dx,
            S.py + (o.dy || 0)
          );

      this.x1 = destination.x;
      this.y1 = destination.y;

      this.h = Math.min(
        CFG.jumpHeight * CFG.scale,
        160
      );

      S.vx = 0;
      S.vy = 0;

      S.blocked = 0;

      rememberJump();

      play('jump');
    },

    update(dt) {
      this.t += dt;

      const u = Math.min(
        1,
        this.t / CFG.jumpTime
      );

      const a = clamp(
        (u - 0.2) / 0.52,
        0,
        1
      );

      const e = a * a * (3 - 2 * a);

      S.px =
        this.x0 +
        (this.x1 - this.x0) * e;

      S.py =
        this.y0 +
        (this.y1 - this.y0) * e;

      S.jumpY =
        this.h * Math.sin(Math.PI * a);

      S.moving = true;

      if (u >= 1) {
        S.px = this.x1;
        S.py = this.y1;
        S.jumpY = 0;

        if (this.then) {
          setState(
            this.then.state,
            this.then.opts
          );
        } else {
          setState('idle');
        }
      }
    },

    exit() {
      S.jumpY = 0;
    }
  };

  ST.sleep = {
    phase: 'in',

    enter() {
      this.phase = 'in';
      this.t = rand(15, 40);

      play('sleepIn', () => {
        this.phase = 'loop';
        play('sleep');
      });
    },

    update(dt) {
      // Manual mode: Leo never wakes automatically.
      if (this.phase === 'loop') {
        return;
      }
    },

    wakeUp() {
      if (this.phase === 'wake') return;

      this.phase = 'wake';

      play('wake', () => {
        setState('stretch');
      });
    }
  };

  ST.stretch = {
    enter() {
      play('stretch', () => {
        S.awake = 0;
        rememberCalm();
        setState('idle');
      });
    },

    update() {}
  };

  ST.play = {
    enter() {
      this.t = rand(4, 7);

      rememberPlay();

      if (
        cursorDist() <
        CFG.interactionRadius * 1.6
      ) {
        setFacing(
          S.cur.x >= S.px ? 1 : -1
        );
      } else if (rnd() < 0.4) {
        setFacing(-S.facing);
      }

      play('play');
    },

    update(dt) {
      this.t -= dt;

      if (this.t <= 0) {
        setState('idle');
      }
    }
  };

  ST.observe = {
    enter() {
      if (rnd() < 0.5) {
        setFacing(-S.facing);
      }

      play('observe', () => setState('idle'));
    },

    update() {}
  };

  ST.held = {
    enter() {
      play('held');
    },

    update() {}
  };

  ST.follow = {
    enter(o) {
      o = o || {};

      this.catch = !!o.catch;

      this.t = rand(
        CFG.followMin,
        CFG.followMax
      );

      this.near = false;
      this.cool = 0;

      play('walk');
    },

    update(dt) {
      const c = S.cur;

      this.t -= dt;
      this.cool -= dt;

      const sinceMove = S.t - c.movedAt;

      if (
        !CFG.alwaysFollow &&
        (this.t <= 0 || sinceMove > 7)
      ) {
        setState('idle');
        return;
      }

      const side = S.px < c.sx ? -1 : 1;

      const raw = nearestValid(
        c.sx + side * 115,
        c.sy + 70
      );

      const dist = Math.hypot(
        raw.x - S.px,
        raw.y - S.py
      );

      if (
        this.near
          ? dist > 130
          : dist < 35
      ) {
        this.near = !this.near;
      }

      if (
        this.catch &&
        dist < 330 &&
        dist > 40 &&
        c.speed < 260 &&
        this.cool <= 0
      ) {
        if (S.animName !== 'stalk') {
          play('stalk');
        }

        setFacing(c.x >= S.px ? 1 : -1);

        steer(
          c.sx,
          c.sy + 70,
          CFG.walkSpeed * 0.7,
          dt
        );

        if (
          Math.hypot(
            c.x - S.px,
            c.y + 70 - S.py
          ) < 170 &&
          cd('pounce', 2.5)
        ) {
          this.cool = 2.5;

          setState('jump', {
            dx: clamp(
              c.x - S.px,
              -170,
              170
            ),

            dy: clamp(
              c.y + 70 - S.py,
              -40,
              40
            ),

            then: {
              state: 'follow',
              opts: { catch: false }
            }
          });
        }

        return;
      }

      if (!this.near) {
        const fast = dist > 420;
        const name = fast ? 'run' : 'walk';

        if (S.animName !== name) {
          play(name);
        }

        steer(
          raw.x,
          raw.y,
          fast
            ? CFG.runSpeed
            : CFG.walkSpeed * 1.7,
          dt
        );

        return;
      }

      setFacing(c.x >= S.px ? 1 : -1);

      if (
        (c.inst > 1100 || c.speed > 800) &&
        this.cool <= 0 &&
        cd('pounce', 2.5)
      ) {
        this.cool = 2.5;

        setState('jump', {
          dx: clamp(
            c.x - S.px,
            -170,
            170
          ),

          dy: clamp(
            c.y + 70 - S.py,
            -40,
            40
          ),

          then: {
            state: 'follow',
            opts: { catch: false }
          }
        });

        return;
      }

      const want = sinceMove > 0.8
        ? 'play'
        : 'idle';

      if (
        S.animName !== want &&
        S.animName !== 'blink'
      ) {
        play(want);
      }
    }
  };

  // ---- State transitions ---------------------------------------------------

  function setState(name, o) {
    if (!ST[name]) return;

    const prev = ST[S.state];

    if (prev && prev.exit) {
      prev.exit();
    }

    if (S.state !== name) {
      S.last = S.state;
    }

    S.state = name;
    S.stateT = 0;
    S.moving = false;

    if (name !== 'jump') {
      S.jumpY = 0;
    }

    if (
      name !== 'walk' &&
      name !== 'follow' &&
      name !== 'jump'
    ) {
      S.vx = 0;
      S.vy = 0;
    }

    ST[name].enter(o);
  }

  // ---- Autonomous behaviour -----------------------------------------------

  // Sleep is intentionally absent:
  // CFG.sleepMode is manual.
  const WEIGHTS = [
    ['idle', 24],
    ['walk', 27],
    ['run', 7],
    ['observe', 13],
    ['play', 12],
    ['jump', 7],
    ['stretch', 5],
    ['follow', 5]
  ];

  function pickNext() {
    if (
      CFG.alwaysFollow &&
      rnd() < 0.85
    ) {
      return setState('follow');
    }

    const sinceMove = S.t - S.cur.movedAt;
    let total = 0;

    const list = WEIGHTS.map(([n, originalWeight]) => {
      let w = originalWeight;

      if (n === S.last || n === S.state) {
        w *= 0.3;
      }

      if (
        n === 'follow' &&
        sinceMove > 8
      ) {
        w = 0;
      }

      // Memory gently influences activity selection.
      if (
        n === 'play' &&
        memory.favoriteActivity === 'play'
      ) {
        w *= 1.15;
      }

      if (
        n === 'walk' &&
        memory.favoriteActivity === 'explore'
      ) {
        w *= 1.15;
      }

      total += w;

      return [n, w];
    });

    let r = rnd() * total;

    for (const [n, w] of list) {
      r -= w;

      if (r <= 0) {
        return startByName(n);
      }
    }

    setState('idle');
  }

  function startByName(n) {
    if (n === 'run') {
      return setState('walk', { run: true });
    }

    setState(n);
  }

  // ---- Mouse reactions -----------------------------------------------------

  function onZoneEnter() {
    // Sleeping is manual. Proximity alone never wakes Leo.
    if (S.state === 'sleep') {
      return;
    }

    if (!cd('notice', 1.2)) return;

    if (
      S.state === 'idle' ||
      S.state === 'observe'
    ) {
      setFacing(
        S.cur.x >= S.px ? 1 : -1
      );

      if (S.state === 'idle') {
        ST.idle.t = Math.max(
          ST.idle.t,
          2.5
        );

        if (S.animName === 'idle') {
          play('blink', () => play('idle'));
        }
      }

      // Independent personality: reacts only sometimes.
      if (
        rnd() < 0.18 &&
        interruptible()
      ) {
        setState('play');
      }
    }
  }

  function onHoverEnter() {
    if (
      S.state === 'sleep' ||
      !cd('hover', 2.5)
    ) {
      return;
    }

    if (
      S.state === 'idle' &&
      S.animName === 'idle'
    ) {
      play('blink', () => play('idle'));
    }
  }

  function onClick() {
    const t = S.t;

    S.clicks = S.clicks.filter(
      x => t - x < 2
    );

    S.clicks.push(t);

    if (!cd('click', 0.25)) return;

    rememberInteraction();

    if (S.state === 'sleep') {
      heart();

      if (interruptible()) {
        ST.sleep.wakeUp();
      }

      return;
    }

    if (
      S.clicks.length >= 4 &&
      !S.drag &&
      S.state !== 'held' &&
      cd('annoyed', 8)
    ) {
      setState('walk', {
        run: true,
        target: awayFromCursorTarget()
      });

      return;
    }

    if (!interruptible()) return;

    heart();

    const r = rnd();

    if (r < 0.35) {
      setState('jump', {
        dx: S.facing * rand(0, 30)
      });
    } else if (r < 0.65) {
      setState('play');
    } else if (r < 0.85) {
      setState('idle');

      play(
        'blink',
        () => play('idle')
      );
    } else {
      setState('observe');
    }
  }

  // ---- Pointer / dragging --------------------------------------------------

  function pointerDown() {
    if (S.drag || S.press) {
      return false;
    }

    readCursor(1 / 60);
    updatePerception();

    if (!S.hover) {
      return false;
    }

    S.press = {
      x: S.cur.x,
      y: S.cur.y
    };

    return true;
  }

  function pointerUp() {
    if (S.drag) {
      endDrag();
      return;
    }

    if (S.press) {
      S.press = null;
      onClick();
    }
  }

  function pointerCancel() {
    S.press = null;

    if (S.drag) {
      endDrag();
    }
  }

  function startDrag() {
    S.press = null;

    S.drag = {
      ox: S.px - S.cur.x,
      oy: S.py - S.cur.y
    };

    setState('held');
  }

  function endDrag() {
    S.drag = null;

    const n = nearestValid(
      S.px,
      S.py
    );

    S.px = n.x;
    S.py = n.y;

    setState('idle');
  }

  // ---- External commands ---------------------------------------------------

  function command(m) {
    if (!m || S.drag) return;

    switch (m.type) {
      case 'follow':
        CFG.alwaysFollow = !!m.value;

        if (m.value) {
          setState('follow');
        } else if (S.state === 'follow') {
          setState('idle');
        }

        break;

      case 'play':
        setState('play');
        break;

      case 'run':
        setState('walk', { run: true });
        break;

      case 'jump':
        setState('jump');
        break;

      case 'sleep':
        setState('sleep');
        break;

      case 'wake':
        if (S.state === 'sleep') {
          ST.sleep.wakeUp();
        }
        break;

      case 'stretch':
        setState('stretch');
        break;
    }
  }

  function setSettings(s) {
    if (!s) return;

    if (s.scale != null) {
      CFG.scale = clamp(
        s.scale,
        0.4,
        1.5
      );

      recomputeMetrics();

      const n = nearestValid(
        S.px,
        S.py
      );

      S.px = n.x;
      S.py = n.y;
    }

    if (s.follow != null) {
      CFG.alwaysFollow = !!s.follow;
    }

    if (s.radius != null) {
      CFG.interactionRadius = clamp(
        s.radius,
        60,
        600
      );
    }
  }

  // ---- Hit testing ---------------------------------------------------------

  function hitTest(x, y, pad) {
    const sc = CFG.scale;

    let u =
      (x - (S.px - ATLAS.anchorX * sc)) / sc;

    const v =
      (y - (
        S.py -
        ATLAS.anchorY * sc -
        S.jumpY
      )) / sc;

    if (
      u < -8 ||
      v < -8 ||
      u >= ATLAS.cellW + 8 ||
      v >= ATLAS.cellH + 8
    ) {
      return false;
    }

    const a = S.anim;

    const flip =
      a.face !== 0 &&
      visualFacing() !== a.face;

    if (flip) {
      u = ATLAS.cellW - u;
    }

    const m =
      masks[ROW[a.row]] &&
      masks[ROW[a.row]][frameNow()];

    if (!m) return false;

    const B = ATLAS.maskBlock;
    const w = ATLAS.maskW;
    const h = ATLAS.maskH;

    const bx = Math.floor(u / B);
    const by = Math.floor(v / B);

    for (
      let iy = -pad;
      iy <= pad;
      iy++
    ) {
      for (
        let ix = -pad;
        ix <= pad;
        ix++
      ) {
        const X = bx + ix;
        const Y = by + iy;

        if (
          X >= 0 &&
          Y >= 0 &&
          X < w &&
          Y < h &&
          m[Y * w + X] === 1
        ) {
          return true;
        }
      }
    }

    return false;
  }

  // ---- Cursor tracking -----------------------------------------------------

  function readCursor(dt) {
    const c = getCursor();
    const k = S.cur;

    const dx = c.x - k.x;
    const dy = c.y - k.y;
    const d = Math.hypot(dx, dy);

    k.inst = dt > 0
      ? d / dt
      : 0;

    k.speed +=
      (k.inst - k.speed) *
      Math.min(1, dt * 10);

    if (d > 2) {
      k.movedAt = S.t;
    }

    k.x = c.x;
    k.y = c.y;

    const a = 1 - Math.exp(-dt * 28);

    k.sx += (c.x - k.sx) * a;
    k.sy += (c.y - k.sy) * a;
  }

  // ---- Perception ----------------------------------------------------------

  function updatePerception() {
    const hv = hitTest(
      S.cur.x,
      S.cur.y,
      S.hover ? 2 : 1
    );

    if (
      hv &&
      !S.hover &&
      !S.drag
    ) {
      S.hover = true;
      onHoverEnter();
    } else if (
      !hv &&
      S.hover
    ) {
      S.hover = false;
    }

    const d = cursorDist();
    const R = CFG.interactionRadius;

    const inZ = S.inZone
      ? d < R * 1.15
      : d < R;

    if (inZ && !S.inZone) {
      S.inZone = true;
      onZoneEnter();
    } else if (!inZ) {
      S.inZone = false;
    }

    S.nearCursor = d < R * 2.5;

    let tx = 0;
    let ty = 0;

    if (
      S.anim.face === 0 &&
      S.state !== 'held'
    ) {
      const hx = S.px;
      const hy = S.py - 115 * CFG.scale;

      const dx = S.cur.sx - hx;
      const dy = S.cur.sy - hy;

      const dd = Math.hypot(dx, dy);

      if (dd < CFG.gazeRange) {
        tx = clamp(dx / 260, -1, 1);
        ty = clamp(dy / 260, -1, 1);
      }
    }

    S.gx = Math.round(tx * 20) / 20;
    S.gy = Math.round(ty * 20) / 20;
  }

  // ---- Main update ---------------------------------------------------------

  function tick() {
    const tNow = nowMs();

    const dt = clamp(
      (tNow - S.lastMs) / 1000,
      0,
      0.1
    );

    S.lastMs = tNow;
    S.t = tNow / 1000;

    readCursor(dt);

    S.moving = false;

    S.stateT += dt;
    S.animT += dt;
    S.awake += dt;

    if (S.turnT > 0) {
      S.turnT = Math.max(
        0,
        S.turnT - dt
      );
    }

    const a = S.anim;

    if (
      !a.loop &&
      !S.ended &&
      Math.floor(S.animT * a.fps) >= a.seq.length
    ) {
      S.ended = true;

      const cb = S.onEnd;
      S.onEnd = null;

      if (cb) cb();
    }

    // Convert press to drag after threshold movement.
    if (
      S.press &&
      !S.drag &&
      Math.hypot(
        S.cur.x - S.press.x,
        S.cur.y - S.press.y
      ) > CFG.dragThreshold
    ) {
      startDrag();
    }

    if (S.drag) {
      const n = nearestValid(
        S.cur.x + S.drag.ox,
        S.cur.y + S.drag.oy
      );

      S.px = n.x;
      S.py = n.y;
      S.moving = true;
    } else {
      ST[S.state].update(dt);

      if (!valid(S.px, S.py)) {
        const n = nearestValid(
          S.px,
          S.py
        );

        S.px = n.x;
        S.py = n.y;
      }
    }

    updatePerception();

    // Occasional playful cursor-catching behaviour.
    if (
      S.t >= S.nextCatch &&
      !S.drag
    ) {
      const calm =
        (
          S.state === 'idle' ||
          S.state === 'walk'
        ) &&
        S.t - S.cur.movedAt < 4 &&
        cursorDist() < 900;

      if (calm && interruptible()) {
        setState('follow', { catch: true });

        S.nextCatch =
          S.t +
          rand(
            CFG.catchEvery[0],
            CFG.catchEvery[1]
          );
      } else {
        S.nextCatch = S.t + 5;
      }
    }
  }

  // ---- Adaptive update interval -------------------------------------------

  function nextDelay() {
    if (
      S.moving ||
      S.turnT > 0 ||
      S.drag ||
      S.press
    ) {
      return 16;
    }

    if (
      S.nearCursor ||
      S.hover ||
      S.cur.inst > 300
    ) {
      return 33;
    }

    return Math.min(
      100,
      Math.max(33, 500 / S.anim.fps)
    );
  }

  // ---- Rendering snapshot --------------------------------------------------

  function snapshot() {
    const a = S.anim;

    let sx = 1;

    if (S.turnT > 0) {
      sx = Math.max(
        0.12,
        Math.abs(
          (2 * S.turnT) / CFG.turnTime - 1
        )
      );
    }

    return {
      px: S.px,
      py: S.py,

      row: ROW[a.row],
      frame: frameNow(),

      flip:
        a.face !== 0 &&
        visualFacing() !== a.face,

      sx: Math.round(sx * 100) / 100,

      jumpY: Math.round(S.jumpY * 2) / 2,

      scale: CFG.scale,

      gx: S.gx,
      gy: S.gy,

      track: a.face === 0
    };
  }

  function bbox() {
    const sc = CFG.scale;

    const x0 =
      S.px - ATLAS.anchorX * sc;

    const y0 =
      S.py -
      ATLAS.anchorY * sc -
      S.jumpY;

    return {
      x0: x0 - 10,
      y0: y0 - 60,
      x1: x0 + ATLAS.cellW * sc + 10,
      y1: y0 + ATLAS.cellH * sc + 10
    };
  }

  // ---- Initialization ------------------------------------------------------

  setState('idle');

  return {
    CFG,
    S,
    ST,
    ANIMS,

    tick,
    nextDelay,
    snapshot,
    bbox,

    setDisplays,
    setSettings,
    command,

    pointerDown,
    pointerUp,
    pointerCancel,

    isHover: () => S.hover,
    isDragging: () => !!S.drag,
    isPressing: () => !!S.press,

    drainEvents: () => events.splice(0),

    valid,
    nearestValid,
    setState,
    hitTest,

    getMemory: () => ({ ...memory })
  };
}

module.exports = { createBrain };
