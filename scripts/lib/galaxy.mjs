/**
 * Shared log-spiral galaxy geometry for the Leadership card and the hero banner.
 *
 * The galaxy is a seeded, projected point cloud: r = R0 * exp(B * theta),
 * tilted -20 degrees and flattened to 0.55. Both cards import the same
 * generator so they share one visual language while keeping independent seeds.
 */

export const GALAXY_FLAT = 0.55;
export const GALAXY_TILT_DEG = -20;
export const GALAXY_TILT = (GALAXY_TILT_DEG * Math.PI) / 180;
export const GALAXY_R0 = 6;
export const GALAXY_B = 0.22;
export const GALAXY_SEED = "Arjun07707";
export const MAIN_ARM_DOTS = 150;
export const SECONDARY_ARM_DOTS = 50;
export const KNOT_DOTS = 14;
export const HALO_DOTS = 12;

const C = {
  core: "#FFF3D6",
  armBlue: "#CFE0FF",
};

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function hexRgb(hex) {
  const h = String(hex).replace("#", "");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
function rgbHex(rgb) {
  return "#" + rgb.map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, "0")).join("").toUpperCase();
}
function mix(a, b, t) {
  const [ar, ag, ab] = hexRgb(a);
  const [br, bg, bb] = hexRgb(b);
  return rgbHex([ar + (br - ar) * t, ag + (bg - ag) * t, ab + (bb - ab) * t]);
}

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

export function ellipseHalfExtents(rx, ry, tilt) {
  const c = Math.cos(tilt);
  const s = Math.sin(tilt);
  return {
    hw: Math.sqrt((rx * c) ** 2 + (ry * s) ** 2),
    hh: Math.sqrt((rx * s) ** 2 + (ry * c) ** 2),
  };
}

export function rectClearOfBoxes(x, y, w, h, boxes, gap) {
  return boxes.every((b) => x + w <= b.x - gap || x >= b.x + b.w + gap || y + h <= b.y - gap || y >= b.y + b.h + gap);
}

export function freeAreaTarget(width, height, boxes, grid = 8, edge = 16) {
  const cols = Math.ceil(width / grid);
  const rows = Math.ceil(height / grid);
  const free = Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => {
    const x0 = c * grid;
    const y0 = r * grid;
    const x1 = Math.min(width, x0 + grid);
    const y1 = Math.min(height, y0 + grid);
    if (x0 < edge || y0 < edge || x1 > width - edge || y1 > height - edge) return false;
    return !boxes.some((b) => x0 < b.x + b.w && x1 > b.x && y0 < b.y + b.h && y1 > b.y);
  }));
  let best = { area: -1, x: edge, y: edge, w: 0, h: 0 };
  const heights = new Array(cols).fill(0);
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) heights[c] = free[r][c] ? heights[c] + 1 : 0;
    const stack = [];
    for (let c = 0; c <= cols; c += 1) {
      const cur = c === cols ? 0 : heights[c];
      while (stack.length && heights[stack[stack.length - 1]] > cur) {
        const h = heights[stack.pop()];
        const start = stack.length ? stack[stack.length - 1] + 1 : 0;
        const w = c - start;
        const area = h * w;
        const y = (r - h + 1) * grid;
        if (area > best.area || (area === best.area && (y < best.y || (y === best.y && start * grid < best.x)))) {
          best = { area, x: start * grid, y, w: w * grid, h: h * grid };
        }
      }
      stack.push(c);
    }
  }
  return { x: best.x + best.w / 2, y: best.y + best.h * 0.4, rect: best };
}

export function galaxyProject(stage, rad, angle) {
  const x = rad * Math.cos(angle);
  const y = rad * Math.sin(angle) * GALAXY_FLAT;
  const ct = Math.cos(GALAXY_TILT);
  const st = Math.sin(GALAXY_TILT);
  return [stage.cx + x * ct - y * st, stage.cy + x * st + y * ct];
}

export function galaxyColor(t) {
  if (t <= 0.18) return C.core;
  if (t <= 0.5) return mix(C.core, C.armBlue, (t - 0.18) / 0.32);
  return mix(C.armBlue, "#B8A2FF", clamp((t - 0.5) / 0.5, 0, 1));
}

