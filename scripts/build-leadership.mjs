#!/usr/bin/env node
/**
 * scripts/build-leadership.mjs
 *
 * Builds assets/leadership.svg: a night-sky timeline for Leadership & Community
 * (markdown/ls.md). Node 20, no dependencies.
 *
 * Usage:
 *   node scripts/build-leadership.mjs                 build + guards -> assets/leadership.svg
 *   node scripts/build-leadership.mjs --test          fixture + guard tests
 *   node scripts/build-leadership.mjs --alt           print the README alt text
 *   node scripts/build-leadership.mjs --snippet       print the README image block
 *   node scripts/build-leadership.mjs --out <file>    write somewhere else
 *   node scripts/build-leadership.mjs --data <file>   read another data file
 *
 * Source of truth is data/leadership.json. The build fails before writing if
 * any entry is unconfirmed, still contains placeholder text, or if any guard
 * fails, so draft content can never reach the profile.
 */

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";

// ── Plan constants ───────────────────────────────────────────────────────────

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const DATA_FILE = resolve(ROOT, "data", "leadership.json");
const OUT_FILE = resolve(ROOT, "assets", "leadership.svg");
const LINKEDIN_URL = "https://www.linkedin.com/in/subhamita-adhikari-a14b00273/";

const W = 760;
const MAX_ENTRIES = 8;
const MIN_TEXT = 14;
const TEXT_LEFT = 24;
const TEXT_RIGHT = 560;
const TEXT_X = 84;
const SPINE_X = 44;
const ART_MIN_X = 580;
const ART_GAP = 24;
const BASE_PITCH = 76;
const DESC_LINE_PITCH = 20;
const CANVAS_PAD = 56;
const ROW_TOP_PAD = CANVAS_PAD / 2;
const HALO_R = 18;
const STAR_R = 10;
const RING_R = 7.5;
const MAX_TEXT_W = TEXT_RIGHT - TEXT_X;
const MAX_ELEMENTS = 260;
const SIZE_LIMIT = 70 * 1024;
const SPIRAL_DOTS = 160;
const SPIRAL_RATIO = 0.55;
const MILKY_TILT = -16;
const MILKY_PEAK = 0.09;
const STAR_PAD = 6;
const FORBIDDEN_TEXT = "#68758A";

// Stage / hero galaxy (markdown/ls.md, right-side rework)
const STAGE_GRID = 8;
const STAGE_EDGE = 16;
const STAGE_CLEAR = 16;
const STAGE_SEARCH_CLEAR = 18;
const TEXT_PAD = 20;
const RX_MIN = 70;
const RX_MAX = 170;
const FALLBACK_RX_MIN = 24;
const GALAXY_FLAT = 0.55;
const GALAXY_TILT_DEG = -20;
const GALAXY_TILT = (GALAXY_TILT_DEG * Math.PI) / 180;
const GALAXY_R0 = 6;
const GALAXY_B = 0.22;
const GALAXY_SEED = "Arjun07707";
const MAIN_ARM_DOTS = 150;
const SECONDARY_ARM_DOTS = 50;
const KNOT_DOTS = 14;
const HALO_DOTS = 12;
const CAPTION_TEXT = "Each highlighted star is one role.";
const CAPTION_SIZE = 14;
const CAPTION_GAP = 12;
const PLANET_R = 90;
const PLANET_OFFSET = 12;
const PLANET_RING_RX = 140;
const PLANET_RING_RY = 32;
const PLANET_RING_TILT_DEG = 18;
const LENS_TOTAL = 60;
const LEFT_BASELINE_SHA256 = "22436a3b11b72ee62313e5b315067ee15b166d5614fc5a861b8fbd98211b2df8";

// Feature flags (markdown/ls.md Step 4). Defaults match the finished card.
const DEFAULT_FLAGS = {
  ROLE_STARS: true,
  PLANET: true,
  LENS: true,
  CAPTION: true,
  SHOOTING: true,
  STATS: false,
};

const C = {
  bg0: "#05070D",
  bg1: "#0A0F1C",
  ink: "#F5F7FF",
  muted: "#9BA8BD",
  spine: "#202C40",
  blue: "#3984FF",
  violet: "#9270FF",
  milky: "#8FA8FF",
  core: "#FFF3D6",
  coreWarm: "#FFE9B8",
  armBlue: "#CFE0FF",
  armDeep: "#8FA8FF",
};

const PALETTE = [
  { name: "blue", text: "#5B9BFF", star: "#7FB6FF" },
  { name: "cyan", text: "#42D9FF", star: "#6BE6FF" },
  { name: "violet", text: "#B8A2FF", star: "#C9B8FF" },
  { name: "lavender", text: "#CDBFFF", star: "#E0D6FF" },
  { name: "gold", text: "#FFC857", star: "#FFD978" },
];
const TEXT_FILLS = new Set([C.ink, C.muted, ...PALETTE.map((p) => p.text)]);
const TEMPS = ["#CFE0FF", "#FFFFFF", "#FFF3D6", "#FFD2A1", "#9BB7FF"];

// ── Helpers ──────────────────────────────────────────────────────────────────

const assert = (ok, msg) => { if (!ok) throw new Error(msg); };
const esc = (v) => String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const unesc = (v) => String(v).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const n2 = (v) => { const r = Math.round(v * 100) / 100; return Object.is(r, -0) ? "0" : String(r); };
const rnd = (v, d = 2) => Number(v.toFixed(d));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const textWidth = (text, size) => [...String(text)].length * size * 0.58;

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
function hashSeed(str) {
  let h = 2166136261 >>> 0;
  for (const ch of String(str)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}
function rng(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function contrastLum(rgb) {
  const c = rgb.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function contrastRatio(a, b) {
  const la = contrastLum(hexRgb(a));
  const lb = contrastLum(hexRgb(b));
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

function wrapText(text, size, maxW) {
  const words = String(text).trim().split(/\s+/).filter(Boolean);
  const lines = [];
  let line = "";
  for (const word of words) {
    const trial = line ? `${line} ${word}` : word;
    if (textWidth(trial, size) <= maxW + 1e-9) {
      line = trial;
    } else {
      if (!line) throw new Error(`word "${word}" is too wide`);
      lines.push(line);
      line = word;
      if (textWidth(line, size) > maxW + 1e-9) throw new Error(`word "${word}" is too wide`);
    }
  }
  if (line) lines.push(line);
  return lines;
}

// ── Data validation ──────────────────────────────────────────────────────────

const PLACEHOLDER_RE = /\b(?:TODO|TBD|PLACEHOLDER|INSERT|LOREM\s+IPSUM|XXX)\b/i;
const REMOVED_ORG_RE = /microsoft\s+student\s+society/i;

function validateEntries(data) {
  assert(data && typeof data === "object" && Array.isArray(data.entries), "leadership.json must contain an entries array");
  assert(data.entries.length > 0, "leadership.json has no entries");
  const out = [];
  data.entries.forEach((raw, idx) => {
    assert(raw && typeof raw === "object" && !Array.isArray(raw), `entry ${idx} must be an object`);
    const org = typeof raw.org === "string" ? raw.org.trim() : "";
    assert(org, `entry ${idx} is missing org`);
    if (REMOVED_ORG_RE.test(org)) throw new Error(`Entry "${org}" is removed from Leadership & Community`);
    assert(raw.source === "readme" || raw.source === "linkedin", `Entry "${org}" has invalid source "${raw.source}"`);
    if (raw.confirmed !== true) throw new Error(`Entry "${org}" is unconfirmed (set confirmed: true after approval)`);
    const entry = { org, source: raw.source, confirmed: true };
    for (const field of ["role", "period", "desc"]) {
      if (raw[field] === undefined) continue;
      assert(typeof raw[field] === "string" && raw[field].trim(), `Entry "${org}" has an empty ${field}`);
      entry[field] = raw[field].trim();
    }
    for (const [field, value] of Object.entries({ org: entry.org, role: entry.role, period: entry.period, desc: entry.desc })) {
      if (value === undefined) continue;
      if (REMOVED_ORG_RE.test(value)) throw new Error(`Entry "${org}" contains removed Microsoft Student Society text in ${field}`);
      if (PLACEHOLDER_RE.test(value)) throw new Error(`Entry "${org}" contains placeholder text in ${field}: "${value}"`);
    }
    out.push(entry);
  });
  return out;
}

function loadData(file = DATA_FILE) {
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`Could not read ${file}: ${error.message}`);
  }
  return validateEntries(parsed);
}

// ── Layout ───────────────────────────────────────────────────────────────────

function buildLayout(entries) {
  const shown = entries.slice(0, MAX_ENTRIES);
  const fullList = entries.length > MAX_ENTRIES;
  let yTop = ROW_TOP_PAD;
  let pitchSum = 0;
  const rows = [];

  for (let i = 0; i < shown.length; i += 1) {
    const entry = shown[i];
    const palette = PALETTE[i % PALETTE.length];
    const orgW = textWidth(entry.org, 20);
    if (orgW > MAX_TEXT_W) {
      throw new Error(`Entry "${entry.org}" org name does not fit on one line (${orgW.toFixed(1)} > ${MAX_TEXT_W})`);
    }
    let descLines = [];
    if (entry.desc) {
      try {
        descLines = wrapText(entry.desc, 14, MAX_TEXT_W);
      } catch (error) {
        throw new Error(`Entry "${entry.org}" description: ${error.message}`);
      }
      if (descLines.length > 2) {
        throw new Error(`Entry "${entry.org}" description does not fit in 2 lines`);
      }
    }
    const roleW = entry.role ? textWidth(entry.role, 16) : 0;
    const periodText = entry.period ? (entry.role ? ` · ${entry.period}` : entry.period) : "";
    const periodW = periodText ? textWidth(periodText, 14) : 0;
    const roleLineW = roleW + periodW;
    if (roleLineW > MAX_TEXT_W) {
      throw new Error(`Entry "${entry.org}" role line does not fit on one line (${roleLineW.toFixed(1)} > ${MAX_TEXT_W})`);
    }
    const pitch = BASE_PITCH + DESC_LINE_PITCH * descLines.length;
    const row = {
      index: i,
      entry,
      palette,
      yTop,
      pitch,
      starY: yTop + 30,
      orgY: yTop + 37,
      roleY: yTop + 62,
      descStartY: yTop + 82,
      descLines,
      orgW,
      roleW,
      periodW,
      roleLineW,
      periodText,
    };
    rows.push(row);
    pitchSum += pitch;
    yTop += pitch;
  }

  const H = CANVAS_PAD + pitchSum;
  const textBoxes = [];
  for (const row of rows) {
    const e = row.entry;
    textBoxes.push({
      x: TEXT_X,
      y: row.orgY,
      w: row.orgW,
      size: 20,
      top: row.orgY - 20 * 0.82,
      bottom: row.orgY + 20 * 0.24,
      entry: row.index,
      field: "org",
      runs: [{ text: e.org, size: 20, fill: C.ink, weight: "700" }],
    });
    if (e.role || e.period) {
      const maxSize = e.role ? 16 : 14;
      const runs = [];
      if (e.role) runs.push({ text: e.role, size: 16, fill: row.palette.text, weight: "600" });
      if (e.period) runs.push({ text: e.role ? ` · ${e.period}` : e.period, size: 14, fill: C.muted, weight: "500" });
      textBoxes.push({
        x: TEXT_X,
        y: row.roleY,
        w: row.roleLineW,
        size: maxSize,
        top: row.roleY - maxSize * 0.82,
        bottom: row.roleY + maxSize * 0.24,
        entry: row.index,
        field: e.role ? "role" : "period",
        runs,
      });
    }
    row.descLines.forEach((line, k) => {
      const y = row.descStartY + k * DESC_LINE_PITCH;
      textBoxes.push({
        x: TEXT_X,
        y,
        w: textWidth(line, 14),
        size: 14,
        top: y - 14 * 0.82,
        bottom: y + 14 * 0.24,
        entry: row.index,
        field: "desc",
        line: k,
        runs: [{ text: line, size: 14, fill: C.muted, weight: "500" }],
      });
    });
  }

  let maxTextEnd = 0;
  for (const box of textBoxes) maxTextEnd = Math.max(maxTextEnd, box.x + box.w);
  assert(maxTextEnd <= TEXT_RIGHT, `Text ends at x=${maxTextEnd.toFixed(1)}, beyond x=${TEXT_RIGHT}`);
  const artX = Math.max(ART_MIN_X, maxTextEnd + ART_GAP);
  const spine = rows.length >= 2
    ? { x: SPINE_X, y1: rows[0].starY, y2: rows[rows.length - 1].starY }
    : null;
  let travel = null;
  let cycle = null;
  let P = null;
  if (spine) {
    const n = rows.length;
    travel = clamp(1.6 * n, 6, 12);
    cycle = travel + 6;
    P = (travel / cycle) * 100;
  }
  return { entries, shown, fullList, rows, H, artX, maxTextEnd, textBoxes, spine, travel, cycle, P };
}

// ── Sky geometry (seeded) ────────────────────────────────────────────────────

function generateSpiral(layout) {
  const { artX, H } = layout;
  const cx = artX + (W - artX) / 2;
  const cy = H * 0.4;
  const rx = Math.min(78, (W - artX) / 2 - 10);
  const ry = rx * SPIRAL_RATIO;
  const tiltDeg = -24;
  const tilt = (tiltDeg * Math.PI) / 180;
  const rand = rng(0x5A17A1);
  const dots = [];
  const half = SPIRAL_DOTS / 2;
  for (let i = 0; i < SPIRAL_DOTS; i += 1) {
    const arm = i % 2;
    const idx = Math.floor(i / 2);
    const t = (idx + 0.5) / half;
    const theta = arm * Math.PI + t * 2.35 * Math.PI + (rand() - 0.5) * 0.1;
    const rNorm = (Math.exp(1.65 * t) - 1) / (Math.exp(1.65) - 1);
    const rr = rNorm * rx * (0.94 + rand() * 0.06);
    const x0 = rr * Math.cos(theta);
    const y0 = rr * Math.sin(theta) * SPIRAL_RATIO;
    const x = cx + x0 * Math.cos(tilt) - y0 * Math.sin(tilt);
    const y = cy + x0 * Math.sin(tilt) + y0 * Math.cos(tilt);
    const size = 0.75 + (1 - t) * 0.95 + (rand() - 0.5) * 0.18;
    const color = spiralColor(t);
    const bucket = Math.min(5, Math.floor(t * 6));
    dots.push({ x, y, size, color, bucket, arm, t });
  }
  const buckets = [];
  for (let b = 0; b < 6; b += 1) {
    const list = dots.filter((d) => d.bucket === b);
    const midT = (b + 0.5) / 6;
    buckets.push({
      index: b,
      color: spiralColor(midT),
      width: Math.max(1.2, 3.0 - b * 0.34),
      dots: list,
    });
  }
  return { cx, cy, rx, ry, tilt, tiltDeg, dots, buckets, arms: 2, count: SPIRAL_DOTS };
}

function spiralColor(t) {
  if (t < 0.3) return mix(C.core, C.coreWarm, t / 0.3);
  const arm = mix(C.armBlue, C.armDeep, clamp((t - 0.3) / 0.7, 0, 1));
  return mix(C.coreWarm, arm, clamp((t - 0.3) / 0.55, 0, 1));
}

function isFreePoint(x, y, r, layout, spiral, pad = STAR_PAD) {
  if (x < 10 || x > W - 10 || y < 10 || y > layout.H - 10) return false;
  for (const b of layout.textBoxes) {
    if (x > b.x - pad - r && x < b.x + b.w + pad + r && y > b.top - pad - r && y < b.bottom + pad + r) return false;
  }
  for (const row of layout.rows) {
    if (Math.hypot(x - SPINE_X, y - row.starY) < HALO_R + pad + r) return false;
  }
  const dx = x - spiral.cx;
  const dy = y - spiral.cy;
  const cos = Math.cos(-spiral.tilt);
  const sin = Math.sin(-spiral.tilt);
  const lx = dx * cos - dy * sin;
  const ly = dx * sin + dy * cos;
  const erx = spiral.rx + pad + r;
  const ery = spiral.ry + pad + r;
  if ((lx * lx) / (erx * erx) + (ly * ly) / (ery * ery) < 1) return false;
  return true;
}

function generateSky(layout) {
  const spiral = generateSpiral(layout);
  const rand = rng(0xC0FFEE);
  const target = clamp(Math.round(layout.H / 9), 16, 64);
  const centerY = layout.H * 0.45;
  const slope = Math.tan((MILKY_TILT * Math.PI) / 180);

  const dust = [];
  let attempts = 0;
  while (dust.length < 12 && attempts < 2500) {
    attempts += 1;
    const x = 20 + rand() * (W - 40);
    const y = centerY + slope * (x - W / 2) + (rand() - 0.5) * 70;
    const r = 0.5 + rand() * 0.6;
    if (!isFreePoint(x, y, r, layout, spiral, STAR_PAD)) continue;
    if (dust.some((s) => Math.hypot(s.x - x, s.y - y) < 4)) continue;
    dust.push({
      x, y, r,
      tier: rand() < 0.6 ? 1 : 2,
      tw: rand() < 0.6 ? 1 : 2,
      color: TEMPS[Math.floor(rand() * TEMPS.length)],
      opacity: 0.6 + rand() * 0.25,
      kind: "dust",
    });
  }

  const regular = [];
  const regularTarget = Math.max(8, target - dust.length);
  attempts = 0;
  while (regular.length < regularTarget && attempts < 8000) {
    attempts += 1;
    const x = 12 + rand() * (W - 24);
    const y = 12 + rand() * (layout.H - 24);
    const pick = regular.length % 6;
    const tier = pick <= 2 ? 1 : pick <= 4 ? 2 : 3;
    const r = tier === 1 ? 0.45 + rand() * 0.3 : tier === 2 ? 0.75 + rand() * 0.35 : 1.15 + rand() * 0.45;
    if (!isFreePoint(x, y, r, layout, spiral, STAR_PAD)) continue;
    if ([...dust, ...regular].some((s) => Math.hypot(s.x - x, s.y - y) < 5)) continue;
    regular.push({
      x, y, r, tier,
      tw: tier,
      color: TEMPS[Math.floor(rand() * TEMPS.length)],
      opacity: tier === 1 ? 0.55 + rand() * 0.15 : tier === 2 ? 0.68 + rand() * 0.16 : 0.82 + rand() * 0.14,
      kind: "star",
    });
  }

  const cross = [];
  attempts = 0;
  while (cross.length < 2 && attempts < 5000) {
    attempts += 1;
    const x = 20 + rand() * (W - 40);
    const y = 14 + rand() * (layout.H - 28);
    const r = 4.5 + rand() * 1.2;
    if (!isFreePoint(x, y, r, layout, spiral, STAR_PAD)) continue;
    if ([...dust, ...regular, ...cross].some((s) => Math.hypot(s.x - x, s.y - y) < 12)) continue;
    cross.push({
      x, y, r,
      tier: cross.length === 0 ? 3 : 2,
      tw: cross.length === 0 ? 3 : 2,
      color: TEMPS[Math.floor(rand() * TEMPS.length)],
      opacity: 0.85,
      kind: "cross",
    });
  }

  return { spiral, dust, regular, cross, stars: [...dust, ...regular] };
}

// ── Stage / galaxy (right-side rework) ───────────────────────────────────────

function paddedTextBoxes(layout) {
  return layout.textBoxes.map((b) => ({
    x: b.x - TEXT_PAD,
    y: b.top - TEXT_PAD,
    w: b.w + TEXT_PAD * 2,
    h: (b.bottom - b.top) + TEXT_PAD * 2,
    top: b.top - TEXT_PAD,
    bottom: b.bottom + TEXT_PAD,
    entry: b.entry,
    field: b.field,
  }));
}

function ellipseHalfExtents(rx, ry, tilt) {
  const c = Math.cos(tilt);
  const s = Math.sin(tilt);
  return {
    hw: Math.sqrt((rx * c) ** 2 + (ry * s) ** 2),
    hh: Math.sqrt((rx * s) ** 2 + (ry * c) ** 2),
  };
}

function rectClearOfBoxes(x, y, w, h, boxes, gap) {
  return boxes.every((b) => x + w <= b.x - gap || x >= b.x + b.w + gap || y + h <= b.y - gap || y >= b.y + b.h + gap);
}

function freeAreaTarget(layout, boxes) {
  const cols = Math.ceil(W / STAGE_GRID);
  const rows = Math.ceil(layout.H / STAGE_GRID);
  const free = Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => {
    const x0 = c * STAGE_GRID;
    const y0 = r * STAGE_GRID;
    const x1 = Math.min(W, x0 + STAGE_GRID);
    const y1 = Math.min(layout.H, y0 + STAGE_GRID);
    if (x0 < STAGE_EDGE || y0 < STAGE_EDGE || x1 > W - STAGE_EDGE || y1 > layout.H - STAGE_EDGE) return false;
    return !boxes.some((b) => x0 < b.x + b.w && x1 > b.x && y0 < b.y + b.h && y1 > b.y);
  }));
  let best = { area: -1, x: STAGE_EDGE, y: STAGE_EDGE, w: 0, h: 0 };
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
        const y = (r - h + 1) * STAGE_GRID;
        if (area > best.area || (area === best.area && (y < best.y || (y === best.y && start * STAGE_GRID < best.x)))) {
          best = { area, x: start * STAGE_GRID, y, w: w * STAGE_GRID, h: h * STAGE_GRID };
        }
      }
      stack.push(c);
    }
  }
  return { x: best.x + best.w / 2, y: best.y + best.h * 0.4, rect: best };
}

