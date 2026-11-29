// Bangun Runtuh — physics engine (verlet integration, written from scratch).
// No external libraries, no network. Deterministic when fed a seeded RNG.
(function (global) {
  'use strict';

  // Seeded PRNG (mulberry32) so demo scenes are reproducible.
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function Point(x, y, opts) {
    opts = opts || {};
    this.x = x; this.y = y;
    this.px = x; this.py = y;
    this.pinned = !!opts.pinned;
    this.r = opts.r || 0;          // collision radius (0 = point)
    this.friction = opts.friction != null ? opts.friction : 0.98;
    this.restitution = opts.restitution != null ? opts.restitution : 0.15;
    this.mass = opts.mass || 1;
    this.color = opts.color || '#c98f4e';
    this.kind = opts.kind || 'point';
    this.id = opts.id || 0;
  }

  // A constraint links two points. type: 'stick' (rigid), 'rope' (max length only),
  // 'spring' (soft, bouncy). stiffness 1 = fully rigid per iteration.
  function Constraint(a, b, type, opts) {
    opts = opts || {};
    this.a = a; this.b = b;
    this.type = type || 'stick';
    this.rest = opts.rest != null ? opts.rest : Math.hypot(b.x - a.x, b.y - a.y);
    this.stiffness = opts.stiffness != null ? opts.stiffness : 1;
    this.hidden = !!opts.hidden;
    // Breakable glue: a stick that snaps when stretched past breakAt.
    // Used to hold stacked blocks up until an impact breaks the bond.
    this.breakable = !!opts.breakable;
    this.breakAt = opts.breakAt != null ? opts.breakAt : 8;
  }

  function World(opts) {
    opts = opts || {};
    this.w = opts.w || 1280;
    this.h = opts.h || 720;
    this.groundY = opts.groundY != null ? opts.groundY : 660;
    this.gravity = opts.gravity != null ? opts.gravity : 0.55;
    this.gravityScale = 1;
    this.iterations = opts.iterations || 10;
    this.airFriction = 0.999;
    this.points = [];
    this.constraints = [];
    this.shapes = [];   // boxes (for box-vs-box support in collide)
    this.bombs = [];   // {x, y, r, power, fuse}
    this.time = 0;
    this.stepCount = 0;
    this.rng = mulberry32(opts.seed || 1337);
    this._nextId = 1;
  }

  World.prototype.addPoint = function (x, y, opts) {
    const p = new Point(x, y, opts);
    p.id = this._nextId++;
    this.points.push(p);
    return p;
  };

  World.prototype.addConstraint = function (a, b, type, opts) {
    const c = new Constraint(a, b, type, opts);
    this.constraints.push(c);
    return c;
  };

  // A rigid box: 4 corner points + 4 edges + 2 diagonals.
  World.prototype.addBox = function (cx, cy, w, h, opts) {
    opts = opts || {};
    const hw = w / 2, hh = h / 2;
    const color = opts.color || '#c98f4e';
    // High ground friction on the corners (0.35 keeps ~0.3% of horizontal
    // speed per step while touching the ground): a shove tips the box
    // over instead of sliding it along, which is what makes dominoes fall.
    const pts = [
      this.addPoint(cx - hw, cy - hh, { color: color, kind: 'box', friction: 0.35 }),
      this.addPoint(cx + hw, cy - hh, { color: color, kind: 'box', friction: 0.35 }),
      this.addPoint(cx + hw, cy + hh, { color: color, kind: 'box', friction: 0.35 }),
      this.addPoint(cx - hw, cy + hh, { color: color, kind: 'box', friction: 0.35 }),
    ];
    const edges = [[0, 1], [1, 2], [2, 3], [3, 0], [0, 2], [1, 3]];
    for (let i = 0; i < edges.length; i++) {
      this.addConstraint(pts[edges[i][0]], pts[edges[i][1]], 'stick', { stiffness: 1 });
    }
    const shape = { points: pts, kind: 'box', cx: cx, cy: cy, w: w, h: h, color: color };
    this.shapes.push(shape);
    return shape;
  };

  World.prototype.addBall = function (x, y, r, opts) {
    opts = opts || {};
    return this.addPoint(x, y, {
      r: r, kind: 'ball', color: opts.color || '#e05252',
      restitution: opts.restitution != null ? opts.restitution : 0.45,
      // Balls roll: very low ground friction so a rolling start keeps going.
      friction: opts.friction != null ? opts.friction : 0.999,
      mass: opts.mass || (r / 10),
    });
  };

  // A wheel: a point with a radius that can be motor-driven (spins by
  // pushing itself sideways along the ground / against contacts).
  World.prototype.addWheel = function (x, y, r, opts) {
    opts = opts || {};
    const p = this.addPoint(x, y, {
      r: r, kind: 'wheel', color: opts.color || '#3a3f4a',
      restitution: 0.2, friction: 0.9, mass: opts.mass || 2,
    });
    p.motor = 0; // angular speed set by the car controller
    return p;
  };

  World.prototype.addBomb = function (x, y) {
    this.bombs.push({ x: x, y: y, r: 130, power: 26, fuse: 45 });
  };

  World.prototype.explode = function (bx, by, radius, power) {
    for (let i = 0; i < this.points.length; i++) {
      const p = this.points[i];
      if (p.pinned) continue;
      const dx = p.x - bx, dy = p.y - by;
      const d = Math.hypot(dx, dy) || 1;
      if (d < radius) {
        const f = (1 - d / radius) * power;
        p.px -= (dx / d) * f;
        p.py -= (dy / d) * f;
      }
    }
  };

  World.prototype.step = function () {
    const g = this.gravity * this.gravityScale;
    const pts = this.points;
    // 1. Verlet integration, with a speed cap: a point moving faster than
    // 16 px per step would tunnel straight through thin boxes (the beam
    // is only 18 px thick), so clamp the whole displacement.
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (p.pinned) { p.px = p.x; p.py = p.y; continue; }
      const vx = (p.x - p.px) * this.airFriction;
      const vy = (p.y - p.py) * this.airFriction;
      let nx = p.x + vx;
      let ny = p.y + vy + g * p.mass * 0.9;
      let dx = nx - p.x, dy = ny - p.y;
      const sp = Math.hypot(dx, dy);
      const maxV = 16;
      if (sp > maxV) {
        dx *= maxV / sp; dy *= maxV / sp;
        nx = p.x + dx; ny = p.y + dy;
      }
      p.px = p.x; p.py = p.y;
      p.x = nx;
      p.y = ny;
      // Motor wheels roll forward on their own.
      if (p.kind === 'wheel' && p.motor) {
        p.x += p.motor;
        if (p.y + p.r >= this.groundY - 1) p.y = this.groundY - p.r;
      }
    }
    // 2. Satisfy constraints several times.
    for (let it = 0; it < this.iterations; it++) {
      for (let i = 0; i < this.constraints.length; i++) {
        const c = this.constraints[i];
        const a = c.a, b = c.b;
        let dx = b.x - a.x, dy = b.y - a.y;
        const d = Math.hypot(dx, dy) || 0.0001;
        const diff = (d - c.rest) / d;
        if (c.type === 'rope' && d <= c.rest) continue; // rope only pulls
        const k = c.type === 'spring' ? c.stiffness * 0.35 : c.stiffness;
        const offX = dx * diff * 0.5 * k;
        const offY = dy * diff * 0.5 * k;
        if (!a.pinned) { a.x += offX; a.y += offY; }
        if (!b.pinned) { b.x -= offX; b.y -= offY; }
      }
      this.collide();
    }
    // 3. Snap breakable glue stretched past its limit by an impact.
    for (let i = this.constraints.length - 1; i >= 0; i--) {
      const c = this.constraints[i];
      if (!c.breakable) continue;
      const d = Math.hypot(c.b.x - c.a.x, c.b.y - c.a.y);
      if (Math.abs(d - c.rest) > c.breakAt) this.constraints.splice(i, 1);
    }
    // 4. Bombs tick down and blow up.
    for (let i = this.bombs.length - 1; i >= 0; i--) {
      const bomb = this.bombs[i];
      bomb.fuse--;
      if (bomb.fuse <= 0) {
        this.explode(bomb.x, bomb.y, bomb.r, bomb.power);
        this.bombs.splice(i, 1);
      }
    }
    this.time += 1 / 60;
    this.stepCount++;
  };

  // Circle-circle, circle-segment (stick edges) and arena bounds.
  World.prototype.collide = function () {
    const pts = this.points;
    // Points vs ground and walls.
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (p.pinned) continue;
      const r = p.r;
      if (p.y + r > this.groundY) {
        p.y = this.groundY - r;
        p.py = p.y + (p.y - p.py) * -p.restitution * 0.4;
        // Ground friction: bleed off horizontal velocity while in contact,
        // so towers settle instead of sliding forever.
        const vx = p.x - p.px;
        p.px = p.x - vx * p.friction;
      }
      if (p.x - r < 0) { p.x = r; }
      if (p.x + r > this.w) { p.x = this.w - r; }
      if (p.y - r < 0) { p.y = r; }
    }
    // Circle vs circle (balls and wheels only; box corners have r = 0).
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      if (a.r <= 0) continue;
      for (let j = i + 1; j < pts.length; j++) {
        const b = pts[j];
        if (b.r <= 0) continue;
        const dx = b.x - a.x, dy = b.y - a.y;
        const min = a.r + b.r;
        const d2 = dx * dx + dy * dy;
        if (d2 < min * min && d2 > 0.0001) {
          const d = Math.sqrt(d2);
          const push = (min - d) / d * 0.5;
          const ox = dx * push, oy = dy * push;
          if (!a.pinned) { a.x -= ox; a.y -= oy; }
          if (!b.pinned) { b.x += ox; b.y += oy; }
        }
      }
    }
    // Box corners vs ball/wheel circles: push the corner out of the circle.
    for (let i = 0; i < pts.length; i++) {
      const c = pts[i];
      if (c.r <= 0) continue;
      for (let j = 0; j < pts.length; j++) {
        const p = pts[j];
        if (p === c || p.r > 0 || p.pinned) continue;
        const dx = p.x - c.x, dy = p.y - c.y;
        const d = Math.hypot(dx, dy);
        if (d < c.r && d > 0.0001) {
          const push = c.r - d;
          p.x += (dx / d) * push;
          p.y += (dy / d) * push;
        }
      }
    }
    // Point-in-box support was tried and removed: coincident contacts made
    // the solver fuse neighbouring boxes into one tumbling body. Stacking
    // support now comes from breakable glue constraints (see scenes.js),
    // which hold a stack up until an impact stretches them past breakAt.
    // Circle vs box edge (stick segment): push the edge's endpoints away
    // from the circle, weighted by where the contact lands. Hitting a box
    // high on its side tips it over instead of just shoving it along.
    for (let i = 0; i < this.constraints.length; i++) {
      const c = this.constraints[i];
      if (c.type !== 'stick') continue;
      const a = c.a, b = c.b;
      if (a.r > 0 || b.r > 0 || a.pinned && b.pinned) continue;
      for (let k = 0; k < pts.length; k++) {
        const s = pts[k];
        if (s.r <= 0 || s.pinned) continue;
        const abx = b.x - a.x, aby = b.y - a.y;
        const len2 = abx * abx + aby * aby || 0.0001;
        let t = ((s.x - a.x) * abx + (s.y - a.y) * aby) / len2;
        t = Math.max(0, Math.min(1, t));
        const cx = a.x + abx * t, cy = a.y + aby * t;
        const dx = s.x - cx, dy = s.y - cy;
        const d = Math.hypot(dx, dy);
        if (d < s.r && d > 0.0001) {
          const push = s.r - d;
          const nx = dx / d, ny = dy / d;
          const wa = 1 - t, wb = t;
          // Segment moves away from the circle centre, ball away from the segment.
          if (!a.pinned) { a.x -= nx * push * wa; a.y -= ny * push * wa; }
          if (!b.pinned) { b.x -= nx * push * wb; b.y -= ny * push * wb; }
          s.x += nx * push * 0.5;
          s.y += ny * push * 0.5;
        }
      }
    }
  };

  // Centre of a shape's points (for scoring / camera).
  World.prototype.centroid = function (shape) {
    let x = 0, y = 0;
    for (let i = 0; i < shape.points.length; i++) { x += shape.points[i].x; y += shape.points[i].y; }
    return { x: x / shape.points.length, y: y / shape.points.length };
  };

  global.BangunPhysics = {
    World: World, Point: Point, Constraint: Constraint, mulberry32: mulberry32,
  };
})(typeof window !== 'undefined' ? window : globalThis);
