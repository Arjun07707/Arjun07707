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
import {
  ARM_B,
  ARM_EXTENT_FRACTION,
  ARM_PHASE,
  ARM_R0_FRAC,
  ARM_THETA_MAX,
  BRIGHT_STARS,
  BRIGHT_STAR_COLORS,
  CONSTELLATION_NODES,
  GALAXY_ART_HALF,
  GALAXY_ART_SIZE,
  GALAXY_FLAT,
  GALAXY_SEED,
  GALAXY_TILT,
  GALAXY_TILT_DEG,
  RING_DOTS,
  RING_FACTOR,
  RING_SCALE,
  ellipseClearOfBoxes,
  ellipseHalfExtents,
  galaxyProject,
  generateGalaxy,
  hashSeed,
  rectClearOfBoxes,
  rng,
  stageEllipseClearOfBoxes,
  stageNormalizedRadius,
} from "./lib/galaxy.mjs";
import { GALAXY_ART } from "./lib/galaxy-bake.mjs";

// ── Plan constants ───────────────────────────────────────────────────────────

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const DATA_FILE = resolve(ROOT, "data", "leadership.json");
const OUT_FILE = resolve(ROOT, "assets", "leadership.svg");
const LINKEDIN_URL = "https://www.linkedin.com/in/subhamita-adhikari-a14b00273/";

const W = 760;
const MAX_ENTRIES = 8;
const MIN_TEXT = 14;
const PAGE_PAD = 24;
const TEXT_X = 84;
const TEXT_LEFT = TEXT_X;
const TEXT_RIGHT = 560;
const SPINE_X = 44;
const BASE_PITCH = 76;
const ORG_OFFSET = 36;
const ORG_LINE_PITCH = 24;
const ROLE_OFFSET = 60;
const ROLE_LINE_PITCH = 20;
const DESC_LINE_PITCH = 20;
const ROW_BOTTOM_GAP = 16;
const FONT_STACK = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
const BASELINE_FONT = 20;
const STAR_CENTER_DROP = 0.32 * BASELINE_FONT; // bullet centre sits on the x-height
const CANVAS_PAD = 56;
const ROW_TOP_PAD = CANVAS_PAD / 2;
const HALO_R = 18;
const STAR_R = 10;
const RING_R = 7.5;
const MAX_TEXT_W = TEXT_RIGHT - TEXT_X;
const MAX_ELEMENTS = 400;
const SIZE_LIMIT = 120 * 1024;
const MILKY_TILT = -16;
const MILKY_PEAK = 0.09;
const STAR_PAD = 6;
const FORBIDDEN_TEXT = "#68758A";
const SHOOT_TX = 10.33;
const SHOOT_TY = 4.77;

// Stage / baked spiral galaxy (markdown/lcu.md)
const STAGE_GRID = 2;
const STAGE_EDGE = PAGE_PAD;
const STAGE_CLEAR = PAGE_PAD;
const STAGE_TEXT_GUTTER = PAGE_PAD;
const TEXT_PAD = PAGE_PAD;
const RX_MIN = 56;
const RX_MAX = 170;
const FALLBACK_RX_MIN = 24;
const CAPTION_TEXT = "Each highlighted star is one role.";
const CAPTION_SIZE = 14;
const CAPTION_GAP = PAGE_PAD;
const CAPTION_CLEAR = 8;
const STATS_BASELINE_PAD = 28;
const PLANET_R = 90;
const PLANET_OFFSET = 12;
const PLANET_RING_RX = 140;
const PLANET_RING_RY = 32;
const PLANET_RING_TILT_DEG = 18;
const LENS_TOTAL = 60;
const VIGNETTE_PEAK = 0.38;
const ANIMATION_BASELINE_SHA256 = "25cf750ed3c66d7282331a60115b57eb63e76b02a44d52861027f8850d36a179";
const LEFT_BASELINE_SHA256 = "5a906ad2d6ba9e35ea503fb7c21bc9b11223a96c6a0845b4b7f643676e29048a";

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
const evenCeil = (v) => Math.ceil((v - 1e-9) / 2) * 2;
const isEven = (v) => Number.isFinite(v) && Math.abs(v - Math.round(v)) < 1e-9 && Math.round(v) % 2 === 0;
const normalizeSpace = (s) => String(s).replace(/\s+/g, " ").trim();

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

function roleTokens(entry, palette) {
  const tokens = [];
  const addWords = (text, style) => {
    const words = String(text).trim().split(/\s+/).filter(Boolean);
    words.forEach((word, idx) => {
      tokens.push({ ...style, text: word + (idx < words.length - 1 ? " " : "") });
    });
  };
  if (entry.role) addWords(entry.role, { size: 16, weight: "600", fill: palette.text, kind: "role" });
  if (entry.period) {
    if (entry.role) {
      tokens.push({ text: " ", size: 14, weight: "500", fill: C.muted, kind: "period" });
      tokens.push({ text: "· ", size: 14, weight: "500", fill: C.muted, kind: "period" });
    }
    addWords(entry.period, { size: 14, weight: "500", fill: C.muted, kind: "period" });
  }
  return tokens;
}

function wrapTokens(tokens, maxW) {
  const lines = [];
  let line = [];
  let lineW = 0;
  const widthOf = (list) => list.reduce((sum, t) => sum + textWidth(t.text, t.size), 0);
  for (const token of tokens) {
    const candidate = [...line, token];
    const w = widthOf(candidate);
    if (!line.length || w <= maxW + 1e-9) {
      if (!line.length) {
        const trimmed = { ...token, text: token.text.replace(/^\s+/, "") };
        line = [trimmed];
        lineW = widthOf(line);
      } else {
        line = candidate;
        lineW = w;
      }
    } else {
      // Push the completed line, trimming the trailing space of its last token.
      const trimmedLine = line.map((t, idx) => idx === line.length - 1 ? { ...t, text: t.text.replace(/\s+$/, "") } : t);
      lines.push(trimmedLine);
      const next = { ...token, text: token.text.replace(/^\s+/, "") };
      line = [next];
      lineW = widthOf(line);
    }
  }
  if (line.length) {
    const trimmedLine = line.map((t, idx) => idx === line.length - 1 ? { ...t, text: t.text.replace(/\s+$/, "") } : t);
    lines.push(trimmedLine);
  }
  for (const ln of lines) {
    assert(widthOf(ln) <= maxW + 1e-6, `role line "${ln.map((t) => t.text).join("")}" exceeds column budget`);
  }
  return lines;
}

