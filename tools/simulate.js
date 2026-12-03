const atlas = require('../assets/leo-atlas.js');
const { createBrain } = require('../brain.js');
let seed = 12345; const rng = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
let T = 0; const cur = { x: 960, y: 500 };
const mk = (id, x, y, w, h, tb = 0) => ({ id, bounds: { x, y, width: w, height: h }, workArea: { x, y, width: w, height: h - tb } });
const A = mk(1, 0, 0, 1920, 1080, 40), B = mk(2, 1920, -200, 2560, 1440, 0), C = mk(3, -1366, 312, 1366, 768, 40), D = mk(4, 200, -900, 1280, 900, 0);
const brain = createBrain({ atlas, getCursor: () => cur, now: () => T, random: rng });
brain.setDisplays([A, B, C, D], 1);
const S = brain.S;
let fails = [];
const ok = (c, m) => { if (!c) { fails.push(m); } };
let maxStep = 0, prev = { x: S.px, y: S.py };
function run(sec, cursorFn, label) {
  const end = T + sec * 1000; const stats = { states: {}, invalid: 0, ticks: 0 };
  while (T < end) {
    T += brain.nextDelay(); if (cursorFn) cursorFn((T - (end - sec * 1000)) / 1000);
    brain.tick(); stats.ticks++;
    stats.states[S.state] = (stats.states[S.state] || 0) + 1;
    if (!brain.valid(S.px, S.py)) stats.invalid++;
    const st = Math.hypot(S.px - prev.x, S.py - prev.y); if (!S.drag) maxStep = Math.max(maxStep, st); prev = { x: S.px, y: S.py };
  }
  return stats;
}
const display = (x, y) => [A, B, C, D].find(d => x >= d.bounds.x && x < d.bounds.x + d.bounds.width && y >= d.bounds.y && y < d.bounds.y + d.bounds.height)?.id;

// 1. natural behaviour for 20 simulated minutes: always valid, crosses monitors
let visited = new Set(); let total = { invalid: 0, ticks: 0 };
for (let i = 0; i < 240; i++) { const s = run(5, null); total.invalid += s.invalid; total.ticks += s.ticks; visited.add(display(S.px, S.py)); }
console.log('natural 20min: ticks', total.ticks, 'invalid positions', total.invalid, 'monitors visited', [...visited].join(','), 'max step/tick', maxStep.toFixed(1));
ok(total.invalid === 0, 'invalid positions during wandering');

// 2. follow cursor across monitors (A -> B -> C -> D -> A), cursor teleports like a real mouse sweep
const path = [[960, 700], [3000, 500], [-700, 700], [700, -400], [900, 800]];
for (const [tx, ty] of path) {
  const sx = cur.x, sy = cur.y;
  brain.command({ type: 'follow', value: true });
  let reached = null; const t0 = T;
  const s = run(40, (t) => { const k = Math.min(1, t / 1.2); cur.x = sx + (tx - sx) * k; cur.y = sy + (ty - sy) * k; });
  const d = Math.hypot(S.px - cur.x, S.py - 70 - cur.y);
  console.log(`cursor -> (${tx},${ty}) monitor ${display(tx, ty)}: Leo at (${S.px.toFixed(0)},${S.py.toFixed(0)}) monitor ${display(S.px, S.py)} dist ${d.toFixed(0)} invalid ${s.invalid} states ${JSON.stringify(s.states)}`);
  ok(s.invalid === 0, 'invalid while following to ' + tx);
  ok(display(S.px, S.py) === display(tx, ty) || d < 400, 'did not follow to monitor ' + display(tx, ty));
}
brain.command({ type: 'follow', value: false });
console.log('max single-tick step (excluding drag):', maxStep.toFixed(1), 'px  (running 210px/s @16ms = 3.4; jump up to ~170)');
ok(maxStep < 180, 'unexpected teleport-like step ' + maxStep);