function captionBoxAt(cx, top) {
  const w = textWidth(CAPTION_TEXT, CAPTION_SIZE);
  const h = CAPTION_SIZE * 1.06;
  return { x: cx - w / 2, y: top, w, h, top, bottom: top + h, baseline: top + CAPTION_SIZE * 0.82 };
}

function placeCaption(layout, stage, boxes) {
  const w = textWidth(CAPTION_TEXT, CAPTION_SIZE);
  const x = stage.cx - w / 2;
  const h = CAPTION_SIZE * 1.06;
  if (x < 8 || x + w > W - 8) return null;
  const maxTop = layout.H - 8 - h;
  for (let top = stage.bbox.y + stage.bbox.h + CAPTION_GAP; top <= maxTop + 1e-6; top += 2) {
    const box = { x, y: top, w, h, top, bottom: top + h, baseline: top + CAPTION_SIZE * 0.82 };
    if (rectClearOfBoxes(x, top, w, h, boxes, STAGE_CLEAR)) return box;
  }
  return null;
}

function findStage(layout, flags) {
  const boxes = paddedTextBoxes(layout);
  const target = freeAreaTarget(layout, boxes);

  const trySearch = (minRx, maxRx, requireCaption) => {
    for (let rx = maxRx; rx >= minRx; rx -= 1) {
      const ry = rx * GALAXY_FLAT;
      const { hw, hh } = ellipseHalfExtents(rx, ry, GALAXY_TILT);
      let best = null;
      let bestD = Infinity;
      for (let cx = 0; cx <= W; cx += STAGE_GRID) {
        if (cx - hw < STAGE_EDGE || cx + hw > W - STAGE_EDGE) continue;
        for (let cy = 0; cy <= layout.H; cy += STAGE_GRID) {
          if (cy - hh < STAGE_EDGE || cy + hh > layout.H - STAGE_EDGE) continue;
          if (!rectClearOfBoxes(cx - hw, cy - hh, 2 * hw, 2 * hh, boxes, STAGE_SEARCH_CLEAR)) continue;
          let capBox = null;
          if (requireCaption) {
            capBox = captionBoxAt(cx, cy + hh + CAPTION_GAP);
            if (capBox.x < 8 || capBox.x + capBox.w > W - 8 || capBox.bottom > layout.H - 8) continue;
            if (!rectClearOfBoxes(capBox.x, capBox.y, capBox.w, capBox.h, boxes, STAGE_CLEAR)) continue;
          }
          const d = Math.hypot(cx - target.x, cy - target.y);
          if (d < bestD - 1e-9) { bestD = d; best = { cx, cy, capBox }; }
        }
      }
      if (best) return { ...best, rx, ry, hw, hh };
    }
    return null;
  };

  let found = null;
  let captionFromSearch = false;
  if (flags.CAPTION) {
    found = trySearch(RX_MIN, RX_MAX, true);
    captionFromSearch = !!found;
  }
  if (!found) found = trySearch(RX_MIN, RX_MAX, false);
  if (!found) found = trySearch(FALLBACK_RX_MIN, RX_MIN - 1, false);
  assert(found, "no free space for galaxy stage");

  const fallback = found.rx < RX_MIN;
  const stage = {
    cx: found.cx,
    cy: found.cy,
    rx: found.rx,
    ry: found.ry,
    tilt: GALAXY_TILT,
    tiltDeg: GALAXY_TILT_DEG,
    hw: found.hw,
    hh: found.hh,
    bbox: { x: found.cx - found.hw, y: found.cy - found.hh, w: 2 * found.hw, h: 2 * found.hh },
    target,
    fallback,
    searchClear: STAGE_SEARCH_CLEAR,
  };
  let captionBox = null;
  if (flags.CAPTION && !fallback) {
    captionBox = captionFromSearch ? found.capBox : placeCaption(layout, stage, boxes);
  }
  stage.captionBox = captionBox;
  stage.paddedBoxes = boxes;
  return stage;
}

function galaxyProject(stage, rad, angle) {
  const x = rad * Math.cos(angle);
  const y = rad * Math.sin(angle) * GALAXY_FLAT;
  const ct = Math.cos(GALAXY_TILT);
  const st = Math.sin(GALAXY_TILT);
  return [stage.cx + x * ct - y * st, stage.cy + x * st + y * ct];
}

function galaxyColor(t) {
  if (t <= 0.18) return C.core;
  if (t <= 0.5) return mix(C.core, C.armBlue, (t - 0.18) / 0.32);
  return mix(C.armBlue, "#B8A2FF", clamp((t - 0.5) / 0.5, 0, 1));
}

