/**
 * Shared spiral-galaxy geometry for the Leadership & Community card.
 *
 * markdown/lcu.md replaces the old point-cloud galaxy with one baked 640x640
 * face-on spiral (see scripts/bake-galaxy.mjs) plus a small vector layer:
 * a dotted ring at 1.15x the arm extent, 5-6 bright spiked stars and a 7-node
 * constellation. The stage ellipse still uses the existing tilt (-20 deg) and
 * flatten (0.55), so one baked disc fits any stage size.
 */

export const GALAXY_FLAT = 0.55;
export const GALAXY_TILT_DEG = -20;
export const GALAXY_TILT = (GALAXY_TILT_DEG * Math.PI) / 180;
export const GALAXY_SEED = "Arjun07707";

// Baked disc: 640x640 transparent face-on WebP, half-size 320 maps onto stage rx.
export const GALAXY_ART_SIZE = 640;
export const GALAXY_ART_HALF = GALAXY_ART_SIZE / 2;
export const ARM_EXTENT_FRACTION = 0.8;
export const RING_FACTOR = 1.15;
export const RING_SCALE = ARM_EXTENT_FRACTION * RING_FACTOR; // 0.92 of the stage ellipse
export const RING_DOTS = 64;
export const BRIGHT_STARS = 6;
export const BRIGHT_STAR_COLORS = ["#FFFFFF", "#FF9ACB", "#CFE0FF"];
export const CONSTELLATION_NODES = 7;

// Arm spine constants shared with scripts/bake-galaxy.mjs so vector arm pulses
// run along the same log-spiral as the baked arms.
export const ARM_R0_FRAC = 8 / 320;
export const ARM_B = 0.24;
export const ARM_PHASE = 0.12;
export const ARM_THETA_MAX = Math.log(ARM_EXTENT_FRACTION / ARM_R0_FRAC) / ARM_B;