// 3. remove monitor B and C while Leo stands on B
brain.setState('idle'); S.px = 3500; S.py = 1200; brain.setDisplays([A, B, C, D], 1); run(1, null);
const before = { x: S.px, y: S.py };
brain.setDisplays([A, C, D], 1);
console.log('after removing monitor B: Leo', S.px.toFixed(0), S.py.toFixed(0), 'valid', brain.valid(S.px, S.py));
ok(brain.valid(S.px, S.py), 'invalid after monitor removal');
run(10, null);
brain.setDisplays([A, B, C, D], 1);

// 4. hover / zone / click / drag / cooldowns
brain.setState('idle'); S.px = 960; S.py = 1040; cur.x = 960; cur.y = 1040 - 60;
let hov = 0, n = 0; for (let i = 0; i < 20; i++) { T += 33; brain.tick(); n++; if (brain.isHover()) hov++; }
console.log('hover when cursor on his chest:', hov + '/' + n, ' hover far away:', (cur.x = 100, cur.y = 100, T += 33, brain.tick(), brain.isHover()));
ok(hov === n, 'hover unreliable');
// zone enter latency
cur.x = 960 + 600; cur.y = 1000; brain.setState('idle'); for (let i = 0; i < 5; i++) { T += 33; brain.tick(); }
const zi = []; let enters = 0; const origIn = S.inZone;
let steps = 0; for (let x = 1560; x > 960; x -= 20) { cur.x = x; T += 33; const w = S.inZone; brain.tick(); steps++; if (!w && S.inZone) { enters++; zi.push(Math.round(Math.hypot(S.cur.x - S.px, S.cur.y - (S.py - 44)))); } }
console.log('zone entered', enters, 'time(s) at distance(s)', zi, '(radius 180)');
ok(enters === 1 && zi[0] <= 190 && zi[0] >= 120, 'zone detection off');
// click while idle -> reaction + cooldown; click spam
cur.x = 960; cur.y = 980; brain.setState('idle'); T += 100; brain.tick();
let reacts = []; for (let i = 0; i < 6; i++) { brain.pointerDown(); T += 40; brain.tick(); brain.pointerUp(); T += 40; brain.tick(); reacts.push(S.state); T += 1200; for (let j=0;j<5;j++){T+=33;brain.tick();} }
console.log('slow clicks ->', reacts.join(','));
brain.setState('idle'); T += 3000; brain.tick(); cur.x = 960; cur.y = 980;
let spam = []; for (let i = 0; i < 8; i++) { brain.pointerDown(); T += 20; brain.tick(); brain.pointerUp(); T += 20; brain.tick(); spam.push(S.state); }
console.log('click spam (8 clicks in 0.3s) ->', spam.join(','), ' events (hearts):', brain.drainEvents().length);
// drag across monitors
brain.setState('idle'); for (let i=0;i<3;i++){T+=33;brain.tick();} S.px=960;S.py=1040;cur.x=960;cur.y=980; T+=33; brain.tick();
brain.pointerDown(); cur.x += 3; T += 16; brain.tick(); console.log('pressed, not yet dragging:', brain.isDragging());
cur.x += 20; T += 16; brain.tick(); console.log('dragging:', brain.isDragging(), S.state);
for (let k = 0; k < 120; k++) { cur.x += 30; cur.y -= 4; T += 16; brain.tick(); ok(brain.valid(S.px, S.py), 'invalid while dragging'); }
console.log('dragged to', S.px.toFixed(0), S.py.toFixed(0), 'monitor', display(S.px, S.py));
brain.pointerUp(); console.log('after drop: dragging', brain.isDragging(), 'state', S.state, 'valid', brain.valid(S.px, S.py));
// conflicts: click during jump is ignored
brain.setState('jump', { dx: 80 }); T += 100; brain.tick(); cur.x = S.px; cur.y = S.py - 50; T += 33; brain.tick();
const before2 = S.state; brain.pointerDown(); brain.pointerUp(); T+=16; brain.tick(); console.log('click during jump: state', before2, '->', S.state);
ok(S.state === 'jump', 'jump was interrupted by click');
console.log(fails.length ? 'FAILS: ' + fails.join('; ') : 'ALL SIM CHECKS PASSED');
if (fails.length) process.exitCode = 1;