function buildLayout(entries) {
  const shown = entries.slice(0, MAX_ENTRIES);
  const fullList = entries.length > MAX_ENTRIES;
  let yTop = ROW_TOP_PAD;
  let pitchSum = 0;
  const rows = [];

  for (let i = 0; i < shown.length; i += 1) {
    const entry = shown[i];
    const palette = PALETTE[i % PALETTE.length];
    let orgLines = [];
    try {
      orgLines = wrapText(entry.org, 20, MAX_TEXT_W);
    } catch (error) {
      throw new Error(`Entry "${entry.org}" org name: ${error.message}`);
    }
    let descLines = [];
    if (entry.desc) {
      try {
        descLines = wrapText(entry.desc, 14, MAX_TEXT_W);
      } catch (error) {
        throw new Error(`Entry "${entry.org}" description: ${error.message}`);
      }
    }
    const tokens = roleTokens(entry, palette);
    const roleLineTokens = tokens.length ? wrapTokens(tokens, MAX_TEXT_W) : [];
    const orgLineYs = orgLines.map((_, k) => yTop + ORG_OFFSET + k * ORG_LINE_PITCH);
    const roleStartY = yTop + ORG_OFFSET + ORG_LINE_PITCH * orgLines.length;
    const roleLineYs = roleLineTokens.map((_, k) => roleStartY + k * ROLE_LINE_PITCH);
    const roleAreaLines = Math.max(1, roleLineTokens.length);
    const descStartY = roleStartY + ROLE_LINE_PITCH * roleAreaLines;
    const descYs = descLines.map((_, k) => descStartY + k * DESC_LINE_PITCH);
    const lastBaseline = descYs.length
      ? descYs[descYs.length - 1]
      : roleLineYs.length
        ? roleLineYs[roleLineYs.length - 1]
        : orgLineYs[orgLineYs.length - 1];
    const pitch = Math.max(BASE_PITCH, (lastBaseline - yTop) + ROW_BOTTOM_GAP);
    assert(pitch % 2 === 0, `row ${i} pitch must be even`);
    const orgLineWidths = orgLines.map((line) => textWidth(line, 20));
    const roleLineWidths = roleLineTokens.map((ln) => ln.reduce((sum, t) => sum + textWidth(t.text, t.size), 0));
    const orgW = Math.max(...orgLineWidths);
    const roleW = entry.role ? textWidth(entry.role, 16) : 0;
    const periodText = entry.period ? (entry.role ? ` · ${entry.period}` : entry.period) : "";
    const periodW = periodText ? textWidth(periodText, 14) : 0;
    const roleLineW = roleLineWidths.length ? Math.max(...roleLineWidths) : 0;
    const row = {
      index: i,
      entry,
      palette,
      yTop,
      pitch,
      starY: yTop + ORG_OFFSET - STAR_CENTER_DROP,
      orgY: orgLineYs[0],
      orgLineYs,
      roleY: roleStartY,
      roleLineYs,
      descStartY,
      descYs,
      descLines,
      orgLines,
      orgLineWidths,
      roleLineTokens,
      roleLineWidths,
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
    row.orgLines.forEach((line, k) => {
      const y = row.orgLineYs[k];
      textBoxes.push({
        x: TEXT_X,
        y,
        w: row.orgLineWidths[k],
        size: 20,
        top: y - 20 * 0.82,
        bottom: y + 20 * 0.24,
        entry: row.index,
        field: "org",
        line: k,
        runs: [{ text: line, size: 20, fill: C.ink, weight: "700" }],
      });
    });
    row.roleLineTokens.forEach((ln, k) => {
      const y = row.roleLineYs[k];
      const maxSize = Math.max(...ln.map((t) => t.size));
      const runs = ln.map((t) => ({ text: t.text, size: t.size, fill: t.fill, weight: t.weight }));
      textBoxes.push({
        x: TEXT_X,
        y,
        w: row.roleLineWidths[k],
        size: maxSize,
        top: y - maxSize * 0.82,
        bottom: y + maxSize * 0.24,
        entry: row.index,
        field: e.role ? "role" : "period",
        line: k,
        runs,
      });
    });
    row.descLines.forEach((line, k) => {
      const y = row.descYs[k];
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
  const textTop = Math.min(...textBoxes.map((b) => b.top));
  const textBottom = Math.max(...textBoxes.map((b) => b.bottom));
  const textMidY = (textTop + textBottom) / 2;
  return { entries, shown, fullList, rows, H, maxTextEnd, textBoxes, spine, travel, cycle, P, textTop, textBottom, textMidY };
}

// ── Sky geometry (seeded) ────────────────────────────────────────────────────

function pointInStage(x, y, stage, pad = 0) {
  const dx = x - stage.cx;
  const dy = y - stage.cy;
  const c = Math.cos(stage.tilt);
  const s = Math.sin(stage.tilt);
  const lx = dx * c + dy * s;
  const ly = -dx * s + dy * c;
  const rx = stage.rx + pad;
  const ry = stage.ry + pad;
  return (lx * lx) / (rx * rx) + (ly * ly) / (ry * ry) <= 1;
}

function isFreePoint(x, y, r, layout, stage, pad = STAR_PAD) {
  if (x < PAGE_PAD || x > W - PAGE_PAD || y < PAGE_PAD || y > layout.H - PAGE_PAD) return false;
  for (const b of layout.textBoxes) {
    if (x > b.x - pad - r && x < b.x + b.w + pad + r && y > b.top - pad - r && y < b.bottom + pad + r) return false;
  }
  for (const row of layout.rows) {
    if (Math.hypot(x - SPINE_X, y - row.starY) < HALO_R + pad + r) return false;
  }
  if (pointInStage(x, y, stage, pad + r + 4)) return false;
  return true;
}

function generateSky(layout, stage) {
  const rand = rng(0xC0FFEE);
  const target = clamp(Math.round(layout.H / 9), 8, 64);
  const centerY = layout.H * 0.45;
  const slope = Math.tan((MILKY_TILT * Math.PI) / 180);

  const dust = [];
  let attempts = 0;
  while (dust.length < 12 && attempts < 4000) {
    attempts += 1;
    const x = PAGE_PAD + 4 + rand() * (W - (PAGE_PAD + 4) * 2);
    const y = centerY + slope * (x - W / 2) + (rand() - 0.5) * 70;
    const r = 0.5 + rand() * 0.6;
    if (!isFreePoint(x, y, r, layout, stage, STAR_PAD)) continue;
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
  let spacing = 5;
  while (regular.length < regularTarget && attempts < 16000) {
    attempts += 1;
    if (attempts % 4000 === 0) spacing = Math.max(2.5, spacing - 0.75);
    const x = PAGE_PAD + rand() * (W - PAGE_PAD * 2);
    const y = PAGE_PAD + rand() * (layout.H - PAGE_PAD * 2);
    const pick = regular.length % 6;
    const tier = pick <= 2 ? 1 : pick <= 4 ? 2 : 3;
    const r = tier === 1 ? 0.45 + rand() * 0.3 : tier === 2 ? 0.75 + rand() * 0.35 : 1.15 + rand() * 0.45;
    if (!isFreePoint(x, y, r, layout, stage, STAR_PAD)) continue;
    if ([...dust, ...regular].some((s) => Math.hypot(s.x - x, s.y - y) < spacing)) continue;
    regular.push({
      x, y, r, tier,
      tw: tier,
      color: TEMPS[Math.floor(rand() * TEMPS.length)],
      opacity: tier === 1 ? 0.55 + rand() * 0.15 : tier === 2 ? 0.68 + rand() * 0.16 : 0.82 + rand() * 0.14,
      kind: "star",
    });
  }
  assert(regular.length === regularTarget, `could only place ${regular.length}/${regularTarget} background stars`);

  return { dust, regular, cross: [], stars: [...dust, ...regular] };
}

// ── Stage / baked galaxy (markdown/lcu.md) ───────────────────────────────────

function statsTextFor(layout) {
  const roles = layout.shown.length;
  const communities = new Set(layout.shown.filter((e) => e.role).map((e) => e.org)).size;
  return `${roles} roles · ${communities} communities`;
}

function statsBoxFor(layout) {
  const text = statsTextFor(layout);
  const baseline = layout.H - STATS_BASELINE_PAD;
  const top = baseline - 14 * 0.82;
  const bottom = baseline + 14 * 0.24;
  return {
    x: TEXT_X,
    y: baseline,
    w: textWidth(text, 14),
    size: 14,
    top,
    bottom,
    baseline,
    field: "stats",
    runs: [{ text, size: 14, fill: C.muted, weight: "500" }],
  };
}

function captionBoxAt(cx, minTop) {
  const w = textWidth(CAPTION_TEXT, CAPTION_SIZE);
  const baseline = evenCeil(minTop + CAPTION_SIZE * 0.82);
  const top = baseline - CAPTION_SIZE * 0.82;
  const h = CAPTION_SIZE * 1.06;
  return { x: cx - w / 2, y: top, w, h, top, bottom: top + h, baseline, field: "caption" };
}

function captionInsideCard(box, layout) {
  return box.x >= PAGE_PAD - 1e-6
    && box.x + box.w <= W - PAGE_PAD + 1e-6
    && box.top >= PAGE_PAD - 1e-6
    && box.bottom <= layout.H - PAGE_PAD + 1e-6;
}

function placeCaption(layout, stage, boxes) {
  const box = captionBoxAt(stage.cx, stage.bbox.y + stage.bbox.h + CAPTION_GAP);
  if (!captionInsideCard(box, layout)) return null;
  if (!rectClearOfBoxes(box.x, box.top, box.w, box.h, boxes, CAPTION_CLEAR)) return null;
  return box;
}

function stageCandidate(cx, cy, rx, layout, boxes, requireCaption) {
  const ry = rx * GALAXY_FLAT;
  const { hw, hh } = ellipseHalfExtents(rx, ry, GALAXY_TILT);
  if (cx - hw < STAGE_EDGE || cx + hw > W - STAGE_EDGE) return null;
  if (cy - hh < STAGE_EDGE || cy + hh > layout.H - STAGE_EDGE) return null;
  if (!ellipseClearOfBoxes(cx, cy, rx, ry, GALAXY_TILT, boxes, STAGE_TEXT_GUTTER)) return null;
  let capBox = null;
  if (requireCaption) {
    capBox = captionBoxAt(cx, cy + hh + CAPTION_GAP);
    if (!captionInsideCard(capBox, layout)) return null;
    if (!rectClearOfBoxes(capBox.x, capBox.top, capBox.w, capBox.h, boxes, CAPTION_CLEAR)) return null;
  }
  return { cx, cy, rx, ry, hw, hh, capBox };
}

function findStage(layout, flags) {
  // Balance rule: the stage centre is the vertical midpoint of the text block.
  const cy = layout.textMidY;
  const boxes = [...layout.textBoxes, ...(flags.STATS ? [statsBoxFor(layout)] : [])];
  const targetX = W * 0.72;

  const trySearch = (minRx, maxRx, requireCaption) => {
    for (let rx = maxRx; rx >= minRx; rx -= 1) {
      let best = null;
      let bestD = Infinity;
      for (let cx = STAGE_GRID; cx <= W - STAGE_GRID; cx += STAGE_GRID) {
        const cand = stageCandidate(cx, cy, rx, layout, boxes, requireCaption);
        if (!cand) continue;
        const d = Math.abs(cx - targetX);
        if (d < bestD - 1e-9) { bestD = d; best = cand; }
      }
      if (best) return best;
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
    target: { x: targetX, y: cy },
    textMidY: layout.textMidY,
    textTop: layout.textTop,
    textBottom: layout.textBottom,
    fallback,
    searchClear: STAGE_TEXT_GUTTER,
  };
  let captionBox = null;
  if (flags.CAPTION && !fallback) {
    captionBox = captionFromSearch ? found.capBox : placeCaption(layout, stage, boxes);
  }
  stage.captionBox = captionBox;
  stage.boxes = boxes;
  stage.paddedBoxes = boxes;
  return stage;
}

function generateRoleStars(stage, layout) {
  const n = layout.rows.length;
  const R = clamp(stage.rx * 0.042, 0.6, 6.2);
  return layout.rows.map((row, i) => {
    const rho = n === 1 ? stage.rx * 0.6 : stage.rx * (0.35 + (0.5 * i) / (n - 1));
    const arm = i % 2;
    const theta = Math.log(rho / (stage.rx * ARM_R0_FRAC)) / ARM_B;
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
    // The keyframe translate values are the unchanged baseline constants so
    // the @keyframes stay byte-identical even as the stage size changes.
    const tx = SHOOT_TX;
    const ty = SHOOT_TY;
    lines.push(`.ls-shoot1{opacity:0;animation:ls-shoot1 29s linear infinite}`);
    lines.push(`@keyframes ls-shoot1{0%,88%{opacity:0;transform:translate(${n2(-tx)}px,${n2(-ty)}px)}89%{opacity:.9;transform:translate(0px,0px)}92%{opacity:.5;transform:translate(${n2(tx)}px,${n2(ty)}px)}92.1%,100%{opacity:0;transform:translate(${n2(tx)}px,${n2(ty)}px)}}`);
    lines.push(`.ls-shoot2{opacity:0;animation:ls-shoot2 47s linear infinite}`);
    lines.push(`@keyframes ls-shoot2{0%,93%{opacity:0;transform:translate(${n2(-tx)}px,${n2(-ty)}px)}94%{opacity:.9;transform:translate(0px,0px)}95.5%{opacity:.5;transform:translate(${n2(tx)}px,${n2(ty)}px)}95.6%,100%{opacity:0;transform:translate(${n2(tx)}px,${n2(ty)}px)}}`);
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

function roleLineRuns(line) {
  const runs = [];
  for (const token of line) {
    const className = token.kind === "role" ? "ls-role-text" : "ls-period";
    const last = runs[runs.length - 1];
    if (last && last.className === className && last.size === token.size && last.weight === token.weight && last.fill === token.fill) {
      last.text += token.text;
    } else {
      runs.push({ ...token, className });
    }
  }
  return runs;
}

function buildSvg(layout, sky, stage, galaxy, roleStars, planet, shooting, flags) {
  const { H } = layout;
  const centerY = H * 0.45;
  const defs = [];

  defs.push(`<linearGradient id="ls-bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.bg0}"/><stop offset="1" stop-color="${C.bg1}"/></linearGradient>`);
  defs.push(`<linearGradient id="ls-border" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="${W}" y2="${H}"><stop offset="0" stop-color="${C.blue}"/><stop offset="1" stop-color="${C.violet}"/></linearGradient>`);
  defs.push(`<clipPath id="ls-card-clip"><rect x="0.75" y="0.75" width="${n2(W - 1.5)}" height="${n2(H - 1.5)}" rx="20"/></clipPath>`);
  defs.push(`<linearGradient id="ls-milky-grad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.milky}" stop-opacity="0"/><stop offset=".5" stop-color="${C.milky}" stop-opacity=".09"/><stop offset="1" stop-color="${C.milky}" stop-opacity="0"/></linearGradient>`);
  defs.push(`<radialGradient id="ls-core-grad" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#FFF8E0" stop-opacity=".95"/><stop offset=".42" stop-color="#FFE7B0" stop-opacity=".6"/><stop offset="1" stop-color="#FFC878" stop-opacity="0"/></radialGradient>`);
  defs.push(`<radialGradient id="ls-vignette" cx=".5" cy=".5" r=".72"><stop offset=".55" stop-color="${C.bg0}" stop-opacity="0"/><stop offset="1" stop-color="${C.bg0}" stop-opacity="${n2(VIGNETTE_PEAK)}"/></radialGradient>`);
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
    row.orgLines.forEach((line, k) => {
      parts.push(`<text class="ls-org ls-t" data-entry="${i}" data-field="org" data-line="${k}" data-source="${esc(e.source)}" x="${TEXT_X}" y="${n2(row.orgLineYs[k])}" font-size="20" font-weight="700" fill="${C.ink}">${esc(line)}</text>`);
    });
    if (row.roleLineTokens.length) {
      const roleClass = e.role ? "ls-role" : "ls-period";
      const field = e.role ? "role" : "period";
      row.roleLineTokens.forEach((ln, k) => {
        const runs = roleLineRuns(ln);
        const fill = runs[0] ? runs[0].fill : p.text;
        const spans = runs.map((run) =>
          `<tspan class="${run.className}" font-size="${run.size}" font-weight="${run.weight}" fill="${run.fill}">${esc(run.text)}</tspan>`
        ).join("");
        parts.push(`<text class="${roleClass} ls-t" data-entry="${i}" data-field="${field}" data-line="${k}" x="${TEXT_X}" y="${n2(row.roleLineYs[k])}" fill="${fill}">${spans}</text>`);
      });
    }
    row.descLines.forEach((line, k) => {
      parts.push(`<text class="ls-desc ls-t" data-entry="${i}" data-field="desc" data-line="${k}" x="${TEXT_X}" y="${n2(row.descYs[k])}" font-size="14" font-weight="500" fill="${C.muted}">${esc(line)}</text>`);
    });
    return parts.join("\n");
  }).join("\n");

  // ── Baked face-on galaxy + vector ring / stars / constellation ─────────────
  const discTransform = `translate(${n2(stage.cx)} ${n2(stage.cy)}) rotate(${GALAXY_TILT_DEG}) scale(1 ${n2(GALAXY_FLAT)}) scale(${n2(galaxy.scale)})`;
  const bakeHref = `data:${GALAXY_ART.type};base64,${GALAXY_ART.base64}`;
  const gParts = [];
  gParts.push(`<g class="ls-disc" transform="${discTransform}"><image class="ls-bake" x="${-GALAXY_ART_HALF}" y="${-GALAXY_ART_HALF}" width="${GALAXY_ART_SIZE}" height="${GALAXY_ART_SIZE}" preserveAspectRatio="xMidYMid meet" href="${bakeHref}"/></g>`);
  gParts.push(`<g class="ls-core"><ellipse cx="${n2(galaxy.core.x)}" cy="${n2(galaxy.core.y)}" rx="${n2(galaxy.core.rx)}" ry="${n2(galaxy.core.ry)}" transform="rotate(${n2(galaxy.core.rot)} ${n2(galaxy.core.x)} ${n2(galaxy.core.y)})" fill="url(#ls-core-grad)"/><circle cx="${n2(galaxy.core.x)}" cy="${n2(galaxy.core.y)}" r="2.2" fill="#FFF8E0"/></g>`);
  if (flags.LENS && galaxy.lens.h > 0 && galaxy.lens.v > 0) {
    const lx = galaxy.lens.x;
    const ly = galaxy.lens.y;
    gParts.push(`<g class="ls-lens" opacity=".3" stroke="#FFF3D6" stroke-width="1.2" stroke-linecap="round"><line x1="${n2(lx - galaxy.lens.h)}" y1="${n2(ly)}" x2="${n2(lx + galaxy.lens.h)}" y2="${n2(ly)}"/><line x1="${n2(lx)}" y1="${n2(ly - galaxy.lens.v)}" x2="${n2(lx)}" y2="${n2(ly + galaxy.lens.v)}"/></g>`);
  }
  galaxy.armPulses.forEach((ap, idx) => {
    gParts.push(`<path class="ls-arm${idx === 1 ? " ls-arm-b" : ""}" d="${polyPath(ap.pts)}" pathLength="1" stroke="#FFF3D6" stroke-opacity=".65" stroke-width="1.6" stroke-linecap="round"/>`);
  });
  gParts.push(`<g class="ls-ring-dots">\n${galaxy.ring.map((d) =>
    `<circle class="ls-dotring" cx="${n2(d.x)}" cy="${n2(d.y)}" r="${n2(d.r)}" fill="${d.color}" opacity="${n2(d.opacity)}"/>`
  ).join("\n")}\n</g>`);
  const constellationD = polyPath(galaxy.constellation.map((p) => [p.x, p.y]));
  gParts.push(`<path class="ls-constellation" d="${constellationD}" fill="none" stroke="#CFE0FF" stroke-opacity=".35" stroke-width="1" stroke-linecap="round" stroke-linejoin="round"/>`);
  gParts.push(`<g class="ls-constellation-nodes">\n${galaxy.constellation.map((p, i) =>
    `<circle class="ls-node ls-tw${1 + (i % 3)}" data-node="${i}" cx="${n2(p.x)}" cy="${n2(p.y)}" r="1.35" fill="#EAF0FF" opacity=".85"/>`
  ).join("\n")}\n</g>`);
  gParts.push(`<g class="ls-bright-stars">\n${galaxy.brightStars.map((s) =>
    `<path class="ls-bright ${s.twClass}" data-index="${s.index}" data-kind="bright" data-spikes="4" d="${starPath(s.x, s.y, s.R, s.inner)}" fill="${s.hue}" opacity="1"/>`
  ).join("\n")}\n</g>`);
  const galaxyMarkup = `<g class="ls-galaxy" data-seed="${esc(galaxy.seed)}" data-cx="${n2(stage.cx)}" data-cy="${n2(stage.cy)}" data-rx="${n2(stage.rx)}" data-ry="${n2(stage.ry)}" data-arms="2" data-ring-dots="${galaxy.counts.ringDots}" data-bright-stars="${galaxy.counts.brightStars}" data-constellation-nodes="${galaxy.counts.constellationNodes}" data-bake="webp" data-bake-bytes="${GALAXY_ART.bytes}" data-bake-sha256="${GALAXY_ART.sha256}" data-companion-area="${GALAXY_ART.companionAreaRatio}" data-fallback="${stage.fallback}">\n${gParts.join("\n")}\n</g>`;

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
    const sb = statsBoxFor(layout);
    stageTextMarkup += `${stageTextMarkup ? "\n" : ""}<text class="ls-stats ls-t" data-field="stats" x="${TEXT_X}" y="${n2(sb.y)}" font-size="14" font-weight="500" fill="${C.muted}">${esc(statsTextFor(layout))}</text>`;
  }
  const stageText = stageTextMarkup ? `<g class="ls-stage-text">\n${stageTextMarkup}\n</g>` : "";

  const alt = altText(layout.entries, layout.shown, layout.fullList);
  const title = "Leadership & Community";
  const css = buildCss(layout, stage, galaxy, roleStars, planet, shooting, flags);
  const stageArtMarkup = `<g class="ls-stage-art" clip-path="url(#ls-card-clip)">\n${galaxyMarkup}\n${roleMarkup}\n${planetMarkup}\n${shootMarkup}\n</g>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="ls-title ls-desc" font-family="${esc(FONT_STACK)}" data-entry-count="${layout.shown.length}" data-total-entries="${layout.entries.length}" data-full-list="${layout.fullList}" data-stage-cx="${n2(stage.cx)}" data-stage-cy="${n2(stage.cy)}" data-stage-rx="${n2(stage.rx)}" data-stage-ry="${n2(stage.ry)}" data-stage-clear="${STAGE_CLEAR}" data-stage-fallback="${stage.fallback}" data-galaxy-bake="webp" data-galaxy-bytes="${GALAXY_ART.bytes}">
<title id="ls-title">${esc(title)}</title>
<desc id="ls-desc">${esc(alt)}</desc>
<style>${css}</style>
<defs>
${defs.join("\n")}
</defs>
<g clip-path="url(#ls-card-clip)">
<rect x="0" y="0" width="${W}" height="${n2(H)}" fill="url(#ls-bg)"/>
<g class="ls-milky" transform="rotate(${MILKY_TILT} ${W / 2} ${n2(centerY)})"><rect x="${W / 2 - 520}" y="${n2(centerY - 70)}" width="1040" height="140" fill="url(#ls-milky-grad)"/></g>
<rect class="ls-vignette" x="0" y="0" width="${W}" height="${n2(H)}" fill="url(#ls-vignette)"/>
<g class="ls-stars">
${starMarkup}
</g>
${stageArtMarkup}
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
  const stage = findStage(layout, flags);
  const sky = generateSky(layout, stage);
  const roleStars = flags.ROLE_STARS ? generateRoleStars(stage, layout) : [];
  const galaxy = generateGalaxy(stage, { avoid: roleStars });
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

function entryLineNodes(tree, className, entry, field = null) {
  return findAll(tree, (el) => el.name === "text"
    && hasClass(el, className)
    && el.attrs["data-entry"] === String(entry)
    && (field === null || el.attrs["data-field"] === field))
    .sort((a, b) => Number(a.attrs["data-line"] || 0) - Number(b.attrs["data-line"] || 0));
}

function entryTextJoined(tree, className, entry) {
  return normalizeSpace(entryLineNodes(tree, className, entry).map(elementText).join(" "));
}

function entryRoleJoined(tree, entry) {
  const nodes = entryLineNodes(tree, "ls-role", entry);
  const chunks = nodes.map((el) => el.children
    .filter((c) => c.name === "tspan" && hasClass(c, "ls-role-text"))
    .map((c) => unesc(c.text))
    .join(""));
  return normalizeSpace(chunks.join(" "));
}

function entryPeriodJoined(tree, entry) {
  const nodes = findAll(tree, (el) => el.name === "text"
    && (hasClass(el, "ls-role") || hasClass(el, "ls-period"))
    && el.attrs["data-entry"] === String(entry))
    .sort((a, b) => Number(a.attrs["data-line"] || 0) - Number(b.attrs["data-line"] || 0));
  const chunks = [];
  for (const el of nodes) {
    const spans = el.children.filter((c) => c.name === "tspan" && hasClass(c, "ls-period"));
    if (spans.length) chunks.push(spans.map((c) => unesc(c.text)).join(""));
    else if (hasClass(el, "ls-period")) chunks.push(elementText(el));
  }
  return normalizeSpace(chunks.join(" ").replace(/·/g, " "));
}

function guardSourceOfTruth(built) {
  const tree = parseTree(built.svg);
  const shown = built.shown;
  for (const e of built.entries) {
    assert(e.confirmed === true, `unconfirmed entry "${e.org}"`);
  }
  for (let i = 0; i < shown.length; i += 1) {
    const e = shown[i];
    const orgEls = entryLineNodes(tree, "ls-org", i);
    assert(orgEls.length >= 1, `missing org text for entry ${i}`);
    for (const orgEl of orgEls) assert(orgEl.attrs["data-source"] === e.source, `source mismatch for "${e.org}"`);
    const orgText = normalizeSpace(orgEls.map(elementText).join(" "));
    assert(orgText === normalizeSpace(e.org), `org mismatch for "${e.org}": got "${orgText}"`);

    const roleEls = entryLineNodes(tree, "ls-role", i);
    const roleText = entryRoleJoined(tree, i);
    if (e.role) {
      assert(roleEls.length >= 1, `missing role for "${e.org}"`);
      assert(roleText === normalizeSpace(e.role), `role mismatch for "${e.org}": got "${roleText}"`);
    } else {
      assert(roleEls.length === 0, `unexpected role for "${e.org}"`);
    }

    const periodEls = findAll(tree, (el) => el.name === "text"
      && (hasClass(el, "ls-period") || el.children.some((c) => c.name === "tspan" && hasClass(c, "ls-period")))
      && el.attrs["data-entry"] === String(i));
    const periodText = entryPeriodJoined(tree, i);
    if (e.period) {
      assert(periodEls.length >= 1, `missing period for "${e.org}"`);
      assert(periodText === normalizeSpace(e.period), `period mismatch for "${e.org}": got "${periodText}"`);
    } else {
      assert(periodEls.length === 0 && periodText === "", `unexpected period for "${e.org}"`);
    }

    const descText = entryTextJoined(tree, "ls-desc", i);
    if (e.desc) {
      const descEls = entryLineNodes(tree, "ls-desc", i);
      assert(descEls.length >= 1, `missing description for "${e.org}"`);
      assert(descText === normalizeSpace(e.desc), `description mismatch for "${e.org}": got "${descText}"`);
    } else {
      assert(entryLineNodes(tree, "ls-desc", i).length === 0, `unexpected description for "${e.org}"`);
    }
  }
  const orgEls = findAll(tree, (el) => el.name === "text" && hasClass(el, "ls-org"));
  assert(new Set(orgEls.map((el) => el.attrs["data-entry"])).size === shown.length, "unexpected extra org text");
  const root = tree.children.find((c) => c.name === "svg");
  assert(root && Number(root.attrs["data-total-entries"]) === built.entries.length, "total entry count mismatch");
  assert(Number(root.attrs["data-entry-count"]) === shown.length, "shown entry count mismatch");
  return `${shown.length}/${built.entries.length} entries match data/leadership.json exactly; all confirmed; wrapped lines rejoin to full text`;
}

function guardNothingMissing(built) {
  const tree = parseTree(built.svg);
  assert(!REMOVED_ORG_RE.test(built.svg), "Microsoft Student Society must be absent");
  for (const e of built.entries) {
    for (const value of [e.org, e.role, e.period, e.desc]) {
      if (value !== undefined) assert(!REMOVED_ORG_RE.test(value), `removed Microsoft Student Society text found in "${e.org}"`);
    }
  }
  const orgEntries = new Set(findAll(tree, (el) => el.name === "text" && hasClass(el, "ls-org")).map((el) => el.attrs["data-entry"]));
  const orgTexts = [...orgEntries].map((i) => entryTextJoined(tree, "ls-org", i));
  for (const e of built.shown) assert(orgTexts.includes(normalizeSpace(e.org)), `kept entry "${e.org}" is missing from SVG`);
  for (const e of built.entries.slice(MAX_ENTRIES)) assert(!orgTexts.includes(normalizeSpace(e.org)), `capped entry "${e.org}" should not be drawn`);
  assert(orgEntries.size === built.shown.length, "unexpected extra org text");
  return `Microsoft Student Society absent; ${built.shown.length} kept entries present${built.fullList ? "; older entries capped" : ""}`;
}

function guardGeometrySpecs(built) {
  const { layout } = built;
  const tree = parseTree(built.svg);
  const root = tree.children.find((c) => c.name === "svg");
  assert(root, "no <svg> root");
  assert(root.attrs["font-family"] === FONT_STACK, "root <svg> must carry the system font-family stack");
  assert(root.attrs.viewBox === `0 0 ${W} ${layout.H}`, `viewBox is ${root.attrs.viewBox}, expected 0 0 ${W} ${layout.H}`);
  assert(Number(root.attrs.width) === W, "width must be 760");
  assert(Number(root.attrs.height) === layout.H, "height mismatch");
  assert(root.attrs["data-stage-clear"] === String(STAGE_CLEAR), "stage clearance attribute mismatch");
  const expectedH = CANVAS_PAD + layout.rows.reduce((sum, row) => sum + row.pitch, 0);
  assert(Math.abs(layout.H - expectedH) < 1e-6, "canvas height must be 56 + sum of pitches");
  assert(ROW_TOP_PAD === CANVAS_PAD - ROW_TOP_PAD, "top padding must equal bottom padding");

  let expectedTop = ROW_TOP_PAD;
  layout.rows.forEach((row, i) => {
    assert(row.pitch % 2 === 0, `row ${i} pitch must be even`);
    assert(Math.abs(row.yTop - expectedTop) < 1e-6, `row ${i} y position mismatch`);
    const roleStartY = row.yTop + ORG_OFFSET + ORG_LINE_PITCH * row.orgLines.length;
    const descStartY = roleStartY + ROLE_LINE_PITCH * Math.max(1, row.roleLineTokens.length);
    assert(row.orgLineYs.length === row.orgLines.length && row.orgLineYs.length >= 1, `row ${i} org line count mismatch`);
    row.orgLineYs.forEach((y, k) => {
      assert(Math.abs(y - (row.yTop + ORG_OFFSET + k * ORG_LINE_PITCH)) < 1e-6, `row ${i} org line ${k} baseline mismatch`);
      assert(isEven(y), `row ${i} org line ${k} baseline ${y} must be a multiple of 2`);
    });
    assert(Math.abs(row.roleY - roleStartY) < 1e-6, `row ${i} role baseline mismatch`);
    row.roleLineYs.forEach((y, k) => {
      assert(Math.abs(y - (roleStartY + k * ROLE_LINE_PITCH)) < 1e-6, `row ${i} role line ${k} baseline mismatch`);
      assert(isEven(y), `row ${i} role line ${k} baseline ${y} must be a multiple of 2`);
    });
    assert(Math.abs(row.descStartY - descStartY) < 1e-6, `row ${i} desc start mismatch`);
    row.descYs.forEach((y, k) => {
      assert(Math.abs(y - (descStartY + k * DESC_LINE_PITCH)) < 1e-6, `row ${i} desc line ${k} baseline mismatch`);
      assert(isEven(y), `row ${i} desc line ${k} baseline ${y} must be a multiple of 2`);
    });
    const lastBaseline = row.descYs.length
      ? row.descYs[row.descYs.length - 1]
      : row.roleLineYs.length
        ? row.roleLineYs[row.roleLineYs.length - 1]
        : row.orgLineYs[row.orgLineYs.length - 1];
    assert(Math.abs(row.pitch - Math.max(BASE_PITCH, (lastBaseline - row.yTop) + ROW_BOTTOM_GAP)) < 1e-6, `row ${i} pitch formula mismatch`);
    assert(Math.abs(row.starY - (row.orgY - STAR_CENTER_DROP)) < 1e-6, `row ${i} bullet centre must be baseline - 0.32*20`);
    expectedTop += row.pitch;
  });
  assert(Math.abs(expectedTop - (layout.H - ROW_TOP_PAD)) < 1e-6, "bottom padding must equal top padding");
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
    const orgEls = entryLineNodes(tree, "ls-org", i);
    assert(orgEls.length === row.orgLines.length, `org line count mismatch for "${e.org}"`);
    orgEls.forEach((org, k) => {
      assert(Number(org.attrs.x) === TEXT_X && org.attrs.y === n2(row.orgLineYs[k]), `org line ${k} position mismatch for "${e.org}"`);
      assert(Number(org.attrs["font-size"]) === 20 && org.attrs["font-weight"] === "700" && org.attrs.fill === C.ink, `org style mismatch for "${e.org}"`);
      assert(org.attrs["data-source"] === e.source && Number(org.attrs["data-line"]) === k, `org metadata mismatch for "${e.org}"`);
      const w = textWidth(elementText(org), 20);
      assert(w <= MAX_TEXT_W + 1e-6, `org line "${elementText(org)}" exceeds column budget`);
      assert(elementText(org) === row.orgLines[k], `org line ${k} content mismatch for "${e.org}"`);
    });

    if (e.role || e.period) {
      const field = e.role ? "role" : "period";
      const cls = e.role ? "ls-role" : "ls-period";
      const roleEls = entryLineNodes(tree, cls, i);
      assert(roleEls.length === row.roleLineTokens.length, `role/period line count mismatch for "${e.org}"`);
      roleEls.forEach((el, k) => {
        assert(Number(el.attrs.x) === TEXT_X && el.attrs.y === n2(row.roleLineYs[k]), `role line ${k} position mismatch for "${e.org}"`);
        assert(el.attrs["data-field"] === field && Number(el.attrs["data-line"]) === k, `role line ${k} metadata mismatch for "${e.org}"`);
        const spans = el.children.filter((c) => c.name === "tspan");
        assert(spans.length > 0, `role line ${k} has no tspan runs for "${e.org}"`);
        for (const span of spans) {
          if (hasClass(span, "ls-role-text")) {
            assert(Number(span.attrs["font-size"]) === 16 && span.attrs["font-weight"] === "600" && span.attrs.fill === p.text, `role tspan style mismatch for "${e.org}"`);
          } else if (hasClass(span, "ls-period")) {
            assert(Number(span.attrs["font-size"]) === 14 && span.attrs["font-weight"] === "500" && span.attrs.fill === C.muted, `period tspan style mismatch for "${e.org}"`);
          } else {
            assert(false, `unexpected tspan class on "${e.org}" role line`);
          }
        }
        const lineTextW = spans.reduce((sum, span) => sum + textWidth(unesc(span.text), Number(span.attrs["font-size"])), 0);
        assert(lineTextW <= MAX_TEXT_W + 1e-6, `role line "${spans.map((span) => unesc(span.text)).join("")}" exceeds column budget`);
        assert(Math.abs(lineTextW - row.roleLineWidths[k]) < 0.05, `role line width mismatch for "${e.org}"`);
        const expected = row.roleLineTokens[k].map((t) => t.text).join("");
        const actual = spans.map((span) => unesc(span.text)).join("");
        assert(actual === expected, `role line ${k} content mismatch for "${e.org}"`);
      });
    } else {
      assert(entryLineNodes(tree, "ls-role", i).length === 0 && entryLineNodes(tree, "ls-period", i).length === 0, `unexpected role line for "${e.org}"`);
    }

    const descEls = entryLineNodes(tree, "ls-desc", i);
    assert(descEls.length === row.descLines.length, `description line count mismatch for "${e.org}"`);
    descEls.forEach((el, k) => {
      assert(Number(el.attrs.x) === TEXT_X && el.attrs.y === n2(row.descYs[k]), `description position mismatch for "${e.org}" line ${k}`);
      assert(Number(el.attrs["font-size"]) === 14 && el.attrs["font-weight"] === "500" && el.attrs.fill === C.muted, `description style mismatch for "${e.org}" line ${k}`);
      assert(elementText(el) === row.descLines[k], `description content mismatch for "${e.org}" line ${k}`);
      const w = textWidth(elementText(el), 14);
      assert(w <= MAX_TEXT_W + 1e-6, `description line "${elementText(el)}" exceeds column budget`);
    });
  });

  const allText = findAll(tree, (el) => el.name === "text");
  for (const el of allText) {
    assert(!hasClass(el, "ls-legend"), "legend is not allowed");
    const y = Number(el.attrs.y);
    assert(isEven(y), `text "${elementText(el)}" baseline y=${el.attrs.y} is not a multiple of 2`);
    assert(el.attrs["dominant-baseline"] === undefined, "dominant-baseline is forbidden");
    for (const run of parseTextRuns(el)) {
      assert(run.size >= MIN_TEXT, `text "${run.text}" below 14 units`);
      assert(TEXT_FILLS.has(run.fill), `text "${run.text}" uses disallowed fill ${run.fill}`);
    }
  }
  assert(!/dominant-baseline/i.test(extractCss(built.svg)), "dominant-baseline is forbidden in CSS");
  return `height ${layout.H}=56+Σpitch (equal 28px top/bottom padding), all baselines even, bullet centres = baseline − 6.4, root font-family set, ${layout.rows.length} row(s), wrapped lines within 476px`;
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
    assert(box.x >= (isExtra ? PAGE_PAD : TEXT_LEFT), `text "${box.text}" starts at x=${box.x} left of ${isExtra ? PAGE_PAD : TEXT_LEFT}`);
    assert(box.x + box.w <= (isExtra ? W - PAGE_PAD : TEXT_RIGHT) + 1e-6, `text "${box.text}" ends at x=${(box.x + box.w).toFixed(1)} beyond ${isExtra ? W - PAGE_PAD : TEXT_RIGHT}`);
    assert(box.top >= PAGE_PAD - 1e-6 && box.bottom <= layout.H - PAGE_PAD + 1e-6, `text "${box.text}" leaves the 24px card padding`);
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
  const entryTextEls = findAll(tree, (el) => el.name === "text" && (el.attrs["data-entry"] !== undefined));
  for (const el of entryTextEls) {
    assert(Number(el.attrs.x) === TEXT_X, `text "${elementText(el)}" must share the one column x=${TEXT_X}`);
    const w = parseTextRuns(el).reduce((sum, run) => sum + textWidth(run.text, run.size), 0);
    assert(w <= MAX_TEXT_W + 1e-6, `text "${elementText(el)}" exceeds the column budget ${MAX_TEXT_W}`);
  }
  for (const row of layout.rows) {
    const left = SPINE_X - HALO_R;
    const right = SPINE_X + HALO_R;
    assert(left >= PAGE_PAD - 1e-6, "entry halo leaves the 24px card padding");
    assert(right <= TEXT_X, "entry halo intrudes into the text column");
    assert(SPINE_X - RING_R * 2.3 >= PAGE_PAD - 1e-6, "ring ping leaves the 24px card padding");
  }
  for (const s of [...built.sky.stars, ...built.sky.cross]) {
    for (const box of boxes) {
      const field = box.el.attrs["data-field"];
      if (field === "caption" || field === "stats") continue;
      assert(!(s.x > box.x - STAR_PAD && s.x < box.x + box.w + STAR_PAD && s.y > box.top - STAR_PAD && s.y < box.bottom + STAR_PAD),
        `background star at (${s.x.toFixed(1)}, ${s.y.toFixed(1)}) is inside text padding`);
    }
  }
  return `${boxes.length} text boxes clear of each other and stars; all within 24px card padding, column x=${TEXT_X} and budget ${MAX_TEXT_W}; halo/ring stay in the gutter`;
}
function guardSkySpecs(built) {
  const { layout, sky, stage } = built;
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
    assert(isFreePoint(s.x, s.y, 0, layout, stage, STAR_PAD), `background star at (${s.x.toFixed(1)}, ${s.y.toFixed(1)}) intrudes on text, spine star or stage`);
  }
  for (const row of layout.rows) {
    for (const s of [...sky.stars, ...sky.cross]) {
      assert(Math.hypot(s.x - SPINE_X, s.y - row.starY) >= HALO_R + STAR_PAD, "background star too close to a spine star");
    }
  }
  const vignette = findFirst(tree, (el) => el.name === "rect" && hasClass(el, "ls-vignette"));
  assert(vignette && vignette.attrs.fill === "url(#ls-vignette)", "gentle navy vignette missing");
  const vg = findFirst(tree, (el) => el.name === "radialGradient" && el.attrs.id === "ls-vignette");
  assert(vg && vg.children.some((s) => s.attrs["stop-color"] === C.bg0 && Number(s.attrs["stop-opacity"]) === 0)
    && vg.children.some((s) => s.attrs["stop-color"] === C.bg0 && Math.abs(Number(s.attrs["stop-opacity"]) - VIGNETTE_PEAK) < 0.01),
    "vignette must fade from transparent to gentle navy (38%)");
  return `Milky Way -16° at ${Math.round(MILKY_PEAK * 100)}%, ${sky.stars.length} stars in 3 tiers + ${sky.cross.length} cross-spiked, vignette ${Math.round(VIGNETTE_PEAK * 100)}%, all clear of text/spine/stage by 6+`;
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
  assert(root, "no <svg> root");

  // ── Stage geometry and balance ───────────────────────────────────────────
  assert(Number(root.attrs["data-stage-cx"]) === rnd(stage.cx, 2) && Number(root.attrs["data-stage-cy"]) === rnd(stage.cy, 2), "stage centre attributes mismatch");
  assert(Number(root.attrs["data-stage-rx"]) === rnd(stage.rx, 2) && Number(root.attrs["data-stage-ry"]) === rnd(stage.ry, 2), "stage radii attributes mismatch");
  assert(root.attrs["data-stage-fallback"] === String(stage.fallback), "stage fallback attribute mismatch");
  if (stage.fallback) {
    assert(stage.rx < RX_MIN, `fallback stage rx ${stage.rx} must be smaller than ${RX_MIN}`);
  } else {
    assert(stage.rx >= RX_MIN && stage.rx <= RX_MAX, `stage rx ${stage.rx} outside ${RX_MIN}..${RX_MAX}`);
  }
  assert(Math.abs(stage.ry / stage.rx - GALAXY_FLAT) < 1e-9, "galaxy ry must be 0.55 rx");
  assert(Math.abs(stage.tiltDeg - GALAXY_TILT_DEG) < 1e-9, "galaxy tilt must be -20°");
  assert(Math.abs(stage.cy - layout.textMidY) < 0.01, `stage cy ${stage.cy} must equal the text-block midpoint ${layout.textMidY}`);
  assert(stage.bbox.x >= STAGE_EDGE - 1e-6 && stage.bbox.y >= STAGE_EDGE - 1e-6 && stage.bbox.x + stage.bbox.w <= W - STAGE_EDGE + 1e-6 && stage.bbox.y + stage.bbox.h <= layout.H - STAGE_EDGE + 1e-6, "galaxy stage too close to card edge");
  assert(ellipseClearOfBoxes(stage.cx, stage.cy, stage.rx, stage.ry, stage.tilt, boxes, STAGE_TEXT_GUTTER), "galaxy ellipse overlaps a text box inside the 24px gutter");
  assert(ellipseClearOfBoxes(stage.cx, stage.cy, stage.rx, stage.ry, stage.tilt, layout.textBoxes, STAGE_TEXT_GUTTER), "galaxy ellipse overlaps an entry text box inside the 24px gutter");

  // The stage must be the largest empty ellipse at the balanced cy.
  const searchBoxes = [...layout.textBoxes, ...(flags.STATS ? [statsBoxFor(layout)] : [])];
  const tryLarger = (minRx, maxRx, requireCaption) => {
    for (let rx = maxRx; rx >= minRx; rx -= 1) {
      for (let cx = STAGE_GRID; cx <= W - STAGE_GRID; cx += STAGE_GRID) {
        const cand = stageCandidate(cx, stage.cy, rx, layout, searchBoxes, requireCaption);
        if (cand) return { cx, rx };
      }
    }
    return null;
  };
  let larger = null;
  if (stage.captionBox) {
    larger = tryLarger(stage.rx + 1, RX_MAX, true);
  } else if (stage.fallback) {
    larger = tryLarger(RX_MIN, RX_MAX, false);
  } else {
    larger = tryLarger(stage.rx + 1, RX_MAX, false);
  }
  assert(!larger, `stage is not maximal: rx=${larger && larger.rx} fits at cx=${larger && larger.cx}`);

  // ── Baked face-on galaxy, mapped by translate/rotate/scale ────────────────
  const stageArt = findFirst(tree, (el) => el.name === "g" && hasClass(el, "ls-stage-art"));
  assert(stageArt && stageArt.attrs["clip-path"] === "url(#ls-card-clip)", "stage art must be clipped by the card rounded rect");
  const cardClip = findFirst(tree, (el) => el.name === "clipPath" && el.attrs.id === "ls-card-clip");
  const clipRect = cardClip && cardClip.children.find((c) => c.name === "rect");
  assert(clipRect && Number(clipRect.attrs.rx) === 20 && Number(clipRect.attrs.width) === W - 1.5, "card clip must be the rounded rect");
  const galaxyEl = findFirst(tree, (el) => el.name === "g" && hasClass(el, "ls-galaxy"));
  assert(galaxyEl && galaxyEl.parent === stageArt, "galaxy group missing/outside clipped stage art");
  assert(Number(galaxyEl.attrs["data-cx"]) === rnd(stage.cx, 2) && Number(galaxyEl.attrs["data-cy"]) === rnd(stage.cy, 2), "galaxy centre metadata mismatch");
  assert(Number(galaxyEl.attrs["data-rx"]) === rnd(stage.rx, 2) && Number(galaxyEl.attrs["data-ry"]) === rnd(stage.ry, 2), "galaxy radii metadata mismatch");
  assert(galaxyEl.attrs["data-seed"] === GALAXY_SEED && galaxyEl.attrs["data-arms"] === "2", "galaxy seed/arms metadata mismatch");
  assert(galaxyEl.attrs["data-ring-dots"] === String(RING_DOTS) && galaxyEl.attrs["data-bright-stars"] === String(galaxy.brightStars.length) && galaxyEl.attrs["data-constellation-nodes"] === String(CONSTELLATION_NODES), "galaxy vector layer metadata mismatch");
  assert(galaxyEl.attrs["data-bake"] === "webp" && Number(galaxyEl.attrs["data-bake-bytes"]) === GALAXY_ART.bytes && galaxyEl.attrs["data-bake-sha256"] === GALAXY_ART.sha256, "galaxy bake metadata mismatch");
  assert(Number(galaxyEl.attrs["data-companion-area"]) === GALAXY_ART.companionAreaRatio && GALAXY_ART.companionAreaRatio < 0.04, "companion galaxy must stay below 4% of the stage");

  assert(GALAXY_ART.type === "image/webp" && GALAXY_ART.width === 640 && GALAXY_ART.height === 640 && GALAXY_ART.seed === GALAXY_SEED, "baked galaxy module metadata mismatch");
  assert(GALAXY_ART.bytes >= 25 * 1024 && GALAXY_ART.bytes <= 45 * 1024, `baked galaxy is ${(GALAXY_ART.bytes / 1024).toFixed(1)} KB, expected 25-45 KB`);
  assert(Number.isFinite(GALAXY_ART.companionAreaRatio) && GALAXY_ART.companionAreaRatio < 0.04, "baked companion metadata must be below 4% of the stage");
  const bakeBytes = Buffer.from(GALAXY_ART.base64, "base64");
  assert(bakeBytes.length === GALAXY_ART.bytes, `baked base64 decodes to ${bakeBytes.length}, metadata says ${GALAXY_ART.bytes}`);
  assert(createHash("sha256").update(bakeBytes).digest("hex") === GALAXY_ART.sha256, "baked base64 sha256 mismatch");
  assert(bakeBytes.toString("ascii", 0, 4) === "RIFF" && bakeBytes.toString("ascii", 8, 12) === "WEBP", "baked galaxy is not a WebP");
  const hasAlphaChunk = bakeBytes.includes(Buffer.from("ALPH", "ascii"));
  const vp8xAlpha = bakeBytes.toString("ascii", 12, 16) === "VP8X" && (bakeBytes[20] & 0x10) !== 0;
  assert(hasAlphaChunk || vp8xAlpha, "baked WebP must carry transparency (ALPH chunk or VP8X alpha flag)");

  const discEl = galaxyEl.children.find((c) => c.name === "g" && hasClass(c, "ls-disc"));
  assert(discEl, "baked galaxy disc group missing inside galaxy");
  const expectedTransform = `translate(${n2(stage.cx)} ${n2(stage.cy)}) rotate(${GALAXY_TILT_DEG}) scale(1 ${n2(GALAXY_FLAT)}) scale(${n2(galaxy.scale)})`;
  assert(discEl.attrs.transform === expectedTransform, `disc transform mismatch: ${discEl.attrs.transform}`);
  const bakeEl = discEl.children.find((c) => c.name === "image" && hasClass(c, "ls-bake"));
  assert(bakeEl, "baked <image> missing inside disc group");
  assert(Number(bakeEl.attrs.x) === -GALAXY_ART_HALF && Number(bakeEl.attrs.y) === -GALAXY_ART_HALF && Number(bakeEl.attrs.width) === GALAXY_ART_SIZE && Number(bakeEl.attrs.height) === GALAXY_ART_SIZE, "baked image box must be 640x640 around (0,0)");
  assert(bakeEl.attrs.preserveAspectRatio === "xMidYMid meet", "baked image aspect ratio mismatch");
  const bakeHref = `data:${GALAXY_ART.type};base64,${GALAXY_ART.base64}`;
  assert(bakeEl.attrs.href === bakeHref, "baked <image> href must be the embedded data URI");
  assert(findAll(tree, (el) => el.name === "image").length === 1, "exactly one embedded baked image expected");
  assert(stageNormalizedRadius(stage, stage.cx, stage.cy) === 0, "galaxy centre must equal stage centre");

  // ── Core, lens and arm pulses (existing animated overlays) ────────────────
  const coreGrad = findFirst(tree, (el) => el.name === "radialGradient" && el.attrs.id === "ls-core-grad");
  assert(coreGrad && coreGrad.children.some((s) => s.attrs["stop-color"] === "#FFF8E0"), "core gradient #FFF8E0 missing");
  assert(coreGrad.children.some((s) => s.attrs["stop-color"] === "#FFE7B0"), "core gradient #FFE7B0 missing");
  assert(coreGrad.children[coreGrad.children.length - 1].attrs["stop-opacity"] === "0", "core gradient must fade to transparent");
  const coreEl = findFirst(galaxyEl, (el) => el.name === "g" && hasClass(el, "ls-core"));
  assert(coreEl, "galaxy core missing");
  const coreEllipse = coreEl.children.find((c) => c.name === "ellipse");
  assert(coreEllipse && coreEllipse.attrs.fill === "url(#ls-core-grad)", "core ellipse gradient missing");
  assert(Math.abs(Number(coreEllipse.attrs.rx) - rnd(stage.rx * 0.18, 2)) < 0.02, "core radius should be ~0.18 rx");
  assert(Math.abs(Number(coreEllipse.attrs.ry) - rnd(stage.rx * 0.18 * GALAXY_FLAT, 2)) < 0.02, "core flattening should match the disc");

  if (flags.LENS && galaxy.lens.h > 0 && galaxy.lens.v > 0) {
    const lens = findFirst(galaxyEl, (el) => el.name === "g" && hasClass(el, "ls-lens"));
    assert(lens && Math.abs(Number(lens.attrs.opacity) - 0.3) < 0.01, "lens glint must be 30% opacity");
    const lines = lens.children.filter((c) => c.name === "line");
    assert(lines.length === 2, "lens glint must have horizontal + vertical spikes");
    const lengths = lines.map((l) => Math.hypot(Number(l.attrs.x2) - Number(l.attrs.x1), Number(l.attrs.y2) - Number(l.attrs.y1)));
    assert(lengths.every((len) => len > 0 && len <= LENS_TOTAL + 1e-6), `lens glint spikes ${lengths.map((l) => l.toFixed(1)).join("/")} must stay within ${LENS_TOTAL}`);
    assert(Math.abs(lengths[0] - 2 * galaxy.lens.h) < 0.05 && Math.abs(lengths[1] - 2 * galaxy.lens.v) < 0.05, "lens spike lengths must match the computed lens bounds");
  } else {
    assert(!findFirst(galaxyEl, (el) => el.name === "g" && hasClass(el, "ls-lens")), "lens glint should be absent");
  }

  const armPulses = findAll(galaxyEl, (el) => el.name === "path" && hasClass(el, "ls-arm"));
  assert(armPulses.length === 2, "expected two arm pulse paths");
  assert(armPulses[1] && hasClass(armPulses[1], "ls-arm-b"), "second arm pulse needs ls-arm-b class");
  armPulses.forEach((p, idx) => {
    assert(p.attrs.pathlength === "1" || p.attrs.pathLength === "1", `arm pulse ${idx} missing pathLength=1`);
    assert(p.attrs.d === polyPath(galaxy.armPulses[idx].pts), `arm pulse ${idx} must follow the baked spiral spine`);
    const m = (p.attrs.d || "").match(/^M([-\d.]+) ([-\d.]+)/);
    assert(m, "arm pulse path format mismatch");
    const first = Math.hypot(Number(m[1]) - stage.cx, Number(m[2]) - stage.cy);
    const lastM = [...(p.attrs.d || "").matchAll(/[ML]([-\d.]+) ([-\d.]+)/g)].pop();
    const last = Math.hypot(Number(lastM[1]) - stage.cx, Number(lastM[2]) - stage.cy);
    assert(first > last, "arm pulse path must run rim to core");
  });

  // ── Vector dotted ring: ~64 tiny stars at 1.15x the arm extent ────────────
  const ringEls = findAll(galaxyEl, (el) => el.name === "circle" && hasClass(el, "ls-dotring"));
  assert(ringEls.length === RING_DOTS && galaxy.ring.length === RING_DOTS, `dotted ring must have ${RING_DOTS} dots`);
  const ringRadii = ringEls.map((el) => Number(el.attrs.r));
  assert(ringRadii.every((r) => r >= 0.6 - 1e-6 && r <= 1.4 + 1e-6), "ring dot radii must stay in .6..1.4");
  assert(Math.min(...ringRadii) <= 0.68 && Math.max(...ringRadii) >= 1.3, "ring dot sizes should span .6 to 1.4");
  const ringNorm = ringEls.map((el) => stageNormalizedRadius(stage, Number(el.attrs.cx), Number(el.attrs.cy)));
  assert(ringNorm.every((n) => n >= 0.89 && n <= 0.94), "ring dots must sit at ~92% of the stage ellipse");
  assert(Math.abs(Math.max(...ringNorm) - RING_SCALE) < 0.03 && Math.abs(Math.min(...ringNorm) - RING_SCALE) < 0.04, "ring should reach ~92% of the stage ellipse");
  assert(Math.abs(galaxy.ringR - stage.rx * ARM_EXTENT_FRACTION * RING_FACTOR) < 1e-9, "ring radius must be 1.15x the arm extent");
  ringEls.forEach((el, i) => {
    const d = galaxy.ring[i];
    assert(Math.abs(Number(el.attrs.cx) - rnd(d.x, 2)) < 0.02 && Math.abs(Number(el.attrs.cy) - rnd(d.y, 2)) < 0.02, `ring dot ${i} position mismatch`);
    assert(Number(el.attrs.r) === rnd(d.r, 2), `ring dot ${i} radius mismatch`);
  });

  // ── Bright 4-point stars: 5-6 in white, pink and pale blue, clear of text ─
  const brightEls = findAll(galaxyEl, (el) => el.name === "path" && hasClass(el, "ls-bright"));
  assert(brightEls.length >= 5 && brightEls.length <= 6 && brightEls.length === galaxy.brightStars.length, `expected 5-6 bright stars, found ${brightEls.length}`);
  const brightColours = new Set();
  brightEls.forEach((el, i) => {
    const s = galaxy.brightStars[i];
    assert(Number(el.attrs["data-index"]) === i && el.attrs["data-kind"] === "bright" && el.attrs["data-spikes"] === "4", `bright star ${i} metadata mismatch`);
    assert(hasClass(el, "ls-tw1") || hasClass(el, "ls-tw2") || hasClass(el, "ls-tw3"), `bright star ${i} must reuse ls-tw1/2/3`);
    assert(BRIGHT_STAR_COLORS.includes(el.attrs.fill), `bright star ${i} must be white, pink or pale blue`);
    brightColours.add(el.attrs.fill);
    assert(el.attrs.d === starPath(s.x, s.y, s.R, s.inner), `bright star ${i} spike path mismatch`);
    assert(s.inner <= s.R * 0.25, `bright star ${i} should have thin 4-point spikes`);
    assert(stageNormalizedRadius(stage, s.x, s.y) <= 1, `bright star ${i} must lie inside the stage ellipse`);
    assertClearOfEntryBoxes({ x: s.x - s.R, y: s.y - s.R, w: 2 * s.R, h: 2 * s.R }, boxes, STAGE_CLEAR, `bright star ${i}`);
  });
  assert(brightColours.size === 3, "bright stars must use white, pink and pale blue");

  // ── 7-node constellation at right, 35% opacity ────────────────────────────
  const constEl = findFirst(galaxyEl, (el) => el.name === "path" && hasClass(el, "ls-constellation"));
  assert(constEl && constEl.attrs.fill === "none" && Math.abs(Number(constEl.attrs["stroke-opacity"]) - 0.35) < 0.001, "constellation polyline must be 35% opacity");
  const constPts = (constEl.attrs.d.match(/[ML]\s*(-?[\d.]+)\s+(-?[\d.]+)/g) || []).map((seg) => {
    const m = seg.match(/(-?[\d.]+)\s+(-?[\d.]+)/);
    return [Number(m[1]), Number(m[2])];
  });
  assert(constPts.length === CONSTELLATION_NODES, `constellation must have ${CONSTELLATION_NODES} nodes`);
  const nodeEls = findAll(galaxyEl, (el) => el.name === "circle" && hasClass(el, "ls-node"));
  assert(nodeEls.length === CONSTELLATION_NODES && galaxy.constellation.length === CONSTELLATION_NODES, "constellation node dots mismatch");
  nodeEls.forEach((el, i) => {
    const p = galaxy.constellation[i];
    assert(Number(el.attrs.cx) === rnd(p.x, 2) && Number(el.attrs.cy) === rnd(p.y, 2), `constellation node ${i} position mismatch`);
    assert(Math.abs(constPts[i][0] - rnd(p.x, 2)) < 0.02 && Math.abs(constPts[i][1] - rnd(p.y, 2)) < 0.02, `constellation line ${i} must pass through its node`);
    assert(el.attrs["data-node"] === String(i) && (hasClass(el, "ls-tw1") || hasClass(el, "ls-tw2") || hasClass(el, "ls-tw3")), `constellation node ${i} metadata mismatch`);
    assert(p.x > stage.cx, `constellation node ${i} must sit on the right half of the stage`);
    assert(stageNormalizedRadius(stage, p.x, p.y) <= 1, `constellation node ${i} must lie inside the stage ellipse`);
  });

  // ── Role stars (existing feature) ─────────────────────────────────────────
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
      assertClearOfEntryBoxes({ x: rs.x - rs.haloR, y: rs.y - rs.haloR, w: rs.haloR * 2, h: rs.haloR * 2 }, boxes, STAGE_CLEAR, `role star ${i}`);
      assert(rs.x - rs.haloR >= STAGE_EDGE && rs.x + rs.haloR <= W - STAGE_EDGE && rs.y - rs.haloR >= STAGE_EDGE && rs.y + rs.haloR <= layout.H - STAGE_EDGE, `role star ${i} too close to card edge`);
      assert(stageNormalizedRadius(stage, rs.x, rs.y) <= 1, `role star ${i} must lie inside the stage ellipse`);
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

  // ── Planet, caption, shooting stars and stats ─────────────────────────────
  const planetEl = findFirst(tree, (el) => el.name === "g" && hasClass(el, "ls-planet-group"));
  if (planet) {
    assert(planetEl, "planet group missing");
    assert(Math.abs(planet.r - PLANET_R) < 1e-9, "planet radius must be 90");
    assert(planet.cx > W && planet.cy > layout.H, "planet centre must sit just past the bottom-right corner");
    assert(planetEl.parent === stageArt, "planet must be clipped by the card rounded rect");
    const order = planetEl.children.map((c) => c.attrs.class || "");
    const backIdx = order.indexOf("ls-pring-back");
    const planetIdx = order.indexOf("ls-planet");
    const frontIdx = order.indexOf("ls-pring-front");
    const rimIdx = order.indexOf("ls-prim");
    const glintIdx = order.indexOf("ls-rglint");
    assert(backIdx >= 0 && planetIdx > backIdx && frontIdx > planetIdx && rimIdx > planetIdx && glintIdx > frontIdx, "ring back/planet/front/rim/glint order mismatch");
    const pGrad = findFirst(tree, (el) => el.name === "linearGradient" && el.attrs.id === "ls-planet-grad");
    assert(pGrad && pGrad.children.length >= 5, "banded planet gradient missing");
    const planetAvoid = [...entryBoxes, ...(flags.STATS ? [statsBoxFor(layout)] : [])];
    assertClearOfEntryBoxes(planet.bbox, planetAvoid, STAGE_CLEAR, "planet");
    if (stage.captionBox) assertClearOfEntryBoxes(planet.bbox, [stage.captionBox], CAPTION_CLEAR, "planet");
  } else {
    assert(!planetEl, "planet should be absent");
  }

  const captionEl = findFirst(tree, (el) => el.name === "text" && hasClass(el, "ls-caption"));
  if (stage.captionBox) {
    assert(captionEl, "caption missing");
    assert(elementText(captionEl) === CAPTION_TEXT, "caption text mismatch");
    assert(Number(captionEl.attrs["font-size"]) === CAPTION_SIZE && captionEl.attrs["font-weight"] === "500" && captionEl.attrs.fill === C.muted, "caption style mismatch");
    const cb = stage.captionBox;
    assert(cb.top >= stage.bbox.y + stage.bbox.h + CAPTION_GAP - 1e-6, "caption must sit at least 24px under the galaxy");
    assert(cb.x >= PAGE_PAD - 1e-6 && cb.x + cb.w <= W - PAGE_PAD + 1e-6 && cb.top >= PAGE_PAD - 1e-6 && cb.bottom <= layout.H - PAGE_PAD + 1e-6, "caption leaves the 24px card padding");
    assert(Math.abs((cb.x + cb.w / 2) - stage.cx) < 0.01, "caption must be centred under the galaxy");
    const captionAvoid = [...entryBoxes, ...(flags.STATS ? [statsBoxFor(layout)] : [])];
    assertClearOfEntryBoxes(cb, captionAvoid, CAPTION_CLEAR, "caption");
  } else {
    assert(!captionEl, "caption should be absent");
  }

  const statsEl = findFirst(tree, (el) => el.name === "text" && hasClass(el, "ls-stats"));
  if (flags.STATS) {
    assert(statsEl && elementText(statsEl) === statsTextFor(layout), "stats text missing/mismatch");
    const sb = statsBoxFor(layout);
    const y = Number(statsEl.attrs.y);
    assert(isEven(y) && Math.abs(y - sb.y) < 0.01, "stats baseline mismatch");
  } else {
    assert(!statsEl, "stats should be absent when STATS=false");
  }

  const shootEls = findAll(tree, (el) => el.name === "g" && (hasClass(el, "ls-shoot1") || hasClass(el, "ls-shoot2")));
  if (flags.SHOOTING) {
    assert(shootEls.length === 2, "expected two shooting stars");
    const shootClip = findFirst(tree, (el) => el.name === "clipPath" && el.attrs.id === "ls-stage-clip");
    assert(shootClip, "shooting-star stage clip missing");
    for (const s of shooting) {
      assertClearOfEntryBoxes(s.bbox, boxes, STAGE_CLEAR, `shooting star ${s.index + 1}`);
      assert(s.bbox.x >= stage.bbox.x - 0.01 && s.bbox.y >= stage.bbox.y - 0.01 && s.bbox.x + s.bbox.w <= stage.bbox.x + stage.bbox.w + 0.01 && s.bbox.y + s.bbox.h <= stage.bbox.y + stage.bbox.h + 0.01, "shooting star must stay inside the stage");
    }
  } else {
    assert(shootEls.length === 0, "shooting stars should be absent when SHOOTING=false");
  }

  return `stage rx=${stage.rx} at (${stage.cx}, ${stage.cy}) = text midpoint, maximal with 24px gutter, inside 24px card padding and card clip; baked transparent WebP ${(GALAXY_ART.bytes / 1024).toFixed(1)} KB in disc transform, companion ${(GALAXY_ART.companionAreaRatio * 100).toFixed(2)}% <4%; ${ringEls.length} ring dots at ~92%, ${brightEls.length} bright spiked stars, ${nodeEls.length}-node constellation 35%; ${roleEls.length} role star(s); ${planet ? "planet bottom-right" : "no planet"}; ${stage.captionBox ? "caption under galaxy" : "no caption"}`;
}
function animationLines(css) {
  return css.split(/\r?\n/).filter((line) => /animation|@keyframes/.test(line));
}

function canonicalEntries(entries) {
  return entries.map((e) => [e.org, e.role ?? "", e.period ?? "", e.desc ?? "", e.source].join("\u241f")).join("\u241e");
}

function guardAnimationInvariant(built) {
  const css = extractCss(built.svg);
  const lines = animationLines(css);
  const hash = createHash("sha256").update(lines.join("\n")).digest("hex");
  const isDefault = createHash("sha256").update(canonicalEntries(built.entries)).digest("hex") === LEFT_BASELINE_SHA256
    && JSON.stringify(built.flags) === JSON.stringify(DEFAULT_FLAGS);
  if (isDefault) {
    assert(hash === ANIMATION_BASELINE_SHA256, `animation declarations/keyframes are not byte-identical to baseline (sha256 ${hash.slice(0, 12)} != ${ANIMATION_BASELINE_SHA256.slice(0, 12)})`);
  }
  const parsed = parseCss(css);
  const allowedKeyframes = ["ls-breathe", "ls-twinkle", "ls-corebreathe", "ls-lens", "ls-flow", "ls-ringglint", "ls-ping", "ls-run", "ls-tail-run", "ls-shoot1", "ls-shoot2"];
  const keyframes = parsed.filter((n) => n.type === "keyframes").map((n) => n.name);
  assert(new Set(keyframes).size === keyframes.length, "duplicate @keyframes name");
  for (const name of keyframes) assert(allowedKeyframes.includes(name), `unexpected @keyframes ${name}`);
  const animatedSelectors = parsed.filter((n) => n.type === "rule" && isAnimatingRule(n)).map((n) => n.selector);
  const dynamicSelectors = new Set([".ls-ring", ".ls-gring", ".ls-comet", ".ls-tail", ".ls-shoot1", ".ls-shoot2"]);
  for (const selector of animatedSelectors) {
    if (/^\.ls-r\d+$/.test(selector)) continue;
    assert(dynamicSelectors.has(selector) || selectorIsLsOnly(selector), `unexpected animated selector ${selector}`);
  }
  return `default animation/keyframe lines byte-identical to baseline (${lines.length} lines, sha256 ${hash.slice(0, 12)}…); ${keyframes.length} keyframe names and ${animatedSelectors.length} animated selectors unchanged`;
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
    assert(glint && (glint.attrs.pathlength === "1" || glint.attrs.pathLength === "1"), "ring glint path needs pathLength=1");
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
  assert(bytes <= SIZE_LIMIT, `${(bytes / 1024).toFixed(1)} KB exceeds ${SIZE_LIMIT / 1024} KB`);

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
  return `${(bytes / 1024).toFixed(1)} KB <= ${SIZE_LIMIT / 1024} KB, ${elements.length} elements <= ${MAX_ELEMENTS}, all text >=4.5:1, well-formed (${checker}), ${ids.length} unique ids`;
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
  const tree = parseTree(built.svg);
  const semanticHash = createHash("sha256").update(canonicalEntries(built.entries)).digest("hex");
  const isDefault = semanticHash === LEFT_BASELINE_SHA256;
  if (isDefault) {
    assert(built.entries.length === 4, "default dataset should have four entries");
    assert(built.entries.map((e) => e.org).join("|") === "ACM UEMK|Diversion 2k26|Diversion 2k25|Student Developer and Creative Strategist", "default left-side entry order/content changed");
    assert(!built.entries.some((e) => e.desc || e.period), "default left-side fields changed");
  }
  const required = [
    ["title", () => findFirst(tree, (el) => el.name === "title" && el.attrs.id === "ls-title")],
    ["desc", () => findFirst(tree, (el) => el.name === "desc" && el.attrs.id === "ls-desc")],
    ["background gradient", () => findFirst(tree, (el) => el.attrs.id === "ls-bg")],
    ["border gradient", () => findFirst(tree, (el) => el.attrs.id === "ls-border")],
    ["card clip", () => findFirst(tree, (el) => el.attrs.id === "ls-card-clip")],
    ["milky way", () => findFirst(tree, (el) => hasClass(el, "ls-milky"))],
    ["spine trail", () => (built.layout.spine ? findFirst(tree, (el) => hasClass(el, "ls-trail")) : true)],
    ["entries group", () => findFirst(tree, (el) => hasClass(el, "ls-entries"))],
    ["text group", () => findFirst(tree, (el) => hasClass(el, "ls-texts"))],
    ["card border", () => findFirst(tree, (el) => hasClass(el, "ls-card-border"))],
  ];
  for (const [label, get] of required) assert(get(), `left-side structure missing: ${label}`);
  for (let i = 0; i < built.shown.length; i += 1) {
    const e = built.shown[i];
    const entryGroup = findFirst(tree, (el) => el.name === "g" && hasClass(el, "ls-entry") && el.attrs["data-entry"] === String(i));
    assert(entryGroup && entryGroup.attrs["data-org"] === e.org && entryGroup.attrs["data-source"] === e.source, `left entry ${i} metadata mismatch`);
    const orgText = entryTextJoined(tree, "ls-org", i);
    assert(orgText === normalizeSpace(e.org), `left org order/content mismatch at entry ${i}: ${orgText}`);
    const descText = entryTextJoined(tree, "ls-desc", i);
    assert(descText === normalizeSpace(e.desc || ""), `left description order/content mismatch at entry ${i}`);
    const periodText = entryPeriodJoined(tree, i);
    assert(periodText === normalizeSpace(e.period || ""), `left period order/content mismatch at entry ${i}`);
    const roleText = entryRoleJoined(tree, i);
    assert(roleText === normalizeSpace(e.role || ""), `left role order/content mismatch at entry ${i}`);
  }
  const root = tree.children.find((c) => c.name === "svg");
  const desc = findFirst(tree, (el) => el.name === "desc");
  assert(desc && normalizeSpace(elementText(desc)) === normalizeSpace(altText(built.entries, built.shown, built.fullList)), "description alt text changed");
  assert(root && Number(root.attrs.width) === W && root.attrs.role === "img", "root dimensions/role changed");
  return isDefault
    ? `left data/text unchanged (semantic sha256 ${semanticHash.slice(0, 12)}…, 4 entries, all fields/order preserved; wrapped lines rejoin)`
    : `left-side structure present and matches ${built.shown.length} fixture entries (semantic sha256 ${semanticHash.slice(0, 12)}…)`;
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
    ["animation invariant", guardAnimationInvariant],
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

  record("very long name — wraps by measured width, shrinks galaxy to avoid text, skips planet", () => {
    const entries = validateEntries({ entries: [
      { org: "International Association of Student Developers", role: "Student Developer and Creative Strategist", period: "2024 – Present", source: "linkedin", confirmed: true },
      { org: "Diversion 2k26", role: "Organizer", source: "readme", confirmed: true },
      { org: "ACM UEMK", role: "Treasurer", source: "readme", confirmed: true },
    ] });
    const built = buildFromEntries(entries);
    assertAllGuards(built, "long-name");
    const row = built.layout.rows[0];
    assert(row.orgLines.length >= 2, `long org should wrap to 2+ lines, got ${row.orgLines.length}`);
    assert(row.orgLines.join(" ") === entries[0].org, "wrapped org lines must rejoin the full org name without truncation");
    assert(row.roleLineTokens.length >= 2, `long role + period should wrap to 2+ lines, got ${row.roleLineTokens.length}`);
    assert(row.pitch === (row.roleLineYs[row.roleLineYs.length - 1] - row.yTop) + ROW_BOTTOM_GAP, "wrapped row pitch should follow the last baseline + 16");
    assert(built.layout.H === CANVAS_PAD + built.layout.rows.reduce((sum, r) => sum + r.pitch, 0), "canvas height should follow wrapped row pitches");
    const normal = buildFromEntries(loadData(DATA_FILE));
    assert(built.stage.rx < normal.stage.rx, `long wrapped name should shrink galaxy (${built.stage.rx} < ${normal.stage.rx})`);
    assert(!built.planet, "planet should be skipped when its bbox would touch the caption/text");
    assert(built.stage.captionBox, "caption should still fit under the smaller galaxy");
    assert(!built.svg.includes("ls-planet-group") && !built.svg.includes("ls-ringglint"), "planet markup/CSS must be absent when skipped");
    return `org ${row.orgLines.length} lines + role/period ${row.roleLineTokens.length} lines, row pitch ${row.pitch}; galaxy rx ${built.stage.rx} < ${normal.stage.rx}; planet skipped; caption kept; all guards pass`;
  });

  record("long description and role wrap without truncation or column overflow", () => {
    const desc = "Built a community across three campuses and mentored dozens of students in design, engineering and public speaking while coordinating volunteers across every chapter.";
    const entries = validateEntries({ entries: [
      { org: "Alpha Org", role: "Student Developer and Creative Strategist", period: "2024 – Present", desc, source: "linkedin", confirmed: true },
      { org: "Beta Org", role: "Member", source: "readme", confirmed: true },
    ] });
    const built = buildFromEntries(entries);
    assertAllGuards(built, "wrapped-description");
    const row = built.layout.rows[0];
    assert(row.descLines.length >= 2, `long description should wrap to 2+ lines, got ${row.descLines.length}`);
    assert(row.descLines.join(" ") === desc, "wrapped description must rejoin the full text, never truncate");
    assert(row.descYs.every((y, k) => k === 0 || y - row.descYs[k - 1] === DESC_LINE_PITCH), "description lines must keep a constant 20px pitch");
    assert(row.roleLineTokens.length >= 2, "role + period should wrap to 2+ lines");
    assert(row.pitch === (row.descYs[row.descYs.length - 1] - row.yTop) + ROW_BOTTOM_GAP, "multi-line description row pitch mismatch");
    assert(built.layout.H === CANVAS_PAD + built.layout.rows.reduce((sum, r) => sum + r.pitch, 0), "canvas height should include wrapped description lines");
    assert(built.layout.maxTextEnd <= TEXT_RIGHT, "wrapped lines must stay inside the text column");
    return `description ${row.descLines.length} lines at 20px pitch, role/period ${row.roleLineTokens.length} lines; row pitch ${row.pitch}; ${built.layout.H}px tall; all guards pass`;
  });

  record("stats flag — bottom-left metrics stay inside padding and clear of text", () => {
    const built = buildFromEntries(loadData(DATA_FILE), { ...DEFAULT_FLAGS, STATS: true });
    assertAllGuards(built, "stats");
    const tree = parseTree(built.svg);
    const stats = findFirst(tree, (el) => el.name === "text" && hasClass(el, "ls-stats"));
    assert(stats && elementText(stats) === statsTextFor(built.layout), "stats text missing/mismatch");
    assert(Number(stats.attrs.x) === TEXT_X, "stats must share the text column x");
    const sb = statsBoxFor(built.layout);
    assert(sb.bottom <= built.layout.H - PAGE_PAD + 1e-6 && sb.x >= PAGE_PAD, "stats must stay inside the 24px card padding");
    return `stats "${elementText(stats)}" at x=${TEXT_X}, baseline ${sb.y}; inside padding and clear of all text/art; all guards pass`;
  });

  record("animation guard — byte-identical keyframes catch any duration edit", () => {
    const built = buildFromEntries(loadData(DATA_FILE));
    assertAllGuards(built, "animation");
    assertThrows(
      () => guardAnimationInvariant({ ...built, svg: built.svg.replace("animation:ls-breathe 7s ease-in-out infinite", "animation:ls-breathe 8s ease-in-out infinite") }),
      /byte-identical to baseline/,
      "animation duration tweak",
    );
    return "baseline animation/keyframe lines hash matches HEAD; injected duration change is rejected";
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
