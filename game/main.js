// Bangun Runtuh — game UI: canvas rendering, toolbar, tools, scoring.
// Plain scripts, no modules, no network: physics.js + scenes.js load first.
(function () {
  'use strict';

  var canvas = document.getElementById('game');
  var ctx = canvas.getContext('2d');
  var statusEl = document.getElementById('status');
  var W = 1280, H = 720, GROUND = 660;

  var world = null;
  var sceneKey = 'tower';
  var running = true;       // physics live
  var buildMode = true;     // paused while building
  var tool = 'block';
  var drag = null;          // {x0,y0,x1,y1} while placing
  var dragPoint = null;     // point being dragged
  var hover = { x: 0, y: 0 };
  var gravityScale = 1;
  var startTime = 0;        // seconds since scene start (for stability score)
  var collapseTime = null;  // seconds until the tower first moved a lot
  var towerBaseline = null; // snapshot of tower block centres at start
  var placedCount = 0;
  var rng = BangunPhysics.mulberry32(20261129);

  // ---- scene management -------------------------------------------------
  function loadScene(key) {
    sceneKey = key;
    boxShapes = [];
    world = BangunScenes[key]();
    running = true;
    buildMode = false;
    startTime = world.time;
    collapseTime = null;
    placedCount = 0;
    towerBaseline = null;
    if (world.tower) {
      towerBaseline = world.tower.blocks.map(function (b) {
        var c = world.centroid(b);
        return { x: c.x, y: c.y };
      });
    }
    document.getElementById('scene-name').textContent = world.sceneName;
    document.getElementById('scene-hint').textContent = world.sceneHint;
    updatePanel();
  }

  // ---- tools ------------------------------------------------------------
  var TOOLS = ['block', 'ball', 'wheel', 'rope', 'spring', 'pin', 'bomb', 'erase', 'drag'];
  var TOOL_LABEL = {
    block: 'Balok', ball: 'Bola', wheel: 'Roda', rope: 'Tali',
    spring: 'Pegas', pin: 'Pin', bomb: 'Bom', erase: 'Hapus', drag: 'Geser',
  };

  function setTool(t) {
    tool = t;
    var btns = document.querySelectorAll('#toolbar button[data-tool]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].classList.toggle('active', btns[i].getAttribute('data-tool') === t);
    }
    document.getElementById('tool-name').textContent = TOOL_LABEL[t];
    canvas.style.cursor = t === 'drag' ? 'grab' : 'crosshair';
  }

  function nearestPoint(x, y, maxDist) {
    var best = null, bestD = maxDist;
    for (var i = 0; i < world.points.length; i++) {
      var p = world.points[i];
      var d = Math.hypot(p.x - x, p.y - y);
      if (d < bestD) { bestD = d; best = p; }
    }
    return best;
  }

  function placeAt(x0, y0, x1, y1) {
    var dx = x1 - x0, dy = y1 - y0;
    var len = Math.hypot(dx, dy);
    if (tool === 'block') {
      var w = Math.max(24, Math.min(220, Math.abs(dx) || 64));
      var h = Math.max(14, Math.min(120, Math.abs(dy) || 24));
      world.addBox((x0 + x1) / 2, (y0 + y1) / 2, w, h, { color: pick(['#c98f4e', '#b57a3a', '#7a9a4e', '#4e7fc9']) });
      placedCount++;
    } else if (tool === 'ball') {
      var r = Math.max(8, Math.min(60, len / 2 || 18));
      world.addBall(x0, y0, r);
      placedCount++;
    } else if (tool === 'wheel') {
      var w2 = world.addWheel(x0, y0, Math.max(12, Math.min(40, len / 2 || 20)));
      w2.motor = 1.6;
      placedCount++;
    } else if (tool === 'rope' || tool === 'spring') {
      var a = nearestPoint(x0, y0, 60) || world.addPoint(x0, y0, { pinned: true, color: '#888' });
      var b = nearestPoint(x1, y1, 60) || world.addPoint(x1, y1, { pinned: true, color: '#888' });
      world.addConstraint(a, b, tool, { stiffness: tool === 'spring' ? 0.4 : 1 });
      placedCount++;
    } else if (tool === 'pin') {
      var p = nearestPoint(x0, y0, 40);
      if (p) p.pinned = true;
    } else if (tool === 'bomb') {
      world.addBomb(x0, y0);
      placedCount++;
    }
    updatePanel();
  }

  function pick(arr) { return arr[Math.floor(rng() * arr.length)]; }

  // ---- input ------------------------------------------------------------
  function canvasPos(ev) {
    var rect = canvas.getBoundingClientRect();
    return {
      x: (ev.clientX - rect.left) * (W / rect.width),
      y: (ev.clientY - rect.top) * (H / rect.height),
    };
  }

  canvas.addEventListener('pointerdown', function (ev) {
    var pos = canvasPos(ev);
    if (tool === 'erase') {
      var p = nearestPoint(pos.x, pos.y, 30);
      if (p) {
        world.points = world.points.filter(function (q) { return q !== p; });
        world.constraints = world.constraints.filter(function (c) { return c.a !== p && c.b !== p; });
        updatePanel();
      }
      return;
    }
    if (tool === 'drag') {
      dragPoint = nearestPoint(pos.x, pos.y, 40);
      return;
    }
    drag = { x0: pos.x, y0: pos.y, x1: pos.x, y1: pos.y };
  });

  canvas.addEventListener('pointermove', function (ev) {
    var pos = canvasPos(ev);
    hover = pos;
    if (drag) { drag.x1 = pos.x; drag.y1 = pos.y; }
    if (dragPoint) { dragPoint.x = pos.x; dragPoint.y = pos.y; dragPoint.px = pos.x; dragPoint.py = pos.y; }
  });

  canvas.addEventListener('pointerup', function (ev) {
    var pos = canvasPos(ev);
    if (drag) { placeAt(drag.x0, drag.y0, pos.x, pos.y); drag = null; }
    dragPoint = null;
  });

  canvas.addEventListener('contextmenu', function (ev) { ev.preventDefault(); drag = null; });

  document.addEventListener('keydown', function (ev) {
    if (ev.code === 'Space') { ev.preventDefault(); togglePlay(); }
    else if (ev.key === 'r' || ev.key === 'R') { loadScene(sceneKey); }
    else if (ev.key === 'Escape') { drag = null; setTool('drag'); }
    else if (ev.key === 'g' || ev.key === 'G') { flipGravity(); }
  });

  function togglePlay() {
    running = !running;
    document.getElementById('play-btn').textContent = running ? '⏸ Jeda (Spasi)' : '▶ Jalan (Spasi)';
  }

  function flipGravity() {
    gravityScale = -gravityScale;
    world.gravityScale = gravityScale;
    document.getElementById('gravity-label').textContent = 'Gravitasi: ' + (gravityScale > 0 ? '↓ normal' : '↑ terbalik');
  }

  // ---- scoring ----------------------------------------------------------
  function updatePanel() {
    var parts = world.points.length;
    var elapsed = Math.max(0, world.time - startTime);
    var stability = '—';
    if (world.tower && towerBaseline) {
      var moved = 0;
      for (var i = 0; i < world.tower.blocks.length; i++) {
        var c = world.centroid(world.tower.blocks[i]);
        if (Math.hypot(c.x - towerBaseline[i].x, c.y - towerBaseline[i].y) > 26) moved++;
      }
      if (moved >= 4 && collapseTime === null) collapseTime = elapsed;
      stability = collapseTime === null
        ? 'Menara bertahan ' + elapsed.toFixed(1) + ' dtk'
        : 'Runtuh dalam ' + collapseTime.toFixed(1) + ' dtk';
    }
    var dist = '—';
    if (world.car) {
      var cx = world.centroid(world.car.body).x;
      dist = 'Mobil: ' + Math.max(0, Math.round(cx - world.car.startX)) + ' px';
    }
    var fallen = '—';
    if (world.domino) {
      var n = 0;
      for (var j = 0; j < world.domino.blocks.length; j++) {
        var p0 = world.domino.blocks[j].points[0], p1 = world.domino.blocks[j].points[1];
        // Top edge is 12 px long: standing it is horizontal (|dy| ~ 0),
        // fallen 90 deg it is vertical (|dy| ~ 12). Half-way = fallen.
        if (Math.abs(p0.y - p1.y) > 6) n++;
      }
      fallen = 'Domino jatuh: ' + n + ' / ' + world.domino.blocks.length;
    }
    document.getElementById('stat-parts').textContent = 'Bagian: ' + parts;
    document.getElementById('stat-stability').textContent = stability;
    document.getElementById('stat-vehicle').textContent = dist;
    document.getElementById('stat-domino').textContent = fallen;
    document.getElementById('stat-time').textContent = 'Waktu: ' + elapsed.toFixed(1) + ' dtk';
    document.getElementById('stat-placed').textContent = 'Kamu menaruh: ' + placedCount;
  }

  // ---- rendering --------------------------------------------------------
  function draw() {
    // Sky gradient + sun + ground.
    var sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#7ec8e3');
    sky.addColorStop(0.75, '#cfeef7');
    sky.addColorStop(1, '#e8f6df');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#ffd94d';
    ctx.beginPath(); ctx.arc(1120, 90, 42, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#8a6a42';
    ctx.fillRect(0, GROUND, W, H - GROUND);
    ctx.fillStyle = '#6f9a4e';
    ctx.fillRect(0, GROUND, W, 10);
    // Bridge cliffs.
    if (sceneKey === 'bridgeCar') {
      ctx.fillStyle = '#7a5a34';
      ctx.fillRect(0, 520, 360, 140);
      ctx.fillRect(920, 520, 360, 140);
    }
    // Constraints: ropes (brown), springs (green coils), sticks (hidden inside boxes).
    for (var i = 0; i < world.constraints.length; i++) {
      var c = world.constraints[i];
      if (c.hidden) continue;
      if (c.type === 'stick') continue; // box edges are drawn with the box
      ctx.strokeStyle = c.type === 'rope' ? '#6b4a2a' : '#4e9a4e';
      ctx.lineWidth = c.type === 'rope' ? 2 : 3;
      ctx.beginPath(); ctx.moveTo(c.a.x, c.a.y); ctx.lineTo(c.b.x, c.b.y); ctx.stroke();
    }
    // Points: balls, wheels, pins.
    for (var j = 0; j < world.points.length; j++) {
      var p = world.points[j];
      if (p.kind === 'ball') {
        ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 2; ctx.stroke();
      } else if (p.kind === 'wheel') {
        ctx.fillStyle = '#22252c';
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#c9ccd4';
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 0.4, 0, Math.PI * 2); ctx.fill();
      } else if (p.pinned) {
        ctx.fillStyle = '#333';
        ctx.beginPath(); ctx.arc(p.x, p.y, 5, 0, Math.PI * 2); ctx.fill();
      }
    }
    // Boxes are drawn from the registered box shapes (see drawBoxes).
    drawBoxes();
    // Bombs (fuse countdown).
    for (var b = 0; b < world.bombs.length; b++) {
      var bomb = world.bombs[b];
      ctx.fillStyle = '#222';
      ctx.beginPath(); ctx.arc(bomb.x, bomb.y, 12, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ff5a3c';
      ctx.font = 'bold 13px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(String(Math.ceil(bomb.fuse / 60)), bomb.x, bomb.y - 18);
    }
    // Drag preview.
    if (drag) {
      ctx.strokeStyle = 'rgba(20,60,120,0.8)';
      ctx.setLineDash([6, 4]); ctx.lineWidth = 2;
      ctx.strokeRect(Math.min(drag.x0, drag.x1), Math.min(drag.y0, drag.y1),
        Math.abs(drag.x1 - drag.x0) || 4, Math.abs(drag.y1 - drag.y0) || 4);
      ctx.setLineDash([]);
    }
    // Title.
    ctx.fillStyle = 'rgba(20,40,60,0.85)';
    ctx.font = 'bold 30px sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('BANGUN RUNTUH', 24, 44);
    ctx.font = '15px sans-serif';
    ctx.fillText('Physics sandbox — bangun, lalu runtuhkan', 24, 66);
  }

  // Boxes are stored implicitly: find every 4-point stick clique by scanning
  // box shapes kept on the world (scene shapes + user boxes tracked below).
  var boxShapes = [];
  function drawBoxes() {
    for (var i = 0; i < boxShapes.length; i++) {
      var shape = boxShapes[i];
      var pts = shape.points;
      if (pts.length < 4) continue;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (var j = 1; j < 4; j++) ctx.lineTo(pts[j].x, pts[j].y);
      ctx.closePath();
      ctx.fillStyle = shape.color || '#c98f4e';
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.3)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      // Wood grain line.
      ctx.strokeStyle = 'rgba(0,0,0,0.15)';
      ctx.beginPath();
      ctx.moveTo((pts[0].x + pts[3].x) / 2, (pts[0].y + pts[3].y) / 2);
      ctx.lineTo((pts[1].x + pts[2].x) / 2, (pts[1].y + pts[2].y) / 2);
      ctx.stroke();
    }
  }

  // Wrap World.addBox so every box is registered for drawing.
  var origAddBox = BangunPhysics.World.prototype.addBox;
  BangunPhysics.World.prototype.addBox = function (cx, cy, w, h, opts) {
    var shape = origAddBox.call(this, cx, cy, w, h, opts);
    boxShapes.push(shape);
    return shape;
  };

  // ---- toolbar wiring ---------------------------------------------------
  var toolBtns = document.querySelectorAll('#toolbar button[data-tool]');
  for (var i = 0; i < toolBtns.length; i++) {
    toolBtns[i].addEventListener('click', function (ev) {
      setTool(ev.currentTarget.getAttribute('data-tool'));
    });
  }
  document.getElementById('play-btn').addEventListener('click', togglePlay);
  document.getElementById('reset-btn').addEventListener('click', function () { loadScene(sceneKey); });
  document.getElementById('gravity-flip').addEventListener('click', flipGravity);
  var slider = document.getElementById('gravity-slider');
  slider.addEventListener('input', function () {
    gravityScale = Math.abs(gravityScale) * Number(slider.value);
    world.gravityScale = gravityScale;
    document.getElementById('gravity-value').textContent = Number(slider.value).toFixed(1) + '×';
  });
  var sceneBtns = document.querySelectorAll('#scenes button[data-scene]');
  for (var s = 0; s < sceneBtns.length; s++) {
    sceneBtns[s].addEventListener('click', function (ev) {
      boxShapes = [];
      loadScene(ev.currentTarget.getAttribute('data-scene'));
    });
  }

  // ---- screenshot mode (?shot=collapse|vehicle|toolbar|result&seed=N) ----
  // Deterministic: build the scene, step the physics a fixed number of
  // frames with no user input, then render once. Used for screenshots/.
  var params = new URLSearchParams(location.search);
  var shot = params.get('shot');
  window.__shotReady = false;

  function runShot() {
    var steps = 0;
    if (shot === 'collapse') { loadScene('tower'); steps = 200; }
    else if (shot === 'vehicle') { loadScene('bridgeCar'); steps = 100; }
    else if (shot === 'toolbar') { loadScene('tower'); steps = 30; setTool('block'); }
    else if (shot === 'result') { loadScene('domino'); steps = 320; }
    else { loadScene('tower'); steps = 10; }
    for (var i = 0; i < steps; i++) world.step();
    updatePanel();
    draw();
    window.__shotReady = true;
    window.__shotInfo = {
      shot: shot, steps: steps, parts: world.points.length,
      time: world.time, collapseTime: collapseTime,
    };
  }

  // ---- main loop --------------------------------------------------------
  function frame() {
    if (running && !shot) {
      world.step();
      if (world.stepCount % 6 === 0) updatePanel();
    }
    if (!shot) draw();
    requestAnimationFrame(frame);
  }

  // Canvas sizing: fixed internal resolution, CSS scales it.
  canvas.width = W;
  canvas.height = H;

  if (shot) {
    boxShapes = [];
    loadScene(sceneKey);
    // loadScene resets boxShapes indirectly via scene build order; re-run.
    runShot();
  } else {
    boxShapes = [];
    loadScene('tower');
    setTool('block');
    frame();
  }

  // Expose a small debug handle for the play-test driver.
  window.__bangun = {
    state: function () {
      return {
        scene: sceneKey, running: running, tool: tool,
        points: world.points.length, constraints: world.constraints.length,
        time: world.time, collapseTime: collapseTime,
        carX: world.car ? world.centroid(world.car.body).x : null,
        dominoFallen: world.domino ? world.domino.blocks.filter(function (b) {
          return Math.abs(b.points[0].y - b.points[1].y) > 6;
        }).length : null,
      };
    },
    loadScene: function (k) { boxShapes = []; loadScene(k); },
    step: function (n) { for (var i = 0; i < (n || 1); i++) world.step(); updatePanel(); },
  };
})();