function armFacePoint(theta, arm, scatter) {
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

function faceToCanvas(stage, x, y) {
  const ct = Math.cos(GALAXY_TILT);
  const st = Math.sin(GALAXY_TILT);
  return [stage.cx + x * ct - y * st, stage.cy + x * st + y * ct];
}

function generateGalaxy(stage) {
  const rand = rng(hashSeed(GALAXY_SEED));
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
    for (let j = 0; j < MAIN_ARM_DOTS; j += 1) {
      const u = (j + 0.25 + rand() * 0.5) / MAIN_ARM_DOTS;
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
    for (let j = 0; j < SECONDARY_ARM_DOTS; j += 1) {
      const u = (j + 0.25 + rand() * 0.5) / SECONDARY_ARM_DOTS;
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
  for (let j = 0; j < KNOT_DOTS; j += 1) {
    const arm = rand() < 0.5 ? 0 : 1;
    const theta = thetaMax * (0.2 + rand() * 0.68);
    const r = GALAXY_R0 * Math.exp(GALAXY_B * theta);
    const scatter = (rand() - 0.5) * (2 + 0.04 * r);
    const [x, y] = armDot(arm, theta, scatter);
    knots.push({ x, y });
  }

  const halo = [];
  for (let j = 0; j < HALO_DOTS; j += 1) {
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
  const lensH = Math.max(0, Math.min(LENS_TOTAL / 2, stage.hw - 4));
  const lensV = Math.max(0, Math.min(LENS_TOTAL / 2, stage.hh - 4));
  return {
    seed: GALAXY_SEED,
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
      main: MAIN_ARM_DOTS * 2,
      secondary: SECONDARY_ARM_DOTS * 2,
      dust: 2,
      knots: KNOT_DOTS,
      halo: HALO_DOTS,
      arms: 2,
    },
  };
}

function generateRoleStars(stage, layout) {
  const n = layout.rows.length;
  const R = clamp(stage.rx * 0.042, 0.6, 6.2);
  return layout.rows.map((row, i) => {
    const rho = n === 1 ? stage.rx * 0.6 : stage.rx * (0.35 + (0.5 * i) / (n - 1));
    const arm = i % 2;
    const theta = Math.log(rho / GALAXY_R0) / GALAXY_B;
    const [x, y] = galaxyProject(stage, rho, theta + arm * Math.PI);
    return {
      index: i,
      arm,
      rho,
      x,
      y,
      R,
      inner: R * 0.24,
      haloR: R * 2.2,
      ringR: R * 1.3,
      hue: row.palette.star,
      textHue: row.palette.text,
      paletteIndex: i % PALETTE.length,
    };
  });
}

function findPlanet(layout, stage, flags) {
  if (!flags.PLANET || stage.fallback) return null;
  const cx = W + PLANET_OFFSET;
  const cy = layout.H + PLANET_OFFSET;
  const r = PLANET_R;
  const ringTilt = (PLANET_RING_TILT_DEG * Math.PI) / 180;
  const ring = ellipseHalfExtents(PLANET_RING_RX, PLANET_RING_RY, ringTilt);
  const bbox = {
    x: Math.min(cx - r, cx - ring.hw),
    y: Math.min(cy - r, cy - ring.hh),
    w: 0,
    h: 0,
  };
  bbox.w = Math.max(cx + r, cx + ring.hw) - bbox.x;
  bbox.h = Math.max(cy + r, cy + ring.hh) - bbox.y;
  const boxes = stage.paddedBoxes;
  if (!rectClearOfBoxes(bbox.x, bbox.y, bbox.w, bbox.h, boxes, STAGE_CLEAR)) return null;
  if (stage.captionBox && !rectClearOfBoxes(bbox.x, bbox.y, bbox.w, bbox.h, [stage.captionBox], 8)) return null;
  return { cx, cy, r, ringRx: PLANET_RING_RX, ringRy: PLANET_RING_RY, ringTiltDeg: PLANET_RING_TILT_DEG, ringTilt, bbox };
}

function generateShootingStars(stage, layout, flags) {
  if (!flags.SHOOTING) return [];
  const { x, y, w, h } = stage.bbox;
  const pad = 3;
  const mk = (idx, cycle, durFrac) => {
    const len = Math.max(5, Math.min(24, w * 0.09));
    const dx = len * 0.62;
    const dy = len * 0.38;
    const tx = w * 0.07;
    const ty = h * 0.05;
    const bx = x + w * (idx === 0 ? 0.42 : 0.55);
    const by = y + h * (idx === 0 ? 0.24 : 0.36);
    const x1 = clamp(bx, x + pad + tx / 2, x + w - pad - tx / 2 - dx);
    const y1 = clamp(by, y + pad + ty / 2, y + h - pad - ty / 2 - dy);
    return {
      index: idx,
      cycle,
      durFrac,
      x1,
      y1,
      x2: x1 + dx,
      y2: y1 + dy,
      tx: tx / 2,
      ty: ty / 2,
      bbox: { x: x1 - tx / 2, y: y1 - ty / 2, w: dx + tx, h: dy + ty },
    };
  };
  return [mk(0, 29, 1.2), mk(1, 47, 1.2)];
}

// ── SVG ──────────────────────────────────────────────────────────────────────

function starPath(x, y, R = STAR_R, inner = 2.4) {
  const pts = [];
  for (let k = 0; k < 8; k += 1) {
    const ang = -Math.PI / 2 + (k * Math.PI) / 4;
    const rad = k % 2 === 0 ? R : inner;
    pts.push(`${n2(x + Math.cos(ang) * rad)} ${n2(y + Math.sin(ang) * rad)}`);
  }
  return `M${pts[0]}L${pts.slice(1).join("L")}Z`;
}

function crossStarPath(x, y, R) {
  return starPath(x, y, R, R * 0.18);
}

function buildCss(layout, stage, galaxy, roleStars, planet, shooting, flags) {
  const lines = [];
  lines.push("svg{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif}");
  lines.push("text{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif}");
  lines.push(".ls-halo{animation:ls-breathe 7s ease-in-out infinite}");
  lines.push("@keyframes ls-breathe{0%,100%{opacity:.55}50%{opacity:1}}");
  lines.push(".ls-tw1{animation:ls-twinkle 5s ease-in-out infinite}");
  lines.push(".ls-tw2{animation:ls-twinkle 7s ease-in-out -2s infinite}");
  lines.push(".ls-tw3{animation:ls-twinkle 11s ease-in-out -5s infinite}");
  lines.push("@keyframes ls-twinkle{0%,100%{opacity:1}50%{opacity:.55}}");
  lines.push(".ls-core{transform-box:fill-box;transform-origin:center;animation:ls-corebreathe 7s ease-in-out infinite}");
  lines.push("@keyframes ls-corebreathe{0%,100%{transform:scale(1);opacity:.87}50%{transform:scale(1.06);opacity:1}}");
  if (flags.LENS && galaxy.lens.h > 0 && galaxy.lens.v > 0) {
    lines.push(".ls-lens{transform-box:fill-box;transform-origin:center;animation:ls-lens 9s ease-in-out infinite}");
    lines.push("@keyframes ls-lens{0%,100%{transform:scale(.85)}50%{transform:scale(1)}}");
  }
  lines.push(".ls-arm{fill:none;stroke-dasharray:.1 2;stroke-dashoffset:.1;animation:ls-flow 16s linear infinite}");
  lines.push(".ls-arm.ls-arm-b{animation-delay:-8s}");
  lines.push("@keyframes ls-flow{0%{stroke-dashoffset:.1}62%,100%{stroke-dashoffset:-1}}");
  if (planet) {
    lines.push(".ls-rglint{fill:none;stroke-dasharray:.12 .88;stroke-dashoffset:0;animation:ls-ringglint 18s linear infinite}");
    lines.push("@keyframes ls-ringglint{0%{stroke-dashoffset:0}100%{stroke-dashoffset:-1}}");
  }
  if (layout.spine) {
    const cycle = rnd(layout.cycle, 4);
    const P = rnd(layout.P, 3);
    lines.push(`.ls-ring{transform-box:fill-box;transform-origin:center;opacity:0;animation:ls-ping ${cycle}s ease-out infinite}`);
    if (flags.ROLE_STARS && roleStars.length) {
      lines.push(`.ls-gring{transform-box:fill-box;transform-origin:center;opacity:0;animation:ls-ping ${cycle}s ease-out infinite}`);
    }
    layout.rows.forEach((row) => {
      const f = (row.starY - layout.spine.y1) / (layout.spine.y2 - layout.spine.y1);
      const delay = (layout.travel * f) / 1.12;
      lines.push(`.ls-r${row.index}{animation-delay:${rnd(delay, 4)}s}`);
    });
    lines.push("@keyframes ls-ping{0%{transform:scale(1);opacity:.8}8%{transform:scale(2.3);opacity:0}100%{opacity:0}}");
    lines.push(`.ls-comet{fill:none;stroke-dasharray:.12 2;stroke-dashoffset:.12;animation:ls-run ${cycle}s linear infinite}`);
    lines.push(`@keyframes ls-run{0%{stroke-dashoffset:.12}${P}%{stroke-dashoffset:-1}100%{stroke-dashoffset:-1}}`);
    lines.push(`.ls-tail{fill:none;stroke-dasharray:.05 2;stroke-dashoffset:.05;animation:ls-tail-run ${cycle}s linear infinite}`);
    lines.push(`@keyframes ls-tail-run{0%{stroke-dashoffset:.05}${P}%{stroke-dashoffset:-1.07}100%{stroke-dashoffset:-1.07}}`);
  }
  if (shooting.length) {
    // Both streaks are clipped to the stage. Visible spans are ~1.2 s each.
    const k1 = shooting[0];
    const k2 = shooting[1];
    lines.push(`.ls-shoot1{opacity:0;animation:ls-shoot1 29s linear infinite}`);
    lines.push(`@keyframes ls-shoot1{0%,88%{opacity:0;transform:translate(${n2(-k1.tx)}px,${n2(-k1.ty)}px)}89%{opacity:.9;transform:translate(0px,0px)}92%{opacity:.5;transform:translate(${n2(k1.tx)}px,${n2(k1.ty)}px)}92.1%,100%{opacity:0;transform:translate(${n2(k1.tx)}px,${n2(k1.ty)}px)}}`);
    lines.push(`.ls-shoot2{opacity:0;animation:ls-shoot2 47s linear infinite}`);
    lines.push(`@keyframes ls-shoot2{0%,93%{opacity:0;transform:translate(${n2(-k2.tx)}px,${n2(-k2.ty)}px)}94%{opacity:.9;transform:translate(0px,0px)}95.5%{opacity:.5;transform:translate(${n2(k2.tx)}px,${n2(k2.ty)}px)}95.6%,100%{opacity:0;transform:translate(${n2(k2.tx)}px,${n2(k2.ty)}px)}}`);
  }
  lines.push("@media (prefers-reduced-motion:reduce){[class*=\"ls-\"]{animation:none}}");
  return lines.join("\n");
}

function dotPath(dots) {
  return dots.map((d) => `M${n2(d.x)} ${n2(d.y)}l.01 0`).join("");
}

function polyPath(pts) {
  return `M${n2(pts[0][0])} ${n2(pts[0][1])}${pts.slice(1).map((p) => `L${n2(p[0])} ${n2(p[1])}`).join("")}`;
}

function ellipsePoint(cx, cy, rx, ry, rotDeg, t) {
  const rot = (rotDeg * Math.PI) / 180;
  const x = rx * Math.cos(t);
  const y = ry * Math.sin(t);
  return [cx + x * Math.cos(rot) - y * Math.sin(rot), cy + x * Math.sin(rot) + y * Math.cos(rot)];
}

function ringArc(cx, cy, rx, ry, rotDeg, t0, t1) {
  const p0 = ellipsePoint(cx, cy, rx, ry, rotDeg, t0);
  const p1 = ellipsePoint(cx, cy, rx, ry, rotDeg, t1);
  const large = Math.abs(t1 - t0) > Math.PI ? 1 : 0;
  const sweep = t1 > t0 ? 1 : 0;
  return `M${n2(p0[0])} ${n2(p0[1])}A${n2(rx)} ${n2(ry)} ${n2(rotDeg)} ${large} ${sweep} ${n2(p1[0])} ${n2(p1[1])}`;
}

function buildSvg(layout, sky, stage, galaxy, roleStars, planet, shooting, flags) {
  const { H } = layout;
  const centerY = H * 0.45;
  const defs = [];

  defs.push(`<linearGradient id="ls-bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.bg0}"/><stop offset="1" stop-color="${C.bg1}"/></linearGradient>`);
  defs.push(`<linearGradient id="ls-border" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="${W}" y2="${H}"><stop offset="0" stop-color="${C.blue}"/><stop offset="1" stop-color="${C.violet}"/></linearGradient>`);
  defs.push(`<clipPath id="ls-card-clip"><rect x="0.75" y="0.75" width="${n2(W - 1.5)}" height="${n2(H - 1.5)}" rx="20"/></clipPath>`);
  defs.push(`<linearGradient id="ls-milky-grad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.milky}" stop-opacity="0"/><stop offset=".5" stop-color="${C.milky}" stop-opacity=".09"/><stop offset="1" stop-color="${C.milky}" stop-opacity="0"/></linearGradient>`);
  defs.push(`<radialGradient id="ls-core-grad" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="${C.core}" stop-opacity=".95"/><stop offset=".45" stop-color="#FFD2A1" stop-opacity=".55"/><stop offset="1" stop-color="#FFD2A1" stop-opacity="0"/></radialGradient>`);
  defs.push(`<radialGradient id="ls-sat-grad" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#CFE0FF" stop-opacity=".55"/><stop offset="1" stop-color="#CFE0FF" stop-opacity="0"/></radialGradient>`);
  defs.push(`<linearGradient id="ls-planet-grad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0B1230"/><stop offset=".18" stop-color="#1E2A66"/><stop offset=".34" stop-color="#3D46A8"/><stop offset=".48" stop-color="#6D5BD6"/><stop offset=".58" stop-color="#2C3B86"/><stop offset=".72" stop-color="#7A5BC8"/><stop offset=".86" stop-color="#27357A"/><stop offset="1" stop-color="#090F24"/></linearGradient>`);
  defs.push(`<linearGradient id="ls-ring-grad" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#8FB4FF"/><stop offset=".35" stop-color="#E0D6FF"/><stop offset=".65" stop-color="#FFD2A1"/><stop offset="1" stop-color="#B8A2FF"/></linearGradient>`);
  defs.push(`<clipPath id="ls-stage-clip"><rect x="${n2(stage.bbox.x)}" y="${n2(stage.bbox.y)}" width="${n2(stage.bbox.w)}" height="${n2(stage.bbox.h)}"/></clipPath>`);
  PALETTE.forEach((p, k) => {
    defs.push(`<radialGradient id="ls-halo-${k}" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="${p.star}" stop-opacity=".55"/><stop offset=".55" stop-color="${p.star}" stop-opacity=".18"/><stop offset="1" stop-color="${p.star}" stop-opacity="0"/></radialGradient>`);
  });
  if (layout.spine) {
    defs.push(`<linearGradient id="ls-spine-grad" gradientUnits="userSpaceOnUse" x1="${SPINE_X}" y1="${n2(layout.spine.y1)}" x2="${SPINE_X}" y2="${n2(layout.spine.y2)}"><stop offset="0" stop-color="${C.spine}"/><stop offset="1" stop-color="#2A2C4E"/></linearGradient>`);
  }

  const starMarkup = [
    ...sky.dust.map((s) => `<circle class="ls-tw${s.tw}" data-tier="${s.tier}" data-kind="${s.kind}" cx="${n2(s.x)}" cy="${n2(s.y)}" r="${n2(s.r)}" fill="${s.color}" opacity="${n2(s.opacity)}"/>`),
    ...sky.regular.map((s) => `<circle class="ls-tw${s.tw}" data-tier="${s.tier}" data-kind="${s.kind}" cx="${n2(s.x)}" cy="${n2(s.y)}" r="${n2(s.r)}" fill="${s.color}" opacity="${n2(s.opacity)}"/>`),
    ...sky.cross.map((s) => `<path class="ls-cross ls-tw${s.tw}" data-tier="${s.tier}" data-kind="cross" d="${crossStarPath(s.x, s.y, s.r)}" fill="${s.color}" opacity="${n2(s.opacity)}"/>`),
  ].join("\n");

  const trailMarkup = layout.spine
    ? `<g class="ls-trail">` +
      `<line class="ls-spine" x1="${SPINE_X}" y1="${n2(layout.spine.y1)}" x2="${SPINE_X}" y2="${n2(layout.spine.y2)}" stroke="url(#ls-spine-grad)" stroke-width="2" stroke-linecap="round"/>` +
      `<path class="ls-comet" d="M${SPINE_X} ${n2(layout.spine.y1)}L${SPINE_X} ${n2(layout.spine.y2)}" pathLength="1" fill="none" stroke="#F5F7FF" stroke-width="2.2" stroke-linecap="round"/>` +
      `<path class="ls-tail" d="M${SPINE_X} ${n2(layout.spine.y1)}L${SPINE_X} ${n2(layout.spine.y2)}" pathLength="1" fill="none" stroke="#9BA8BD" stroke-opacity=".5" stroke-width="2" stroke-linecap="round"/>` +
      `</g>`
    : "";

  const entriesMarkup = layout.rows.map((row) => {
    const k = row.index % PALETTE.length;
    const p = row.palette;
    const ring = layout.spine
      ? `<circle class="ls-ring ls-r${row.index}" cx="${SPINE_X}" cy="${n2(row.starY)}" r="${RING_R}" fill="none" stroke="${p.star}" stroke-width="1.2" opacity="0"/>`
      : "";
    return `<g class="ls-entry" data-entry="${row.index}" data-org="${esc(row.entry.org)}" data-source="${esc(row.entry.source)}">` +
      `<circle class="ls-halo" cx="${SPINE_X}" cy="${n2(row.starY)}" r="${HALO_R}" fill="url(#ls-halo-${k})" opacity="1"/>` +
      `<path class="ls-star" data-entry="${row.index}" data-spikes="4" d="${starPath(SPINE_X, row.starY)}" fill="${p.star}" opacity="1"/>` +
      ring +
      `</g>`;
  }).join("\n");

  const textMarkup = layout.rows.map((row) => {
    const e = row.entry;
    const p = row.palette;
    const i = row.index;
    const parts = [];
    parts.push(`<text class="ls-org ls-t" data-entry="${i}" data-field="org" data-source="${esc(e.source)}" x="${TEXT_X}" y="${n2(row.orgY)}" font-size="20" font-weight="700" fill="${C.ink}">${esc(e.org)}</text>`);
    if (e.role && e.period) {
      parts.push(`<text class="ls-role ls-t" data-entry="${i}" data-field="role" x="${TEXT_X}" y="${n2(row.roleY)}" fill="${p.text}"><tspan class="ls-role-text" font-size="16" font-weight="600" fill="${p.text}">${esc(e.role)}</tspan><tspan class="ls-period" font-size="14" font-weight="500" fill="${C.muted}"> · ${esc(e.period)}</tspan></text>`);
    } else if (e.role) {
      parts.push(`<text class="ls-role ls-t" data-entry="${i}" data-field="role" x="${TEXT_X}" y="${n2(row.roleY)}" font-size="16" font-weight="600" fill="${p.text}">${esc(e.role)}</text>`);
    } else if (e.period) {
      parts.push(`<text class="ls-period ls-t" data-entry="${i}" data-field="period" x="${TEXT_X}" y="${n2(row.roleY)}" font-size="14" font-weight="500" fill="${C.muted}">${esc(e.period)}</text>`);
    }
    row.descLines.forEach((line, k) => {
      const y = row.descStartY + k * DESC_LINE_PITCH;
      parts.push(`<text class="ls-desc ls-t" data-entry="${i}" data-field="desc" data-line="${k}" x="${TEXT_X}" y="${n2(y)}" font-size="14" font-weight="500" fill="${C.muted}">${esc(line)}</text>`);
    });
    return parts.join("\n");
  }).join("\n");

  // ── Hero galaxy (seeded, projected points) ─────────────────────────────────
  const gParts = [];
  gParts.push(`<path class="ls-glob" d="${dotPath(galaxy.halo)}" fill="none" stroke="#CFE0FF" stroke-opacity=".5" stroke-width="1.3" stroke-linecap="round"/>`);
  const sat = galaxy.satellite;
  gParts.push(`<ellipse class="ls-satellite" cx="${n2(sat.x)}" cy="${n2(sat.y)}" rx="${n2(sat.rx)}" ry="${n2(sat.ry)}" transform="rotate(${n2(sat.rot)} ${n2(sat.x)} ${n2(sat.y)})" fill="url(#ls-sat-grad)" opacity=".75"/>`);
  galaxy.secondaryBuckets.forEach((b) => {
    if (!b.dots.length) return;
    gParts.push(`<path class="ls-arm-dots ls-arm-secondary" d="${dotPath(b.dots)}" fill="none" stroke="${b.color}" stroke-opacity=".45" stroke-width="${n2(b.width)}" stroke-linecap="round"/>`);
  });
  galaxy.mainDots.forEach((b) => {
    if (!b.dots.length) return;
    gParts.push(`<path class="ls-arm-dots" data-tier="${b.bucket}" d="${dotPath(b.dots)}" fill="none" stroke="${b.color}" stroke-width="${n2(b.width)}" stroke-linecap="round"/>`);
  });
  galaxy.dust.forEach((pts) => {
    gParts.push(`<path class="ls-dust" d="${polyPath(pts)}" fill="none" stroke="#05070D" stroke-opacity=".45" stroke-width="6" stroke-linecap="round"/>`);
  });
  gParts.push(`<path class="ls-knots" d="${dotPath(galaxy.knots)}" fill="none" stroke="#D58BFF" stroke-opacity=".7" stroke-width="2.4" stroke-linecap="round"/>`);
  gParts.push(`<g class="ls-core"><ellipse cx="${n2(galaxy.core.x)}" cy="${n2(galaxy.core.y)}" rx="${n2(galaxy.core.rx)}" ry="${n2(galaxy.core.ry)}" transform="rotate(${n2(galaxy.core.rot)} ${n2(galaxy.core.x)} ${n2(galaxy.core.y)})" fill="url(#ls-core-grad)"/><circle cx="${n2(galaxy.core.x)}" cy="${n2(galaxy.core.y)}" r="2.2" fill="${C.core}"/></g>`);
  if (flags.LENS && galaxy.lens.h > 0 && galaxy.lens.v > 0) {
    const lx = galaxy.lens.x;
    const ly = galaxy.lens.y;
    gParts.push(`<g class="ls-lens" opacity=".3" stroke="#FFF3D6" stroke-width="1.2" stroke-linecap="round"><line x1="${n2(lx - galaxy.lens.h)}" y1="${n2(ly)}" x2="${n2(lx + galaxy.lens.h)}" y2="${n2(ly)}"/><line x1="${n2(lx)}" y1="${n2(ly - galaxy.lens.v)}" x2="${n2(lx)}" y2="${n2(ly + galaxy.lens.v)}"/></g>`);
  }
  galaxy.armPulses.forEach((ap, idx) => {
    gParts.push(`<path class="ls-arm${idx === 1 ? " ls-arm-b" : ""}" d="${polyPath(ap.pts)}" pathLength="1" stroke="#FFF3D6" stroke-opacity=".65" stroke-width="1.6" stroke-linecap="round"/>`);
  });
  const galaxyMarkup = `<g class="ls-galaxy" data-seed="${esc(galaxy.seed)}" data-cx="${n2(stage.cx)}" data-cy="${n2(stage.cy)}" data-rx="${n2(stage.rx)}" data-ry="${n2(stage.ry)}" data-arms="2" data-main-dots="${galaxy.counts.main}" data-secondary-dots="${galaxy.counts.secondary}" data-fallback="${stage.fallback}">\n${gParts.join("\n")}\n</g>`;

  const roleMarkup = flags.ROLE_STARS && roleStars.length
    ? `<g class="ls-role-stars">\n${roleStars.map((rs) => {
      const ring = layout.spine
        ? `<circle class="ls-gring ls-r${rs.index}" cx="${n2(rs.x)}" cy="${n2(rs.y)}" r="${n2(rs.ringR)}" fill="none" stroke="${rs.hue}" stroke-width="1.1" opacity="0"/>`
        : "";
      return `<g class="ls-rolestar" data-entry="${rs.index}" data-arm="${rs.arm}" data-hue="${rs.hue}">` +
        `<circle class="ls-ghalo" cx="${n2(rs.x)}" cy="${n2(rs.y)}" r="${n2(rs.haloR)}" fill="url(#ls-halo-${rs.paletteIndex})" opacity="1"/>` +
        `<path class="ls-rstar" data-entry="${rs.index}" data-spikes="4" d="${starPath(rs.x, rs.y, rs.R, rs.inner)}" fill="${rs.hue}" opacity="1"/>` +
        ring +
        `</g>`;
    }).join("\n")}\n</g>`
    : "";

  let planetMarkup = "";
  if (planet) {
    const backArc = ringArc(planet.cx, planet.cy, planet.ringRx, planet.ringRy, planet.ringTiltDeg, Math.PI, 2 * Math.PI);
    const frontArc = ringArc(planet.cx, planet.cy, planet.ringRx, planet.ringRy, planet.ringTiltDeg, 0, Math.PI);
    const rimArc = ringArc(planet.cx, planet.cy, planet.r, planet.r, 0, Math.PI * 1.02, Math.PI * 1.42);
    planetMarkup = `<g class="ls-planet-group">` +
      `<path class="ls-pring-back" d="${backArc}" fill="none" stroke="url(#ls-ring-grad)" stroke-opacity=".35" stroke-width="5" stroke-linecap="round"/>` +
      `<circle class="ls-planet" cx="${n2(planet.cx)}" cy="${n2(planet.cy)}" r="${n2(planet.r)}" fill="url(#ls-planet-grad)"/>` +
      `<path class="ls-prim" d="${rimArc}" fill="none" stroke="#E6F0FF" stroke-opacity=".8" stroke-width="2.4" stroke-linecap="round"/>` +
      `<path class="ls-pring-front" d="${frontArc}" fill="none" stroke="url(#ls-ring-grad)" stroke-opacity=".7" stroke-width="5" stroke-linecap="round"/>` +
      `<path class="ls-rglint" d="${frontArc}" pathLength="1" stroke="#FFF3D6" stroke-opacity=".95" stroke-width="2.4" stroke-linecap="round"/>` +
      `</g>`;
  }

  const shootMarkup = shooting.length
    ? `<g class="ls-shoot-clip" clip-path="url(#ls-stage-clip)">\n${shooting.map((s, i) =>
      `<g class="ls-shoot${i + 1}" opacity="0"><path d="M${n2(s.x1)} ${n2(s.y1)}L${n2(s.x2)} ${n2(s.y2)}" stroke="#F5F7FF" stroke-width="1.6" stroke-linecap="round"/></g>`
    ).join("\n")}\n</g>`
    : "";

  let stageTextMarkup = "";
  if (stage.captionBox) {
    const cb = stage.captionBox;
    stageTextMarkup += `<text class="ls-caption ls-t" data-field="caption" x="${n2(cb.x)}" y="${n2(cb.baseline)}" font-size="${CAPTION_SIZE}" font-weight="500" fill="${C.muted}">${esc(CAPTION_TEXT)}</text>`;
  }
  if (flags.STATS) {
    const roles = layout.shown.length;
    const communities = new Set(layout.shown.filter((e) => e.role).map((e) => e.org)).size;
    stageTextMarkup += `${stageTextMarkup ? "\n" : ""}<text class="ls-stats ls-t" data-field="stats" x="${TEXT_X}" y="${n2(H - 12)}" font-size="14" font-weight="500" fill="${C.muted}">${roles} roles · ${communities} communities</text>`;
  }
  const stageText = stageTextMarkup ? `<g class="ls-stage-text">\n${stageTextMarkup}\n</g>` : "";

  const alt = altText(layout.entries, layout.shown, layout.fullList);
  const title = "Leadership & Community";
  const css = buildCss(layout, stage, galaxy, roleStars, planet, shooting, flags);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="ls-title ls-desc" data-entry-count="${layout.shown.length}" data-total-entries="${layout.entries.length}" data-full-list="${layout.fullList}" data-stage-cx="${n2(stage.cx)}" data-stage-cy="${n2(stage.cy)}" data-stage-rx="${n2(stage.rx)}" data-stage-ry="${n2(stage.ry)}" data-stage-fallback="${stage.fallback}">
<title id="ls-title">${esc(title)}</title>
<desc id="ls-desc">${esc(alt)}</desc>
<style>${css}</style>
<defs>
${defs.join("\n")}
</defs>
<g clip-path="url(#ls-card-clip)">
<rect x="0" y="0" width="${W}" height="${n2(H)}" fill="url(#ls-bg)"/>
<g class="ls-milky" transform="rotate(${MILKY_TILT} ${W / 2} ${n2(centerY)})"><rect x="${W / 2 - 520}" y="${n2(centerY - 70)}" width="1040" height="140" fill="url(#ls-milky-grad)"/></g>
<g class="ls-stars">
${starMarkup}
</g>
${galaxyMarkup}
${roleMarkup}
${planetMarkup}
${shootMarkup}
${trailMarkup}
<g class="ls-entries">
${entriesMarkup}
</g>
<g class="ls-texts">
${textMarkup}
</g>
${stageText}
</g>
<rect class="ls-card-border" x="0.75" y="0.75" width="${n2(W - 1.5)}" height="${n2(H - 1.5)}" rx="20" fill="none" stroke="url(#ls-border)" stroke-opacity=".5" stroke-width="1.5"/>
</svg>
`;
}

function altText(entries, shown = entries.slice(0, MAX_ENTRIES), fullList = entries.length > MAX_ENTRIES) {
  const parts = shown.map((e) => {
    let s = e.org;
    if (e.role) s += `, ${e.role}`;
    if (e.period) s += `, ${e.period}`;
    if (e.desc) s += `: ${e.desc}`;
    return s;
  });
  let out = `Leadership and community: ${parts.join(". ")}.`;
  if (fullList) out += " Full list on LinkedIn.";
  return out;
}

function readmeSnippet(entries) {
  const shown = entries.slice(0, MAX_ENTRIES);
  const fullList = entries.length > MAX_ENTRIES;
  const alt = altText(entries, shown, fullList);
  const lines = [
    '<div align="center">',
    '  <img src="./assets/leadership.svg"',
    `       alt="${esc(alt)}"`,
    '       width="100%">',
  ];
  if (fullList) {
    lines.push("  <br/>");
    lines.push(`  <sub><a href="${LINKEDIN_URL}">Full list on LinkedIn</a></sub>`);
  }
  lines.push("</div>");
  return lines.join("\n");
}

function buildFromEntries(entries, flagOverrides = {}) {
  const flags = { ...DEFAULT_FLAGS, ...flagOverrides };
  const validated = validateEntries({ entries });
  const layout = buildLayout(validated);
  const sky = generateSky(layout);
  const stage = findStage(layout, flags);
  const galaxy = generateGalaxy(stage);
  const roleStars = flags.ROLE_STARS ? generateRoleStars(stage, layout) : [];
  const planet = findPlanet(layout, stage, flags);
  const shooting = generateShootingStars(stage, layout, flags);
  const svg = buildSvg(layout, sky, stage, galaxy, roleStars, planet, shooting, flags);
  return {
    entries: validated,
    shown: layout.shown,
    layout,
    sky,
    stage,
    galaxy,
    roleStars,
    planet,
    shooting,
    flags,
    svg,
    fullList: layout.fullList,
    alt: altText(validated, layout.shown, layout.fullList),
  };
}

// ── Parsing helpers ──────────────────────────────────────────────────────────

function parseTree(svg) {
  const root = { name: "#root", attrs: {}, children: [], parent: null, text: "" };
  const stack = [root];
  const re = /<(\/?)([A-Za-z][\w:.-]*)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>|([^<]+)/g;
  let m;
  while ((m = re.exec(svg))) {
    if (m[5] !== undefined) { stack[stack.length - 1].text += m[5]; continue; }
    const [, closing, name, rawAttrs, selfClose] = m;
    if (closing) { if (stack.length > 1) stack.pop(); continue; }
    const attrs = {};
    for (const am of rawAttrs.matchAll(/([\w:.-]+)\s*=\s*"([^"]*)"/g)) attrs[am[1]] = am[2];
    const node = { name, attrs, children: [], parent: stack[stack.length - 1], text: "" };
    stack[stack.length - 1].children.push(node);
    if (!selfClose) stack.push(node);
  }
  return root;
}
function* walk(node) {
  yield node;
  for (const child of node.children) yield* walk(child);
}
function findAll(node, pred) {
  const out = [];
  for (const el of walk(node)) if (el !== node && pred(el)) out.push(el);
  return out;
}
function findFirst(node, pred) { return findAll(node, pred)[0] || null; }
function hasClass(el, name) { return (el.attrs.class || "").split(/\s+/).includes(name); }
function elementText(node) {
  let out = "";
  for (const el of walk(node)) out += el.text;
  return unesc(out);
}
function extractCss(svg) {
  const m = svg.match(/<style>([\s\S]*?)<\/style>/);
  return m ? m[1] : "";
}
function parseCss(css) {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const nodes = [];
  function parseRange(start, end, media) {
    let i = start;
    while (i < end) {
      while (i < end && /\s/.test(src[i])) i += 1;
      if (i >= end) break;
      if (src[i] === "}") { i += 1; continue; }
      const brace = src.indexOf("{", i);
      if (brace === -1 || brace >= end) break;
      const selector = src.slice(i, brace).trim();
      let depth = 1;
      let j = brace + 1;
      while (j < end && depth > 0) {
        if (src[j] === "{") depth += 1;
        else if (src[j] === "}") depth -= 1;
        j += 1;
      }
      const body = src.slice(brace + 1, j - 1).trim();
      if (selector.startsWith("@media")) parseRange(brace + 1, j - 1, selector);
      else if (selector.startsWith("@keyframes")) nodes.push({ type: "keyframes", name: selector.replace(/^@keyframes\s+/, "").trim(), body, media });
      else nodes.push({ type: "rule", selector, body, media });
      i = j;
    }
  }
  parseRange(0, src.length, null);
  return nodes;
}
function animationDecls(body) {
  return body.split(";").map((s) => s.trim()).filter(Boolean).map((decl) => {
    const idx = decl.indexOf(":");
    if (idx === -1) return null;
    return { prop: decl.slice(0, idx).trim(), val: decl.slice(idx + 1).trim() };
  }).filter(Boolean).filter((d) => d.prop === "animation" || d.prop.startsWith("animation-"));
}
function isAnimatingRule(node) {
  return animationDecls(node.body).some((d) => !/^none$/i.test(d.val));
}
function selectorIsLsOnly(selector) {
  return selector.split(",").every((part) => /^(?:\.ls-[A-Za-z0-9_-]+)+$/.test(part.trim()));
}
function cssAnimatedClasses(parsed) {
  const set = new Set();
  for (const node of parsed) {
    if (node.type !== "rule" || !isAnimatingRule(node)) continue;
    for (const m of node.selector.matchAll(/\.(ls-[A-Za-z0-9_-]+)/g)) set.add(m[1]);
  }
  return set;
}
function hasAnyClass(el, set) {
  return (el.attrs.class || "").split(/\s+/).some((c) => set.has(c));
}
function parseTextRuns(el) {
  const baseSize = Number(el.attrs["font-size"] || 14);
  const runs = [];
  const direct = el.text.trim();
  if (direct) runs.push({ text: unesc(el.text), size: baseSize, fill: el.attrs.fill || "#000000", weight: el.attrs["font-weight"] || "400" });
  for (const ch of el.children) {
    if (ch.name !== "tspan") continue;
    const size = Number(ch.attrs["font-size"] || baseSize);
    runs.push({ text: unesc(ch.text), size, fill: ch.attrs.fill || el.attrs.fill || "#000000", weight: ch.attrs["font-weight"] || el.attrs["font-weight"] || "400" });
  }
  return runs;
}
function svgTextBoxes(tree) {
  return findAll(tree, (el) => el.name === "text").map((el) => {
    const x = Number(el.attrs.x || 0);
    const y = Number(el.attrs.y || 0);
    const baseSize = Number(el.attrs["font-size"] || 14);
    const runs = parseTextRuns(el);
    const width = runs.reduce((sum, run) => sum + textWidth(run.text, run.size), 0);
    const maxSize = Math.max(baseSize, ...runs.map((run) => run.size));
    return {
      el,
      x,
      y,
      w: width,
      size: maxSize,
      top: y - maxSize * 0.82,
      bottom: y + maxSize * 0.24,
      runs,
      text: runs.map((run) => run.text).join(""),
    };
  });
}
function boxesOverlap(a, b, pad = 0) {
  return a.x < b.x + b.w + pad && a.x + a.w + pad > b.x && a.top < b.bottom + pad && a.bottom + pad > b.top;
}
function circleHitsBox(cx, cy, r, box, pad = 0) {
  const nx = clamp(cx, box.x - pad, box.x + box.w + pad);
  const ny = clamp(cy, box.top - pad, box.bottom + pad);
  return Math.hypot(cx - nx, cy - ny) < r;
}

// ── Guards ───────────────────────────────────────────────────────────────────

function guardSourceOfTruth(built) {
  const tree = parseTree(built.svg);
  const shown = built.shown;
  for (const e of built.entries) {
    assert(e.confirmed === true, `unconfirmed entry "${e.org}"`);
  }
  const orgEls = findAll(tree, (el) => el.name === "text" && hasClass(el, "ls-org"));
  assert(orgEls.length === shown.length, `expected ${shown.length} org texts, found ${orgEls.length}`);
  for (let i = 0; i < shown.length; i += 1) {
    const e = shown[i];
    const orgEl = orgEls.find((el) => el.attrs["data-entry"] === String(i));
    assert(orgEl, `missing org text for entry ${i}`);
    assert(elementText(orgEl) === e.org, `org mismatch for "${e.org}": got "${elementText(orgEl)}"`);
    assert(orgEl.attrs["data-source"] === e.source, `source mismatch for "${e.org}"`);
    const roleEl = findFirst(tree, (el) => el.name === "text" && hasClass(el, "ls-role") && el.attrs["data-entry"] === String(i));
    if (e.role) {
      assert(roleEl, `missing role for "${e.org}"`);
      const roleSpan = roleEl.children.find((c) => c.name === "tspan" && hasClass(c, "ls-role-text"));
      const roleText = roleSpan ? unesc(roleSpan.text) : elementText(roleEl);
      assert(roleText === e.role, `role mismatch for "${e.org}": got "${roleText}"`);
    } else {
      assert(!roleEl, `unexpected role for "${e.org}"`);
    }
    const periodSpan = roleEl ? roleEl.children.find((c) => c.name === "tspan" && hasClass(c, "ls-period")) : null;
    const periodEl = periodSpan || findFirst(tree, (el) => el.name === "text" && hasClass(el, "ls-period") && el.attrs["data-entry"] === String(i));
    if (e.period) {
      assert(periodEl, `missing period for "${e.org}"`);
      const rawPeriod = periodSpan ? unesc(periodSpan.text).replace(/^\s*·\s*/, "") : elementText(periodEl);
      assert(rawPeriod === e.period, `period mismatch for "${e.org}": got "${rawPeriod}"`);
    } else {
      assert(!periodEl, `unexpected period for "${e.org}"`);
    }
    const descEls = findAll(tree, (el) => el.name === "text" && hasClass(el, "ls-desc") && el.attrs["data-entry"] === String(i))
      .sort((a, b) => Number(a.attrs["data-line"]) - Number(b.attrs["data-line"]));
    if (e.desc) {
      const joined = descEls.map(elementText).join(" ");
      assert(joined === e.desc.replace(/\s+/g, " "), `description mismatch for "${e.org}": got "${joined}"`);
    } else {
      assert(descEls.length === 0, `unexpected description for "${e.org}"`);
    }
  }
  const root = tree.children.find((c) => c.name === "svg");
  assert(root && Number(root.attrs["data-total-entries"]) === built.entries.length, "total entry count mismatch");
  assert(Number(root.attrs["data-entry-count"]) === shown.length, "shown entry count mismatch");
  return `${shown.length}/${built.entries.length} entries match data/leadership.json exactly; all confirmed`;
}

function guardNothingMissing(built) {
  const tree = parseTree(built.svg);
  assert(!REMOVED_ORG_RE.test(built.svg), "Microsoft Student Society must be absent");
  for (const e of built.entries) {
    for (const value of [e.org, e.role, e.period, e.desc]) {
      if (value !== undefined) assert(!REMOVED_ORG_RE.test(value), `removed Microsoft Student Society text found in "${e.org}"`);
    }
  }
  const orgTexts = findAll(tree, (el) => el.name === "text" && hasClass(el, "ls-org")).map(elementText);
  for (const e of built.shown) assert(orgTexts.includes(e.org), `kept entry "${e.org}" is missing from SVG`);
  for (const e of built.entries.slice(MAX_ENTRIES)) assert(!orgTexts.includes(e.org), `capped entry "${e.org}" should not be drawn`);
  assert(orgTexts.length === built.shown.length, "unexpected extra org text");
  return `Microsoft Student Society absent; ${built.shown.length} kept entries present${built.fullList ? "; older entries capped" : ""}`;
}

function guardGeometrySpecs(built) {
  const { layout } = built;
  const tree = parseTree(built.svg);
  const root = tree.children.find((c) => c.name === "svg");
  assert(root, "no <svg> root");
  assert(root.attrs.viewBox === `0 0 ${W} ${layout.H}`, `viewBox is ${root.attrs.viewBox}, expected 0 0 ${W} ${layout.H}`);
  assert(Number(root.attrs.width) === W, "width must be 760");
  assert(Number(root.attrs.height) === layout.H, "height mismatch");
  const expectedH = CANVAS_PAD + layout.rows.reduce((sum, row) => sum + row.pitch, 0);
  assert(Math.abs(layout.H - expectedH) < 1e-6, "canvas height must be 56 + sum of pitches");
  layout.rows.forEach((row, i) => {
    assert(row.pitch === BASE_PITCH + DESC_LINE_PITCH * row.descLines.length, `row ${i} pitch mismatch`);
    assert(Math.abs(row.yTop - (ROW_TOP_PAD + layout.rows.slice(0, i).reduce((sum, r) => sum + r.pitch, 0))) < 1e-6, `row ${i} y position mismatch`);
    assert(Math.abs(row.starY - (row.yTop + 30)) < 1e-6, `row ${i} star not at expected y`);
    assert(Math.abs(row.orgY - (row.yTop + 37)) < 1e-6, `row ${i} org baseline mismatch`);
    assert(Math.abs(row.roleY - (row.yTop + 62)) < 1e-6, `row ${i} role baseline mismatch`);
    assert(Math.abs(row.descStartY - (row.yTop + 82)) < 1e-6, `row ${i} desc baseline mismatch`);
  });
  assert(layout.maxTextEnd <= TEXT_RIGHT, "text must end at or before x=560");
  assert(built.fullList === (built.entries.length > MAX_ENTRIES), "full list flag mismatch");
  assert(root.attrs["data-full-list"] === String(built.fullList), "data-full-list mismatch");
  assert(built.shown.length === Math.min(built.entries.length, MAX_ENTRIES), "cap should keep newest 8");

  const bg = findFirst(tree, (el) => el.name === "linearGradient" && el.attrs.id === "ls-bg");
  assert(bg && bg.children.some((s) => s.attrs["stop-color"] === C.bg0) && bg.children.some((s) => s.attrs["stop-color"] === C.bg1), "background gradient must run #05070D to #0A0F1C");
  const border = findFirst(tree, (el) => el.name === "rect" && hasClass(el, "ls-card-border"));
  assert(border && border.attrs.stroke === "url(#ls-border)" && Math.abs(Number(border.attrs["stroke-opacity"]) - 0.5) < 0.01, "border must be blue-to-violet at ~50%");
  const borderGrad = findFirst(tree, (el) => el.name === "linearGradient" && el.attrs.id === "ls-border");
  assert(borderGrad && borderGrad.children.length === 2, "border gradient missing");

  const halos = findAll(tree, (el) => el.name === "circle" && hasClass(el, "ls-halo"));
  const stars = findAll(tree, (el) => el.name === "path" && hasClass(el, "ls-star"));
  assert(halos.length === layout.rows.length && stars.length === layout.rows.length, "entry star/halo count mismatch");
  layout.rows.forEach((row) => {
    const halo = halos.find((el) => Number(el.attrs.cy) === rnd(row.starY, 2));
    assert(halo && Number(halo.attrs.cx) === SPINE_X && Number(halo.attrs.r) === HALO_R, `row ${row.index} halo geometry mismatch`);
    const star = stars.find((el) => el.attrs["data-entry"] === String(row.index));
    assert(star && Number(star.attrs["data-spikes"]) === 4, `row ${row.index} star missing`);
    assert(star.attrs.fill === row.palette.star, `row ${row.index} star colour mismatch`);
    assert(star.attrs.d === starPath(SPINE_X, row.starY), `row ${row.index} star spike path mismatch`);
    const haloFill = halo.attrs.fill || "";
    assert(haloFill === `url(#ls-halo-${row.index % PALETTE.length})`, `row ${row.index} halo gradient mismatch`);
  });

  const spineEl = findFirst(tree, (el) => el.name === "line" && hasClass(el, "ls-spine"));
  if (layout.rows.length >= 2) {
    assert(spineEl, "spine missing for 2+ entries");
    assert(Number(spineEl.attrs.x1) === SPINE_X && Number(spineEl.attrs.x2) === SPINE_X, "spine must be vertical at x=44");
    assert(Number(spineEl.attrs.y1) === rnd(layout.spine.y1, 2) && Number(spineEl.attrs.y2) === rnd(layout.spine.y2, 2), "spine must span first to last star");
    assert(spineEl.attrs.stroke === "url(#ls-spine-grad)", "spine gradient missing");
    const spineGrad = findFirst(tree, (el) => el.name === "linearGradient" && el.attrs.id === "ls-spine-grad");
    assert(spineGrad && spineGrad.children.some((s) => s.attrs["stop-color"] === C.spine), "spine #202C40 stop missing");
    assert(spineGrad.children.some((s) => s.attrs["stop-color"] === "#2A2C4E"), "spine blue-violet tint missing");
  } else {
    assert(!spineEl, "1 entry should have no spine");
  }

  layout.rows.forEach((row) => {
    const e = row.entry;
    const i = row.index;
    const p = row.palette;
    const org = findFirst(tree, (el) => el.name === "text" && hasClass(el, "ls-org") && el.attrs["data-entry"] === String(i));
    assert(org, `org text missing for entry ${i}`);
    assert(Number(org.attrs.x) === TEXT_X && Number(org.attrs.y) === rnd(row.orgY, 2), `org position mismatch for "${e.org}"`);
    assert(Number(org.attrs["font-size"]) === 20 && org.attrs["font-weight"] === "700" && org.attrs.fill === C.ink, `org style mismatch for "${e.org}"`);
    const roleEl = findFirst(tree, (el) => el.name === "text" && hasClass(el, "ls-role") && el.attrs["data-entry"] === String(i));
    const periodEl = findFirst(tree, (el) => el.name === "text" && hasClass(el, "ls-period") && el.attrs["data-entry"] === String(i));
    if (e.role && e.period) {
      assert(roleEl && roleEl.attrs.y === String(rnd(row.roleY, 2)), `role baseline mismatch for "${e.org}"`);
      const roleSpan = roleEl.children.find((c) => c.name === "tspan" && hasClass(c, "ls-role-text"));
      const periodSpan = roleEl.children.find((c) => c.name === "tspan" && hasClass(c, "ls-period"));
      assert(roleSpan && Number(roleSpan.attrs["font-size"]) === 16 && roleSpan.attrs["font-weight"] === "600" && roleSpan.attrs.fill === p.text, `role tspan style mismatch for "${e.org}"`);
      assert(periodSpan && Number(periodSpan.attrs["font-size"]) === 14 && periodSpan.attrs["font-weight"] === "500" && periodSpan.attrs.fill === C.muted, `period tspan style mismatch for "${e.org}"`);
    } else if (e.role) {
      assert(roleEl && Number(roleEl.attrs["font-size"]) === 16 && roleEl.attrs["font-weight"] === "600" && roleEl.attrs.fill === p.text, `role style mismatch for "${e.org}"`);
      assert(!periodEl, `unexpected period for "${e.org}"`);
    } else if (e.period) {
      assert(!roleEl, `unexpected role for "${e.org}"`);
      assert(periodEl && Number(periodEl.attrs["font-size"]) === 14 && periodEl.attrs["font-weight"] === "500" && periodEl.attrs.fill === C.muted, `period style mismatch for "${e.org}"`);
    } else {
      assert(!roleEl && !periodEl, `unexpected role line for "${e.org}"`);
    }
    const descEls = findAll(tree, (el) => el.name === "text" && hasClass(el, "ls-desc") && el.attrs["data-entry"] === String(i))
      .sort((a, b) => Number(a.attrs["data-line"]) - Number(b.attrs["data-line"]));
    assert(descEls.length === row.descLines.length, `description line count mismatch for "${e.org}"`);
    descEls.forEach((el, k) => {
      assert(Number(el.attrs.x) === TEXT_X && Number(el.attrs.y) === rnd(row.descStartY + k * DESC_LINE_PITCH, 2), `description position mismatch for "${e.org}" line ${k}`);
      assert(Number(el.attrs["font-size"]) === 14 && el.attrs["font-weight"] === "500" && el.attrs.fill === C.muted, `description style mismatch for "${e.org}" line ${k}`);
    });
  });

  const allText = findAll(tree, (el) => el.name === "text");
  for (const el of allText) {
    assert(!hasClass(el, "ls-legend"), "legend is not allowed");
    for (const run of parseTextRuns(el)) {
      assert(run.size >= MIN_TEXT, `text "${run.text}" below 14 units`);
      assert(TEXT_FILLS.has(run.fill), `text "${run.text}" uses disallowed fill ${run.fill}`);
    }
  }
  return `height ${layout.H}=56+Σpitch, spine x=44, ${layout.rows.length} star(s), 5-colour cycle, text styles match`;
}

function guardFitAndOverlap(built) {
  const { layout } = built;
  const tree = parseTree(built.svg);
  const boxes = svgTextBoxes(tree);
  const extra = (built.flags.CAPTION && built.stage.captionBox ? 1 : 0) + (built.flags.STATS ? 1 : 0);
  assert(boxes.length === layout.textBoxes.length + extra, `expected ${layout.textBoxes.length + extra} text boxes, found ${boxes.length}`);
  for (const box of boxes) {
    const field = box.el.attrs["data-field"];
    const isExtra = field === "caption" || field === "stats";
    assert(box.x >= (isExtra ? 8 : TEXT_LEFT), `text "${box.text}" starts at x=${box.x} left of ${isExtra ? 8 : TEXT_LEFT}`);
    assert(box.x + box.w <= (isExtra ? W - 8 : TEXT_RIGHT) + 1e-6, `text "${box.text}" ends at x=${(box.x + box.w).toFixed(1)} beyond ${isExtra ? W - 8 : TEXT_RIGHT}`);
    assert(box.top >= 0 && box.bottom <= layout.H, `text "${box.text}" leaves the canvas vertically`);
  }
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      assert(!boxesOverlap(boxes[i], boxes[j]), `text "${boxes[i].text}" overlaps "${boxes[j].text}"`);
    }
  }
  for (const row of layout.rows) {
    for (const box of boxes) {
      assert(!circleHitsBox(SPINE_X, row.starY, HALO_R, box), `star halo for "${row.entry.org}" overlaps text "${box.text}"`);
    }
  }
  const orgs = findAll(tree, (el) => el.name === "text" && hasClass(el, "ls-org"));
  for (const org of orgs) {
    assert(org.children.filter((c) => c.name === "tspan").length === 0, `org "${elementText(org)}" must stay on one line`);
    const w = textWidth(elementText(org), 20);
    assert(w <= MAX_TEXT_W + 1e-6, `org "${elementText(org)}" does not fit on one line`);
  }
  for (const row of layout.rows) {
    const left = SPINE_X - HALO_R;
    const right = SPINE_X + HALO_R;
    assert(left >= TEXT_LEFT, "entry halo leaves x=24");
    assert(right <= TEXT_RIGHT, "entry halo leaves x=560");
    assert(SPINE_X - RING_R * 2.3 >= TEXT_LEFT, "ring ping leaves x=24");
  }
  for (const s of [...built.sky.stars, ...built.sky.cross]) {
    for (const box of boxes) {
      const field = box.el.attrs["data-field"];
      if (field === "caption" || field === "stats") continue;
      assert(!(s.x > box.x - STAR_PAD && s.x < box.x + box.w + STAR_PAD && s.y > box.top - STAR_PAD && s.y < box.bottom + STAR_PAD),
        `background star at (${s.x.toFixed(1)}, ${s.y.toFixed(1)}) is inside text padding`);
    }
  }
  return `${boxes.length} text boxes clear of each other and stars; org names fit on one line; all text inside x 24..560`;
}

