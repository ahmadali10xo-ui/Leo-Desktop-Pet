
'use strict';

/* Leo - view layer (one instance per monitor overlay).
 * Draws what the main-process brain tells it to.
 * Forwards pointer events to the main process.
 */
(() => {
  const api = window.leo;
  const A = window.LEO_ATLAS;

  if (!api || !A) {
    console.error('Leo: preload bridge or atlas missing');
    return;
  }

  const canvas = document.getElementById('leo');
  const ctx = canvas.getContext('2d');

  const head = document.createElement('canvas');
  const hctx = head.getContext('2d');

  const heartEl = document.getElementById('heart');
  const img = new Image();

  let ready = false;

  img.onload = () => {
    ready = true;

    if (pending) {
      target = pending;
      dirty = true;
      request();
    }
  };

  img.src = 'assets/leo-atlas.png';

  const NECK = 0.52;
  const FEATHER = 10;

  let target = null;
  let pending = null;

  let gx = 0;
  let gy = 0;

  let dirty = false;
  let raf = 0;
  let lastT = 0;
  let drawKey = '';

  let cssScale = 0;
  let dpr = 0;

  // ---- Main-process messages ----

  api.onFrame((m) => {
    pending = m;

    if (!ready) return;

    target = m;
    dirty = true;
    request();
  });

  api.onHeart((m) => {
    spawnHeart(m.x, m.y);
  });

  function request() {
    if (!raf) {
      lastT = 0;
      raf = requestAnimationFrame(frame);
    }
  }

  // ---- Animation frame ----

  function frame(t) {
    raf = 0;

    const dt = lastT
      ? Math.min(0.1, (t - lastT) / 1000)
      : 1 / 60;

    lastT = t;

    if (!target) return;

    if (!target.vis) {
      canvas.style.visibility = 'hidden';
      return;
    }

    // Smooth head tracking
    const k = 1 - Math.exp(-dt * 9);

    const tx = target.track ? target.gx : 0;
    const ty = target.track ? target.gy : 0;

    gx += (tx - gx) * k;
    gy += (ty - gy) * k;

    const moving =
      Math.abs(tx - gx) > 0.004 ||
      Math.abs(ty - gy) > 0.004;

    if (!moving) {
      gx = tx;
      gy = ty;
    }

    layout(target);
    draw(target);

    if (dirty) dirty = false;

    if (moving) request();
  }

  // ---- Canvas layout ----

  function layout(m) {
    const d = window.devicePixelRatio || 1;

    if (m.scale !== cssScale || d !== dpr) {
      cssScale = m.scale;
      dpr = d;

      canvas.width = Math.round(
        A.cellW * cssScale * dpr
      );

      canvas.height = Math.round(
        A.cellH * cssScale * dpr
      );

      canvas.style.width =
        (A.cellW * cssScale) + 'px';

      canvas.style.height =
        (A.cellH * cssScale) + 'px';

      canvas.style.transformOrigin =
        (A.anchorX * cssScale) + 'px ' +
        (A.anchorY * cssScale) + 'px';

      head.width = canvas.width;
      head.height = canvas.height;

      drawKey = '';
    }

    const left =
      m.x - A.anchorX * cssScale;

    const top =
      m.y - A.anchorY * cssScale - m.jumpY;

    canvas.style.transform =
      'translate3d(' +
      left.toFixed(2) + 'px,' +
      top.toFixed(2) + 'px,0) scaleX(' +
      m.sx + ')';

    canvas.style.visibility = 'visible';
  }

  // ---- Drawing ----

  function draw(m) {
    const q =
      Math.round(gx * 40) + ',' +
      Math.round(gy * 40);

    const key =
      m.row + ':' +
      m.frame + ':' +
      (m.flip ? 1 : 0) + ':' +
      q + ':' +
      (m.track ? 1 : 0);

    if (key === drawKey) return;

    drawKey = key;

    const W = canvas.width;
    const H = canvas.height;
    const sc = W / A.cellW;

    const sx = m.frame * A.cellW;
    const sy = m.row * A.cellH;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    if (m.flip) {
      ctx.translate(W, 0);
      ctx.scale(-1, 1);
    }

    const bb = A.bbox[m.row][m.frame];

    const headTrack =
      m.track &&
      (Math.abs(gx) > 0.01 || Math.abs(gy) > 0.01);

    if (!headTrack) {
      ctx.drawImage(
        img,
        sx, sy,
        A.cellW, A.cellH,
        0, 0,
        W, H
      );

      return;
    }

    // Body and head separation
    const neck = Math.round(
      bb[1] + (bb[3] - bb[1]) * NECK
    );

    const bodyTop = neck - FEATHER;
    const bodySrc = bodyTop - 4;

    ctx.drawImage(
      img,
      sx,
      sy + bodySrc,
      A.cellW,
      A.cellH - bodySrc,
      0,
      bodySrc * sc,
      W,
      (A.cellH - bodySrc) * sc
    );

    // Head scratch layer
    hctx.setTransform(1, 0, 0, 1, 0, 0);
    hctx.globalCompositeOperation = 'source-over';

    hctx.clearRect(0, 0, W, H);

    hctx.drawImage(
      img,
      sx, sy,
      A.cellW, neck,
      0, 0,
      W, neck * sc
    );

    hctx.globalCompositeOperation = 'destination-in';

    const grad = hctx.createLinearGradient(
      0,
      bodyTop * sc,
      0,
      neck * sc
    );

    grad.addColorStop(0, 'rgba(0,0,0,1)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');

    hctx.fillStyle = grad;
    hctx.fillRect(0, 0, W, neck * sc);

    hctx.globalCompositeOperation = 'source-over';

    // Head movement
    const pivotX =
      ((bb[0] + bb[2]) / 2) * sc;

    const pivotY = neck * sc;

    ctx.save();

    ctx.translate(pivotX, pivotY);
    ctx.rotate(gx * 0.06);

    ctx.translate(
      gx * 3.2 * sc,
      gy * 1.6 * sc
    );

    ctx.translate(-pivotX, -pivotY);

    ctx.drawImage(
      head,
      0, 0,
      W, neck * sc,
      0, 0,
      W, neck * sc
    );

    ctx.restore();
  }

  // ==================================================
  // POINTER INPUT
  // ==================================================

  let lastMoveSent = 0;

  // Mouse / touch press
  window.addEventListener('pointerdown', (e) => {
    try {
      document.body.setPointerCapture(e.pointerId);
    } catch (_) {}

    api.pointer({
      type: 'down',
      button: e.button,
      pointerId: e.pointerId
    });

    if (e.button === 0) {
      document.body.classList.add('dragging');
    }
  }, true);

  // Mouse / touch release
  window.addEventListener('pointerup', (e) => {
    api.pointer({
      type: 'up',
      button: e.button,
      pointerId: e.pointerId
    });

    document.body.classList.remove('dragging');

    try {
      if (document.body.hasPointerCapture(e.pointerId)) {
        document.body.releasePointerCapture(e.pointerId);
      }
    } catch (_) {}
  }, true);

  // Pointer cancellation
  window.addEventListener('pointercancel', (e) => {
    api.pointer({
      type: 'cancel',
      pointerId: e.pointerId
    });

    document.body.classList.remove('dragging');
  }, true);

  // Window loses focus
  window.addEventListener('blur', () => {
    api.pointer({ type: 'cancel' });
    document.body.classList.remove('dragging');
  });

  // Faster pointer movement updates
  window.addEventListener('pointermove', (e) => {
    const now = performance.now();

    const interval = e.buttons !== 0 ? 16 : 50;

    if (now - lastMoveSent < interval) return;

    lastMoveSent = now;

    api.pointer({
      type: 'move',
      buttons: e.buttons,
      pointerId: e.pointerId
    });
  }, true);

  // Prevent browser context menu
  window.addEventListener('contextmenu', (e) => {
    e.preventDefault();
  });

  // ---- Heart animation ----

  function spawnHeart(x, y) {
    heartEl.style.left = x + 'px';
    heartEl.style.top = y + 'px';

    heartEl.classList.remove('show');

    void heartEl.offsetWidth;

    heartEl.classList.add('show');
  }

  // ---- Debug ----

  if (location.search.includes('debug')) {
    window.__view = {
      get target() {
        return target;
      },
      draw,
      layout
    };
  }

})();
