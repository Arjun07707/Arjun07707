#!/usr/bin/env node
/**
 * scripts/generate-galaxy.mjs
 *
 * Builds assets/hero-galaxy.svg for the profile headline banner
 * (markdown/hb.md): fixed text on the left, a computed log-spiral galaxy
 * stage on the right, and each GitHub repository as a star on the arms.
 * Node 20, no dependencies beyond built-in fetch/fs.
 *
 * Usage:
 *   node scripts/generate-galaxy.mjs                   build from live GitHub repos
 *   node scripts/generate-galaxy.mjs --sample          fake repos -> assets/hero-galaxy.sample.svg
 *   node scripts/generate-galaxy.mjs --sample=many     preview modes: few, empty, many, long
 *   node scripts/generate-galaxy.mjs --out <file>      write somewhere else (also for --sample)
 *   node scripts/generate-galaxy.mjs --fixture <file>  array of repo objects instead of the API
 *   node scripts/generate-galaxy.mjs --test            fixture, guard and CLI tests
 *
 * Hero copy is fixed from Subhamita's own wording in README.md and
 * markdown/hb.md. Empty profile fields are omitted rather than replaced.
 * No repository metric other than push recency changes a star's size; star
 * counts are ignored. If the API fails or any guard fails, the script exits
 * before writing, leaving the last good banner live.
 */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import {
  GALAXY_FLAT,
  GALAXY_TILT,
  GALAXY_TILT_DEG,
  armFacePoint,
  ellipseHalfExtents,
  faceToCanvas,
  freeAreaTarget,
  generateGalaxy,
  hashSeed,
  rectClearOfBoxes,
  rng,
} from "./lib/galaxy.mjs";

// ── Canvas, copy and palette ─────────────────────────────────────────────────

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const OUT_FILE = resolve(ROOT, "assets", "hero-galaxy.svg");
const SAMPLE_OUT_FILE = resolve(ROOT, "assets", "hero-galaxy.sample.svg");

const W = 1280;
const H = 360;
const MIN_TEXT = 14;
const MAX_BYTES = 150 * 1024;
const FONT_STACK = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";

const C = {
  bg0: "#05070D",
  bg1: "#0A0F1C",
  ink: "#F5F7FF",
  muted: "#9BA8BD",
  blue: "#3984FF",
  cyan: "#42D9FF",
  violet: "#9270FF",
  gold: "#FFC857",
  core: "#FFF3D6",
  coreWarm: "#FFD2A1",
  armBlue: "#CFE0FF",
  armDeep: "#8FA8FF",
  comet: "#FFC857",
};

const DEFAULT_PROFILE = {
  eyebrow: "COMPUTER SCIENCE STUDENT",
  name: "Subhamita Adhikari",
  tagline: "B.Tech CSE · Minor in Astronomy, Astrophysics & Astrobiology · Kolkata",
};

const ACCENTS = [
  { id: "blue", color: C.blue, glow: "#7FB6FF" },
  { id: "cyan", color: C.cyan, glow: "#6BE6FF" },
  { id: "violet", color: C.violet, glow: "#C9B8FF" },
  { id: "gold", color: C.gold, glow: "#FFD978" },
];

// Text column (left, about 55% of the 1280-wide banner).
const TEXT_X = 56;
const NAME_MAX_W = 640;
const TAGLINE_MAX_W = 648;
const EYEBROW_MAX_W = 590;
const NAME_SIZE = 60;
const TAGLINE_SIZE = 30;
const EYEBROW_SIZE = 16;
const EYEBROW_TRACKING = 2.2;
const TEXT_MAX_H = H - 32;
const STAGE_LEFT_LIMIT = Math.round(W * 0.55);

// Stage and galaxy (same log-spiral geometry as Leadership, different seed and
// scale so the two cards feel related without repeating the same star field).
const STAGE_GRID = 8;
const STAGE_EDGE = 16;
const STAGE_CLEAR = 16;
const STAGE_SEARCH_CLEAR = 18;
const TEXT_PAD = 20;
const STAGE_RX_MAX = 280;
const STAGE_RX_MIN = 90;
const FALLBACK_RX_MIN = 24;
const HERO_SEED = "Arjun07707/hero";
const HERO_GALAXY_OPTIONS = {
  seed: HERO_SEED,
  mainArmDots: 56, // 112 dots on the two main arms
  secondaryArmDots: 12, // 24 dots on the two secondary arms
  knotDots: 8,
  haloDots: 6, // 150 dot shapes in all, under the ~150 cap
};

// Repository stars.
const MAX_REPO_LABELS = 3;
const RECENT_DAYS = 90;
const STAR_R = 4.4;
const STAR_R_RECENT = 5.6;
const STAR_HALO_R = 12;
const PULSE_CLASSES = 6;
const PULSE_DURATION = 7;
const PULSE_DELAYS = [-0.4, -1.3, -2.2, -3.1, -4.0, -4.9];

// Background dust and comet.
const DUST_TWINKLES = 9;
const DUST_STATIC = 18;
const TWINKLE_CLASSES = 3;
const TWINKLE_DURATIONS = [6, 7, 8];
const TWINKLE_DELAYS = [-1, -2.5, -4];
const COMET_CYCLE = 40;
const COMET_SEGMENTS = 10;
const COMET_STEP = 0.16;
const COMET_CLEAR = 10;
const COMET_START = { x: 1180, y: 32 };
const COMET_END = { x: 1250, y: 68 };
const COMET_RESERVE = {
  x: COMET_START.x - 12,
  y: Math.min(COMET_START.y, COMET_END.y) - 12,
  w: COMET_END.x - COMET_START.x + 24,
  h: Math.abs(COMET_END.y - COMET_START.y) + 24,
};

const DAY = 86400000;
const assert = (ok, msg) => { if (!ok) throw new Error(msg); };
const esc = (v) => String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const unesc = (v) => String(v).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const n2 = (v) => { const r = Math.round(v * 100) / 100; return Object.is(r, -0) ? "0" : String(r); };
const rnd = (v, d = 2) => Number(v.toFixed(d));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const clean = (v) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "");
const textWidth = (text, size, tracking = 0) => {
  const chars = [...String(text)].length;
  return chars * size * 0.58 + Math.max(0, chars - 1) * tracking;
};

