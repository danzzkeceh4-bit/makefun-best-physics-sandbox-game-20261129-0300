// Bangun Runtuh — demo scenes. Each scene builds a fresh world from a fixed
// seed, so the same scene always starts the same way (deterministic).
(function (global) {
  'use strict';

  var P = global.BangunPhysics;

  function emptyWorld(seed) {
    return new P.World({ w: 1280, h: 720, groundY: 660, seed: seed || 20261129 });
  }

  // Glue an upper block to the block directly beneath it: the two bottom
  // corners are tied to the two top corners below them (coincident points,
  // rest length 0). The sticks hold the stack up until an impact stretches
  // one past its breaking point, and then the stack comes apart.
  function glueAligned(world, upper, lower, breakAt) {
    var opts = { breakable: true, breakAt: breakAt != null ? breakAt : 8, hidden: true };
    world.addConstraint(upper.points[3], lower.points[0], 'stick', opts);
    world.addConstraint(upper.points[2], lower.points[1], 'stick', opts);
  }

  // Scene 1 — Menara: a 12-block tower (2 aligned columns x 6 rows) with
  // a wrecking ball dropped on top. Aligned columns let each block glue
  // to the one below at coincident corners, so the stack stands on its own
  // until the ball snaps the glue.
  function tower() {
    var world = emptyWorld(11);
    var bw = 64, bh = 24;
    var towerBlocks = [];
    var rows = [];
    for (var row = 0; row < 6; row++) {
      var rowBlocks = [];
      for (var col = 0; col < 2; col++) {
        var x = 640 + (col === 0 ? -bw / 2 : bw / 2);
        var y = 660 - row * bh - bh / 2; // bottom row rests on the ground
        var blk = world.addBox(x, y, bw, bh, { color: row % 2 ? '#c98f4e' : '#b57a3a' });
        towerBlocks.push(blk);
        rowBlocks.push(blk);
      }
      rows.push(rowBlocks);
    }
    for (var r = 1; r < rows.length; r++) {
      for (var c = 0; c < 2; c++) glueAligned(world, rows[r][c], rows[r - 1][c], 2);
    }
    // Cross beam on top, exactly the tower's width, glued the same way.
    var beam = world.addBox(640, 660 - 6 * bh - 9, 128, 18, { color: '#7a5a34' });
    world.addConstraint(beam.points[3], rows[5][0].points[0], 'stick', { breakable: true, breakAt: 2, hidden: true });
    world.addConstraint(beam.points[2], rows[5][1].points[1], 'stick', { breakable: true, breakAt: 2, hidden: true });
    // Ball drops just left of the beam's edge with extra mass: it clips the
    // beam, snaps the glue and topples the tower.
    var ball = world.addBall(570, 120, 26, { color: '#e05252', mass: 10 });
    world.tower = { blocks: towerBlocks, beam: beam, ball: ball, baseY: 660 };
    world.sceneName = 'Menara';
    world.sceneHint = 'Bola baja jatuh ke menara 12 balok — lihat runtuhnya!';
    return world;
  }

  // Scene 2 — Jembatan + Mobil: a rope bridge across a gap, a two-wheel car
  // drives over it. The car is a box body with two motor wheels.
  function bridgeCar() {
    var world = emptyWorld(22);
    // Two cliffs (static pinned anchors) leaving a gap in the middle.
    // One anchor point per cliff edge; ropes hang the bridge from them.
    var anchors = [
      world.addPoint(360, 520, { pinned: true }),
      world.addPoint(920, 520, { pinned: true }),
    ];
    // Rope bridge: planks hung by rope constraints between the cliffs.
    var planks = [];
    var prev = null;
    for (var i = 0; i < 11; i++) {
      var x = 400 + i * 48;
      var plank = world.addBox(x, 540, 46, 12, { color: '#8a6a42' });
      planks.push(plank);
      if (i === 0) {
        world.addConstraint(anchors[0], plank.points[0], 'rope', { rest: 40 });
        world.addConstraint(anchors[0], plank.points[3], 'rope', { rest: 40 });
      }
      if (prev) {
        world.addConstraint(prev.points[1], plank.points[0], 'rope', { rest: 6 });
        world.addConstraint(prev.points[2], plank.points[3], 'rope', { rest: 6 });
      }
      prev = plank;
    }
    world.addConstraint(planks[10].points[1], anchors[1], 'rope', { rest: 40 });
    world.addConstraint(planks[10].points[2], anchors[1], 'rope', { rest: 40 });

    // The car: body box + two motor wheels linked by sticks.
    var body = world.addBox(240, 500, 110, 34, { color: '#3f7fbf' });
    var w1 = world.addWheel(205, 545, 20);
    var w2 = world.addWheel(275, 545, 20);
    w1.motor = 2.2; w2.motor = 2.2;
    world.addConstraint(body.points[3], w1, 'stick', { rest: 42 });
    world.addConstraint(body.points[2], w2, 'stick', { rest: 42 });
    world.addConstraint(w1, w2, 'stick', { rest: 70 });
    world.car = { body: body, wheels: [w1, w2], startX: 240 };
    world.anchors = anchors;
    world.sceneName = 'Jembatan';
    world.sceneHint = 'Mobil melintas di atas jembatan tali — goyang atau runtuh?';
    return world;
  }

  // Scene 3 — Domino: 20 blocks in a row, a trigger ball knocks the first.
  function domino() {
    var world = emptyWorld(33);
    var blocks = [];
    for (var i = 0; i < 20; i++) {
      var x = 300 + i * 26;
      var block = world.addBox(x, 648, 12, 44, { color: i % 2 ? '#4e7fc9' : '#c94e4e' });
      // Lean every domino ~13 deg to the right: each one sits just past
      // balance, so a tap from its neighbour tips it onto the next.
      var c = world.centroid(block);
      var a = 0.22, ca = Math.cos(a), sa = Math.sin(a);
      for (var k = 0; k < block.points.length; k++) {
        var p = block.points[k];
        var dx = p.x - c.x, dy = p.y - c.y;
        p.x = c.x + dx * ca - dy * sa;
        p.y = c.y + dx * sa + dy * ca;
        p.px = p.x; p.py = p.y;
      }
      blocks.push(block);
    }
    var ball = world.addBall(210, 600, 20, { color: '#e05252', mass: 5 });
    ball.px = ball.x - 5; // gentle rolling start towards the first domino
    world.domino = { blocks: blocks, ball: ball };
    world.sceneName = 'Domino';
    world.sceneHint = 'Bola pemicu menjatuhkan 20 domino berantai.';
    return world;
  }

  // Scene 4 — Ketapel: a stepped stack of blocks (left-aligned columns,
  // each upper block glued to the one below) with a cannon ball fired at it.
  function catapult() {
    var world = emptyWorld(44);
    var blocks = [];
    var rows = [];
    for (var row = 0; row < 4; row++) {
      var rowBlocks = [];
      for (var col = 0; col < 4 - row; col++) {
        var x = 880 + col * 52;
        var y = 648 - row * 26;
        var blk = world.addBox(x, y, 48, 24, { color: row % 2 ? '#c98f4e' : '#7a9a4e' });
        blocks.push(blk);
        rowBlocks.push(blk);
      }
      rows.push(rowBlocks);
    }
    for (var r = 1; r < rows.length; r++) {
      for (var c = 0; c < rows[r].length; c++) glueAligned(world, rows[r][c], rows[r - 1][c], 4);
    }
    // Cannon ball drops from above the pyramid (vertical impact, like the
    // tower wrecking ball) — a horizontal roll loses too much speed to
    // ground friction before it arrives.
    var ball = world.addBall(958, 150, 24, { color: '#e05252', mass: 8 });
    world.catapult = { blocks: blocks, ball: ball };
    world.sceneName = 'Ketapel';
    world.sceneHint = 'Bola meriam jatuh ke tumpukan balok.';
    return world;
  }

  global.BangunScenes = {
    tower: tower, bridgeCar: bridgeCar, domino: domino, catapult: catapult,
    emptyWorld: emptyWorld,
    names: ['tower', 'bridgeCar', 'domino', 'catapult'],
  };
})(typeof window !== 'undefined' ? window : globalThis);