function guardSkySpecs(built) {
  const { layout, sky } = built;
  const tree = parseTree(built.svg);
  const milky = findFirst(tree, (el) => el.name === "g" && hasClass(el, "ls-milky"));
  assert(milky && /^rotate\(-16 /.test(milky.attrs.transform || ""), "Milky Way band must be tilted -16°");
  const milkyRect = milky.children.find((c) => c.name === "rect");
  assert(milkyRect && milkyRect.attrs.fill === "url(#ls-milky-grad)", "Milky Way band fill missing");
  const milkyGrad = findFirst(tree, (el) => el.name === "linearGradient" && el.attrs.id === "ls-milky-grad");
  const milkyPeak = milkyGrad ? Math.max(...milkyGrad.children.map((s) => Number(s.attrs["stop-opacity"] || 0))) : 0;
  assert(milkyGrad.children.every((s) => s.attrs["stop-color"] === C.milky), "Milky Way must be #8FA8FF");
  assert(Math.abs(milkyPeak - MILKY_PEAK) < 0.005, `Milky Way peak opacity ${milkyPeak} should be about 9%`);

  const tiers = new Set(sky.regular.map((s) => s.tier));
  for (const t of [1, 2, 3]) assert(tiers.has(t), `missing background star tier ${t}`);
  assert(sky.cross.length <= 2, "at most two cross-spiked stars allowed");
  const crossEls = findAll(tree, (el) => hasClass(el, "ls-cross"));
  assert(crossEls.length <= 2, "more than two cross-spiked stars in SVG");
  for (const s of [...sky.stars, ...sky.cross]) {
    assert(TEMPS.includes(s.color), "background star colour must be a temperature colour");
    assert(s.opacity >= 0.5, "background star base opacity below 50%");
    assert(isFreePoint(s.x, s.y, 0, layout, sky.spiral, STAR_PAD), `background star at (${s.x.toFixed(1)}, ${s.y.toFixed(1)}) intrudes on text, spine star or art`);
  }
  for (const row of layout.rows) {
    for (const s of [...sky.stars, ...sky.cross]) {
      assert(Math.hypot(s.x - SPINE_X, s.y - row.starY) >= HALO_R + STAR_PAD, "background star too close to a spine star");
    }
  }
  return `Milky Way -16° at ${Math.round(MILKY_PEAK * 100)}%, ${sky.stars.length} stars in 3 tiers + ${sky.cross.length} cross-spiked, all clear of text/spine/art by 6+`;
}

function boxLabel(box) {
  const txt = box.runs ? box.runs.map((r) => r.text).join("") : box.text || "";
  return `entry ${box.entry} ${box.field} "${txt}"`;
}

function rectClearOfEntryBoxes(rect, boxes, gap) {
  for (const b of boxes) {
    if (rect.x + rect.w > b.x - gap && rect.x < b.x + b.w + gap && rect.y + rect.h > b.top - gap && rect.y < b.bottom + gap) return b;
  }
  return null;
}

function assertClearOfEntryBoxes(rect, boxes, gap, label) {
  const hit = rectClearOfEntryBoxes(rect, boxes, gap);
  if (hit) assert(false, `${label} overlaps ${boxLabel(hit)}`);
}

function guardStageSpecs(built) {
  const { layout, stage, galaxy, roleStars, planet, shooting, flags } = built;
  const tree = parseTree(built.svg);
  const root = tree.children.find((c) => c.name === "svg");
  const entryBoxes = layout.textBoxes;
  const boxes = svgTextBoxes(tree);

  assert(Number(root.attrs["data-stage-cx"]) === rnd(stage.cx, 2) && Number(root.attrs["data-stage-cy"]) === rnd(stage.cy, 2), "stage centre attributes mismatch");
  assert(Number(root.attrs["data-stage-rx"]) === rnd(stage.rx, 2) && Number(root.attrs["data-stage-ry"]) === rnd(stage.ry, 2), "stage radii attributes mismatch");
  assert(root.attrs["data-stage-fallback"] === String(stage.fallback), "stage fallback attribute mismatch");
  if (stage.fallback) {
    assert(stage.rx < RX_MIN, "fallback stage must be smaller than rx 70");
  } else {
    assert(stage.rx >= RX_MIN && stage.rx <= RX_MAX, `stage rx ${stage.rx} outside 70..170`);
  }
  assert(Math.abs(stage.ry / stage.rx - GALAXY_FLAT) < 1e-9, "galaxy ry must be 0.55 rx");
  assert(Math.abs(stage.tiltDeg - GALAXY_TILT_DEG) < 1e-9, "galaxy tilt must be -20°");
  assert(stage.bbox.x >= STAGE_EDGE - 1e-6 && stage.bbox.y >= STAGE_EDGE - 1e-6 && stage.bbox.x + stage.bbox.w <= W - STAGE_EDGE + 1e-6 && stage.bbox.y + stage.bbox.h <= layout.H - STAGE_EDGE + 1e-6, "galaxy stage too close to card edge");
  assertClearOfEntryBoxes(stage.bbox, entryBoxes, STAGE_CLEAR, "galaxy");

  const galaxyEl = findFirst(tree, (el) => el.name === "g" && hasClass(el, "ls-galaxy"));
  assert(galaxyEl, "galaxy group missing");
  assert(Number(galaxyEl.attrs["data-cx"]) === rnd(stage.cx, 2) && Number(galaxyEl.attrs["data-cy"]) === rnd(stage.cy, 2), "galaxy centre metadata mismatch");
  assert(Number(galaxyEl.attrs["data-rx"]) === rnd(stage.rx, 2) && Number(galaxyEl.attrs["data-ry"]) === rnd(stage.ry, 2), "galaxy radii metadata mismatch");
  assert(galaxyEl.attrs["data-seed"] === GALAXY_SEED && galaxyEl.attrs["data-arms"] === "2", "galaxy seed/arms metadata mismatch");
  assert(galaxyEl.attrs["data-main-dots"] === String(MAIN_ARM_DOTS * 2) && galaxyEl.attrs["data-secondary-dots"] === String(SECONDARY_ARM_DOTS * 2), "galaxy dot metadata mismatch");
  assert(galaxy.counts.main === 300 && galaxy.counts.secondary === 100 && galaxy.counts.arms === 2, "galaxy must have 2 main arms (300 dots) and 2 secondary arms (100 dots)");
  assert(galaxy.counts.knots === 14 && galaxy.knots.length === 14, "expected 14 pink-violet knots");
  assert(galaxy.counts.halo === HALO_DOTS && galaxy.halo.length === HALO_DOTS, "expected 12 halo globular-cluster dots");

  const coreGrad = findFirst(tree, (el) => el.name === "radialGradient" && el.attrs.id === "ls-core-grad");
  assert(coreGrad && coreGrad.children.some((s) => s.attrs["stop-color"] === C.core), "core gradient #FFF3D6 missing");
  assert(coreGrad.children.some((s) => s.attrs["stop-color"] === "#FFD2A1"), "core gradient #FFD2A1 missing");
  assert(coreGrad.children[coreGrad.children.length - 1].attrs["stop-opacity"] === "0", "core gradient must fade to transparent");
  const coreEl = findFirst(galaxyEl, (el) => el.name === "g" && hasClass(el, "ls-core"));
  assert(coreEl, "galaxy core missing");
  const coreEllipse = coreEl.children.find((c) => c.name === "ellipse");
  assert(coreEllipse && coreEllipse.attrs.fill === "url(#ls-core-grad)", "core ellipse gradient missing");
  assert(Math.abs(Number(coreEllipse.attrs.rx) - rnd(stage.rx * 0.18, 2)) < 0.02, "core radius should be ~0.18 rx");

  const armDots = findAll(galaxyEl, (el) => el.name === "path" && hasClass(el, "ls-arm-dots"));
  assert(armDots.length === 8, "expected 6 main + 2 secondary dot paths");
  const mainDotCount = armDots.filter((p) => !hasClass(p, "ls-arm-secondary")).reduce((sum, p) => sum + (p.attrs.d.match(/M/g) || []).length, 0);
  const secDotCount = armDots.filter((p) => hasClass(p, "ls-arm-secondary")).reduce((sum, p) => sum + (p.attrs.d.match(/M/g) || []).length, 0);
  assert(mainDotCount === 300 && secDotCount === 100, `galaxy dot counts ${mainDotCount}/${secDotCount} != 300/100`);
  for (const p of armDots.filter((el) => hasClass(el, "ls-arm-secondary"))) {
    assert(Math.abs(Number(p.attrs["stroke-opacity"]) - 0.45) < 0.01, "secondary arms must be 45% opacity");
    assert(p.attrs.stroke === "#8FB4FF" || p.attrs.stroke === "#B8A2FF", "secondary arm colours must be blue-white/violet");
  }
  const dustPaths = findAll(galaxyEl, (el) => el.name === "path" && hasClass(el, "ls-dust"));
  assert(dustPaths.length === 2, "expected one dust lane along each main arm");
  for (const d of dustPaths) {
    assert(d.attrs.stroke.toUpperCase() === "#05070D" && Math.abs(Number(d.attrs["stroke-opacity"]) - 0.45) < 0.01, "dust lane must be #05070D at ~45%");
    assert(Number(d.attrs["stroke-width"]) >= 5 && Number(d.attrs["stroke-width"]) <= 7, "dust lane width must be 5-7");
  }
  for (const lane of galaxy.dust) {
    const xs = lane.map((p) => p[0]);
    const ys = lane.map((p) => p[1]);
    assertClearOfEntryBoxes({ x: Math.min(...xs) - 3, y: Math.min(...ys) - 3, w: Math.max(...xs) - Math.min(...xs) + 6, h: Math.max(...ys) - Math.min(...ys) + 6 }, entryBoxes, STAGE_CLEAR, "galaxy dust");
  }
  const knots = findFirst(galaxyEl, (el) => el.name === "path" && hasClass(el, "ls-knots"));
  assert(knots && knots.attrs.stroke === "#D58BFF" && Math.abs(Number(knots.attrs["stroke-opacity"]) - 0.7) < 0.01, "knots must be #D58BFF at 70%");
  assert((knots.attrs.d.match(/M/g) || []).length === 14, "knot path must draw 14 knots");
  const haloPath = findFirst(galaxyEl, (el) => el.name === "path" && hasClass(el, "ls-glob"));
  assert(haloPath && (haloPath.attrs.d.match(/M/g) || []).length === HALO_DOTS, "halo globular-cluster dots missing");
  const sat = findFirst(galaxyEl, (el) => el.name === "ellipse" && hasClass(el, "ls-satellite"));
  assert(sat && sat.attrs.fill === "url(#ls-sat-grad)", "satellite blob missing");

  const armPulses = findAll(galaxyEl, (el) => el.name === "path" && hasClass(el, "ls-arm"));
  assert(armPulses.length === 2, "expected two arm pulse paths");
  assert(armPulses[1] && hasClass(armPulses[1], "ls-arm-b"), "second arm pulse needs ls-arm-b class");
  armPulses.forEach((p, idx) => {
    assert(p.attrs.pathlength === "1" || p.attrs.pathLength === "1", `arm pulse ${idx} missing pathLength=1`);
    const m = (p.attrs.d || "").match(/^M([-\d.]+) ([-\d.]+)/);
    assert(m, "arm pulse path format mismatch");
    const first = Math.hypot(Number(m[1]) - stage.cx, Number(m[2]) - stage.cy);
    const lastM = [...(p.attrs.d || "").matchAll(/[ML]([-\d.]+) ([-\d.]+)/g)].pop();
    const last = Math.hypot(Number(lastM[1]) - stage.cx, Number(lastM[2]) - stage.cy);
    assert(first > last, "arm pulse path must run rim to core");
  });

  if (flags.LENS && galaxy.lens.h > 0 && galaxy.lens.v > 0) {
    const lens = findFirst(galaxyEl, (el) => el.name === "g" && hasClass(el, "ls-lens"));
    assert(lens && Math.abs(Number(lens.attrs.opacity) - 0.3) < 0.01, "lens glint must be 30% opacity");
    const lines = lens.children.filter((c) => c.name === "line");
    assert(lines.length === 2, "lens glint must have horizontal + vertical spikes");
    const lengths = lines.map((l) => Math.hypot(Number(l.attrs.x2) - Number(l.attrs.x1), Number(l.attrs.y2) - Number(l.attrs.y1)));
    assert(lengths.every((len) => Math.abs(len - LENS_TOTAL) < 1.5), `lens glint spikes ${lengths.map((l) => l.toFixed(1)).join("/")} should each be ~${LENS_TOTAL}`);
  } else {
    assert(!findFirst(galaxyEl, (el) => el.name === "g" && hasClass(el, "ls-lens")), "lens glint should be absent");
  }

  const roleEls = findAll(tree, (el) => el.name === "g" && hasClass(el, "ls-rolestar"));
  if (flags.ROLE_STARS) {
    assert(roleEls.length === layout.rows.length, `role stars ${roleEls.length} != entries ${layout.rows.length}`);
    assert(roleStars.length === layout.rows.length, "role star model count mismatch");
    layout.rows.forEach((row, i) => {
      const rs = roleStars[i];
      const el = roleEls.find((g) => g.attrs["data-entry"] === String(i));
      assert(el, `role star for entry ${i} missing`);
      const expectedRho = layout.rows.length === 1 ? stage.rx * 0.6 : stage.rx * (0.35 + (0.5 * i) / (layout.rows.length - 1));
      assert(Math.abs(rs.rho - expectedRho) < 1e-6, `role star ${i} radius mismatch`);
      assert(rs.arm === i % 2, `role star ${i} must alternate arms`);
      assert(rs.hue === row.palette.star, `role star ${i} hue must match row hue`);
      assert(el.attrs["data-hue"] === row.palette.star, `role star ${i} data-hue mismatch`);
      assert(el.attrs["data-arm"] === String(rs.arm), `role star ${i} data-arm mismatch`);
      const star = el.children.find((c) => c.name === "path" && hasClass(c, "ls-rstar"));
      assert(star && star.attrs.fill === row.palette.star && star.attrs.d === starPath(rs.x, rs.y, rs.R, rs.inner), `role star ${i} spike path/hue mismatch`);
      assert(star.attrs["data-spikes"] === "4", `role star ${i} must have 4 spikes`);
      const halo = el.children.find((c) => c.name === "circle" && hasClass(c, "ls-ghalo"));
      assert(halo && halo.attrs.fill === `url(#ls-halo-${row.index % PALETTE.length})`, `role star ${i} halo mismatch`);
      assertClearOfEntryBoxes({ x: rs.x - rs.haloR, y: rs.y - rs.haloR, w: rs.haloR * 2, h: rs.haloR * 2 }, entryBoxes, STAGE_CLEAR, `role star ${i}`);
      assert(rs.x - rs.haloR >= STAGE_EDGE && rs.x + rs.haloR <= W - STAGE_EDGE && rs.y - rs.haloR >= STAGE_EDGE && rs.y + rs.haloR <= layout.H - STAGE_EDGE, `role star ${i} too close to card edge`);
    });
    if (layout.spine) {
      const grings = findAll(tree, (el) => el.name === "circle" && hasClass(el, "ls-gring"));
      assert(grings.length === layout.rows.length, "role star ping ring count mismatch");
      const parsed = parseCss(extractCss(built.svg));
      const ruleMap = new Map(parsed.filter((n) => n.type === "rule").map((n) => [n.selector.trim(), n.body]));
      const cycle = rnd(layout.cycle, 4);
      const ringRule = ruleMap.get(".ls-ring") || "";
      const gringRule = ruleMap.get(".ls-gring") || "";
      assert(new RegExp(`animation:ls-ping ${cycle}s ease-out infinite`).test(ringRule), "spine ring animation mismatch");
      assert(new RegExp(`animation:ls-ping ${cycle}s ease-out infinite`).test(gringRule), "role-star ping animation must share spine ring cycle");
      layout.rows.forEach((row) => {
        const ring = findAll(tree, (el) => el.name === "circle" && hasClass(el, "ls-ring") && hasClass(el, `ls-r${row.index}`))[0];
        const gring = grings.find((el) => hasClass(el, `ls-r${row.index}`));
        assert(ring && gring, `ping ring pair missing for entry ${row.index}`);
        assert(Math.abs(Number(gring.attrs.cx) - roleStars[row.index].x) < 0.02 && Math.abs(Number(gring.attrs.cy) - roleStars[row.index].y) < 0.02, `role-star ping ring ${row.index} not centred on star`);
        const delayRule = ruleMap.get(`.ls-r${row.index}`) || "";
        const m = delayRule.match(/animation-delay:([\d.]+)s/);
        assert(m, `ping delay rule missing for entry ${row.index}`);
        const f = (row.starY - layout.spine.y1) / (layout.spine.y2 - layout.spine.y1);
        const expected = (layout.travel * f) / 1.12;
        assert(Math.abs(Number(m[1]) - expected) <= 0.01, `role-star ping delay ${m[1]}s differs from spine comet delay ${expected.toFixed(4)}s by >0.01s`);
        assert(hasClass(ring, `ls-r${row.index}`) && hasClass(gring, `ls-r${row.index}`), "ring pair must share the same delay class");
      });
    }
  } else {
    assert(roleEls.length === 0, "role stars should be absent when ROLE_STARS=false");
    assert(!findFirst(tree, (el) => hasClass(el, "ls-gring")), "role-star rings should be absent when ROLE_STARS=false");
  }

  const planetEl = findFirst(tree, (el) => el.name === "g" && hasClass(el, "ls-planet-group"));
  if (planet) {
    assert(planetEl, "planet group missing");
    assert(Math.abs(planet.r - PLANET_R) < 1e-9, "planet radius must be 90");
    assert(planet.cx > W && planet.cy > layout.H, "planet centre must sit just past the bottom-right corner");
    const clip = findFirst(tree, (el) => el.name === "clipPath" && el.attrs.id === "ls-card-clip");
    assert(clip, "card rounded clip missing");
    assert(planetEl.parent && planetEl.parent.attrs["clip-path"] === "url(#ls-card-clip)", "planet must be clipped by the card rounded rect");
    const order = planetEl.children.map((c) => c.attrs.class || "");
    const backIdx = order.indexOf("ls-pring-back");
    const planetIdx = order.indexOf("ls-planet");
    const frontIdx = order.indexOf("ls-pring-front");
    const rimIdx = order.indexOf("ls-prim");
    const glintIdx = order.indexOf("ls-rglint");
    assert(backIdx >= 0 && planetIdx > backIdx && frontIdx > planetIdx && rimIdx > planetIdx && glintIdx > frontIdx, "ring back/planet/front/rim/glint order mismatch");
    const pGrad = findFirst(tree, (el) => el.name === "linearGradient" && el.attrs.id === "ls-planet-grad");
    assert(pGrad && pGrad.children.length >= 5, "banded planet gradient missing");
    assertClearOfEntryBoxes(planet.bbox, entryBoxes, STAGE_CLEAR, "planet");
  } else {
    assert(!planetEl, "planet should be absent");
  }

  const captionEl = findFirst(tree, (el) => el.name === "text" && hasClass(el, "ls-caption"));
  if (stage.captionBox) {
    assert(captionEl, "caption missing");
    assert(elementText(captionEl) === CAPTION_TEXT, "caption text mismatch");
    assert(Number(captionEl.attrs["font-size"]) === CAPTION_SIZE && captionEl.attrs["font-weight"] === "500" && captionEl.attrs.fill === "#9BA8BD", "caption style mismatch");
    const cb = stage.captionBox;
    assert(cb.top >= stage.bbox.y + stage.bbox.h + 8, "caption must sit under the galaxy");
    assert(cb.x >= 8 && cb.x + cb.w <= W - 8 && cb.bottom <= layout.H - 8, "caption leaves the canvas");
    assertClearOfEntryBoxes(cb, entryBoxes, STAGE_CLEAR, "caption");
  } else {
    assert(!captionEl, "caption should be absent");
  }

  const shootEls = findAll(tree, (el) => el.name === "g" && (hasClass(el, "ls-shoot1") || hasClass(el, "ls-shoot2")));
  if (flags.SHOOTING) {
    assert(shootEls.length === 2, "expected two shooting stars");
    for (const s of shooting) {
      assertClearOfEntryBoxes(s.bbox, entryBoxes, STAGE_CLEAR, `shooting star ${s.index + 1}`);
      assert(s.bbox.x >= stage.bbox.x - 0.01 && s.bbox.y >= stage.bbox.y - 0.01 && s.bbox.x + s.bbox.w <= stage.bbox.x + stage.bbox.w + 0.01 && s.bbox.y + s.bbox.h <= stage.bbox.y + stage.bbox.h + 0.01, "shooting star must stay inside the stage");
    }
  } else {
    assert(shootEls.length === 0, "shooting stars should be absent when SHOOTING=false");
  }
  return `stage rx=${stage.rx} at (${stage.cx}, ${stage.cy}) clear of ${entryBoxes.length} text boxes by 16+; galaxy 300+100 dots, 14 knots, 12 halo; ${roleEls.length} role star(s); ${planet ? "planet bottom-right" : "no planet"}; ${stage.captionBox ? "caption under galaxy" : "no caption"}`;
}

function guardAnimationAllowlist(built) {
  const tree = parseTree(built.svg);
  const css = extractCss(built.svg);
  const parsed = parseCss(css);
  const forbidden = ["animate", "animateMotion", "animateTransform", "animateColor", "set"];
  for (const el of walk(tree)) {
    assert(!forbidden.includes(el.name), `<${el.name}> SMIL is forbidden`);
    if (el.attrs.style) assert(!/animation/i.test(el.attrs.style), "inline animation style is forbidden");
  }
  const animatedClasses = cssAnimatedClasses(parsed);
  for (const node of parsed) {
    if (node.type === "keyframes") {
      assert(/^ls-[A-Za-z0-9_-]+$/.test(node.name), `keyframes "${node.name}" must start ls-`);
    }
    if (node.type === "rule" && isAnimatingRule(node)) {
      assert(selectorIsLsOnly(node.selector), `animating selector "${node.selector}" must use only ls- classes`);
    }
  }
  for (const el of walk(tree)) {
    if (el === tree) continue;
    if (!hasAnyClass(el, animatedClasses)) continue;
    assert(el.name !== "text", "a <text> element animates");
    assert(!findAll(el, (child) => child.name === "text").length, "an ancestor of text animates");
  }
  return `only ls- classes animate (${[...animatedClasses].sort().join(", ")}); no <text>/ancestor animates; no SMIL`;
}

function guardReducedMotion(built) {
  const css = extractCss(built.svg);
  const parsed = parseCss(css);
  const mediaRules = parsed.filter((n) => n.type === "rule" && /prefers-reduced-motion\s*:\s*reduce/.test(n.media || ""));
  assert(mediaRules.length === 1, "expected one prefers-reduced-motion block");
  const rule = mediaRules[0];
  assert(/\[class\*=["']?ls-["']?\]/.test(rule.selector), "reduced motion must target [class*=\"ls-\"]");
  assert(/animation\s*:\s*none/i.test(rule.body), "reduced motion must set animation: none");
  const animatedClasses = cssAnimatedClasses(parsed);
  for (const cls of animatedClasses) assert(cls.startsWith("ls-"), `animated class ${cls} is outside the ls- prefix`);
  return "prefers-reduced-motion: reduce disables every ls- animation";
}

function guardFirstFrame(built) {
  const tree = parseTree(built.svg);
  const parsed = parseCss(extractCss(built.svg));
  const animatedClasses = cssAnimatedClasses(parsed);
  const texts = findAll(tree, (el) => el.name === "text");
  for (const t of texts) {
    assert(!hasAnyClass(t, animatedClasses), "text element animates");
    assert(Number(t.attrs.opacity ?? 1) > 0 && Number(t.attrs["fill-opacity"] ?? 1) > 0, `text "${elementText(t)}" hidden at t=0`);
    for (let p = t.parent; p; p = p.parent) {
      assert(Number(p.attrs.opacity ?? 1) > 0, "text ancestor hidden at t=0");
      assert(!hasAnyClass(p, animatedClasses), "text ancestor animates");
      assert(!/display\s*:\s*none|visibility\s*:\s*hidden/i.test(p.attrs.style || ""), "text ancestor hidden");
    }
  }
  const entryStars = findAll(tree, (el) => el.name === "path" && hasClass(el, "ls-star"));
  assert(entryStars.length === built.shown.length, "entry star count mismatch");
  for (const star of entryStars) {
    assert(Number(star.attrs.opacity ?? 1) > 0 && Number(star.attrs["fill-opacity"] ?? 1) > 0, "entry star hidden at t=0");
    assert(!hasAnyClass(star, animatedClasses), "entry star animates");
  }
  const halos = findAll(tree, (el) => el.name === "circle" && hasClass(el, "ls-halo"));
  for (const halo of halos) assert(Number(halo.attrs.opacity ?? 1) > 0, "halo hidden at t=0");
  const bgStars = findAll(tree, (el) => (el.name === "circle" || el.name === "path") && (hasClass(el, "ls-tw1") || hasClass(el, "ls-tw2") || hasClass(el, "ls-tw3")));
  assert(bgStars.length > 0, "no background stars");
  for (const s of bgStars) assert(Number(s.attrs.opacity ?? 1) >= 0.5, "background star hidden or below 50% at t=0");
  const spine = findFirst(tree, (el) => hasClass(el, "ls-spine"));
  if (built.layout.spine) {
    assert(spine, "spine missing");
    assert(Number(spine.attrs.opacity ?? 1) > 0, "spine hidden at t=0");
    assert(!hasAnyClass(spine, animatedClasses), "spine animates");
  } else {
    assert(!spine, "1 entry should have no spine");
  }
  const galaxy = findFirst(tree, (el) => el.name === "g" && hasClass(el, "ls-galaxy"));
  assert(galaxy && Number(galaxy.attrs.opacity ?? 1) > 0, "galaxy hidden at t=0");
  assert(!hasAnyClass(galaxy, animatedClasses), "galaxy group must not animate");
  for (const cls of ["ls-rolestar", "ls-planet-group", "ls-core", "ls-lens"]) {
    for (const el of findAll(tree, (e) => hasClass(e, cls))) {
      assert(Number(el.attrs.opacity ?? 1) > 0, `${cls} hidden at t=0`);
      for (let p = el; p; p = p.parent) assert(Number(p.attrs.opacity ?? 1) > 0, `${cls} ancestor hidden at t=0`);
    }
  }
  for (const el of findAll(tree, (e) => e.name === "text" && hasClass(e, "ls-caption"))) {
    assert(Number(el.attrs.opacity ?? 1) > 0, "caption hidden at t=0");
  }
  const kf = new Map(parsed.filter((n) => n.type === "keyframes").map((n) => [n.name, n.body]));
  for (const cls of ["ls-twinkle", "ls-breathe"]) {
    const body = kf.get(cls) || "";
    assert(body, `${cls} missing`);
    const vals = [...body.matchAll(/opacity\s*:\s*([\d.]+)/g)].map((m) => Number(m[1]));
    assert(vals.length > 0 && Math.min(...vals) >= 0.5, `${cls} dips below 50% opacity`);
  }
  const shootEls = findAll(tree, (el) => hasClass(el, "ls-shoot1") || hasClass(el, "ls-shoot2"));
  for (const shoot of shootEls) {
    assert(Number(shoot.attrs.opacity ?? 1) === 0, "shooting star should start hidden");
  }
  for (const ring of findAll(tree, (el) => hasClass(el, "ls-ring") || hasClass(el, "ls-gring"))) {
    assert(Number(ring.attrs.opacity ?? 1) === 0, "ping ring should start hidden");
  }
  return "text, entry stars, role stars, planet, galaxy, core, lens, caption, background stars and spine fully visible at t=0; only shooting stars and ping rings start hidden; halos/twinkles/core stay >=50%";
}

function guardMotionSpecs(built) {
  const { layout, galaxy, planet, shooting, flags } = built;
  const tree = parseTree(built.svg);
  const parsed = parseCss(extractCss(built.svg));
  const ruleMap = new Map();
  const keyframes = new Map();
  for (const node of parsed) {
    if (node.type === "keyframes") keyframes.set(node.name, node.body);
    if (node.type === "rule") ruleMap.set(node.selector.trim(), node.body);
  }
  assert(!keyframes.has("ls-turn") && !/animation:[^;}]*ls-turn/.test(extractCss(built.svg)), "galaxy must not rotate");
  const galaxyEl = findFirst(tree, (el) => el.name === "g" && hasClass(el, "ls-galaxy"));
  assert(galaxyEl && !/(^|\s)ls-(turn|spin|rot)/.test(galaxyEl.attrs.class || ""), "galaxy must not rotate");

  assert(/animation:ls-breathe [\d.]+s ease-in-out infinite/.test(ruleMap.get(".ls-halo") || ""), "halo breathing animation missing");
  const breathe = keyframes.get("ls-breathe") || "";
  const breatheVals = [...breathe.matchAll(/opacity\s*:\s*([\d.]+)/g)].map((m) => Number(m[1]));
  assert(breatheVals.length && Math.min(...breatheVals) >= 0.5, "halo must never drop below 50%");
  for (const [cls, dur] of [[".ls-tw1", "5s"], [".ls-tw2", "7s"], [".ls-tw3", "11s"]]) {
    assert(new RegExp(`animation:ls-twinkle ${dur} ease-in-out`).test(ruleMap.get(cls) || ""), `${cls} cycle must be ${dur}`);
  }
  const twinkle = keyframes.get("ls-twinkle") || "";
  const twinkleVals = [...twinkle.matchAll(/opacity\s*:\s*([\d.]+)/g)].map((m) => Number(m[1]));
  assert(twinkleVals.length && Math.min(...twinkleVals) >= 0.5, "twinkle must never drop below 50%");
  for (const cls of ["ls-tw1", "ls-tw2", "ls-tw3"]) {
    assert(findAll(tree, (el) => hasClass(el, cls)).length > 0, `no star uses ${cls}`);
  }

  const coreRule = ruleMap.get(".ls-core") || "";
  assert(/animation:ls-corebreathe 7s ease-in-out infinite/.test(coreRule), "core breathing must run on a 7s cycle");
  assert(/transform-box:fill-box/.test(coreRule) && /transform-origin:center/.test(coreRule), "core must breathe around its centre");
  const coreKf = keyframes.get("ls-corebreathe") || "";
  assert(/0%,100%\{transform:scale\(1\);opacity:\.87\}50%\{transform:scale\(1\.06\);opacity:1\}/.test(coreKf), "core keyframes must scale 1→1.06 and opacity .87→1");
  const coreScales = [...coreKf.matchAll(/scale\(([\d.]+)\)/g)].map((m) => Number(m[1]));
  const coreOpacities = [...coreKf.matchAll(/opacity\s*:\s*([\d.]+)/g)].map((m) => Number(m[1]));
  assert(Math.max(...coreScales) <= 1.06 + 1e-9 && Math.min(...coreOpacities) >= 0.85 - 1e-9, "core swell must stay within 15% brightness / 6% scale");
  assert(!/scale\(0\)|opacity:0(?![.\d])/.test(coreKf), "core must never blink to zero");

  const lensEl = findFirst(tree, (el) => el.name === "g" && hasClass(el, "ls-lens"));
  if (lensEl) {
    assert(/animation:ls-lens 9s ease-in-out infinite/.test(ruleMap.get(".ls-lens") || ""), "lens glint must run on a 9s cycle");
    const lensKf = keyframes.get("ls-lens") || "";
    assert(/0%,100%\{transform:scale\(\.85\)\}50%\{transform:scale\(1\)\}/.test(lensKf), "lens glint must scale .85→1");
  } else {
    assert(!/animation:ls-lens/.test(extractCss(built.svg)), "lens CSS should be absent when lens is off");
  }

  const armRule = ruleMap.get(".ls-arm") || "";
  assert(/stroke-dasharray:\.1 2/.test(armRule), "arm pulse dasharray must be .1 2");
  assert(/stroke-dashoffset:\.1/.test(armRule), "arm pulse must start at dashoffset .1");
  assert(/animation:ls-flow 16s linear infinite/.test(armRule), "arm pulse must run on a 16s linear cycle");
  const armB = ruleMap.get(".ls-arm.ls-arm-b") || "";
  assert(/animation-delay:-8s/.test(armB), "second arm pulse must be delayed -8s (half cycle)");
  const flowKf = keyframes.get("ls-flow") || "";
  assert(/0%\{stroke-dashoffset:\.1\}62%,100%\{stroke-dashoffset:-1\}/.test(flowKf), "arm pulse keyframes must flow 0% .1 → 62%,100% -1");
  const armPaths = findAll(tree, (el) => el.name === "path" && hasClass(el, "ls-arm"));
  assert(armPaths.length === 2, "expected two arm pulse paths");
  for (const p of armPaths) assert(p.attrs.pathlength === "1" || p.attrs.pathLength === "1", "arm pulse needs pathLength=1");

  const planetEl = findFirst(tree, (el) => el.name === "g" && hasClass(el, "ls-planet-group"));
  if (planet) {
    assert(/animation:ls-ringglint 18s linear infinite/.test(ruleMap.get(".ls-rglint") || ""), "ring glint must run on an 18s cycle");
    const glintKf = keyframes.get("ls-ringglint") || "";
    assert(/0%\{stroke-dashoffset:0\}100%\{stroke-dashoffset:-1\}/.test(glintKf), "ring glint keyframes mismatch");
    const glint = planetEl && planetEl.children.find((c) => c.name === "path" && hasClass(c, "ls-rglint"));
    assert(glint && glint.attrs.pathlength === "1" || glint.attrs.pathLength === "1", "ring glint path needs pathLength=1");
  } else {
    assert(!/animation:ls-ringglint/.test(extractCss(built.svg)), "ring glint CSS should be absent without a planet");
  }

  const shootEls = findAll(tree, (el) => hasClass(el, "ls-shoot1") || hasClass(el, "ls-shoot2"));
  if (shooting.length) {
    assert(shootEls.length === 2, "expected exactly two shooting stars");
    const clipGroup = findFirst(tree, (el) => el.name === "g" && hasClass(el, "ls-shoot-clip"));
    assert(clipGroup && clipGroup.attrs["clip-path"] === "url(#ls-stage-clip)", "shooting stars must be clipped to the stage");
    assert(/animation:ls-shoot1 29s linear infinite/.test(ruleMap.get(".ls-shoot1") || ""), "first shooting star must run on a 29s cycle");
    assert(/animation:ls-shoot2 47s linear infinite/.test(ruleMap.get(".ls-shoot2") || ""), "second shooting star must run on a 47s cycle");
    const k1 = keyframes.get("ls-shoot1") || "";
    const k2 = keyframes.get("ls-shoot2") || "";
    assert(/0%,88%\{opacity:0/.test(k1) && /92\.1%,100%\{opacity:0/.test(k1), "first shooting star must start hidden and stay visible ~1.2s");
    assert(/0%,93%\{opacity:0/.test(k2) && /95\.6%,100%\{opacity:0/.test(k2), "second shooting star must start hidden and stay visible ~1.2s");
    const v1 = ((92.1 - 88) / 100) * 29;
    const v2 = ((95.6 - 93) / 100) * 47;
    assert(Math.abs(v1 - 1.2) < 0.05 && Math.abs(v2 - 1.2) < 0.05, `shooting star visible spans ${v1.toFixed(2)}s / ${v2.toFixed(2)}s should be ~1.2s`);
    for (const s of shootEls) assert(!findAll(s, (el) => el.name === "text").length, "shooting star must not touch text");
  } else {
    assert(shootEls.length === 0 && !/ls-shoot[12]/.test(extractCss(built.svg)), "shooting stars should be absent when SHOOTING=false");
  }

  for (const [name, body] of keyframes) {
    if (name === "ls-ping" || name === "ls-shoot1" || name === "ls-shoot2") continue;
    const vals = [...body.matchAll(/opacity\s*:\s*([\d.]+)/g)].map((m) => Number(m[1]));
    assert(!vals.some((v) => v === 0), `${name} blinks to zero; only ping rings and shooting stars may`);
  }

  let detail = "galaxy static; core 7s (opacity .87→1, scale 1→1.06); lens 9s scale .85→1; arm pulse 16s inward rim→core, arms half-cycle apart; halos/twinkles >=50% (5/7/11s); two shooting stars 29s/47s (~1.2s visible, stage-clipped)";
  if (layout.spine) {
    const n = layout.rows.length;
    const expectedTravel = clamp(1.6 * n, 6, 12);
    const expectedCycle = expectedTravel + 6;
    const expectedP = (expectedTravel / expectedCycle) * 100;
    assert(Math.abs(layout.travel - expectedTravel) < 1e-9, "travel time mismatch");
    assert(Math.abs(layout.cycle - expectedCycle) < 1e-9, "cycle mismatch");
    const cycle = rnd(expectedCycle, 4);
    const P = rnd(expectedP, 3);
    assert(new RegExp(`animation:ls-run ${cycle}s linear infinite`).test(ruleMap.get(".ls-comet") || ""), "comet duration mismatch");
    assert(new RegExp(`animation:ls-tail-run ${cycle}s linear infinite`).test(ruleMap.get(".ls-tail") || ""), "tail duration mismatch");
    assert(new RegExp(`0%\\{stroke-dashoffset:\\.12\\}${String(P).replace(".", "\\.")}%\\{stroke-dashoffset:-1\\}100%\\{stroke-dashoffset:-1\\}`).test(keyframes.get("ls-run") || ""), "comet keyframe timing mismatch");
    assert(new RegExp(`0%\\{stroke-dashoffset:\\.05\\}${String(P).replace(".", "\\.")}%\\{stroke-dashoffset:-1\\.07\\}100%\\{stroke-dashoffset:-1\\.07\\}`).test(keyframes.get("ls-tail-run") || ""), "tail keyframe timing mismatch");
    assert(new RegExp(`animation:ls-ping ${cycle}s ease-out infinite`).test(ruleMap.get(".ls-ring") || ""), "ring duration mismatch");
    if (flags.ROLE_STARS) {
      assert(new RegExp(`animation:ls-ping ${cycle}s ease-out infinite`).test(ruleMap.get(".ls-gring") || ""), "role-star ping must share the spine ring cycle");
    }
    assert(/0%\{transform:scale\(1\);opacity:\.8\}8%\{transform:scale\(2\.3\);opacity:0\}100%\{opacity:0\}/.test(keyframes.get("ls-ping") || ""), "ring keyframe mismatch");
    const rings = findAll(tree, (el) => el.name === "circle" && hasClass(el, "ls-ring"));
    assert(rings.length === n, "ring count must equal star count");
    const delays = [];
    layout.rows.forEach((row) => {
      const f = (row.starY - layout.spine.y1) / (layout.spine.y2 - layout.spine.y1);
      const expectedDelay = rnd((expectedTravel * f) / 1.12, 4);
      const rule = ruleMap.get(`.ls-r${row.index}`) || "";
      const m = rule.match(/animation-delay:([\d.]+)s/);
      assert(m, `ring delay rule missing for row ${row.index}`);
      assert(Math.abs(Number(m[1]) - expectedDelay) <= 0.01, `ring ${row.index} delay ${m[1]}s, expected ${expectedDelay}s within 0.01s`);
      const ring = rings.find((el) => hasClass(el, `ls-r${row.index}`));
      assert(ring && Number(ring.attrs.cy) === rnd(row.starY, 2), `ring ${row.index} not at its star`);
      delays.push(expectedDelay);
    });
    assert(findFirst(tree, (el) => hasClass(el, "ls-comet")), "comet path missing");
    assert(findFirst(tree, (el) => hasClass(el, "ls-tail")), "comet tail path missing");
    detail = `travel ${expectedTravel}s + rest 6s = ${expectedCycle}s (${P}% run); ring/role-star delays ${delays.join("/")}s = travel×f÷1.12 (synced within 0.01s); ${detail}`;
  } else {
    assert(!findFirst(tree, (el) => hasClass(el, "ls-comet")), "1 entry should have no comet");
    assert(!findFirst(tree, (el) => hasClass(el, "ls-tail")), "1 entry should have no comet tail");
    assert(!findFirst(tree, (el) => hasClass(el, "ls-ring")), "1 entry should have no ping rings");
    assert(!findFirst(tree, (el) => hasClass(el, "ls-gring")), "1 entry should have no role-star ping rings");
  }
  return detail;
}

function guardContrastValidityBudget(built) {
  const tree = parseTree(built.svg);
  const boxes = svgTextBoxes(tree);
  const H = built.layout.H;
  for (const box of boxes) {
    for (const run of box.runs) {
      assert(/^#[0-9A-Fa-f]{6}$/.test(run.fill), `text "${run.text}" has non-hex fill ${run.fill}`);
      assert(run.size >= MIN_TEXT, `text "${run.text}" font-size ${run.size} < ${MIN_TEXT}`);
      assert(run.fill.toUpperCase() !== FORBIDDEN_TEXT, "forbidden #68758A text colour");
      const base = mix(C.bg0, C.bg1, clamp(box.y / H, 0, 1));
      const worst = mix(base, C.milky, MILKY_PEAK);
      const ratio = contrastRatio(run.fill, worst);
      assert(ratio >= 4.5, `text "${run.text}" contrast ${ratio.toFixed(2)}:1 < 4.5:1`);
    }
  }
  assert(!built.svg.toUpperCase().includes(FORBIDDEN_TEXT), `forbidden text colour ${FORBIDDEN_TEXT} found`);

  const ids = findAll(tree, (el) => el.attrs.id).map((el) => el.attrs.id);
  assert(new Set(ids).size === ids.length, "duplicate SVG id");
  const elements = [...walk(tree)].filter((el) => el !== tree);
  assert(elements.length <= MAX_ELEMENTS, `${elements.length} elements exceeds ${MAX_ELEMENTS}`);
  const bytes = Buffer.byteLength(built.svg, "utf8");
  assert(bytes < SIZE_LIMIT, `${(bytes / 1024).toFixed(1)} KB exceeds 70 KB`);

  let checker = "internal parser";
  const xmllint = spawnSync("xmllint", ["--noout", "-"], { input: built.svg, encoding: "utf8" });
  if (!xmllint.error || xmllint.error.code !== "ENOENT") {
    assert(xmllint.status === 0, `xmllint: ${(xmllint.stderr || "failed").trim()}`);
    checker = "xmllint";
  } else {
    let parsed = false;
    for (const bin of ["python", "python3"]) {
      const py = spawnSync(bin, ["-c", "import sys, xml.etree.ElementTree as ET; ET.fromstring(sys.stdin.read())"], { input: built.svg, encoding: "utf8" });
      if (!py.error && py.status === 0) { parsed = true; checker = `${bin} ElementTree`; break; }
    }
    assert(parsed, "XML parse failed (no xmllint or python available)");
  }
  return `${(bytes / 1024).toFixed(1)} KB < 70 KB, ${elements.length} elements <= ${MAX_ELEMENTS}, all text >=4.5:1, well-formed (${checker}), ${ids.length} unique ids`;
}

function guardForbiddenEffects(built) {
  const tree = parseTree(built.svg);
  const forbidden = ["filter", "mask", "foreignObject", "script", "animate", "animateMotion", "animateColor", "animateTransform", "set", "feGaussianBlur"];
  for (const el of walk(tree)) {
    assert(!forbidden.includes(el.name), `<${el.name}> is forbidden`);
    for (const [name, value] of Object.entries(el.attrs)) {
      if (name === "xmlns" || name === "xmlns:xlink") continue;
      if (value.startsWith("data:")) continue;
      assert(!/^(?:https?:)?\/\//i.test(value.trim()) && !/^https?:/i.test(value.trim()), `external URL in ${name}="${value}"`);
    }
    if (el.attrs.style) assert(!/filter|blur/i.test(el.attrs.style), "inline filter/blur is forbidden");
  }
  const css = extractCss(built.svg);
  assert(!/@import/.test(css) && !/url\(\s*["']?(?:https?:)?\/\//i.test(css), "external URL in CSS");
  assert(!/filter\s*:/i.test(css) && !/blur\(/i.test(css), "blur/filter effect in CSS");
  assert(!/@font-face/i.test(css), "webfonts are forbidden; system fonts only");
  assert(!/prefers-color-scheme/.test(css), "prefers-color-scheme makes themes differ");
  assert(!/currentColor/i.test(built.svg), "currentColor would inherit page theme");
  assert(/font-family:[^;}]*-apple-system/.test(css) && /'Segoe UI'/.test(css), "system font stack missing");
  return "no filter/mask/foreignObject/script/SMIL, no blur, no external URL, no webfont, system fonts only, theme-independent";
}

function guardLeftUnchanged(built) {
  const svg = built.svg.replace(/\r\n/g, "\n");
  const pick = (re) => {
    const m = svg.match(re);
    assert(m, `left-side baseline part missing: ${re}`);
    return m[0];
  };
  const parts = [
    pick(/<title[\s\S]*?<\/title>/),
    pick(/<desc[\s\S]*?<\/desc>/),
    pick(/<linearGradient id="ls-bg"[\s\S]*?<\/linearGradient>/),
    pick(/<linearGradient id="ls-border"[\s\S]*?<\/linearGradient>/),
    pick(/<clipPath id="ls-card-clip">[\s\S]*?<\/clipPath>/),
    pick(/<linearGradient id="ls-milky-grad"[\s\S]*?<\/linearGradient>/),
    ...[0, 1, 2, 3, 4].map((k) => pick(new RegExp(`<radialGradient id="ls-halo-${k}"[\\s\\S]*?<\\/radialGradient>`))),
    ...(built.layout.spine ? [pick(/<linearGradient id="ls-spine-grad"[\s\S]*?<\/linearGradient>/)] : []),
    pick(/<g class="ls-milky"[\s\S]*?<\/g>/),
    pick(/<g class="ls-stars">[\s\S]*?<\/g>/),
    ...(built.layout.spine ? [pick(/<g class="ls-trail">[\s\S]*?<\/g>/)] : []),
    pick(/<g class="ls-entries">[\s\S]*?<\/g>/),
    pick(/<g class="ls-texts">[\s\S]*?<\/g>/),
    pick(/<rect class="ls-card-border"[\s\S]*?\/>/),
  ];
  const sha = createHash("sha256").update(parts.join("\n")).digest("hex");
  const isDefault = built.shown.length === 4
    && built.shown[0].org === "ACM UEMK"
    && built.shown[1].org === "Diversion 2k26"
    && built.shown[2].org === "Diversion 2k25"
    && built.shown[3].org === "Student Developer and Creative Strategist";
  if (isDefault) {
    assert(sha === LEFT_BASELINE_SHA256, `left side changed (sha256 ${sha.slice(0, 12)} != baseline ${LEFT_BASELINE_SHA256.slice(0, 12)})`);
    return `left text, spine, stars, trail, entries, card border and background byte-identical to before copy (sha256 ${sha.slice(0, 12)}…)`;
  }
  const tree = parseTree(built.svg);
  const orgs = findAll(tree, (el) => el.name === "text" && hasClass(el, "ls-org")).map(elementText);
  assert(orgs.join("|") === built.shown.map((e) => e.org).join("|"), "left-side org text order/content mismatch");
  assert(parts.length === (built.layout.spine ? 18 : 16), "left-side structure incomplete");
  return `left-side structure present and org text matches entries for fixture (sha256 ${sha.slice(0, 12)}…)`;
}

function runGuards(built) {
  const checks = [
    ["source of truth", guardSourceOfTruth],
    ["nothing missing", guardNothingMissing],
    ["geometry specs", guardGeometrySpecs],
    ["fit and overlap", guardFitAndOverlap],
    ["sky specs", guardSkySpecs],
    ["stage specs", guardStageSpecs],
    ["animation allowlist", guardAnimationAllowlist],
    ["reduced motion", guardReducedMotion],
    ["first frame", guardFirstFrame],
    ["motion specs", guardMotionSpecs],
    ["contrast / validity / budget", guardContrastValidityBudget],
    ["forbidden effects / fonts", guardForbiddenEffects],
    ["left side unchanged", guardLeftUnchanged],
  ];
  const results = [];
  for (const [name, fn] of checks) {
    try { results.push({ name, ok: true, detail: fn(built) }); }
    catch (error) { results.push({ name, ok: false, detail: error.message }); }
  }
  return results;
}

function assertAllGuards(built, label) {
  const results = runGuards(built);
  const failed = results.filter((r) => !r.ok);
  if (failed.length) throw new Error(`${label}: ${failed.map((f) => `${f.name}: ${f.detail}`).join("; ")}`);
  return results;
}

// ── CLI / tests ──────────────────────────────────────────────────────────────

function readArgs(argv) {
  let out = null;
  let data = null;
  let test = false;
  let alt = false;
  let snippet = false;
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--test") test = true;
    else if (a === "--alt") alt = true;
    else if (a === "--snippet") snippet = true;
    else if (a === "--out" || a === "-o") { out = argv[i + 1] || null; i += 1; }
    else if (a.startsWith("--out=")) out = a.slice("--out=".length);
    else if (a === "--data") { data = argv[i + 1] || null; i += 1; }
    else if (a.startsWith("--data=")) data = a.slice("--data=".length);
  }
  return { out, data, test, alt, snippet };
}

const ARGS = readArgs(process.argv.slice(2));
const OUT_PATH = ARGS.out ? resolve(process.cwd(), ARGS.out) : OUT_FILE;
const DATA_PATH = ARGS.data ? resolve(process.cwd(), ARGS.data) : DATA_FILE;

function runTests() {
  const results = [];
  const record = (name, fn) => {
    try { results.push({ name, ok: true, detail: fn() }); }
    catch (error) { results.push({ name, ok: false, detail: error.message }); }
  };
  const assertThrows = (fn, re, label) => {
    let threw = false;
    try { fn(); } catch (error) {
      threw = true;
      assert(re.test(error.message), `${label}: error did not match ${re} (${error.message})`);
    }
    assert(threw, `${label}: expected failure`);
  };

  record("four README entries — four stars, no Microsoft entry, comet and rings in sync", () => {
    const entries = loadData(DATA_FILE);
    assert(entries.length === 4, `expected 4 entries in data/leadership.json, found ${entries.length}`);
    const built = buildFromEntries(entries);
    assertAllGuards(built, "four");
    assert(built.shown.length === 4, "expected four stars");
    assert(!REMOVED_ORG_RE.test(built.svg), "Microsoft Student Society must be absent");
    assert(built.svg.includes("ls-comet") && built.svg.includes("ls-tail") && built.svg.includes("ls-ring"), "comet/rings missing");
    const stage = built.stage;
    assert(stage.cx > W * 0.5 && stage.cy < built.layout.H * 0.5 && stage.rx >= RX_MIN, "galaxy should sit in the upper-right free area");
    const roleEls = (built.svg.match(/class="ls-rolestar"/g) || []).length;
    assert(roleEls === 4, `expected 4 role stars, found ${roleEls}`);
    assert(built.planet && built.planet.cx > W && built.planet.cy > built.layout.H, "planet limb should sit past the bottom-right corner");
    assert(built.stage.captionBox && built.stage.captionBox.top > stage.bbox.y + stage.bbox.h, "caption should sit under the galaxy");
    assert(built.svg.includes("Each highlighted star is one role."), "caption text missing");
    assert(built.alt === "Leadership and community: ACM UEMK, Treasurer. Diversion 2k26, Organizer. Diversion 2k25, Organizer. Student Developer and Creative Strategist.",
      `unexpected alt text: ${built.alt}`);
    const motion = runGuards(built).find((r) => r.name === "motion specs");
    return `4 stars, ${built.layout.H}px tall, galaxy rx=${stage.rx} upper right, 4 role stars, planet bottom-right, caption under galaxy; ${motion.detail}`;
  });

  record("entry with description and period — taller row, later rows pushed down evenly", () => {
    const entries = validateEntries({ entries: [
      { org: "Alpha Org", role: "Lead", period: "2024 – Present", desc: "Built a community across three campuses.", source: "linkedin", confirmed: true },
      { org: "Beta Org", role: "Member", source: "readme", confirmed: true },
      { org: "Gamma Org", role: "Volunteer", source: "readme", confirmed: true },
    ] });
    const built = buildFromEntries(entries);
    assertAllGuards(built, "description");
    assert(built.layout.rows[0].pitch === BASE_PITCH + DESC_LINE_PITCH, "row with one description line should be 96 tall");
    assert(built.layout.rows[0].descLines.length === 1, "fixture should wrap to one description line");
    assert(built.layout.rows[1].yTop - built.layout.rows[0].yTop === 96, "later rows should shift down by the taller pitch");
    assert(built.layout.rows[2].yTop - built.layout.rows[1].yTop === 76, "rows after the tall one should keep base pitch");
    assert(built.layout.H === CANVAS_PAD + 96 + 76 + 76, "canvas height should grow with the description");
    assert(built.svg.includes(" · 2024 – Present") || built.svg.includes("· 2024 – Present"), "period missing");
    return `row 0 pitch 96 (1 desc line), rows 1→2 shift 96 then 76; canvas ${built.layout.H}px; all guards pass`;
  });

  record("9 entries — newest 8 plus the Full list on LinkedIn line", () => {
    const entries = Array.from({ length: 9 }, (_, i) => ({
      org: `Community Org ${i + 1}`,
      role: i % 2 === 0 ? "Organizer" : "Volunteer",
      source: "linkedin",
      confirmed: true,
    }));
    const built = buildFromEntries(entries);
    assertAllGuards(built, "nine");
    assert(built.shown.length === 8 && built.fullList === true, "cap should keep newest 8 and flag full list");
    assert(built.layout.H === CANVAS_PAD + 8 * BASE_PITCH, `8-entry height should be ${CANVAS_PAD + 8 * BASE_PITCH}, got ${built.layout.H}`);
    assert(built.roleStars.length === 8 && new Set(built.roleStars.map((r) => r.arm)).size === 2, "role stars must sit on both arms for 8 entries");
    assert(built.stage.cx >= 0 && built.stage.cx <= W && built.stage.cy >= 0 && built.stage.cy <= built.layout.H, "galaxy should sit in the free area");
    assert(built.svg.includes("Community Org 8") && !built.svg.includes("Community Org 9"), "SVG should show entries 1–8 only");
    const snippet = readmeSnippet(validateEntries({ entries }));
    assert(snippet.includes("Full list on LinkedIn"), "README snippet must include Full list on LinkedIn");
    assert(snippet.includes(LINKEDIN_URL), "README snippet must link the LinkedIn profile");
    assert(built.alt.includes("Full list on LinkedIn"), "alt text should mention the full list");
    assert(!readmeSnippet(validateEntries({ entries: entries.slice(0, 4) })).includes("Full list on LinkedIn"), "4 entries should not show full-list line");
    return `8 stars drawn (Org 9 capped), data-full-list=true, snippet includes linked Full list line; all guards pass`;
  });

  record("1 entry — one star, no spine, no comet", () => {
    const built = buildFromEntries(validateEntries({ entries: [
      { org: "Solo Org", role: "Founder", source: "readme", confirmed: true },
    ] }));
    assertAllGuards(built, "one");
    assert(built.layout.H === CANVAS_PAD + BASE_PITCH, `1-entry height should be 132, got ${built.layout.H}`);
    assert(built.shown.length === 1, "expected one star");
    const tree = parseTree(built.svg);
    assert(!findFirst(tree, (el) => hasClass(el, "ls-spine")) && !findFirst(tree, (el) => hasClass(el, "ls-comet")) && !findFirst(tree, (el) => hasClass(el, "ls-tail")) && !findFirst(tree, (el) => hasClass(el, "ls-ring")), "1 entry must not draw spine/comet/rings");
    assert(built.roleStars.length === 1 && built.stage.rx >= RX_MIN, "1 entry should still draw one role star and a galaxy");
    return `1 star, canvas 132px, no spine/comet/tail/rings, galaxy rx=${built.stage.rx}; all guards pass`;
  });

  record("unconfirmed / placeholder / removed entries — build fails and names the entry", () => {
    assertThrows(() => buildFromEntries([{ org: "Draft Role", role: "Lead", source: "linkedin", confirmed: false }]), /Draft Role/, "unconfirmed");
    assertThrows(() => buildFromEntries([{ org: "Placeholder Org", role: "TODO fill this", source: "linkedin", confirmed: true }]), /Placeholder Org/, "placeholder");
    assertThrows(() => buildFromEntries([{ org: "Microsoft Student Society, UEMK", role: "Member", source: "readme", confirmed: true }]), /Microsoft Student Society/, "removed org");
    const tmp = mkdtempSync(join(tmpdir(), "leadership-test-"));
    try {
      const dataPath = join(tmp, "leadership.json");
      const outPath = join(tmp, "leadership.svg");
      writeFileSync(dataPath, JSON.stringify({ entries: [{ org: "Draft Role", source: "linkedin", confirmed: false }] }), "utf8");
      writeFileSync(outPath, "SENTINEL", "utf8");
      const run = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "--data", dataPath, "--out", outPath], { encoding: "utf8" });
      assert(run.status !== 0, "CLI should exit non-zero for unconfirmed entry");
      assert(`${run.stderr}${run.stdout}`.includes("Draft Role"), "CLI error should name the entry");
      assert(readFileSync(outPath, "utf8") === "SENTINEL", "CLI must not overwrite output on failure");
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
    return "unconfirmed, TODO and Microsoft entries rejected with the entry name; CLI exits 1 and leaves existing SVG untouched";
  });

  record("very long name — galaxy shrinks to avoid text, planet skipped if it would touch caption", () => {
    const entries = validateEntries({ entries: [
      { org: "International Student Developer Assoc", role: "Student Developer and Creative Strategist", source: "readme", confirmed: true },
      { org: "Diversion 2k26", role: "Organizer", source: "readme", confirmed: true },
      { org: "Diversion 2k25", role: "Organizer", source: "readme", confirmed: true },
      { org: "ACM UEMK", role: "Treasurer", source: "readme", confirmed: true },
    ] });
    const built = buildFromEntries(entries);
    assertAllGuards(built, "long-name");
    const normal = buildFromEntries(loadData(DATA_FILE));
    assert(built.stage.rx < normal.stage.rx, `long name should shrink galaxy (${built.stage.rx} < ${normal.stage.rx})`);
    assert(!built.planet, "planet should be skipped when its bbox would touch the caption/text");
    assert(built.stage.captionBox, "caption should still fit under the smaller galaxy");
    assert(!built.svg.includes("ls-planet-group") && !built.svg.includes("ls-ringglint"), "planet markup/CSS must be absent when skipped");
    return `galaxy rx ${built.stage.rx} < ${normal.stage.rx}, avoids long text; planet skipped; caption kept; all guards pass`;
  });

  record("all feature flags off — only the static galaxy remains on the right", () => {
    const built = buildFromEntries(loadData(DATA_FILE), { ROLE_STARS: false, PLANET: false, LENS: false, CAPTION: false, SHOOTING: false });
    assertAllGuards(built, "flags-off");
    const tree = parseTree(built.svg);
    assert(built.roleStars.length === 0 && !findFirst(tree, (el) => hasClass(el, "ls-rolestar")), "role stars should be removed");
    assert(!built.planet && !findFirst(tree, (el) => hasClass(el, "ls-planet-group")), "planet should be removed");
    assert(!findFirst(tree, (el) => hasClass(el, "ls-lens")), "lens glint should be removed");
    assert(!findFirst(tree, (el) => el.name === "text" && hasClass(el, "ls-caption")), "caption should be removed");
    assert(!built.svg.includes("ls-shoot1") && !built.svg.includes("ls-shoot2"), "shooting stars should be removed");
    assert(findFirst(tree, (el) => el.name === "g" && hasClass(el, "ls-galaxy")), "galaxy should still render with all flags off");
    assert(built.stage.captionBox === null, "caption box should be unset");
    return `flags off remove role stars/planet/lens/caption/shooting; galaxy still renders; all guards pass`;
  });

  record("stage clearance failure names the offending layer and text", () => {
    const built = buildFromEntries(loadData(DATA_FILE));
    const box = built.layout.textBoxes[0];
    let threw = false;
    try {
      assertClearOfEntryBoxes({ x: box.x, y: box.top, w: box.w, h: box.bottom - box.top }, built.layout.textBoxes, STAGE_CLEAR, "galaxy");
    } catch (error) {
      threw = true;
      assert(/galaxy overlaps entry 0 org "ACM UEMK"/.test(error.message), `offender not named: ${error.message}`);
    }
    assert(threw, "overlapping galaxy should fail the clearance guard");
    return "clearance failure names layer and offending text (galaxy overlaps entry 0 org \"ACM UEMK\")";
  });

  record("reduced motion and light/dark themes — fully still and theme-independent", () => {
    const built = buildFromEntries(loadData(DATA_FILE));
    assertAllGuards(built, "theme");
    const parsed = parseCss(extractCss(built.svg));
    const rm = parsed.find((n) => n.type === "rule" && /prefers-reduced-motion\s*:\s*reduce/.test(n.media || ""));
    assert(rm && /animation\s*:\s*none/i.test(rm.body) && /\[class\*=["']?ls-["']?\]/.test(rm.selector), "reduced-motion block missing");
    assert(!/prefers-color-scheme/.test(built.svg) && !/currentColor/.test(built.svg), "theme-dependent styles found");
    assert(/id="ls-bg"/.test(built.svg) && built.svg.includes(C.bg0) && built.svg.includes(C.bg1), "own background gradient missing");
    return "prefers-reduced-motion sets animation:none on [class*=\"ls-\"]; no prefers-color-scheme/currentColor; own #05070D→#0A0F1C background";
  });

  return results;
}

async function main() {
  if (ARGS.test) {
    const results = runTests();
    let failed = 0;
    for (const r of results) {
      if (r.ok) console.log(`PASS  ${r.name} — ${r.detail}`);
      else { failed += 1; console.log(`FAIL  ${r.name} — ${r.detail}`); }
    }
    console.log(`\n${results.length - failed}/${results.length} tests passed`);
    if (failed) process.exitCode = 1;
    return;
  }

  const entries = loadData(DATA_PATH);
  if (ARGS.alt) {
    console.log(altText(entries));
    return;
  }
  if (ARGS.snippet) {
    console.log(readmeSnippet(entries));
    return;
  }

  const built = buildFromEntries(entries);
  const results = assertAllGuards(built, "leadership");
  mkdirSync(dirname(OUT_PATH), { recursive: true });
  writeFileSync(OUT_PATH, built.svg, "utf8");
  console.log(`Wrote ${OUT_PATH}`);
  console.log(`${built.shown.length}/${built.entries.length} entries, ${built.layout.H}px tall, ${Buffer.byteLength(built.svg, "utf8")} bytes`);
  for (const r of results) console.log(`  ok  ${r.name}: ${r.detail}`);
}

main().catch((error) => {
  console.error(`Error: ${error.message}`);
  process.exitCode = 1;
});