function hexRgb(hex) {
  const h = String(hex).replace("#", "");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
function mix(a, b, t) {
  const [ar, ag, ab] = hexRgb(a);
  const [br, bg, bb] = hexRgb(b);
  return "#" + [ar + (br - ar) * t, ag + (bg - ag) * t, ab + (bb - ab) * t]
    .map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, "0"))
    .join("").toUpperCase();
}
function contrastLum(hex) {
  return hexRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  }).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
}
function contrastRatio(a, b) {
  const la = contrastLum(a);
  const lb = contrastLum(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function wrapWords(text, size, maxW, tracking = 0) {
  const words = String(text).trim().split(/\s+/).filter(Boolean);
  const lines = [];
  let line = "";
  const pushChunked = (word) => {
    let chunk = "";
    for (const ch of [...word]) {
      if (chunk && textWidth(chunk + ch, size, tracking) > maxW + 1e-9) {
        lines.push(chunk);
        chunk = ch;
      } else {
        chunk += ch;
      }
    }
    if (chunk) line = chunk;
  };
  for (const word of words) {
    if (textWidth(word, size, tracking) > maxW + 1e-9) {
      if (line) { lines.push(line); line = ""; }
      pushChunked(word);
      continue;
    }
    const trial = line ? `${line} ${word}` : word;
    if (textWidth(trial, size, tracking) <= maxW + 1e-9) line = trial;
    else {
      if (line) lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

// ── Text layout and stage ────────────────────────────────────────────────────

function assembleTextLayout(profile, nameSize, tagSize) {
  const eyebrow = clean(profile.eyebrow);
  const name = clean(profile.name);
  const tagline = clean(profile.tagline);
  const eyebrowLines = eyebrow ? wrapWords(eyebrow, EYEBROW_SIZE, EYEBROW_MAX_W, EYEBROW_TRACKING) : [];
  const nameLines = name ? wrapWords(name, nameSize, NAME_MAX_W) : [];
  const tagLines = tagline ? wrapWords(tagline, tagSize, TAGLINE_MAX_W) : [];
  const items = [];
  let cursor = 0;

  const addLines = (lines, spec) => {
    if (!lines.length) return;
    const pitch = spec.size * spec.pitchFactor;
    lines.forEach((line, k) => {
      const top = cursor;
      const baseline = top + spec.size * 0.82;
      items.push({
        field: spec.field,
        text: line,
        size: spec.size,
        weight: spec.weight,
        fill: spec.fill,
        tracking: spec.tracking || 0,
        x: TEXT_X,
        y: baseline,
        top,
        bottom: baseline + spec.size * 0.24,
        w: textWidth(line, spec.size, spec.tracking || 0),
        line: k,
      });
      cursor += pitch;
    });
    cursor = cursor - pitch + spec.size * 1.06 + spec.gapAfter;
  };

  addLines(eyebrowLines, { field: "eyebrow", size: EYEBROW_SIZE, weight: 700, fill: C.cyan, tracking: EYEBROW_TRACKING, pitchFactor: 1.55, gapAfter: 22 });
  addLines(nameLines, { field: "name", size: nameSize, weight: 700, fill: C.ink, pitchFactor: 1.12, gapAfter: 18 });
  addLines(tagLines, { field: "tagline", size: tagSize, weight: 500, fill: C.muted, pitchFactor: 1.28, gapAfter: 0 });
  if (!items.length) return { items: [], totalHeight: 0, nameSize, tagSize, nameLines, tagLines, eyebrowLines, offset: 0 };
  const maxBottom = Math.max(...items.map((i) => i.bottom));
  const minTop = Math.min(...items.map((i) => i.top));
  const totalHeight = maxBottom - minTop;
  const offset = (H - totalHeight) / 2 - minTop;
  for (const item of items) {
    item.top += offset;
    item.bottom += offset;
    item.y += offset;
  }
  return { items, totalHeight, nameSize, tagSize, nameLines, tagLines, eyebrowLines, offset };
}

function buildTextLayout(profile) {
  const eyebrow = clean(profile.eyebrow);
  const name = clean(profile.name);
  const tagline = clean(profile.tagline);
  const nameSizes = [];
  for (let s = NAME_SIZE; s >= MIN_TEXT; s -= 2) nameSizes.push(s);
  if (!nameSizes.length || nameSizes[nameSizes.length - 1] !== MIN_TEXT) nameSizes.push(MIN_TEXT);
  const tagSizes = [];
  for (let s = TAGLINE_SIZE; s >= MIN_TEXT; s -= 1) tagSizes.push(s);

  let fallback = null;
  for (const ns of nameSizes) {
    const nameLines = name ? wrapWords(name, ns, NAME_MAX_W) : [];
    if (name && nameLines.length > 3) continue;
    for (const ts of tagSizes) {
      const tagLines = tagline ? wrapWords(tagline, ts, TAGLINE_MAX_W) : [];
      if (tagline && tagLines.length > 3) continue;
      const eyebrowLines = eyebrow ? wrapWords(eyebrow, EYEBROW_SIZE, EYEBROW_MAX_W, EYEBROW_TRACKING) : [];
      if (eyebrow && eyebrowLines.length > 3) continue;
      const layout = assembleTextLayout(profile, ns, ts);
      if (layout.totalHeight <= TEXT_MAX_H) return layout;
      if (!fallback || layout.totalHeight < fallback.totalHeight) fallback = layout;
    }
  }
  if (fallback && fallback.totalHeight <= TEXT_MAX_H + 1e-9) return fallback;
  throw new Error("profile text is too long for the banner height");
}

function paddedTextBoxes(layout) {
  return layout.items.map((b) => ({
    x: b.x - TEXT_PAD,
    y: b.top - TEXT_PAD,
    w: b.w + TEXT_PAD * 2,
    h: b.bottom - b.top + TEXT_PAD * 2,
    top: b.top - TEXT_PAD,
    bottom: b.bottom + TEXT_PAD,
    field: b.field,
  }));
}

function cometClearOfStage(stage) {
  const dx = COMET_END.x - COMET_START.x;
  const dy = COMET_END.y - COMET_START.y;
  for (let i = 0; i <= 24; i += 1) {
    const t = i / 24;
    if (pointInEllipse(COMET_START.x + dx * t, COMET_START.y + dy * t, stage, COMET_CLEAR)) return false;
  }
  return true;
}

function findStage(layout) {
  const boxes = paddedTextBoxes(layout);
  // The comet corridor is part of the target calculation, but only the text
  // boxes constrain the stage's rectangular search. The comet itself is
  // checked against the ellipse, so it can glide through the empty corner
  // outside the galaxy while the stage still fills the right side.
  const target = freeAreaTarget(W, H, [...boxes, { ...COMET_RESERVE, y: COMET_RESERVE.y, h: COMET_RESERVE.h }], STAGE_GRID, STAGE_EDGE);
  const trySearch = (minRx, maxRx) => {
    for (let rx = maxRx; rx >= minRx; rx -= 1) {
      const ry = rx * GALAXY_FLAT;
      const { hw, hh } = ellipseHalfExtents(rx, ry, GALAXY_TILT);
      let best = null;
      let bestD = Infinity;
      for (let cx = STAGE_GRID; cx <= W - STAGE_GRID; cx += STAGE_GRID) {
        if (cx - hw < STAGE_LEFT_LIMIT || cx + hw > W - STAGE_EDGE) continue;
        for (let cy = 0; cy <= H; cy += STAGE_GRID) {
          if (cy - hh < STAGE_EDGE || cy + hh > H - STAGE_EDGE) continue;
          if (!rectClearOfBoxes(cx - hw, cy - hh, 2 * hw, 2 * hh, boxes, STAGE_SEARCH_CLEAR)) continue;
          const candidate = { cx, cy, rx, ry, hw, hh, tilt: GALAXY_TILT, tiltDeg: GALAXY_TILT_DEG };
          if (!cometClearOfStage(candidate)) continue;
          const d = Math.hypot(cx - target.x, cy - target.y);
          if (d < bestD - 1e-9) { bestD = d; best = candidate; }
        }
      }
      if (best) return best;
    }
    return null;
  };
  const found = trySearch(STAGE_RX_MIN, STAGE_RX_MAX) || trySearch(FALLBACK_RX_MIN, STAGE_RX_MIN - 1);
  assert(found, "no free space for the galaxy stage");
  const fallback = found.rx < STAGE_RX_MIN;
  return {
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
    cometClear: COMET_CLEAR,
    paddedBoxes: boxes,
  };
}

// Exact rectangle vs (rotated, padded) stage ellipse test in ellipse-local space.
function ellipseLocal(x, y, stage) {
  const c = Math.cos(stage.tilt);
  const s = Math.sin(stage.tilt);
  const dx = x - stage.cx;
  const dy = y - stage.cy;
  return [c * dx + s * dy, -s * dx + c * dy];
}
function canvasToFaceLocal(stage, x, y) {
  const c = Math.cos(stage.tilt);
  const s = Math.sin(stage.tilt);
  const dx = x - stage.cx;
  const dy = y - stage.cy;
  return [c * dx + s * dy, (-s * dx + c * dy) / GALAXY_FLAT];
}
function pointInEllipse(x, y, stage, pad = 0) {
  const [u, v] = ellipseLocal(x, y, stage);
  const rx = stage.rx + pad;
  const ry = stage.ry + pad;
  return (u * u) / (rx * rx) + (v * v) / (ry * ry) <= 1;
}
function boxOverlapsEllipse(box, stage, pad = 0) {
  const rx = stage.rx + pad;
  const ry = stage.ry + pad;
  const pts = [
    [box.x, box.top],
    [box.x + box.w, box.top],
    [box.x + box.w, box.bottom],
    [box.x, box.bottom],
  ].map(([x, y]) => ellipseLocal(x, y, stage));
  for (const [u, v] of pts) if ((u * u) / (rx * rx) + (v * v) / (ry * ry) <= 1) return true;
  // Ellipse centre inside the box.
  if (stage.cx >= box.x && stage.cx <= box.x + box.w && stage.cy >= box.top && stage.cy <= box.bottom) return true;
  // Any box edge crossing the ellipse boundary.
  for (let i = 0; i < 4; i += 1) {
    const [u0, v0] = pts[i];
    const [u1, v1] = pts[(i + 1) % 4];
    const du = u1 - u0;
    const dv = v1 - v0;
    const a = (du * du) / (rx * rx) + (dv * dv) / (ry * ry);
    const b = 2 * ((u0 * du) / (rx * rx) + (v0 * dv) / (ry * ry));
    const c = (u0 * u0) / (rx * rx) + (v0 * v0) / (ry * ry) - 1;
    if (a < 1e-12) continue;
    const disc = b * b - 4 * a * c;
    if (disc < 0) continue;
    const root = Math.sqrt(disc);
    for (const t of [(-b - root) / (2 * a), (-b + root) / (2 * a)]) {
      if (t >= 0 && t <= 1) return true;
    }
  }
  return false;
}
function boxesOverlap(a, b, pad = 0) {
  return a.x < b.x + b.w + pad && a.x + a.w + pad > b.x && a.top < b.bottom + pad && a.bottom + pad > b.top;
}
function circleHitsBox(cx, cy, r, box, pad = 0) {
  const nx = clamp(cx, box.x - pad, box.x + box.w + pad);
  const ny = clamp(cy, box.top - pad, box.bottom + pad);
  return Math.hypot(cx - nx, cy - ny) < r;
}

// ── Data loading and sample fixtures ─────────────────────────────────────────

const LOGIN = process.env.GALAXY_LOGIN || process.env.GITHUB_LOGIN || "Arjun07707";
const TOKEN = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || "";
const API_BASE = (process.env.GALAXY_API_BASE || "https://api.github.com").replace(/\/$/, "");

async function api(path) {
  const headers = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "galaxy-hero-generator",
  };
  if (TOKEN) headers.Authorization = `Bearer ${TOKEN}`;
  const res = await fetch(`${API_BASE}${path}`, { headers });
  if (!res.ok) throw new Error(`GitHub API ${path} responded ${res.status}`);
  return res.json();
}

function normalizeRepo(row, index = 0) {
  const obj = row && typeof row === "object" ? row : {};
  return {
    name: clean(obj.name) || `repo-${index + 1}`,
    language: clean(obj.language) || "Other",
    size: Number(obj.size) || 0,
    stars: Number(obj.stars) || 0,
    pushed_at: obj.pushed_at || null,
    created_at: obj.created_at || null,
    archived: Boolean(obj.archived),
  };
}

async function loadLive() {
  const repos = await api(`/users/${encodeURIComponent(LOGIN)}/repos?per_page=100&sort=pushed&direction=desc`);
  if (!Array.isArray(repos)) throw new Error("Unexpected repository payload");
  return repos
    .filter((repo) => repo && !repo.fork)
    .map((repo, i) => normalizeRepo({
      name: repo.name,
      language: repo.language || "Other",
      size: repo.size || 0,
      stars: repo.stargazers_count || 0,
      pushed_at: repo.pushed_at,
      created_at: repo.created_at,
      archived: Boolean(repo.archived),
    }, i));
}

function loadFixture(file) {
  const rows = JSON.parse(readFileSync(resolve(process.cwd(), file), "utf8"));
  if (!Array.isArray(rows)) throw new Error("Fixture must be an array");
  return rows.map((row, i) => normalizeRepo(row, i));
}

const SAMPLE_NOW = Date.parse("2026-12-29T12:00:00Z");
const SAMPLE_REPOS = [
  { name: "employee_management", language: "TypeScript", size: 820, stars: 0, pushed_at: "2026-12-20T10:15:00Z", created_at: "2026-02-11T09:00:00Z", archived: false },
  { name: "AI-Claims-Ace", language: "Python", size: 640, stars: 0, pushed_at: "2026-12-14T18:40:00Z", created_at: "2026-03-02T08:30:00Z", archived: false },
  { name: "InsurEase", language: "TypeScript", size: 410, stars: 0, pushed_at: "2026-11-28T14:05:00Z", created_at: "2026-01-19T17:20:00Z", archived: false },
  { name: "Arjun07707", language: "CSS", size: 180, stars: 0, pushed_at: "2026-10-05T12:25:00Z", created_at: "2025-12-01T10:00:00Z", archived: false },
  { name: "stellar-notes", language: "JavaScript", size: 96, stars: 0, pushed_at: "2026-04-18T09:10:00Z", created_at: "2026-04-12T11:30:00Z", archived: false },
  { name: "orbit-lab", language: "Python", size: 54, stars: 0, pushed_at: "2025-12-02T07:45:00Z", created_at: "2025-11-20T16:15:00Z", archived: false },
];

function makeSample(mode = "normal") {
  const repos = (() => {
    if (mode === "empty") return [];
    if (mode === "few") return SAMPLE_REPOS.slice(0, 2).map((r) => ({ ...r }));
    if (mode === "many") {
      const names = ["employee_management", "AI-Claims-Ace", "InsurEase", "Arjun07707", "stellar-notes", "orbit-lab", "portfolio", "readme-assets", "city-in-the-clouds", "signal-lantern", "exoplanet-notes", "quiet-stretch", "pixel-river", "type-tides", "api-orbit", "small-moons"];
      return names.map((name, i) => ({
        name,
        language: ["TypeScript", "Python", "CSS", "JavaScript"][i % 4],
        size: 60 + i * 37,
        stars: 0,
        pushed_at: new Date(Date.parse("2026-12-22T10:00:00Z") - i * 11 * DAY).toISOString(),
        created_at: new Date(Date.parse("2025-06-01T10:00:00Z") - i * 17 * DAY).toISOString(),
        archived: i % 7 === 6,
      }));
    }
    return SAMPLE_REPOS.map((r) => ({ ...r }));
  })();
  const profile = mode === "long"
    ? {
        eyebrow: "COMPUTER SCIENCE STUDENT · AI/ML ENTHUSIAST · FULL-STACK DEVELOPER",
        name: "Subhamita Adhikari",
        tagline: "B.Tech Computer Science undergraduate · Minor in Astronomy, Astrophysics and Astrobiology · Kolkata · AI/ML, full-stack and interface design",
      }
    : { ...DEFAULT_PROFILE };
  return { repos: mode === "long" ? SAMPLE_REPOS.slice(0, 5).map((r) => ({ ...r })) : repos, profile, now: SAMPLE_NOW };
}

// ── Repository stars, labels, dust and comet ─────────────────────────────────

function pushedMs(repo) {
  const value = Date.parse(repo.pushed_at || "");
  return Number.isFinite(value) ? value : -Infinity;
}
function isRecent(repo, now) {
  const stamp = pushedMs(repo);
  if (!Number.isFinite(stamp)) return false;
  const days = (now - stamp) / DAY;
  return days >= 0 && days <= RECENT_DAYS;
}

function repoAccentIndex(repo) {
  const h = hashSeed(`accent:${repo.name}`);
  const lang = clean(repo.language).toLowerCase();
  if (lang === "typescript" || lang === "javascript") return h % 2 === 0 ? 0 : 1;
  if (lang === "css" || lang === "html") return 2;
  if (lang === "python" || lang === "jupyter notebook") return 1;
  if (lang === "rust" || lang === "go" || lang === "shell") return 3;
  return h % ACCENTS.length;
}

function generateRepoStars(repos, stage, galaxy, now) {
  const seen = new Set();
  const out = [];
  repos.forEach((repo) => {
    const name = clean(repo.name);
    if (!name || seen.has(name)) return;
    seen.add(name);
    const h = hashSeed(name) >>> 0;
    const arm = h % 2;
    const uHash = hashSeed(`angle:${name}`) >>> 0;
    const u = 0.18 + 0.74 * (uHash / 4294967296);
    const theta = u * galaxy.thetaMax;
    const [fx, fy] = armFacePoint(theta, arm, 0);
    const [x, y] = faceToCanvas(stage, fx, fy);
    const recent = isRecent(repo, now);
    const r = recent ? STAR_R_RECENT : STAR_R;
    const accentIndex = repoAccentIndex(repo);
    const pulseIndex = (hashSeed(`pulse:${name}`) >>> 0) % PULSE_CLASSES;
    out.push({
      name,
      language: repo.language,
      pushedMs: pushedMs(repo),
      recent,
      arm,
      u,
      theta,
      x,
      y,
      r,
      haloR: Math.max(STAR_HALO_R, r * 2.5),
      accentIndex,
      accent: ACCENTS[accentIndex],
      pulseIndex,
    });
  });
  out.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}

function segmentHitsBox(p0, p1, box, pad = 0) {
  const xmin = box.x - pad;
  const xmax = box.x + box.w + pad;
  const ymin = box.top - pad;
  const ymax = box.bottom + pad;
  let t0 = 0;
  let t1 = 1;
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  for (const [p, q] of [[-dx, p0.x - xmin], [dx, xmax - p0.x], [-dy, p0.y - ymin], [dy, ymax - p0.y]]) {
    if (Math.abs(p) < 1e-12) {
      if (q < 0) return false;
      continue;
    }
    const t = q / p;
    if (p < 0) { if (t > t1) return false; if (t > t0) t0 = t; }
    else { if (t < t0) return false; if (t < t1) t1 = t; }
  }
  return t0 <= t1;
}

function placeRepoLabels(repoStars, layout, stage) {
  const recent = [...repoStars]
    .sort((a, b) => b.pushedMs - a.pushedMs || a.name.localeCompare(b.name))
    .slice(0, MAX_REPO_LABELS);
  const placed = [];
  const labelH = MIN_TEXT * 1.06;
  const labelW = (name) => textWidth(name, MIN_TEXT);
  const profileBoxes = paddedTextBoxes(layout).map((b) => ({ x: b.x, y: b.y, w: b.w, h: b.h }));
  const xStart = Math.ceil(STAGE_LEFT_LIMIT / 8) * 8;
  for (const star of recent) {
    const w = labelW(star.name);
    if (w > W * 0.35) continue;
    const candidates = [];
    for (let top = 8; top + labelH <= H - 8; top += 8) {
      for (let x = xStart; x + w <= W - 8; x += 8) {
        const box = { x, top, w, h: labelH, bottom: top + labelH };
        if (boxOverlapsEllipse(box, stage, 5)) continue;
        if (!rectClearOfBoxes(box.x, box.top, box.w, box.h, profileBoxes, 4)) continue;
        if (placed.some((p) => boxesOverlap(box, p.box, 8))) continue;
        if (boxesOverlap(box, COMET_RESERVE, 4)) continue;
        const nx = clamp(star.x, box.x, box.x + box.w);
        const ny = clamp(star.y, box.top, box.bottom);
        const d = Math.hypot(star.x - nx, star.y - ny);
        candidates.push({ box, d, anchorX: nx, anchorY: ny });
      }
    }
    candidates.sort((a, b) => a.d - b.d || a.box.top - b.box.top || a.box.x - b.box.x);
    const blocks = [...paddedTextBoxes(layout), ...placed.map((p) => ({ x: p.box.x, top: p.box.top, bottom: p.box.bottom, w: p.box.w }))];
    for (const candidate of candidates.slice(0, 120)) {
      const { box, anchorX, anchorY } = candidate;
      const dx = anchorX - star.x;
      const dy = anchorY - star.y;
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len;
      const uy = dy / len;
      const line = {
        x1: star.x + ux * (star.r + 3),
        y1: star.y + uy * (star.r + 3),
        x2: anchorX - ux * 2,
        y2: anchorY - uy * 2,
      };
      if (blocks.some((b) => segmentHitsBox({ x: line.x1, y: line.y1 }, { x: line.x2, y: line.y2 }, b, 1))) continue;
      placed.push({
        repoName: star.name,
        star,
        box,
        x: box.x,
        y: box.top + MIN_TEXT * 0.82,
        w,
        label: star.name,
        line,
        color: star.accent.color,
      });
      break;
    }
  }
  return placed;
}

function generateDust(repoStars, profileItems, labels) {
  const rand = rng(hashSeed("hero-dust"));
  const avoid = [
    ...profileItems.map((it) => ({ x: it.x, top: it.top, bottom: it.bottom, w: it.w })),
    ...labels.map((l) => l.box),
  ];
  const dust = [];
  const staticDots = [];
  let attempts = 0;
  while (dust.length < DUST_TWINKLES && attempts < 4000) {
    attempts += 1;
    const x = 640 + rand() * (W - 24 - 640);
    const y = 16 + rand() * (H - 32);
    const r = 0.9 + rand() * 0.7;
    if (x - r < 0 || x + r > W || y - r < 0 || y + r > H) continue;
    if (avoid.some((b) => circleHitsBox(x, y, r + 8, b))) continue;
    if (x > COMET_START.x - 18 && x < COMET_END.x + 18 && y < COMET_END.y + 22) continue;
    if (repoStars.some((s) => Math.hypot(s.x - x, s.y - y) < 16)) continue;
    if (dust.some((d) => Math.hypot(d.x - x, d.y - y) < 13)) continue;
    dust.push({
      x, y, r,
      tw: dust.length % TWINKLE_CLASSES,
      fill: [C.ink, C.cyan, C.violet, C.gold][dust.length % 4],
      opacity: 0.9,
    });
  }
  attempts = 0;
  while (staticDots.length < DUST_STATIC && attempts < 4000) {
    attempts += 1;
    const x = 640 + rand() * (W - 24 - 640);
    const y = 16 + rand() * (H - 32);
    const r = 0.7 + rand() * 0.7;
    if (avoid.some((b) => circleHitsBox(x, y, r + 7, b))) continue;
    if (x > COMET_START.x - 18 && x < COMET_END.x + 18 && y < COMET_END.y + 22) continue;
    if (repoStars.some((s) => Math.hypot(s.x - x, s.y - y) < 12)) continue;
    if (dust.some((d) => Math.hypot(d.x - x, d.y - y) < 9)) continue;
    if (staticDots.some((d) => Math.hypot(d.x - x, d.y - y) < 9)) continue;
    staticDots.push({ x, y, r, fill: staticDots.length % 2 ? C.armBlue : C.ink, opacity: 0.32 });
  }
  return { dust, staticDots };
}

function generateComet() {
  const dx = COMET_END.x - COMET_START.x;
  const dy = COMET_END.y - COMET_START.y;
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
  const segments = Array.from({ length: COMET_SEGMENTS }, (_, i) => {
    const t = i / (COMET_SEGMENTS - 1);
    return { x: COMET_START.x + dx * t, y: COMET_START.y + dy * t };
  });
  return {
    start: { ...COMET_START },
    end: { ...COMET_END },
    angle,
    segments,
    rest: { ...COMET_END },
  };
}

// ── SVG rendering ────────────────────────────────────────────────────────────

function dotPath(dots, dx = 0, dy = 0) {
  return dots.map((d) => `M${n2(d.x + dx)} ${n2(d.y + dy)}l.01 0`).join("");
}
function polyPath(pts, dx = 0, dy = 0) {
  return `M${n2(pts[0][0] + dx)} ${n2(pts[0][1] + dy)}${pts.slice(1).map((p) => `L${n2(p[0] + dx)} ${n2(p[1] + dy)}`).join("")}`;
}
function starPath(x, y, R, inner) {
  const pts = [];
  for (let k = 0; k < 8; k += 1) {
    const ang = -Math.PI / 2 + (k * Math.PI) / 4;
    const rad = k % 2 === 0 ? R : inner;
    pts.push(`${n2(x + Math.cos(ang) * rad)} ${n2(y + Math.sin(ang) * rad)}`);
  }
  return `M${pts[0]}L${pts.slice(1).join("L")}Z`;
}

function buildCss() {
  const lines = [];
  lines.push(".hg-galaxy-turn{transform-box:fill-box;transform-origin:50% 50%;animation:hg-spin 240s linear infinite}");
  lines.push("@keyframes hg-spin{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}");
  lines.push(".hg-core{transform-box:fill-box;transform-origin:50% 50%;animation:hg-corebreathe 8s ease-in-out infinite}");
  lines.push("@keyframes hg-corebreathe{0%,100%{transform:scale(1);opacity:.87}50%{transform:scale(1.06);opacity:1}}");
  for (let i = 0; i < TWINKLE_CLASSES; i += 1) {
    lines.push(`.hg-tw${i + 1}{transform-box:fill-box;transform-origin:50% 50%;animation:hg-twinkle ${TWINKLE_DURATIONS[i]}s ease-in-out ${TWINKLE_DELAYS[i]}s infinite}`);
  }
  lines.push("@keyframes hg-twinkle{0%,100%{opacity:1}50%{opacity:.6}}");
  for (let i = 0; i < PULSE_CLASSES; i += 1) {
    lines.push(`.hg-p${i + 1}{transform-box:fill-box;transform-origin:50% 50%;animation:hg-pulse ${PULSE_DURATION}s ease-in-out ${PULSE_DELAYS[i]}s infinite}`);
  }
  lines.push("@keyframes hg-pulse{0%,100%{transform:scale(1);opacity:.9}50%{transform:scale(1.14);opacity:1}}");
  lines.push(`.hg-comet-rest{transform-box:fill-box;transform-origin:50% 50%;animation:hg-comet-resting ${COMET_CYCLE}s linear infinite}`);
  lines.push("@keyframes hg-comet-resting{0%,88%{opacity:1}90%,98%{opacity:0}100%{opacity:1}}");
  for (let i = 0; i < COMET_SEGMENTS; i += 1) {
    lines.push(`.hg-comet-i${i}{transform-box:fill-box;transform-origin:50% 50%;animation:hg-comet-pass ${COMET_CYCLE}s linear ${rnd(i * COMET_STEP, 2)}s infinite}`);
  }
  lines.push("@keyframes hg-comet-pass{0%,91%{opacity:0}91.4%{opacity:.95}91.85%{opacity:0}100%{opacity:0}}");
  lines.push("@media (prefers-reduced-motion: reduce){*{animation:none!important}}");
  return lines.join("\n");
}

function buildSvg(model) {
  const { profile, layout, stage, galaxy, repoStars, labels, dust, comet } = model;
  const { cx, cy, rx, ry } = stage;
  const defs = [];
  defs.push(`<linearGradient id="hg-bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.bg0}"/><stop offset="1" stop-color="${C.bg1}"/></linearGradient>`);
  defs.push(`<linearGradient id="hg-border" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="${W}" y2="${H}"><stop offset="0" stop-color="${C.blue}"/><stop offset="1" stop-color="${C.violet}"/></linearGradient>`);
  defs.push(`<clipPath id="hg-card-clip"><rect x="0.75" y="0.75" width="${W - 1.5}" height="${H - 1.5}" rx="20"/></clipPath>`);
  defs.push(`<radialGradient id="hg-core-grad" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="${C.core}" stop-opacity=".95"/><stop offset=".45" stop-color="${C.coreWarm}" stop-opacity=".55"/><stop offset="1" stop-color="${C.coreWarm}" stop-opacity="0"/></radialGradient>`);
  ACCENTS.forEach((a, i) => {
    defs.push(`<radialGradient id="hg-glow-${i}" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="${a.glow}" stop-opacity=".5"/><stop offset=".55" stop-color="${a.glow}" stop-opacity=".16"/><stop offset="1" stop-color="${a.glow}" stop-opacity="0"/></radialGradient>`);
  });

  const twinkleMarkup = dust.dust.map((s) =>
    `<g class="hg-dust-pos" transform="translate(${n2(s.x)} ${n2(s.y)})"><circle class="hg-tw${s.tw + 1}" cx="0" cy="0" r="${n2(s.r)}" fill="${s.fill}" opacity="${n2(s.opacity)}"/></g>`
  ).join("\n");
  const staticDustMarkup = dust.staticDots.length
    ? `<path class="hg-dust-static" d="${dotPath(dust.staticDots)}" fill="none" stroke="${C.armBlue}" stroke-opacity=".32" stroke-width="1.2" stroke-linecap="round"/>`
    : "";

  // Galaxy geometry is stored in canvas coordinates; render it in the face
  // plane so the inner CSS rotation spins the spiral inside its fixed tilted,
  // flattened ellipse. Rotating canvas coordinates directly would swing the
  // projected ellipse into the copy and off the banner.
  const faceDots = (dots) => dots.map((d) => {
    const [fx, fy] = canvasToFaceLocal(stage, d.x, d.y);
    return { x: fx, y: fy };
  });
  const facePoints = (pts) => pts.map(([x, y]) => canvasToFaceLocal(stage, x, y));
  const gParts = [];
  gParts.push(`<path class="hg-glob" d="${dotPath(faceDots(galaxy.halo))}" fill="none" stroke="${C.armBlue}" stroke-opacity=".5" stroke-width="1.3" stroke-linecap="round"/>`);
  const sat = galaxy.satellite;
  const [satFx, satFy] = canvasToFaceLocal(stage, sat.x, sat.y);
  gParts.push(`<circle class="hg-satellite" cx="${n2(satFx)}" cy="${n2(satFy)}" r="${n2(sat.rx)}" fill="${C.armBlue}" fill-opacity=".22"/>`);
  galaxy.secondaryBuckets.forEach((b) => {
    if (!b.dots.length) return;
    gParts.push(`<path class="hg-arm-dots hg-arm-secondary" d="${dotPath(faceDots(b.dots))}" fill="none" stroke="${b.color}" stroke-opacity=".45" stroke-width="${n2(b.width)}" stroke-linecap="round"/>`);
  });
  galaxy.mainDots.forEach((b) => {
    if (!b.dots.length) return;
    gParts.push(`<path class="hg-arm-dots" d="${dotPath(faceDots(b.dots))}" fill="none" stroke="${b.color}" stroke-width="${n2(b.width)}" stroke-linecap="round"/>`);
  });
  galaxy.dust.forEach((pts) => {
    gParts.push(`<path class="hg-dust" d="${polyPath(facePoints(pts))}" fill="none" stroke="${C.bg0}" stroke-opacity=".45" stroke-width="6" stroke-linecap="round"/>`);
  });
  gParts.push(`<path class="hg-knots" d="${dotPath(faceDots(galaxy.knots))}" fill="none" stroke="#D58BFF" stroke-opacity=".7" stroke-width="2.4" stroke-linecap="round"/>`);
  // Symmetric anchor keeps the rotating group's fill-box centre exactly on
  // the stage centre, so the slow spin never drifts.
  gParts.push(`<circle class="hg-galaxy-anchor-ring" cx="0" cy="0" r="${n2(rx)}" fill="none"/>`);
  const galaxyMarkup = `<g class="hg-galaxy" data-seed="${esc(galaxy.seed)}" data-cx="${n2(cx)}" data-cy="${n2(cy)}" data-rx="${n2(rx)}" data-ry="${n2(ry)}" data-arms="2" data-main-dots="${galaxy.counts.main}" data-secondary-dots="${galaxy.counts.secondary}" data-fallback="${stage.fallback}">\n<g class="hg-galaxy-anchor" transform="translate(${n2(cx)} ${n2(cy)}) rotate(${n2(stage.tiltDeg)}) scale(1 ${n2(GALAXY_FLAT)})">\n<g class="hg-galaxy-turn">\n${gParts.join("\n")}\n</g>\n</g>\n</g>`;

  const coreMarkup = `<g class="hg-core-pos" transform="translate(${n2(cx)} ${n2(cy)})">\n<g class="hg-core"><ellipse cx="0" cy="0" rx="${n2(galaxy.core.rx)}" ry="${n2(galaxy.core.ry)}" transform="rotate(${n2(galaxy.core.rot)})" fill="url(#hg-core-grad)"/><circle cx="0" cy="0" r="2.2" fill="${C.core}"/></g>\n<g class="hg-lens" opacity=".3" stroke="${C.core}" stroke-width="1.2" stroke-linecap="round"><line x1="${n2(-galaxy.lens.h)}" y1="0" x2="${n2(galaxy.lens.h)}" y2="0"/><line x1="0" y1="${n2(-galaxy.lens.v)}" x2="0" y2="${n2(galaxy.lens.v)}"/></g>\n</g>`;

  const repoMarkup = repoStars.map((s) => `<g class="hg-repo-star" data-repo-name="${esc(s.name)}" data-arm="${s.arm}" data-recent="${s.recent}" data-x="${n2(s.x)}" data-y="${n2(s.y)}" data-r="${n2(s.r)}" transform="translate(${n2(s.x)} ${n2(s.y)})"><g class="hg-star-pulse hg-p${s.pulseIndex + 1}"><circle cx="0" cy="0" r="${n2(s.haloR)}" fill="url(#hg-glow-${s.accentIndex})" opacity=".5"/><path d="${starPath(0, 0, s.r, s.r * 0.26)}" fill="${s.accent.color}"/><circle cx="0" cy="0" r="${n2(s.r * 0.34)}" fill="${C.ink}" opacity=".9"/></g></g>`).join("\n");

  const leaderMarkup = labels.length
    ? `<g class="hg-leader-lines">\n${labels.map((l) => `<line x1="${n2(l.line.x1)}" y1="${n2(l.line.y1)}" x2="${n2(l.line.x2)}" y2="${n2(l.line.y2)}" stroke="${l.color}" stroke-opacity=".42" stroke-width="1.1" stroke-linecap="round"/>`).join("\n")}\n</g>`
    : "";
  const labelsMarkup = labels.length
    ? `<g class="hg-repo-labels">\n${labels.map((l) => `<text class="hg-repo-label" data-field="repo-label" data-repo-name="${esc(l.repoName)}" x="${n2(l.x)}" y="${n2(l.y)}" font-size="${MIN_TEXT}" font-weight="600" fill="${C.ink}">${esc(l.label)}</text>`).join("\n")}\n</g>`
    : "";

  const copyMarkup = layout.items.map((it) => {
    const tracking = it.tracking ? ` letter-spacing="${n2(it.tracking)}"` : "";
    return `<text class="hg-${it.field}" data-field="${it.field}" data-line="${it.line}" x="${n2(it.x)}" y="${n2(it.y)}" font-size="${it.size}" font-weight="${it.weight}"${tracking} fill="${it.fill}">${esc(it.text)}</text>`;
  }).join("\n");

  const cometMarkup = `<g class="hg-comet">\n<g class="hg-comet-pos" transform="translate(${n2(comet.rest.x)} ${n2(comet.rest.y)})"><path class="hg-comet-rest" d="${starPath(0, 0, 4.8, 1.5)}" fill="${C.comet}" opacity="1"/></g>\n${comet.segments.map((seg, i) => `<g class="hg-comet-pos" transform="translate(${n2(seg.x)} ${n2(seg.y)}) rotate(${n2(comet.angle)})"><line class="hg-comet-seg hg-comet-i${i}" x1="-6" y1="0" x2="6" y2="0" stroke="${C.ink}" stroke-width="1.6" stroke-linecap="round" opacity="0"/></g>`).join("\n")}\n</g>`;

  const repoNames = repoStars.map((s) => s.name);
  const title = profile.name ? `${profile.name} — repository galaxy` : "Repository galaxy";
  const desc = `An animated spiral galaxy where each named star is one of ${profile.name || "the profile"}'s GitHub repositories: ${repoNames.length ? repoNames.join(", ") : "none yet"}. The text on the left never animates; reduced motion keeps the banner still.`;
  const css = buildCss();

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="hg-title hg-desc" font-family="${esc(FONT_STACK)}" data-stage-cx="${n2(stage.cx)}" data-stage-cy="${n2(stage.cy)}" data-stage-rx="${n2(stage.rx)}" data-stage-ry="${n2(stage.ry)}" data-stage-fallback="${stage.fallback}" data-repo-count="${repoStars.length}" data-label-count="${labels.length}" data-seed="${esc(galaxy.seed)}">
<title id="hg-title">${esc(title)}</title>
<desc id="hg-desc">${esc(desc)}</desc>
<style>${css}</style>
<defs>
${defs.join("\n")}
</defs>
<g clip-path="url(#hg-card-clip)">
<rect x="0" y="0" width="${W}" height="${H}" fill="url(#hg-bg)"/>
<g class="hg-background">
${staticDustMarkup}
${twinkleMarkup}
</g>
${galaxyMarkup}
${coreMarkup}
<g class="hg-repo-stars">
${repoMarkup}
</g>
${leaderMarkup}
${labelsMarkup}
<g class="hg-copy">
${copyMarkup}
</g>
${cometMarkup}
</g>
<rect class="hg-card-border" x="0.75" y="0.75" width="${W - 1.5}" height="${H - 1.5}" rx="20" fill="none" stroke="url(#hg-border)" stroke-opacity=".5" stroke-width="1.5"/>
</svg>
`;
}

function resolveNow(repos, now) {
  if (Number.isFinite(now)) return now;
  const stamps = repos.map(pushedMs).filter(Number.isFinite);
  return stamps.length ? Math.max(...stamps) : 0;
}

function buildFromData({ repos, profile = DEFAULT_PROFILE, now = null }) {
  const normalized = repos.map((r, i) => normalizeRepo(r, i));
  const effectiveNow = resolveNow(normalized, now);
  const layout = buildTextLayout(profile);
  const stage = findStage(layout);
  const galaxy = generateGalaxy(stage, HERO_GALAXY_OPTIONS);
  const repoStars = generateRepoStars(normalized, stage, galaxy, effectiveNow);
  const labels = placeRepoLabels(repoStars, layout, stage);
  const dust = generateDust(repoStars, layout.items, labels);
  const comet = generateComet();
  const model = { repos: normalized, profile, now: effectiveNow, layout, stage, galaxy, repoStars, labels, dust, comet };
  const svg = buildSvg(model);
  return { ...model, svg, rebuild: () => buildFromData({ repos: normalized, profile, now: effectiveNow }).svg };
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
    for (const am of rawAttrs.matchAll(/([\w:.-]+)\s*=\s*"([^"]*)"/g)) attrs[am[1]] = unesc(am[2]);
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
  return animationDecls(node.body).some((d) => !/^none(?:\s*!important)?$/i.test(d.val));
}
function cssAnimatedClasses(parsed) {
  const set = new Set();
  for (const node of parsed) {
    if (node.type !== "rule" || !isAnimatingRule(node)) continue;
    for (const m of node.selector.matchAll(/\.(hg-[A-Za-z0-9_-]+)/g)) set.add(m[1]);
  }
  return set;
}
function hasAnyClass(el, set) {
  return (el.attrs.class || "").split(/\s+/).some((c) => set.has(c));
}

function parseTextRuns(el) {
  const baseSize = Number(el.attrs["font-size"] || 14);
  const tracking = Number(el.attrs["letter-spacing"] || 0);
  const runs = [];
  const direct = el.text.trim();
  if (direct) runs.push({ text: unesc(el.text), size: baseSize, fill: el.attrs.fill || "#000000", weight: el.attrs["font-weight"] || "400", tracking });
  for (const ch of el.children) {
    if (ch.name !== "tspan") continue;
    const size = Number(ch.attrs["font-size"] || baseSize);
    runs.push({ text: unesc(ch.text), size, fill: ch.attrs.fill || el.attrs.fill || "#000000", weight: ch.attrs["font-weight"] || el.attrs["font-weight"] || "400", tracking: Number(ch.attrs["letter-spacing"] || tracking) });
  }
  return runs;
}
function svgTextBoxes(tree) {
  return findAll(tree, (el) => el.name === "text").map((el) => {
    const x = Number(el.attrs.x || 0);
    const y = Number(el.attrs.y || 0);
    const baseSize = Number(el.attrs["font-size"] || 14);
    const runs = parseTextRuns(el);
    const width = runs.reduce((sum, run) => sum + textWidth(run.text, run.size, run.tracking), 0);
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

function parseTranslate(transform) {
  const m = String(transform || "").match(/translate\(\s*(-?[\d.]+)(?:[ ,]+(-?[\d.]+))?\s*\)/);
  return m ? { x: Number(m[1]), y: Number(m[2] || 0) } : null;
}
function localBBox(node) {
  if (["g", "svg"].includes(node.name)) {
    let box = null;
    for (const ch of node.children) {
      const b = localBBox(ch);
      if (!b) continue;
      if (!box) box = { ...b };
      else {
        box.minX = Math.min(box.minX, b.minX);
        box.maxX = Math.max(box.maxX, b.maxX);
        box.minY = Math.min(box.minY, b.minY);
        box.maxY = Math.max(box.maxY, b.maxY);
      }
    }
    return box;
  }
  if (node.name === "circle") {
    const cx = Number(node.attrs.cx || 0), cy = Number(node.attrs.cy || 0), r = Number(node.attrs.r || 0);
    return { minX: cx - r, maxX: cx + r, minY: cy - r, maxY: cy + r };
  }
  if (node.name === "ellipse") {
    const cx = Number(node.attrs.cx || 0), cy = Number(node.attrs.cy || 0), rx = Number(node.attrs.rx || 0), ry = Number(node.attrs.ry || 0);
    return { minX: cx - rx, maxX: cx + rx, minY: cy - ry, maxY: cy + ry };
  }
  if (node.name === "line") {
    const xs = [Number(node.attrs.x1 || 0), Number(node.attrs.x2 || 0)];
    const ys = [Number(node.attrs.y1 || 0), Number(node.attrs.y2 || 0)];
    return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
  }
  if (node.name === "rect") {
    const x = Number(node.attrs.x || 0), y = Number(node.attrs.y || 0), w = Number(node.attrs.width || 0), h = Number(node.attrs.height || 0);
    return { minX: x, maxX: x + w, minY: y, maxY: y + h };
  }
  if (node.name === "path") {
    const nums = [...String(node.attrs.d || "").matchAll(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi)].map((m) => Number(m[0]));
    if (nums.length < 2) return null;
    const xs = [], ys = [];
    for (let i = 0; i + 1 < nums.length; i += 2) { xs.push(nums[i]); ys.push(nums[i + 1]); }
    return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
  }
  return null;
}

function parseDeclarations(body) {
  return String(body).split(";").map((s) => s.trim()).filter(Boolean).map((decl) => {
    const idx = decl.indexOf(":");
    if (idx === -1) return null;
    return { prop: decl.slice(0, idx).trim().toLowerCase(), val: decl.slice(idx + 1).trim() };
  }).filter(Boolean);
}
function boxRect(box) {
  return { x: box.x, y: box.top, w: box.w, h: box.bottom - box.top, top: box.top, bottom: box.bottom };
}
function rectsOverlap(a, b, pad = 0) {
  return a.x < b.x + b.w + pad && a.x + a.w + pad > b.x && a.y < b.y + b.h + pad && a.y + a.h + pad > b.y;
}
function keyframeBlocks(body) {
  const blocks = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(body))) blocks.push({ selector: m[1].trim(), decls: parseDeclarations(m[2]) });
  return blocks;
}
function rootSvg(tree) {
  const root = tree.children.find((c) => c.name === "svg");
  assert(root, "no <svg> root");
  return root;
}

function guardXmlValidity(built) {
  const bytes = Buffer.byteLength(built.svg, "utf8");
  assert(bytes < MAX_BYTES, `${(bytes / 1024).toFixed(1)} KB exceeds 150 KB`);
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
  return `well-formed XML (${checker}), ${(bytes / 1024).toFixed(1)} KB < 150 KB`;
}

function guardDocument(built) {
  const tree = parseTree(built.svg);
  const root = rootSvg(tree);
  assert(root.attrs.xmlns === "http://www.w3.org/2000/svg", "SVG namespace missing");
  assert(Number(root.attrs.width) === W && Number(root.attrs.height) === H, "canvas size must be 1280x360");
  assert(root.attrs.viewBox === `0 0 ${W} ${H}`, "viewBox mismatch");
  assert(root.attrs.role === "img" && root.attrs["aria-labelledby"] === "hg-title hg-desc", "accessible image labels missing");
  assert(root.attrs["font-family"] === FONT_STACK, "root must set the single system font stack");
  const fontAttrs = [...walk(tree)].filter((el) => el !== tree && el !== root).filter((el) => el.attrs["font-family"] || /font-family/i.test(el.attrs.style || ""));
  assert(fontAttrs.length === 0, "font-family must be set once on the root <svg>, not per element");
  assert((built.svg.match(/font-family/g) || []).length === 1, "font-family must appear exactly once");
  const ids = findAll(tree, (el) => el.attrs.id).map((el) => el.attrs.id);
  assert(new Set(ids).size === ids.length, "duplicate SVG id");
  const forbidden = ["filter", "mask", "foreignObject", "script", "animate", "animateMotion", "animateColor", "animateTransform", "set"];
  for (const el of walk(tree)) {
    if (el === tree) continue;
    assert(!forbidden.includes(el.name), `<${el.name}> is forbidden`);
    for (const [name, value] of Object.entries(el.attrs)) {
      if (name === "xmlns" || name === "xmlns:xlink" || name === "style") continue;
      assert(!/^(?:https?:)?\/\//i.test(value.trim()), `external URL in ${name}="${value}"`);
    }
    if (el.attrs.style) {
      assert(!/animation|filter|blur|font-family/i.test(el.attrs.style), "inline style may not animate, blur or set fonts");
    }
  }
  const css = extractCss(built.svg);
  assert(!/@import|@font-face|prefers-color-scheme/i.test(css), "external/theme-dependent CSS is forbidden");
  assert(!/url\(\s*["']?(?:https?:)?\/\//i.test(css), "external URL in CSS");
  assert(!/currentColor/i.test(built.svg), "currentColor would inherit page theme");
  const title = findFirst(tree, (el) => el.name === "title");
  const desc = findFirst(tree, (el) => el.name === "desc");
  assert(title && elementText(title).trim(), "accessible <title> missing");
  assert(desc && /repositor(?:y|ies)/i.test(elementText(desc)), "accessible <desc> missing");
  return "1280x360 viewBox, one root font-family, unique ids, no SMIL/filter/mask/script/external URL/theme colour";
}

function guardCopyText(built) {
  const tree = parseTree(built.svg);
  const textEls = findAll(tree, (el) => el.name === "text");
  const copyEls = textEls.filter((el) => el.attrs["data-field"] !== "repo-label");
  const layout = built.layout;
  assert(copyEls.length === layout.items.length, `expected ${layout.items.length} copy text elements, found ${copyEls.length}`);
  for (const item of layout.items) {
    const matches = copyEls.filter((el) => el.attrs["data-field"] === item.field && Number(el.attrs["data-line"]) === item.line);
    assert(matches.length === 1, `copy line ${item.field}/${item.line} missing or duplicated`);
    const el = matches[0];
    assert(elementText(el) === item.text, `copy line "${item.text}" content mismatch`);
    assert(Math.abs(Number(el.attrs.x) - rnd(item.x, 2)) < 0.011 && Math.abs(Number(el.attrs.y) - rnd(item.y, 2)) < 0.011, `copy line "${item.text}" position mismatch`);
    assert(Number(el.attrs["font-size"]) === item.size, `copy line "${item.text}" font-size mismatch`);
    assert(el.attrs["font-weight"] === String(item.weight), `copy line "${item.text}" font-weight mismatch`);
    assert(el.attrs.fill === item.fill, `copy line "${item.text}" fill mismatch`);
    assert(!el.attrs["font-family"] && !el.attrs.style, "copy text may not set its own font/style");
  }
  for (const field of ["eyebrow", "name", "tagline"]) {
    const value = clean(built.profile[field]);
    const found = copyEls.filter((el) => el.attrs["data-field"] === field);
    if (value) assert(found.length > 0, `profile field ${field} is present but not rendered`);
    else assert(found.length === 0, `empty profile field ${field} must be omitted`);
  }
  const boxes = svgTextBoxes(tree);
  const copyBoxes = boxes.filter((b) => b.el.attrs["data-field"] !== "repo-label");
  for (const box of copyBoxes) {
    assert(box.x >= TEXT_X - 1e-6, `text "${box.text}" starts left of x=${TEXT_X}`);
    assert(box.x + box.w <= STAGE_LEFT_LIMIT + 1e-6, `text "${box.text}" ends beyond the left ~55% column`);
    assert(box.top >= 0 && box.bottom <= H, `text "${box.text}" leaves the canvas vertically`);
  }
  for (let i = 0; i < copyBoxes.length; i += 1) {
    for (let j = i + 1; j < copyBoxes.length; j += 1) {
      assert(!rectsOverlap(boxRect(copyBoxes[i]), boxRect(copyBoxes[j])), `copy text "${copyBoxes[i].text}" overlaps "${copyBoxes[j].text}"`);
    }
  }
  const hiddenParents = [];
  for (const el of textEls) {
    for (let p = el; p; p = p.parent) {
      if (p.attrs && Number(p.attrs.opacity ?? 1) <= 0) hiddenParents.push(el);
      if (p.attrs && /display\s*:\s*none|visibility\s*:\s*hidden/i.test(p.attrs.style || "")) hiddenParents.push(el);
    }
  }
  assert(hiddenParents.length === 0, "text is hidden at rest");
  return `${copyEls.length} copy line(s), all >=${MIN_TEXT} units, inside left ${Math.round((STAGE_LEFT_LIMIT / W) * 100)}%, opaque, system font inherited from root`;
}

function guardTextAgainstStage(built) {
  const tree = parseTree(built.svg);
  const boxes = svgTextBoxes(tree);
  for (const box of boxes) {
    assert(box.top >= 0 && box.bottom <= H && box.x >= 0 && box.x + box.w <= W, `text "${box.text}" leaves the canvas`);
    assert(!boxOverlapsEllipse(box, built.stage, 0), `text "${box.text}" overlaps the galaxy stage`);
  }
  const copy = boxes.filter((b) => b.el.attrs["data-field"] !== "repo-label");
  const labels = boxes.filter((b) => b.el.attrs["data-field"] === "repo-label");
  for (const label of labels) {
    for (const other of copy) {
      assert(!rectsOverlap(boxRect(label), boxRect(other), 1), `repo label "${label.text}" overlaps copy "${other.text}"`);
    }
    for (const other of labels) {
      if (label === other) continue;
      assert(!rectsOverlap(boxRect(label), boxRect(other), 1), `repo labels "${label.text}" and "${other.text}" overlap`);
    }
  }
  return `${boxes.length} text element(s) clear of the tilted stage ellipse; labels clear of copy and each other`;
}

function guardContrastAndColours(built) {
  const tree = parseTree(built.svg);
  const boxes = svgTextBoxes(tree);
  let minRatio = Infinity;
  for (const box of boxes) {
    const field = box.el.attrs["data-field"];
    for (const run of box.runs) {
      assert(/^#[0-9A-Fa-f]{6}$/.test(run.fill), `text "${run.text}" has a non-hex fill ${run.fill}`);
      assert(run.size >= MIN_TEXT, `text "${run.text}" font-size ${run.size} < ${MIN_TEXT}`);
      const topBase = mix(C.bg0, C.bg1, clamp(box.top / H, 0, 1));
      const bottomBase = mix(C.bg0, C.bg1, clamp(box.bottom / H, 0, 1));
      const ratio = Math.min(contrastRatio(run.fill, topBase), contrastRatio(run.fill, bottomBase));
      minRatio = Math.min(minRatio, ratio);
      assert(ratio >= 4.5, `text "${run.text}" contrast ${ratio.toFixed(2)}:1 < 4.5:1`);
      const expected = field === "eyebrow" ? C.cyan : field === "tagline" ? C.muted : C.ink;
      assert(run.fill === expected, `text "${run.text}" must use ${expected} for ${field}`);
    }
  }
  assert(!built.svg.toUpperCase().includes("#68758A"), "forbidden dim #68758A text colour found");
  return `all text contrast >= 4.5:1 (minimum ${minRatio.toFixed(2)}:1); ink #F5F7FF, secondary #9BA8BD, accent #42D9FF`;
}

function guardStageGeometry(built) {
  const tree = parseTree(built.svg);
  const root = rootSvg(tree);
  const { stage, layout, galaxy } = built;
  assert(stage.rx >= FALLBACK_RX_MIN && stage.rx <= STAGE_RX_MAX, `stage rx ${stage.rx} outside allowed range`);
  if (stage.fallback) assert(stage.rx < STAGE_RX_MIN, "fallback stage must be smaller than the normal minimum");
  else assert(stage.rx >= STAGE_RX_MIN, "normal stage below minimum rx");
  assert(Math.abs(stage.ry / stage.rx - GALAXY_FLAT) < 1e-9, "galaxy ry must be 0.55 * rx");
  assert(Math.abs(stage.tiltDeg - GALAXY_TILT_DEG) < 1e-9, "galaxy tilt must be -20 degrees");
  assert(stage.bbox.x >= STAGE_LEFT_LIMIT - 1e-6, "stage must stay in the right ~45%");
  assert(stage.bbox.x + stage.bbox.w <= W - STAGE_EDGE + 1e-6 && stage.bbox.y >= STAGE_EDGE - 1e-6 && stage.bbox.y + stage.bbox.h <= H - STAGE_EDGE + 1e-6, "stage leaves the card safe area");
  const padded = paddedTextBoxes(layout);
  assert(rectClearOfBoxes(stage.bbox.x, stage.bbox.y, stage.bbox.w, stage.bbox.h, padded, STAGE_SEARCH_CLEAR), "stage bbox not clear of padded text boxes");
  assert(cometClearOfStage(stage), "comet corridor intersects the stage ellipse");
  for (const seg of built.comet.segments) {
    assert(!pointInEllipse(seg.x, seg.y, stage, 2), "comet segment intersects the stage ellipse");
  }
  const recomputed = findStage(layout);
  assert(recomputed.cx === stage.cx && recomputed.cy === stage.cy && recomputed.rx === stage.rx, "stage is not the computed largest empty ellipse for the text boxes");

  assert(Number(root.attrs["data-stage-cx"]) === rnd(stage.cx, 2) && Number(root.attrs["data-stage-cy"]) === rnd(stage.cy, 2), "stage centre attributes mismatch");
  assert(Number(root.attrs["data-stage-rx"]) === rnd(stage.rx, 2) && Number(root.attrs["data-stage-ry"]) === rnd(stage.ry, 2), "stage radii attributes mismatch");
  assert(root.attrs["data-stage-fallback"] === String(stage.fallback), "stage fallback attribute mismatch");
  assert(root.attrs["data-seed"] === galaxy.seed, "root seed mismatch");

  const galaxyEl = findFirst(tree, (el) => el.name === "g" && hasClass(el, "hg-galaxy"));
  assert(galaxyEl, "galaxy group missing");
  assert(Number(galaxyEl.attrs["data-cx"]) === rnd(stage.cx, 2) && Number(galaxyEl.attrs["data-cy"]) === rnd(stage.cy, 2), "galaxy centre metadata mismatch");
  assert(Number(galaxyEl.attrs["data-rx"]) === rnd(stage.rx, 2) && Number(galaxyEl.attrs["data-ry"]) === rnd(stage.ry, 2), "galaxy radii metadata mismatch");
  assert(galaxyEl.attrs["data-seed"] === HERO_SEED, "hero galaxy must use its own seed, distinct from Leadership");
  assert(galaxyEl.attrs["data-fallback"] === String(stage.fallback), "galaxy fallback metadata mismatch");
  assert(galaxyEl.attrs["data-main-dots"] === String(galaxy.counts.main) && galaxyEl.attrs["data-secondary-dots"] === String(galaxy.counts.secondary), "galaxy dot metadata mismatch");
  assert(galaxy.counts.main === 112 && galaxy.counts.secondary === 24 && galaxy.counts.knots === 8 && galaxy.counts.halo === 6, "hero galaxy dot counts changed");
  const dotsTotal = galaxy.counts.main + galaxy.counts.secondary + galaxy.counts.knots + galaxy.counts.halo;
  assert(dotsTotal <= 150, `rotating galaxy carries ${dotsTotal} dots, over the ~150 cap`);

  const anchor = findFirst(galaxyEl, (el) => el.name === "g" && hasClass(el, "hg-galaxy-anchor"));
  assert(anchor, "galaxy position anchor missing");
  const expectedAnchor = `translate(${n2(stage.cx)} ${n2(stage.cy)}) rotate(${n2(stage.tiltDeg)}) scale(1 ${n2(GALAXY_FLAT)})`;
  assert(anchor.attrs.transform === expectedAnchor, `galaxy anchor transform should be "${expectedAnchor}"`);
  const turn = anchor.children.find((c) => c.name === "g" && hasClass(c, "hg-galaxy-turn"));
  assert(turn, "galaxy rotating inner group missing");
  const dotM = (el) => (el.attrs.d.match(/M/g) || []).length;
  const glob = findFirst(turn, (el) => hasClass(el, "hg-glob"));
  const knots = findFirst(turn, (el) => hasClass(el, "hg-knots"));
  const armDots = findAll(turn, (el) => hasClass(el, "hg-arm-dots"));
  assert(glob && dotM(glob) === 6 && knots && dotM(knots) === 8, "halo/knot dot paths mismatch");
  const mainDots = armDots.filter((p) => !hasClass(p, "hg-arm-secondary")).reduce((sum, p) => sum + dotM(p), 0);
  const secDots = armDots.filter((p) => hasClass(p, "hg-arm-secondary")).reduce((sum, p) => sum + dotM(p), 0);
  assert(mainDots === 112 && secDots === 24, `rendered galaxy dots ${mainDots}/${secDots} != 112/24`);
  const anchorRing = findFirst(turn, (el) => hasClass(el, "hg-galaxy-anchor-ring"));
  assert(anchorRing && Number(anchorRing.attrs.cx) === 0 && Number(anchorRing.attrs.cy) === 0 && Number(anchorRing.attrs.r) === rnd(stage.rx, 2), "symmetric galaxy rotation anchor ring missing");
  return `rx=${stage.rx} (${stage.fallback ? "fallback" : "normal"}), centre (${stage.cx}, ${stage.cy}), tilt -20A°, flatten 0.55; ${dotsTotal} dots <= 150; comet corridor clear`;
}

function guardRepoStars(built) {
  const tree = parseTree(built.svg);
  const root = rootSvg(tree);
  const expected = generateRepoStars(built.repos, built.stage, built.galaxy, built.now);
  const els = findAll(tree, (el) => el.name === "g" && hasClass(el, "hg-repo-star"));
  assert(Number(root.attrs["data-repo-count"]) === expected.length, "repo count attribute mismatch");
  assert(els.length === expected.length, `expected ${expected.length} repo stars, found ${els.length}`);
  const boxes = svgTextBoxes(tree);
  for (const star of expected) {
    assert(built.repos.some((repo) => repo.name === star.name), `star "${star.name}" is not a fetched repository`);
    const el = els.find((e) => e.attrs["data-repo-name"] === star.name);
    assert(el, `star element for "${star.name}" missing`);
    assert(el.attrs["data-arm"] === String(star.arm) && el.attrs["data-recent"] === String(star.recent), `star "${star.name}" arm/recency metadata mismatch`);
    assert(Math.abs(Number(el.attrs["data-x"]) - rnd(star.x, 2)) < 0.011 && Math.abs(Number(el.attrs["data-y"]) - rnd(star.y, 2)) < 0.011, `star "${star.name}" position metadata mismatch`);
    assert(el.attrs.transform === `translate(${n2(star.x)} ${n2(star.y)})`, `star "${star.name}" position transform mismatch`);
    assert(Number(el.attrs["data-r"]) === rnd(star.r, 2), `star "${star.name}" radius metadata mismatch`);
    assert(star.r === (star.recent ? STAR_R_RECENT : STAR_R), `star "${star.name}" size must depend only on push recency`);
    assert(star.arm === (hashSeed(star.name) % 2), `star "${star.name}" arm must come from its name hash`);
    const [fx, fy] = armFacePoint(star.theta, star.arm, 0);
    const [ex, ey] = faceToCanvas(built.stage, fx, fy);
    assert(Math.hypot(ex - star.x, ey - star.y) < 1e-6, `star "${star.name}" is not on the seeded spiral arm angle`);
    assert(star.x - star.haloR >= 0 && star.x + star.haloR <= W && star.y - star.haloR >= 0 && star.y + star.haloR <= H, `star "${star.name}" halo leaves the canvas`);
    for (const box of boxes) {
      assert(!circleHitsBox(star.x, star.y, star.haloR, box, 0), `star "${star.name}" sits behind text "${box.text}"`);
    }
    const pulse = el.children.find((c) => c.name === "g" && hasClass(c, "hg-star-pulse"));
    assert(pulse && hasClass(pulse, `hg-p${star.pulseIndex + 1}`), `star "${star.name}" pulse wrapper missing`);
    const path = pulse.children.find((c) => c.name === "path");
    assert(path && path.attrs.fill === star.accent.color, `star "${star.name}" accent mismatch`);
  }
  return `${expected.length} repo star(s) hash-placed on the spiral, sized only by recency, inside the canvas and clear of text`;
}

function guardRepoLabels(built) {
  const tree = parseTree(built.svg);
  const root = rootSvg(tree);
  const labelEls = findAll(tree, (el) => el.name === "text" && el.attrs["data-field"] === "repo-label");
  const leaderEls = findAll(tree, (el) => el.name === "line" && el.parent && hasClass(el.parent, "hg-leader-lines"));
  assert(labelEls.length === built.labels.length && leaderEls.length === built.labels.length, "repo label/leader line count mismatch");
  assert(labelEls.length <= MAX_REPO_LABELS, `more than ${MAX_REPO_LABELS} repo labels`);
  assert(Number(root.attrs["data-label-count"]) === labelEls.length, "label count attribute mismatch");
  const top = [...built.repoStars]
    .sort((a, b) => b.pushedMs - a.pushedMs || a.name.localeCompare(b.name))
    .slice(0, MAX_REPO_LABELS)
    .map((s) => s.name);
  const seen = new Set();
  const copyBoxes = paddedTextBoxes(built.layout);
  for (const label of built.labels) {
    assert(top.includes(label.repoName), `label for "${label.repoName}" is not among the most recently pushed repos`);
    assert(!seen.has(label.repoName), `duplicate label for "${label.repoName}"`);
    seen.add(label.repoName);
    assert(label.label === label.repoName && label.w <= W * 0.35, `label "${label.repoName}" is too long`);
    const el = labelEls.find((e) => e.attrs["data-repo-name"] === label.repoName);
    assert(el && elementText(el) === label.repoName, `label text for "${label.repoName}" mismatch`);
    assert(Number(el.attrs["font-size"]) === MIN_TEXT && el.attrs["font-weight"] === "600" && el.attrs.fill === C.ink, `label "${label.repoName}" must be 14-unit ink text`);
    assert(label.box.x >= STAGE_LEFT_LIMIT - 1e-6 && label.box.x + label.box.w <= W - 8 + 1e-6, `label "${label.repoName}" leaves the right side`);
    assert(label.box.top >= 8 - 1e-6 && label.box.bottom <= H - 8 + 1e-6, `label "${label.repoName}" leaves the canvas vertically`);
    assert(!boxOverlapsEllipse(label.box, built.stage, 4), `label "${label.repoName}" is not on empty space outside the stage`);
    assert(!rectsOverlap(boxRect(label.box), boxRect(COMET_RESERVE), 0), `label "${label.repoName}" blocks the comet corridor`);
    assert(rectClearOfBoxes(label.box.x, label.box.top, label.box.w, label.box.h, copyBoxes, 0), `label "${label.repoName}" overlaps copy padding`);
    for (const other of built.labels) {
      if (other === label) continue;
      assert(!rectsOverlap(boxRect(label.box), boxRect(other.box), 0), `labels "${label.repoName}" and "${other.repoName}" overlap`);
    }
    const p0 = { x: label.line.x1, y: label.line.y1 };
    const p1 = { x: label.line.x2, y: label.line.y2 };
    assert(label.line.x1 >= 0 && label.line.x1 <= W && label.line.y1 >= 0 && label.line.y1 <= H && label.line.x2 >= 0 && label.line.x2 <= W && label.line.y2 >= 0 && label.line.y2 <= H, "leader line leaves the canvas");
    for (const box of [...copyBoxes, ...built.labels.filter((l) => l !== label).map((l) => ({ ...l.box }))]) {
      assert(!segmentHitsBox(p0, p1, box, 0), `leader line for "${label.repoName}" crosses a text block`);
    }
  }
  return `${built.labels.length} of ${top.length} newest repo(s) labelled in 14-unit text outside the stage${built.labels.length ? ` (${built.labels.map((l) => l.repoName).join(", ")})` : ""}`;
}

function guardAnimationAllowlist(built) {
  const tree = parseTree(built.svg);
  const css = extractCss(built.svg);
  const parsed = parseCss(css);
  const forbidden = ["animate", "animateMotion", "animateTransform", "animateColor", "set"];
  for (const el of walk(tree)) {
    if (el === tree) continue;
    assert(!forbidden.includes(el.name), `<${el.name}> SMIL is forbidden`);
    if (el.attrs.style) assert(!/animation/i.test(el.attrs.style), "inline animation style is forbidden");
  }
  const animatedClasses = cssAnimatedClasses(parsed);
  for (const node of parsed) {
    if (node.type === "keyframes") {
      assert(/^hg-[A-Za-z0-9_-]+$/.test(node.name), `keyframes "${node.name}" must start hg-`);
      const blocks = keyframeBlocks(node.body);
      assert(blocks.length > 0, `keyframes "${node.name}" has no blocks`);
      for (const block of blocks) {
        for (const decl of block.decls) {
          if (decl.prop === "opacity") {
            const vals = [...decl.val.matchAll(/-?[\d.]+/g)].map((m) => Number(m[0]));
            assert(vals.length > 0 && vals.every((v) => v >= 0 && v <= 1), `keyframes "${node.name}" opacity out of range`);
            continue;
          }
          if (decl.prop === "transform") {
            const fns = [...decl.val.matchAll(/([A-Za-z]+)\(([^)]*)\)/g)];
            const leftover = decl.val.replace(/[A-Za-z]+\([^)]*\)/g, "").trim();
            assert(fns.length > 0 && leftover === "", `keyframes "${node.name}" has a non-function transform`);
            for (const fn of fns) {
              const name = fn[1];
              assert(name === "scale" || name === "rotate", `keyframes "${node.name}" use forbidden transform ${name}()`);
              assert(name !== "rotate" || node.name === "hg-spin", `only the galaxy spin (hg-spin) may rotate; "${node.name}" uses rotate()`);
            }
            continue;
          }
          assert(false, `keyframes "${node.name}" animate forbidden property "${decl.prop}"`);
        }
      }
      continue;
    }
    if (node.type === "rule" && isAnimatingRule(node)) {
      const stripped = node.selector.replace(/\.[A-Za-z0-9_-]+/g, "").replace(/[\s,>+~]/g, "");
      assert(stripped === "", `animating selector "${node.selector}" must target only classes`);
      for (const m of node.selector.matchAll(/\.([A-Za-z0-9_-]+)/g)) assert(m[1].startsWith("hg-"), `animated class ${m[1]} is outside the hero prefix`);
      assert(/transform-box\s*:\s*fill-box/.test(node.body), `animating rule "${node.selector}" needs transform-box:fill-box`);
      assert(/transform-origin\s*:\s*(?:50%\s+50%|center)/.test(node.body), `animating rule "${node.selector}" needs transform-origin:50% 50%`);
    }
  }
  for (const el of walk(tree)) {
    if (el === tree) continue;
    if (hasAnyClass(el, animatedClasses)) {
      assert(el.name !== "text", "a <text> element animates");
      assert(findAll(el, (c) => c.name === "text").length === 0, "an animated element contains text");
      assert(el.parent && /translate\(/.test(el.parent.attrs.transform || ""), `animated ${el.attrs.class} needs an outer position group with a translate transform`);
      const bbox = localBBox(el);
      assert(bbox, `cannot measure animated shape ${el.attrs.class}`);
      assert(Math.abs((bbox.minX + bbox.maxX) / 2) <= 1e-6 && Math.abs((bbox.minY + bbox.maxY) / 2) <= 1e-6, `animated shape ${el.attrs.class} is not symmetric about its own origin`);
    }
  }
  for (const text of findAll(tree, (el) => el.name === "text")) {
    for (let p = text; p; p = p.parent) {
      assert(!p.attrs || !hasAnyClass(p, animatedClasses), `text "${elementText(text)}" or an ancestor is animated`);
    }
  }
  return `only hg- keyframes; transforms limited to scale plus rotate on galaxy spin only; opacity only elsewhere; no SMIL/text animation; animated shapes centred and positioned by outer translate groups`;
}

function guardReducedMotion(built) {
  const parsed = parseCss(extractCss(built.svg));
  const mediaRules = parsed.filter((n) => n.type === "rule" && /prefers-reduced-motion\s*:\s*reduce/.test(n.media || ""));
  assert(mediaRules.length === 1, "expected one prefers-reduced-motion block");
  const rule = mediaRules[0];
  assert(rule.selector.trim() === "*", "reduced motion must target *");
  assert(/animation\s*:\s*none(?:\s*!important)?/i.test(rule.body), "reduced motion must set animation: none");
  for (const node of parsed) {
    if (node.type === "rule" && isAnimatingRule(node)) assert(!/prefers-reduced-motion/.test(node.media || ""), "an animation rule escaped the reduced-motion override");
  }
  return "prefers-reduced-motion: reduce applies * { animation: none !important } to every animation";
}

function guardMotionSpecs(built) {
  const tree = parseTree(built.svg);
  const parsed = parseCss(extractCss(built.svg));
  const ruleMap = new Map(parsed.filter((n) => n.type === "rule").map((n) => [n.selector.trim(), n.body]));
  const keyframes = new Map(parsed.filter((n) => n.type === "keyframes").map((n) => [n.name, n.body]));
  const rule = (selector) => ruleMap.get(selector) || "";
  const opacityValues = (body) => [...body.matchAll(/opacity\s*:\s*([\d.]+)/g)].map((m) => Number(m[1]));
  const scaleValues = (body) => [...body.matchAll(/scale\(([\d.]+)\)/g)].map((m) => Number(m[1]));

  const galaxyTurn = findFirst(tree, (el) => hasClass(el, "hg-galaxy-turn"));
  assert(galaxyTurn, "galaxy rotating group missing");
  const spinRule = rule(".hg-galaxy-turn");
  const spin = spinRule.match(/animation:hg-spin ([\d.]+)s linear infinite/);
  assert(spin && Number(spin[1]) >= 120, "galaxy rotation must be linear, infinite, and >= 120s per turn");
  const spinKf = keyframes.get("hg-spin") || "";
  assert(/rotate\(0deg\)/.test(spinKf) && /rotate\(360deg\)/.test(spinKf), "galaxy spin keyframes must sweep 0deg to 360deg");
  for (const cls of ["hg-core", "hg-p1", "hg-p2", "hg-p3", "hg-p4", "hg-p5", "hg-p6"]) {
    assert(!/rotate\(/.test(keyframes.get(cls) || ""), `${cls} must not rotate`);
  }

  const coreRule = rule(".hg-core");
  const coreAnim = coreRule.match(/animation:hg-corebreathe ([\d.]+)s ease-in-out infinite/);
  assert(coreAnim && Number(coreAnim[1]) >= 5, "core needs a slow breathing animation");
  const coreKf = keyframes.get("hg-corebreathe") || "";
  const coreScales = scaleValues(coreKf);
  const coreOpacity = opacityValues(coreKf);
  assert(coreScales.length >= 2 && Math.max(...coreScales) <= 1.12 && Math.min(...coreScales) >= 1, "core must breathe gently with scale only");
  assert(coreOpacity.length >= 2 && Math.min(...coreOpacity) >= 0.8 && Math.max(...coreOpacity) <= 1, "core opacity must stay between 0.8 and 1");

  const twinkleKf = keyframes.get("hg-twinkle") || "";
  const twinkleVals = opacityValues(twinkleKf);
  assert(twinkleVals.length && Math.min(...twinkleVals) >= 0.6 - 1e-9 && Math.max(...twinkleVals) <= 1 + 1e-9, "dust twinkle opacity must stay within 0.6..1");
  assert(twinkleVals.includes(0.6) && twinkleVals.includes(1), "dust twinkle should reach 0.6 and 1");
  for (let i = 0; i < TWINKLE_CLASSES; i += 1) {
    const selector = `.hg-tw${i + 1}`;
    const m = rule(selector).match(new RegExp(`animation:hg-twinkle ${TWINKLE_DURATIONS[i]}s ease-in-out ${TWINKLE_DELAYS[i]}s infinite`));
    assert(m, `dust twinkle class ${selector} timing mismatch`);
    assert(findAll(tree, (el) => hasClass(el, `hg-tw${i + 1}`)).length > 0, `no dust star uses ${selector}`);
  }
  const twinkling = findAll(tree, (el) => /(^|\s)hg-tw[123](\s|$)/.test(el.attrs.class || ""));
  assert(twinkling.length >= TWINKLE_CLASSES, "not enough twinkling dust stars");

  const pulseKf = keyframes.get("hg-pulse") || "";
  const pulseOpacities = opacityValues(pulseKf);
  const pulseScales = scaleValues(pulseKf);
  assert(pulseOpacities.length && Math.min(...pulseOpacities) >= 0.85 && Math.max(...pulseOpacities) <= 1, "repo pulse opacity must stay between 0.85 and 1");
  assert(pulseScales.length && Math.max(...pulseScales) <= 1.2 && Math.min(...pulseScales) >= 1, "repo pulse scale must be a small swell");
  const pulseDelays = new Set();
  for (let i = 0; i < PULSE_CLASSES; i += 1) {
    const selector = `.hg-p${i + 1}`;
    assert(rule(selector).includes(`animation:hg-pulse ${PULSE_DURATION}s ease-in-out ${PULSE_DELAYS[i]}s infinite`), `repo pulse class ${selector} timing mismatch`);
    pulseDelays.add(PULSE_DELAYS[i]);
  }
  assert(pulseDelays.size === PULSE_CLASSES, "repo pulse delays must be staggered");
  assert(findAll(tree, (el) => hasClass(el, "hg-star-pulse")).length === built.repoStars.length, "every repo star needs a pulse wrapper");

  const restRule = rule(".hg-comet-rest");
  const restAnim = restRule.match(new RegExp(`animation:hg-comet-resting ${COMET_CYCLE}s linear infinite`));
  assert(restAnim, "resting comet animation missing");
  const restKf = keyframes.get("hg-comet-resting") || "";
  assert(/0%,88%\{opacity:1\}/.test(restKf) && /90%,98%\{opacity:0\}/.test(restKf) && /100%\{opacity:1\}/.test(restKf), "comet must rest for most of its cycle, pass briefly, then rest again");
  const passKf = keyframes.get("hg-comet-pass") || "";
  const passZeros = (passKf.match(/opacity:0/g) || []).length;
  assert(passZeros >= 2 && /91\.4%\{opacity:\.95\}/.test(passKf), "comet pass must briefly reveal each trail segment");
  const cometSegs = findAll(tree, (el) => /(^|\s)hg-comet-i\d+(\s|$)/.test(el.attrs.class || ""));
  assert(cometSegs.length === COMET_SEGMENTS, `expected ${COMET_SEGMENTS} comet segments`);
  for (let i = 0; i < COMET_SEGMENTS; i += 1) {
    const m = rule(`.hg-comet-i${i}`).match(new RegExp(`animation:hg-comet-pass ${COMET_CYCLE}s linear ${String(rnd(i * COMET_STEP, 2)).replace(".", "\\.")}s infinite`));
    assert(m, `comet trail segment ${i} delay mismatch`);
  }
  const cometRest = findFirst(tree, (el) => hasClass(el, "hg-comet-rest"));
  assert(cometRest, "resting comet star missing");
  assert(Number(cometRest.parent.attrs.transform.match(/translate\(([-\d.]+) ([-\d.]+)\)/)[1]) === COMET_END.x && Number(cometRest.parent.attrs.transform.match(/translate\(([-\d.]+) ([-\d.]+)\)/)[2]) === COMET_END.y, "resting comet must sit at the end of its crossing");
  return `galaxy spin ${spin[1]}s/turn (>=120s); core ${coreAnim[1]}s scale/opacity; ${twinkling.length} dust twinkles 0.6..1 offset; ${built.repoStars.length} repo pulses staggered; comet ${COMET_CYCLE}s cycle with ${COMET_SEGMENTS}-segment pass and long rest`;
}

function guardFirstFrame(built) {
  const tree = parseTree(built.svg);
  const parsed = parseCss(extractCss(built.svg));
  const animated = cssAnimatedClasses(parsed);
  const textVisible = (el) => {
    for (let p = el; p; p = p.parent) {
      if (!p.attrs) continue;
      if (Number(p.attrs.opacity ?? 1) <= 0) return false;
      if (Number(p.attrs["fill-opacity"] ?? 1) <= 0) return false;
      if (/display\s*:\s*none|visibility\s*:\s*hidden/i.test(p.attrs.style || "")) return false;
    }
    return true;
  };
  for (const text of findAll(tree, (el) => el.name === "text")) {
    assert(textVisible(text), `text "${elementText(text)}" is not visible at t=0`);
    for (let p = text; p; p = p.parent) assert(!p.attrs || !hasAnyClass(p, animated), `text "${elementText(text)}" has an animated ancestor`);
  }
  const galaxy = findFirst(tree, (el) => hasClass(el, "hg-galaxy"));
  assert(galaxy && textVisible(galaxy), "galaxy is hidden at t=0");
  const core = findFirst(tree, (el) => hasClass(el, "hg-core"));
  assert(core && textVisible(core), "core is hidden at t=0");
  const stars = findAll(tree, (el) => hasClass(el, "hg-repo-star"));
  assert(stars.length === built.repoStars.length, "repo star count changed");
  for (const star of stars) {
    assert(textVisible(star), `repo star "${star.attrs["data-repo-name"]}" is hidden at t=0`);
    assert(textVisible(star.children.find((c) => hasClass(c, "hg-star-pulse"))), "repo pulse wrapper hidden at t=0");
  }
  assert(findAll(tree, (el) => /(^|\s)hg-tw[123](\s|$)/.test(el.attrs.class || "")).every((el) => textVisible(el) && Number(el.attrs.opacity ?? 1) >= 0.6), "dust twinkle hidden at t=0");
  const rest = findFirst(tree, (el) => hasClass(el, "hg-comet-rest"));
  assert(rest && textVisible(rest) && Number(rest.attrs.opacity ?? 1) > 0, "resting comet must be visible at t=0");
  const passKf = parseCss(extractCss(built.svg)).find((n) => n.type === "keyframes" && n.name === "hg-comet-pass");
  assert(passKf && /0%,91%\{opacity:0\}/.test(passKf.body), "comet trail must start hidden, leaving the rested comet visible in the first frame");
  for (const seg of findAll(tree, (el) => /(^|\s)hg-comet-i\d+(\s|$)/.test(el.attrs.class || ""))) {
    assert(Number(seg.attrs.opacity ?? 1) === 0, "comet trail segment should be hidden at rest");
  }
  return "first frame finished: every text, galaxy, core, repo star, dust twinkle and the rested comet are visible; only comet trail segments start hidden";
}

function guardBudgetAndDeterminism(built) {
  const bytes = Buffer.byteLength(built.svg, "utf8");
  assert(bytes < MAX_BYTES, `${(bytes / 1024).toFixed(1)} KB exceeds ${MAX_BYTES / 1024} KB`);
  const tree = parseTree(built.svg);
  const elements = [...walk(tree)].filter((el) => el !== tree).length;
  const second = built.rebuild();
  assert(second === built.svg, "two builds from the same data are not byte-identical");
  return `${(bytes / 1024).toFixed(1)} KB < 150 KB, ${elements} elements, byte-identical on repeated build`;
}

function runGuards(built) {
  const checks = [
    ["XML validity", guardXmlValidity],
    ["document and theme isolation", guardDocument],
    ["copy and typography", guardCopyText],
    ["text vs stage", guardTextAgainstStage],
    ["contrast and colours", guardContrastAndColours],
    ["stage geometry", guardStageGeometry],
    ["repository stars", guardRepoStars],
    ["repo labels", guardRepoLabels],
    ["animation allowlist", guardAnimationAllowlist],
    ["motion specs", guardMotionSpecs],
    ["reduced motion", guardReducedMotion],
    ["first frame", guardFirstFrame],
    ["budget and determinism", guardBudgetAndDeterminism],
  ];
  return checks.map(([name, fn]) => ({ name, detail: fn(built) }));
}

// ── CLI and tests ────────────────────────────────────────────────────────────

const SAMPLE_MODES = new Set(["normal", "few", "empty", "many", "long"]);

function parseCli(argv) {
  const args = argv.filter((arg) => arg !== "--");
  let sampleMode = null;
  let fixture = null;
  let out = null;
  let test = false;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "--test") { test = true; continue; }
    if (arg === "--sample") { sampleMode = "normal"; continue; }
    if (arg.startsWith("--sample=")) {
      sampleMode = arg.slice("--sample=".length) || "normal";
      assert(SAMPLE_MODES.has(sampleMode), `unknown sample mode "${sampleMode}"`);
      continue;
    }
    if (arg === "--out" || arg === "--fixture") {
      const value = args[i + 1];
      assert(value && !value.startsWith("--"), `${arg} needs a value`);
      if (arg === "--out") out = value;
      else fixture = value;
      i += 1;
      continue;
    }
    if (arg.startsWith("--out=")) { out = arg.slice("--out=".length); assert(out, "--out needs a file"); continue; }
    if (arg.startsWith("--fixture=")) { fixture = arg.slice("--fixture=".length); assert(fixture, "--fixture needs a file"); continue; }
    throw new Error(`Unknown argument: ${arg}`);
  }
  assert(!(sampleMode && fixture), "--sample and --fixture cannot be combined");
  return { sampleMode, fixture, out, test };
}

function buildFixture(path) {
  const repos = loadFixture(path);
  return { repos, profile: DEFAULT_PROFILE, now: null };
}

function withSvg(built, svg, rebuild = built.rebuild) {
  return { ...built, svg, rebuild };
}

function assertThrows(fn, pattern, label) {
  let caught = null;
  try { fn(); } catch (error) { caught = error; }
  assert(caught, `${label}: expected a guard failure`);
  if (pattern) assert(pattern.test(String(caught.message || caught)), `${label}: unexpected error "${caught.message || caught}"`);
}

function cli(args, env = {}) {
  return spawnSync(process.execPath, [fileURLToPath(import.meta.url), ...args], {
    cwd: ROOT,
    env: { ...process.env, ...env },
    encoding: "utf8",
    timeout: 30000,
  });
}

function runTests() {
  const results = [];
  const test = (name, fn) => {
    try {
      const detail = fn();
      results.push({ name, detail });
    } catch (error) {
      throw new Error(`${name}: ${error.message}`);
    }
  };

  test("live-like sample passes all guards and adapts every preview mode", () => {
    const built = buildFromData(makeSample("normal"));
    const guardResults = runGuards(built);
    assert(guardResults.length === 13, `expected 13 guards, ran ${guardResults.length}`);
    assert(built.repoStars.length === 6, "sample normal should have 6 repo stars");
    assert(built.labels.length === 3, `sample normal should label 3 repos, labelled ${built.labels.length}`);
    for (const mode of ["few", "empty", "many", "long"]) {
      const modeBuilt = buildFromData(makeSample(mode));
      runGuards(modeBuilt);
      if (mode === "empty") {
        assert(modeBuilt.repoStars.length === 0 && modeBuilt.labels.length === 0, "empty mode must render no repo stars or labels");
      }
      if (mode === "long") {
        const longest = Math.max(...modeBuilt.layout.items.map((item) => item.w));
        assert(longest <= Math.max(NAME_MAX_W, TAGLINE_MAX_W) + 1e-6, "long copy must stay inside the left column");
        assert(modeBuilt.layout.items.every((item) => item.size >= MIN_TEXT), "long copy must stay at 14 units or larger");
      }
    }
    return `${guardResults.length} guards; sample 6 stars/3 labels; few, empty, many and long previews pass`;
  });

  test("recent repos are slightly larger and only the three newest are labelled", () => {
    const built = buildFromData(makeSample("normal"));
    const recent = built.repoStars.filter((star) => star.recent);
    const old = built.repoStars.filter((star) => !star.recent);
    assert(recent.length === 4 && old.length === 2, `expected 4 recent and 2 older repos, got ${recent.length}/${old.length}`);
    assert(recent.every((star) => star.r === STAR_R_RECENT) && old.every((star) => star.r === STAR_R), "star radius must depend only on push recency");
    assert(built.labels.map((label) => label.repoName).join("|") === "employee_management|AI-Claims-Ace|InsurEase", "labels should name the three most recently pushed repos only");
    assert(!built.labels.some((label) => label.repoName === "Arjun07707"), "older labelled repo should stay unlabelled while crowded out");
    return `4 recent stars at r=${STAR_R_RECENT}, 2 older at r=${STAR_R}; labels: ${built.labels.map((l) => l.repoName).join(", ")}`;
  });

  test("same data is byte-identical, stable to repo order, and ignores star counts", () => {
    const data = makeSample("normal");
    const first = buildFromData(data);
    const second = buildFromData(data);
    assert(first.svg === second.svg, "same data must produce byte-identical SVG");
    const reversed = [...data.repos].reverse().map((repo) => ({ ...repo, stars: 987654 }));
    const reordered = buildFromData({ ...data, repos: reversed });
    assert(reordered.svg === first.svg, "repo order and star counts must not change positions, sizes or bytes");
    return `${(Buffer.byteLength(first.svg, "utf8") / 1024).toFixed(1)} KB byte-identical; reversed order and 987654 stars ignored`;
  });

  test("empty profile fields are omitted without inventing copy", () => {
    const built = buildFromData({
      repos: makeSample("few").repos,
      profile: { eyebrow: "", name: "Subhamita Adhikari", tagline: "" },
      now: SAMPLE_NOW,
    });
    const guardResults = runGuards(built);
    assert(!built.svg.includes('data-field="eyebrow"') && !built.svg.includes('data-field="tagline"'), "empty fields must not be rendered");
    assert(built.svg.includes("Subhamita Adhikari"), "name must be rendered");
    const long = buildFromData({
      repos: makeSample("few").repos,
      profile: { eyebrow: "COMPUTER SCIENCE STUDENT", name: "A".repeat(96), tagline: "B.Tech CSE" },
      now: SAMPLE_NOW,
    });
    runGuards(long);
    return `${guardResults.length} guards; empty eyebrow/tagline omitted; a 96-character name still wraps at >=14 units`;
  });

  test("each guard rejects its failure mode", () => {
    const base = buildFromData(makeSample("normal"));
    assertThrows(() => guardXmlValidity(withSvg(base, base.svg.replace("</svg>", ""))), /XML parse failed|xmllint/i, "invalid XML");
    assertThrows(() => guardCopyText(withSvg(base, base.svg.replace('font-size="60"', 'font-size="12"'))), /font-size|14 units/i, "small text");
    const lockedText = `<text x="${base.stage.cx}" y="${base.stage.cy}" font-size="20" fill="#F5F7FF">obstruction</text>\n</svg>`;
    assertThrows(() => guardTextAgainstStage(withSvg(base, base.svg.replace("</svg>", lockedText))), /overlaps the galaxy stage/i, "text on stage");
    assertThrows(() => guardContrastAndColours(withSvg(base, base.svg.replace('fill="#9BA8BD"', 'fill="#1B2433"'))), /contrast/i, "low contrast text");
    const star = base.repoStars[0];
    const blockedStar = `<text x="${n2(star.x - 20)}" y="${n2(star.y + 5)}" font-size="20" fill="#F5F7FF">blocking label</text>\n</svg>`;
    assertThrows(() => guardRepoStars(withSvg(base, base.svg.replace("</svg>", blockedStar))), /sits behind text/i, "star behind text");
    assertThrows(() => guardAnimationAllowlist(withSvg(base, base.svg.replace("transform:scale(1.06)", "transform:translate(1px)"))), /forbidden transform translate/i, "keyframe allowlist");
    assertThrows(() => guardReducedMotion(withSvg(base, base.svg.replace("@media (prefers-reduced-motion: reduce)", "@media (min-width: 0px)"))), /reduced-motion/i, "missing reduced motion");
    assertThrows(() => guardBudgetAndDeterminism({ ...base, rebuild: () => `${base.svg} ` }), /byte-identical/i, "non-deterministic rebuild");
    assertThrows(() => guardBudgetAndDeterminism(withSvg(base, `${base.svg}${" ".repeat(160 * 1024)}`)), /exceeds 150 KB|150 KB/i, "oversize SVG");
    return "XML, min size, stage overlap, contrast, star-behind-text, keyframe allowlist, reduced motion, determinism and size guards all fail when broken";
  });

  test("few recent stars keep their hash-placed angle across datasets", () => {
    const normal = buildFromData(makeSample("normal"));
    const few = buildFromData(makeSample("few"));
    for (const name of ["employee_management", "AI-Claims-Ace"]) {
      const a = normal.repoStars.find((star) => star.name === name);
      const b = few.repoStars.find((star) => star.name === name);
      assert(a.arm === b.arm && Math.abs(a.theta - b.theta) < 1e-12, `star "${name}" changed arm angle between datasets`);
    }
    return "employee_management and AI-Claims-Ace keep identical arm hashes when the repo list shrinks";
  });

  test("--sample preview, --fixture input and deterministic bytes work through the CLI", () => {
    const tmp = mkdtempSync(join(tmpdir(), "hero-galaxy-cli-"));
    try {
      const sampleOut = join(tmp, "sample.svg");
      const liveBefore = existsSync(OUT_FILE) ? readFileSync(OUT_FILE, "utf8") : null;
      const sampleRun = cli(["--sample", "--out", sampleOut]);
      assert(sampleRun.status === 0, `--sample failed: ${sampleRun.stderr || sampleRun.stdout}`);
      assert(existsSync(sampleOut), "--sample did not write the requested preview");
      assert(readFileSync(sampleOut, "utf8") === buildFromData(makeSample("normal")).svg, "--sample output differs from the in-process fixture");
      if (liveBefore !== null) assert(readFileSync(OUT_FILE, "utf8") === liveBefore, "--sample must not touch the live SVG");

      const fixturePath = join(tmp, "repos.json");
      const fixtureOut = join(tmp, "fixture.svg");
      writeFileSync(fixturePath, JSON.stringify([
        { name: "A&B", language: "Python", stars: 5000, pushed_at: "2026-12-02T00:00:00Z", created_at: "2025-01-01T00:00:00Z", archived: false },
        { name: "only-star", language: "CSS", stars: 0, pushed_at: "2026-11-01T00:00:00Z", created_at: "2025-02-01T00:00:00Z", archived: false },
      ]), "utf8");
      const fixtureRun = cli(["--fixture", fixturePath, "--out", fixtureOut]);
      assert(fixtureRun.status === 0, `--fixture failed: ${fixtureRun.stderr || fixtureRun.stdout}`);
      const fixtureSvg = readFileSync(fixtureOut, "utf8");
      assert(fixtureSvg.includes("A&amp;B") && fixtureSvg.includes("only-star"), "fixture names missing or unescaped");
      return "sample preview matches in-process bytes, leaves live SVG untouched, and fixture names (with &) render escaped";
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("API and fixture failures exit without overwriting an existing SVG", () => {
    const tmp = mkdtempSync(join(tmpdir(), "hero-galaxy-fail-"));
    try {
      const sentinel = join(tmp, "keep.svg");
      writeFileSync(sentinel, "SENTINEL", "utf8");
      const apiRun = cli(["--out", sentinel], { GALAXY_API_BASE: "http://127.0.0.1:1", GALAXY_LOGIN: "no-such-user" });
      assert(apiRun.status !== 0, "API failure should exit non-zero");
      assert(readFileSync(sentinel, "utf8") === "SENTINEL", "API failure overwrote the existing SVG");
      const badFixture = join(tmp, "bad.json");
      writeFileSync(badFixture, JSON.stringify({ not: "an array" }), "utf8");
      const fixtureRun = cli(["--fixture", badFixture, "--out", sentinel]);
      assert(fixtureRun.status !== 0, "bad fixture should exit non-zero");
      assert(readFileSync(sentinel, "utf8") === "SENTINEL", "fixture failure overwrote the existing SVG");
      return "failed API fetch and malformed fixture both exit non-zero and leave the existing SVG byte-for-byte untouched";
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  for (const result of results) console.log(`  ok  ${result.name}: ${result.detail}`);
  console.log(`${results.length} tests passed`);
}

async function main() {
  const opts = parseCli(process.argv.slice(2));
  if (opts.test) {
    runTests();
    return;
  }
  let data;
  if (opts.fixture) data = buildFixture(opts.fixture);
  else if (opts.sampleMode) data = makeSample(opts.sampleMode);
  else data = { repos: await loadLive(), profile: DEFAULT_PROFILE, now: null };
  const built = buildFromData(data);
  const guardResults = runGuards(built);
  const outPath = opts.out
    ? resolve(process.cwd(), opts.out)
    : opts.sampleMode
      ? SAMPLE_OUT_FILE
      : OUT_FILE;
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, built.svg, "utf8");
  console.log(`${built.repoStars.length} repo(s), ${built.labels.length} label(s), ${(Buffer.byteLength(built.svg, "utf8") / 1024).toFixed(1)} KB -> ${outPath}`);
  for (const result of guardResults) console.log(`  ok  ${result.name}: ${result.detail}`);
}

main().catch((error) => {
  console.error(`Error: ${error.message}`);
  process.exitCode = 1;
});