export function hashSeed(str) {
  let h = 2166136261 >>> 0;
  for (const ch of String(str)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}

export function rng(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function ellipseHalfExtents(rx, ry, tilt) {
  const c = Math.cos(tilt);
  const s = Math.sin(tilt);
  return {
    hw: Math.sqrt((rx * c) ** 2 + (ry * s) ** 2),
    hh: Math.sqrt((rx * s) ** 2 + (ry * c) ** 2),
  };
}

export function rectClearOfBoxes(x, y, w, h, boxes, gap) {
  return boxes.every((b) => {
    const top = b.top !== undefined ? b.top : b.y;
    const bottom = b.bottom !== undefined ? b.bottom : b.y + b.h;
    return x + w <= b.x - gap || x >= b.x + b.w + gap || y + h <= top - gap || y >= bottom + gap;
  });
}

function pointInConvexPolygon(x, y, pts) {
  let sign = 0;
  for (let i = 0; i < pts.length; i += 1) {
    const [ax, ay] = pts[i];
    const [bx, by] = pts[(i + 1) % pts.length];
    const cross = (bx - ax) * (y - ay) - (by - ay) * (x - ax);
    if (Math.abs(cross) < 1e-12) continue;
    const s = Math.sign(cross);
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  return true;
}

function distanceOriginToSegment(ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 > 0 ? -(ax * dx + ay * dy) / len2 : 0;
  t = clamp(t, 0, 1);
  return Math.hypot(ax + dx * t, ay + dy * t);
}

/**
 * Exact test: does the rotated/flattened ellipse intersect the axis-aligned
 * rectangle? The rectangle is mapped into the ellipse's unit-circle space;
 * the ellipse touches the rectangle iff the origin is within distance 1 of
 * the mapped parallelogram.
 */
export function ellipseIntersectsRect(cx, cy, rx, ry, tilt, rect) {
  const c = Math.cos(tilt);
  const s = Math.sin(tilt);
  const corners = [
    [rect.x, rect.y],
    [rect.x + rect.w, rect.y],
    [rect.x + rect.w, rect.y + rect.h],
    [rect.x, rect.y + rect.h],
  ].map(([x, y]) => {
    const dx = x - cx;
    const dy = y - cy;
    return [(dx * c + dy * s) / rx, (-dx * s + dy * c) / ry];
  });
  if (pointInConvexPolygon(0, 0, corners)) return true;
  let min = Infinity;
  for (let i = 0; i < corners.length; i += 1) {
    const a = corners[i];
    const b = corners[(i + 1) % corners.length];
    min = Math.min(min, distanceOriginToSegment(a[0], a[1], b[0], b[1]));
  }
  return min < 1;
}

export function ellipseClearOfBoxes(cx, cy, rx, ry, tilt, boxes, gap) {
  return boxes.every((b) => !ellipseIntersectsRect(cx, cy, rx, ry, tilt, {
    x: b.x - gap,
    y: b.top - gap,
    w: b.w + gap * 2,
    h: b.bottom - b.top + gap * 2,
  }));
}

export function stageEllipseClearOfBoxes(stage, boxes, gap) {
  return ellipseClearOfBoxes(stage.cx, stage.cy, stage.rx, stage.ry, stage.tilt, boxes, gap);
}

export function galaxyProject(stage, rad, angle) {
  const x = rad * Math.cos(angle);
  const y = rad * Math.sin(angle) * GALAXY_FLAT;
  const ct = Math.cos(GALAXY_TILT);
  const st = Math.sin(GALAXY_TILT);
  return [stage.cx + x * ct - y * st, stage.cy + x * st + y * ct];
}

/** Radial coordinate in the unit stage ellipse (1 = on the ellipse edge). */
export function stageNormalizedRadius(stage, x, y) {
  const dx = x - stage.cx;
  const dy = y - stage.cy;
  const ct = Math.cos(GALAXY_TILT);
  const st = Math.sin(GALAXY_TILT);
  const u = dx * ct + dy * st;
  const v = -dx * st + dy * ct;
  return Math.hypot(u / stage.rx, v / stage.ry);
}

export function generateGalaxy(stage, options = {}) {
  const rand = rng(hashSeed(GALAXY_SEED));
  const avoid = Array.isArray(options.avoid) ? options.avoid : [];
  const { rx, ry } = stage;
  const armExtent = rx * ARM_EXTENT_FRACTION;
  const ringR = armExtent * RING_FACTOR;

  // Dotted ring: 64 tiny stars at 1.15x the arm extent (0.92 of the stage ellipse).
  const ring = [];
  for (let i = 0; i < RING_DOTS; i += 1) {
    const angle = ((i + (rand() - 0.5) * 0.35) / RING_DOTS) * Math.PI * 2;
    const radius = ringR * (0.985 + rand() * 0.03);
    const [x, y] = galaxyProject(stage, radius, angle);
    ring.push({
      x,
      y,
      r: 0.6 + rand() * 0.8, // .6 to 1.4
      color: rand() < 0.5 ? "#EAF0FF" : "#CFE0FF",
      opacity: 0.55 + rand() * 0.3,
    });
  }

  // Bright stars with thin 4-point spikes: white, pink and pale blue, twinkling
  // with the existing ls-tw1/2/3 classes.
  const brightStars = [];
  for (let i = 0; i < BRIGHT_STARS; i += 1) {
    const R = 4.2 + rand() * 3.0;
    const hue = BRIGHT_STAR_COLORS[i % BRIGHT_STAR_COLORS.length];
    const twClass = `ls-tw${1 + (i % 3)}`;
    let placed = null;
    for (let attempt = 0; attempt < 240 && !placed; attempt += 1) {
      const radNorm = 0.3 + rand() * 0.44;
      const angle = rand() * Math.PI * 2;
      const [x, y] = galaxyProject(stage, rx * radNorm, angle);
      const clearOfRoles = avoid.every((rs) => Math.hypot(x - rs.x, y - rs.y) >= Math.max(13, (rs.haloR || 0) + R + 4));
      if (!clearOfRoles) continue;
      if (brightStars.some((s) => Math.hypot(x - s.x, y - s.y) < 22)) continue;
      placed = { x, y };
    }
    if (!placed) {
      const angle = (i / BRIGHT_STARS) * Math.PI * 2 + 0.4;
      const [x, y] = galaxyProject(stage, rx * 0.62, angle);
      placed = { x, y };
    }
    brightStars.push({
      index: i,
      x: placed.x,
      y: placed.y,
      R,
      inner: R * 0.16,
      hue,
      twClass,
    });
  }

  // Constellation at the right: 7 nodes in ellipse-normalised coordinates,
  // all on the right half of the stage.
  const nodeUV = [
    [0.34, -0.42],
    [0.60, -0.48],
    [0.72, -0.22],
    [0.55, 0.02],
    [0.70, 0.28],
    [0.46, 0.40],
    [0.24, 0.18],
  ].slice(0, CONSTELLATION_NODES);
  const ct = Math.cos(GALAXY_TILT);
  const st = Math.sin(GALAXY_TILT);
  const constellation = nodeUV.map(([u, v]) => ({
    x: stage.cx + u * rx * ct - v * ry * st,
    y: stage.cy + u * rx * st + v * ry * ct,
  }));

  // Arm pulses: two paths drawn rim to core along the baked spiral spine.
  const armPulses = [0, 1].map((arm) => {
    const pts = [];
    const steps = 48;
    for (let j = 0; j < steps; j += 1) {
      const u = j / (steps - 1);
      const theta = ARM_PHASE + (ARM_THETA_MAX - ARM_PHASE) * (1 - u);
      const r = rx * ARM_R0_FRAC * Math.exp(ARM_B * theta);
      const [x, y] = galaxyProject(stage, r, theta + arm * Math.PI);
      pts.push([x, y]);
    }
    return { arm, pts };
  });

  const coreR = rx * 0.18;
  const lensH = Math.max(0, Math.min(30, stage.hw - 4));
  const lensV = Math.max(0, Math.min(30, stage.hh - 4));
  const scale = rx / GALAXY_ART_HALF;

  return {
    seed: GALAXY_SEED,
    rx,
    ry,
    scale,
    armExtent,
    ringR,
    ring,
    brightStars,
    constellation,
    armPulses,
    core: { x: stage.cx, y: stage.cy, rx: coreR, ry: coreR * GALAXY_FLAT, rot: GALAXY_TILT_DEG },
    lens: { x: stage.cx, y: stage.cy, h: lensH, v: lensV },
    counts: {
      arms: 2,
      ringDots: ring.length,
      brightStars: brightStars.length,
      constellationNodes: constellation.length,
    },
  };
}