export function armFacePoint(theta, arm, scatter) {
  const angle = theta + arm * Math.PI;
  const rad = GALAXY_R0 * Math.exp(GALAXY_B * theta);
  let x = rad * Math.cos(angle);
  let y = rad * Math.sin(angle) * GALAXY_FLAT;
  const dx = rad * (GALAXY_B * Math.cos(angle) - Math.sin(angle));
  const dy = rad * (GALAXY_B * Math.sin(angle) + Math.cos(angle)) * GALAXY_FLAT;
  const len = Math.hypot(dx, dy) || 1;
  let nx = -dy / len;
  let ny = dx / len;
  if (nx * x + ny * y > 0) { nx = -nx; ny = -ny; }
  x += nx * scatter;
  y += ny * scatter;
  return [x, y];
}

export function faceToCanvas(stage, x, y) {
  const ct = Math.cos(GALAXY_TILT);
  const st = Math.sin(GALAXY_TILT);
  return [stage.cx + x * ct - y * st, stage.cy + x * st + y * ct];
}

export function generateGalaxy(stage, options = {}) {
  const seed = options.seed || GALAXY_SEED;
  const rand = rng(hashSeed(seed));
  const mainArmDots = Number.isInteger(options.mainArmDots) ? options.mainArmDots : MAIN_ARM_DOTS;
  const secondaryArmDots = Number.isInteger(options.secondaryArmDots) ? options.secondaryArmDots : SECONDARY_ARM_DOTS;
  const knotDots = Number.isInteger(options.knotDots) ? options.knotDots : KNOT_DOTS;
  const haloDots = Number.isInteger(options.haloDots) ? options.haloDots : HALO_DOTS;
  const { rx, ry } = stage;
  const thetaMax = Math.log((rx * 0.92) / GALAXY_R0) / GALAXY_B;
  const maxFaceR = rx * 0.955;

  const clampFace = (x, y) => {
    const fr = Math.hypot(x, y / GALAXY_FLAT);
    if (fr > maxFaceR) {
      const k = maxFaceR / fr;
      return [x * k, y * k];
    }
    return [x, y];
  };
  const armDot = (arm, theta, scatter) => {
    const [fx, fy] = armFacePoint(theta, arm, scatter);
    const [cx, cy] = clampFace(fx, fy);
    return faceToCanvas(stage, cx, cy);
  };

  const mainDots = Array.from({ length: 6 }, (_, k) => ({
    bucket: k,
    color: galaxyColor((k + 0.5) / 6),
    width: 1.45 + k * 0.18,
    dots: [],
  }));
  for (let arm = 0; arm < 2; arm += 1) {
    for (let j = 0; j < mainArmDots; j += 1) {
      const u = (j + 0.25 + rand() * 0.5) / mainArmDots;
      const theta = u * thetaMax;
      const r = GALAXY_R0 * Math.exp(GALAXY_B * theta);
      const scatter = (rand() + rand() - 1) * (0.7 + 0.055 * r);
      const [x, y] = armDot(arm, theta, scatter);
      const t = clamp(r / (rx * 0.92), 0, 1);
      const bucket = Math.min(5, Math.floor(t * 6));
      mainDots[bucket].dots.push({ x, y });
    }
  }

  const secondaryBuckets = [
    { bucket: 0, color: "#8FB4FF", width: 1.15, dots: [] },
    { bucket: 1, color: "#B8A2FF", width: 1.15, dots: [] },
  ];
  for (let arm = 0; arm < 2; arm += 1) {
    for (let j = 0; j < secondaryArmDots; j += 1) {
      const u = (j + 0.25 + rand() * 0.5) / secondaryArmDots;
      const theta = u * thetaMax * 0.94;
      const r = GALAXY_R0 * Math.exp(GALAXY_B * theta);
      const scatter = (rand() + rand() - 1) * (0.6 + 0.04 * r);
      const angle = theta + Math.PI / 2 + arm * Math.PI;
      let fx = r * Math.cos(angle);
      let fy = r * Math.sin(angle) * GALAXY_FLAT;
      const dx = r * (GALAXY_B * Math.cos(angle) - Math.sin(angle));
      const dy = r * (GALAXY_B * Math.sin(angle) + Math.cos(angle)) * GALAXY_FLAT;
      const len = Math.hypot(dx, dy) || 1;
      fx += (-dy / len) * scatter;
      fy += (dx / len) * scatter;
      const [cx, cy] = clampFace(fx, fy);
      const [x, y] = faceToCanvas(stage, cx, cy);
      const t = clamp(r / (rx * 0.92), 0, 1);
      secondaryBuckets[t < 0.55 ? 0 : 1].dots.push({ x, y });
    }
  }

  const dust = [];
  for (let arm = 0; arm < 2; arm += 1) {
    const pts = [];
    const steps = 36;
    for (let j = 0; j < steps; j += 1) {
      const u = j / (steps - 1);
      const theta = thetaMax * (0.07 + 0.83 * u);
      const offset = 3 + 2.5 * u;
      const [fx, fy] = armFacePoint(theta, arm, offset);
      const [cx, cy] = clampFace(fx, fy);
      pts.push(faceToCanvas(stage, cx, cy));
    }
    dust.push(pts);
  }

  const knots = [];
  for (let j = 0; j < knotDots; j += 1) {
    const arm = rand() < 0.5 ? 0 : 1;
    const theta = thetaMax * (0.2 + rand() * 0.68);
    const r = GALAXY_R0 * Math.exp(GALAXY_B * theta);
    const scatter = (rand() - 0.5) * (2 + 0.04 * r);
    const [x, y] = armDot(arm, theta, scatter);
    knots.push({ x, y });
  }

  const halo = [];
  for (let j = 0; j < haloDots; j += 1) {
    const angle = rand() * Math.PI * 2;
    const faceR = rx * (0.82 + rand() * 0.12);
    const [fx, fy] = clampFace(faceR * Math.cos(angle), faceR * Math.sin(angle) * GALAXY_FLAT);
    const [x, y] = faceToCanvas(stage, fx, fy);
    halo.push({ x, y });
  }

  const satAngle = rand() * Math.PI * 2;
  const satR = rx * 0.86;
  const [satX, satY] = galaxyProject(stage, satR, satAngle);
  const satellite = {
    x: satX,
    y: satY,
    rx: Math.max(3.5, rx * 0.045),
    ry: Math.max(2.0, rx * 0.025),
    rot: stage.tiltDeg + 18,
  };

  const armPulses = [0, 1].map((arm) => {
    const pts = [];
    const steps = 48;
    for (let j = 0; j < steps; j += 1) {
      const u = j / (steps - 1);
      const theta = thetaMax * 0.9 * (1 - u) + thetaMax * 0.02 * u;
      const [fx, fy] = armFacePoint(theta, arm, 0);
      const [cx, cy] = clampFace(fx, fy);
      pts.push(faceToCanvas(stage, cx, cy));
    }
    return { arm, pts };
  });

  const coreR = rx * 0.18;
  // Lens extents are kept for callers that draw the core glint.
  const LENS_TOTAL = 60;
  const lensH = Math.max(0, Math.min(LENS_TOTAL / 2, stage.hw - 4));
  const lensV = Math.max(0, Math.min(LENS_TOTAL / 2, stage.hh - 4));
  return {
    seed,
    rx,
    ry,
    thetaMax,
    maxFaceR,
    mainDots,
    secondaryBuckets,
    dust,
    knots,
    halo,
    satellite,
    armPulses,
    core: { x: stage.cx, y: stage.cy, rx: coreR, ry: coreR * GALAXY_FLAT, rot: stage.tiltDeg },
    lens: { x: stage.cx, y: stage.cy, h: lensH, v: lensV },
    counts: {
      main: mainArmDots * 2,
      secondary: secondaryArmDots * 2,
      dust: 2,
      knots: knotDots,
      halo: haloDots,
      arms: 2,
    },
  };
}
