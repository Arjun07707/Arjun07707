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
const MAX_ELEMENTS = 220;
const SIZE_LIMIT = 50 * 1024;
const SPIRAL_DOTS = 160;
const SPIRAL_RATIO = 0.55;
const MILKY_TILT = -16;
const MILKY_PEAK = 0.09;
const STAR_PAD = 6;
const FORBIDDEN_TEXT = "#68758A";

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

function buildCss(layout, sky) {
  const lines = [];
  lines.push("svg{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif}");
  lines.push("text{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif}");
  lines.push(".ls-halo{animation:ls-breathe 7s ease-in-out infinite}");
  lines.push("@keyframes ls-breathe{0%,100%{opacity:.55}50%{opacity:1}}");
  lines.push(`.ls-spiral{transform-box:view-box;transform-origin:${n2(sky.spiral.cx)}px ${n2(sky.spiral.cy)}px;animation:ls-turn 240s linear infinite}`);
  lines.push("@keyframes ls-turn{to{transform:rotate(360deg)}}");
  lines.push(".ls-tw1{animation:ls-twinkle 5s ease-in-out infinite}");
  lines.push(".ls-tw2{animation:ls-twinkle 7s ease-in-out -2s infinite}");
  lines.push(".ls-tw3{animation:ls-twinkle 11s ease-in-out -5s infinite}");
  lines.push("@keyframes ls-twinkle{0%,100%{opacity:1}50%{opacity:.55}}");
  lines.push(".ls-shoot{opacity:0;animation:ls-shoot 19s linear infinite}");
  lines.push("@keyframes ls-shoot{0%,86%{opacity:0;transform:translate(-20px,-10px)}90%{opacity:.9;transform:translate(14px,7px)}94%{opacity:.45;transform:translate(28px,14px)}95%,100%{opacity:0;transform:translate(28px,14px)}}");
  if (layout.spine) {
    const cycle = rnd(layout.cycle, 4);
    const P = rnd(layout.P, 3);
    lines.push(`.ls-ring{transform-box:fill-box;transform-origin:center;opacity:0;animation:ls-ping ${cycle}s ease-out infinite}`);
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
  lines.push("@media (prefers-reduced-motion:reduce){[class*=\"ls-\"]{animation:none}}");
  return lines.join("\n");
}

function buildSvg(layout, sky) {
  const { H, artX } = layout;
  const spiral = sky.spiral;
  const centerY = H * 0.45;
  const defs = [];

  defs.push(`<linearGradient id="ls-bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.bg0}"/><stop offset="1" stop-color="${C.bg1}"/></linearGradient>`);
  defs.push(`<linearGradient id="ls-border" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="${W}" y2="${H}"><stop offset="0" stop-color="${C.blue}"/><stop offset="1" stop-color="${C.violet}"/></linearGradient>`);
  defs.push(`<clipPath id="ls-card-clip"><rect x="0.75" y="0.75" width="${n2(W - 1.5)}" height="${n2(H - 1.5)}" rx="20"/></clipPath>`);
  defs.push(`<clipPath id="ls-art-clip"><rect x="${n2(artX)}" y="0" width="${n2(W - artX)}" height="${n2(H)}"/></clipPath>`);
  defs.push(`<linearGradient id="ls-milky-grad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.milky}" stop-opacity="0"/><stop offset=".5" stop-color="${C.milky}" stop-opacity=".09"/><stop offset="1" stop-color="${C.milky}" stop-opacity="0"/></linearGradient>`);
  defs.push(`<radialGradient id="ls-neb-blue" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="${C.blue}" stop-opacity=".18"/><stop offset=".5" stop-color="${C.blue}" stop-opacity=".06"/><stop offset="1" stop-color="${C.blue}" stop-opacity="0"/></radialGradient>`);
  defs.push(`<radialGradient id="ls-neb-violet" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="${C.violet}" stop-opacity=".16"/><stop offset=".5" stop-color="${C.violet}" stop-opacity=".05"/><stop offset="1" stop-color="${C.violet}" stop-opacity="0"/></radialGradient>`);
  defs.push(`<radialGradient id="ls-bulge" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="${C.core}" stop-opacity=".95"/><stop offset=".45" stop-color="${C.coreWarm}" stop-opacity=".35"/><stop offset="1" stop-color="${C.core}" stop-opacity="0"/></radialGradient>`);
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

  const armMarkup = spiral.buckets.map((b) => {
    const d = b.dots.map((dot) => `M${n2(dot.x)} ${n2(dot.y)}l.01 0`).join("");
    return `<path class="ls-arm" d="${d}" fill="none" stroke="${b.color}" stroke-width="${n2(b.width)}" stroke-linecap="round"/>`;
  }).join("\n");

  const nebX = artX + (W - artX) * 0.5;
  const nebRx = Math.max(48, (W - artX) * 0.62);
  const nebRy = Math.max(70, H * 0.26);
  const shootX1 = artX + 40;
  const shootY1 = H * 0.22;
  const shootX2 = artX + 92;
  const shootY2 = H * 0.22 + 22;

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

  const alt = altText(layout.entries, layout.shown, layout.fullList);
  const title = "Leadership & Community";
  const css = buildCss(layout, sky);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="ls-title ls-desc" data-entry-count="${layout.shown.length}" data-total-entries="${layout.entries.length}" data-full-list="${layout.fullList}" data-art-zone="${n2(artX)}">
<title id="ls-title">${esc(title)}</title>
<desc id="ls-desc">${esc(alt)}</desc>
<style>${css}</style>
<defs>
${defs.join("\n")}
</defs>
<g clip-path="url(#ls-card-clip)">
<rect x="0" y="0" width="${W}" height="${n2(H)}" fill="url(#ls-bg)"/>
<g class="ls-milky" transform="rotate(${MILKY_TILT} ${W / 2} ${n2(centerY)})"><rect x="${W / 2 - 520}" y="${n2(centerY - 70)}" width="1040" height="140" fill="url(#ls-milky-grad)"/></g>
<g class="ls-nebulae" clip-path="url(#ls-art-clip)">
<ellipse cx="${n2(nebX)}" cy="${n2(H * 0.27)}" rx="${n2(nebRx)}" ry="${n2(nebRy)}" fill="url(#ls-neb-blue)"/>
<ellipse cx="${n2(nebX)}" cy="${n2(H * 0.73)}" rx="${n2(nebRx * 0.86)}" ry="${n2(nebRy * 0.86)}" fill="url(#ls-neb-violet)"/>
</g>
<g class="ls-stars">
${starMarkup}
</g>
<g class="ls-spiral" data-dots="${SPIRAL_DOTS}" data-arms="2" data-ratio="${SPIRAL_RATIO}">
<ellipse cx="${n2(spiral.cx)}" cy="${n2(spiral.cy)}" rx="${n2(spiral.rx * 0.28)}" ry="${n2(spiral.ry * 0.28)}" fill="url(#ls-bulge)"/>
${armMarkup}
<circle cx="${n2(spiral.cx)}" cy="${n2(spiral.cy)}" r="2.2" fill="${C.core}"/>
</g>
<g class="ls-shoot" clip-path="url(#ls-art-clip)" opacity="0"><path d="M${n2(shootX1)} ${n2(shootY1)}L${n2(shootX2)} ${n2(shootY2)}" stroke="#F5F7FF" stroke-width="1.6" stroke-linecap="round"/></g>
${trailMarkup}
<g class="ls-entries">
${entriesMarkup}
</g>
<g class="ls-texts">
${textMarkup}
</g>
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

function buildFromEntries(entries) {
  const validated = validateEntries({ entries });
  const layout = buildLayout(validated);
  const sky = generateSky(layout);
  const svg = buildSvg(layout, sky);
  return {
    entries: validated,
    shown: layout.shown,
    layout,
    sky,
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
  assert(layout.artX >= ART_MIN_X, "art zone must start at x >= 580");
  assert(Math.abs(layout.artX - Math.max(ART_MIN_X, layout.maxTextEnd + ART_GAP)) < 1e-6, "art zone must shift right for long lines");
  assert(layout.maxTextEnd <= TEXT_RIGHT, "text must end at or before x=560");
  assert(layout.maxTextEnd <= layout.artX - ART_GAP + 1e-6, "text must end 24 units left of art zone");
  assert(Number(root.attrs["data-art-zone"]) === rnd(layout.artX, 2), "data-art-zone mismatch");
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
  return `height ${layout.H}=56+Σpitch, spine x=44, ${layout.rows.length} star(s), art zone x>=${rnd(layout.artX, 2)}, 5-colour cycle, text styles match`;
}

function guardFitAndOverlap(built) {
  const { layout } = built;
  const tree = parseTree(built.svg);
  const boxes = svgTextBoxes(tree);
  assert(boxes.length === layout.textBoxes.length, `expected ${layout.textBoxes.length} text boxes, found ${boxes.length}`);
  for (const box of boxes) {
    assert(box.x >= TEXT_LEFT, `text "${box.text}" starts at x=${box.x} left of ${TEXT_LEFT}`);
    assert(box.x + box.w <= TEXT_RIGHT + 1e-6, `text "${box.text}" ends at x=${(box.x + box.w).toFixed(1)} beyond ${TEXT_RIGHT}`);
    assert(box.x + box.w <= layout.artX - ART_GAP + 1e-6, `text "${box.text}" is not 24 units left of the art zone`);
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
    assert(w <= layout.artX - ART_GAP - TEXT_X + 1e-6, `org "${elementText(org)}" runs into art zone`);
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
      assert(!(s.x > box.x - STAR_PAD && s.x < box.x + box.w + STAR_PAD && s.y > box.top - STAR_PAD && s.y < box.bottom + STAR_PAD),
        `background star at (${s.x.toFixed(1)}, ${s.y.toFixed(1)}) is inside text padding`);
    }
  }
  return `${boxes.length} text boxes clear of each other, stars and art zone; org names fit on one line; all text inside x 24..560`;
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

  const nebGroup = findFirst(tree, (el) => el.name === "g" && hasClass(el, "ls-nebulae"));
  assert(nebGroup && nebGroup.attrs["clip-path"] === "url(#ls-art-clip)", "nebula must be clipped to the art zone");
  const nebEllipses = nebGroup.children.filter((c) => c.name === "ellipse");
  assert(nebEllipses.length === 2, "expected blue and violet nebula ellipses");
  assert(nebEllipses[0].attrs.fill === "url(#ls-neb-blue)" && nebEllipses[1].attrs.fill === "url(#ls-neb-violet)", "nebula fills mismatch");
  const artClip = findFirst(tree, (el) => el.name === "clipPath" && el.attrs.id === "ls-art-clip");
  const artRect = artClip && artClip.children.find((c) => c.name === "rect");
  assert(artRect && Number(artRect.attrs.x) >= ART_MIN_X, "art clip must start at x>=580");
  for (const box of svgTextBoxes(tree)) {
    assert(box.x + box.w <= Number(artRect.attrs.x) - ART_GAP + 1e-6, "text intrudes on nebula art zone");
  }

  assert(sky.spiral.count === SPIRAL_DOTS && sky.spiral.arms === 2, "spiral must have 160 dots on two arms");
  assert(Math.abs(sky.spiral.ry / sky.spiral.rx - SPIRAL_RATIO) < 0.001, "spiral ry must be 0.55 rx");
  assert(Math.abs(sky.spiral.cy - layout.H * 0.4) < 0.01, "spiral must sit at 40% of height");
  assert(sky.spiral.cx >= layout.artX && sky.spiral.cx <= W, "spiral must sit in the art zone");
  assert(new Set(sky.spiral.dots.map((d) => d.arm)).size === 2, "spiral dots must cover both arms");
  const spiralEl = findFirst(tree, (el) => el.name === "g" && hasClass(el, "ls-spiral"));
  assert(spiralEl, "spiral group missing");
  assert(spiralEl.attrs["data-dots"] === String(SPIRAL_DOTS) && spiralEl.attrs["data-arms"] === "2" && Number(spiralEl.attrs["data-ratio"]) === SPIRAL_RATIO, "spiral metadata mismatch");
  const bulge = findFirst(tree, (el) => el.name === "radialGradient" && el.attrs.id === "ls-bulge");
  assert(bulge && bulge.children.some((s) => s.attrs["stop-color"] === C.core), "warm spiral core #FFF3D6 missing");
  const armPaths = findAll(spiralEl, (el) => el.name === "path" && hasClass(el, "ls-arm"));
  assert(armPaths.length === 6, "spiral dot buckets missing");
  const dotCount = armPaths.reduce((sum, p) => sum + (p.attrs.d.match(/M/g) || []).length, 0);
  assert(dotCount === SPIRAL_DOTS, `spiral path should draw ${SPIRAL_DOTS} dots, found ${dotCount}`);
  assert(!findAll(spiralEl, (el) => el.name === "text").length, "spiral must not contain text");

  const tiers = new Set(sky.regular.map((s) => s.tier));
  for (const t of [1, 2, 3]) assert(tiers.has(t), `missing background star tier ${t}`);
  assert(sky.cross.length <= 2, "at most two cross-spiked stars allowed");
  const crossEls = findAll(tree, (el) => hasClass(el, "ls-cross"));
  assert(crossEls.length <= 2, "more than two cross-spiked stars in SVG");
  for (const s of [...sky.stars, ...sky.cross]) {
    assert(TEMPS.includes(s.color), "background star colour must be a temperature colour");
    assert(s.opacity >= 0.5, "background star base opacity below 50%");
    assert(isFreePoint(s.x, s.y, 0, layout, sky.spiral, STAR_PAD), `background star at (${s.x.toFixed(1)}, ${s.y.toFixed(1)}) intrudes on text, spine star or spiral`);
  }
  for (const row of layout.rows) {
    for (const s of [...sky.stars, ...sky.cross]) {
      assert(Math.hypot(s.x - SPINE_X, s.y - row.starY) >= HALO_R + STAR_PAD, "background star too close to a spine star");
    }
  }
  return `Milky Way -16° at ${Math.round(MILKY_PEAK * 100)}%, nebula clipped to art zone (0% behind text), spiral ${SPIRAL_DOTS} dots 2 arms ry=0.55rx at 40% height, ${sky.stars.length} stars in 3 tiers + ${sky.cross.length} cross-spiked, all clear of text/spine/spiral by 6+`;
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
  const spiral = findFirst(tree, (el) => el.name === "g" && hasClass(el, "ls-spiral"));
  assert(spiral && Number(spiral.attrs.opacity ?? 1) > 0, "spiral hidden at t=0");
  const kf = new Map(parsed.filter((n) => n.type === "keyframes").map((n) => [n.name, n.body]));
  for (const name of ["ls-breathe", "ls-twinkle"]) {
    const body = kf.get(name) || "";
    assert(body, `${name} missing`);
    const vals = [...body.matchAll(/opacity\s*:\s*([\d.]+)/g)].map((m) => Number(m[1]));
    assert(vals.length > 0 && Math.min(...vals) >= 0.5, `${name} dips below 50% opacity`);
  }
  const shoot = findFirst(tree, (el) => hasClass(el, "ls-shoot"));
  assert(shoot && Number(shoot.attrs.opacity ?? 1) === 0, "shooting star should start hidden");
  for (const ring of findAll(tree, (el) => hasClass(el, "ls-ring"))) {
    assert(Number(ring.attrs.opacity ?? 1) === 0, "ping ring should start hidden");
  }
  return "text, entry stars, background stars, spiral and spine fully visible at t=0; only shooting star and ping rings start hidden; halos/twinkles stay >=50%";
}

function guardMotionSpecs(built) {
  const { layout, sky } = built;
  const tree = parseTree(built.svg);
  const parsed = parseCss(extractCss(built.svg));
  const ruleMap = new Map();
  const keyframes = new Map();
  for (const node of parsed) {
    if (node.type === "keyframes") keyframes.set(node.name, node.body);
    if (node.type === "rule") ruleMap.set(node.selector.trim(), node.body);
  }
  assert(/animation:ls-turn 240s linear infinite/.test(ruleMap.get(".ls-spiral") || ""), "spiral must rotate over 240s");
  assert(new RegExp(`transform-origin:${n2(sky.spiral.cx)}px ${n2(sky.spiral.cy)}px`).test(ruleMap.get(".ls-spiral") || ""), "spiral transform-origin must be its centre");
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

  const shootEls = findAll(tree, (el) => hasClass(el, "ls-shoot"));
  assert(shootEls.length === 1, "expected exactly one shooting star");
  const shoot = shootEls[0];
  assert(shoot.attrs["clip-path"] === "url(#ls-art-clip)", "shooting star must be clipped to the art zone");
  assert(/animation:ls-shoot [\d.]+s linear infinite/.test(ruleMap.get(".ls-shoot") || ""), "shooting star animation missing");
  assert(/0%,86%\{opacity:0/.test(keyframes.get("ls-shoot") || ""), "shooting star must start hidden");
  const shootPath = shoot.children.find((c) => c.name === "path");
  assert(shootPath, "shooting star path missing");
  const dm = (shootPath.attrs.d || "").match(/^M([-\d.]+) ([-\d.]+)L([-\d.]+) ([-\d.]+)$/);
  assert(dm, "shooting star path format mismatch");
  const [sx1, sy1, sx2, sy2] = dm.slice(1).map(Number);
  assert(sx1 - 20 >= layout.artX && sx2 + 28 <= W, "shooting star leaves the art zone horizontally");
  assert(sy1 - 10 >= 0 && sy2 + 14 <= layout.H, "shooting star leaves the canvas vertically");
  assert(!findAll(shoot, (el) => el.name === "text").length, "shooting star must not touch text");

  let detail = "spiral 240s; halos/twinkles >=50% (5/7/11s); one shooting star inside art zone";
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
    assert(Math.abs((0.12 - 0.12) - (0.05 - 0.05)) < 1e-9, "comet/tail start edges differ");
    assert(Math.abs((0.12 - -1) - (0.05 - -1.07)) < 1e-9, "comet/tail leading edges differ");
    assert(new RegExp(`animation:ls-ping ${cycle}s ease-out infinite`).test(ruleMap.get(".ls-ring") || ""), "ring duration mismatch");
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
      assert(Math.abs(Number(m[1]) - expectedDelay) < 0.001, `ring ${row.index} delay ${m[1]}s, expected ${expectedDelay}s`);
      const ring = rings.find((el) => hasClass(el, `ls-r${row.index}`));
      assert(ring && Number(ring.attrs.cy) === rnd(row.starY, 2), `ring ${row.index} not at its star`);
      delays.push(expectedDelay);
    });
    assert(findFirst(tree, (el) => hasClass(el, "ls-comet")), "comet path missing");
    assert(findFirst(tree, (el) => hasClass(el, "ls-tail")), "comet tail path missing");
    detail = `travel ${expectedTravel}s + rest 6s = ${expectedCycle}s (${P}% run); ring delays ${delays.join("/")}s = travel×f÷1.12; tail offset differs by .07 so leading edges meet; ${detail}`;
  } else {
    assert(!findFirst(tree, (el) => hasClass(el, "ls-comet")), "1 entry should have no comet");
    assert(!findFirst(tree, (el) => hasClass(el, "ls-tail")), "1 entry should have no comet tail");
    assert(!findFirst(tree, (el) => hasClass(el, "ls-ring")), "1 entry should have no ping rings");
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
  const artRect = findFirst(tree, (el) => el.name === "clipPath" && el.attrs.id === "ls-art-clip")?.children.find((c) => c.name === "rect");
  assert(artRect, "art clip missing");
  for (const box of boxes) {
    assert(box.x + box.w <= Number(artRect.attrs.x) - ART_GAP + 1e-6, "text enters nebula zone");
  }

  const ids = findAll(tree, (el) => el.attrs.id).map((el) => el.attrs.id);
  assert(new Set(ids).size === ids.length, "duplicate SVG id");
  const elements = [...walk(tree)].filter((el) => el !== tree);
  assert(elements.length <= MAX_ELEMENTS, `${elements.length} elements exceeds ${MAX_ELEMENTS}`);
  const bytes = Buffer.byteLength(built.svg, "utf8");
  assert(bytes < SIZE_LIMIT, `${(bytes / 1024).toFixed(1)} KB exceeds 50 KB`);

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
  return `${(bytes / 1024).toFixed(1)} KB < 50 KB, ${elements.length} elements <= ${MAX_ELEMENTS}, all text >=4.5:1, nebula 0% behind text, well-formed (${checker}), ${ids.length} unique ids`;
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

function runGuards(built) {
  const checks = [
    ["source of truth", guardSourceOfTruth],
    ["nothing missing", guardNothingMissing],
    ["geometry specs", guardGeometrySpecs],
    ["fit and overlap", guardFitAndOverlap],
    ["sky specs", guardSkySpecs],
    ["animation allowlist", guardAnimationAllowlist],
    ["reduced motion", guardReducedMotion],
    ["first frame", guardFirstFrame],
    ["motion specs", guardMotionSpecs],
    ["contrast / validity / budget", guardContrastValidityBudget],
    ["forbidden effects / fonts", guardForbiddenEffects],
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
    assert(built.alt === "Leadership and community: ACM UEMK, Treasurer. Diversion 2k26, Organizer. Diversion 2k25, Organizer. Student Developer and Creative Strategist.",
      `unexpected alt text: ${built.alt}`);
    const motion = runGuards(built).find((r) => r.name === "motion specs");
    return `4 stars, ${built.layout.H}px tall; ${motion.detail}`;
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
    assert(!built.svg.includes("ls-spine") && !built.svg.includes("ls-comet") && !built.svg.includes("ls-tail") && !built.svg.includes("ls-ring"), "1 entry must not draw spine/comet/rings");
    return `1 star, canvas 132px, no spine/comet/tail/rings; all guards pass`;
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
