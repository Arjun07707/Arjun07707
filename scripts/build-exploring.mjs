#!/usr/bin/env node
/**
 * scripts/build-exploring.mjs
 *
 * Builds the five "Currently Exploring" cards exactly as markdown/ceu.md
 * specifies: five 200x360 premium, minimal cards shown in one row at
 * width="19%". Deterministic, run locally, SVGs committed.
 *
 * Usage:
 *   node scripts/build-exploring.mjs            build + guards (fails if a guard breaks)
 *   node scripts/build-exploring.mjs --test     same, one PASS line per guard
 *   node scripts/build-exploring.mjs --preview  also write exploring-preview.html
 *
 * Every bullet under "GUARDS" in markdown/ceu.md runs on every build.
 */

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import opentype from "opentype.js";
import subsetFont from "subset-font";

// ── Paths / CLI ──────────────────────────────────────────────────────────────

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const FONT_DIR = join(ROOT, "assets-src", "fonts");
const OUT_DIR = join(ROOT, "assets", "exploring");
const README_FILE = join(ROOT, "README.md");
const SCRIPT_FILE = fileURLToPath(import.meta.url);
const PREVIEW_FILE = join(ROOT, "exploring-preview.html");

const SPACE_FONT = join(FONT_DIR, "SpaceGrotesk-VF.ttf");
const MONO_FONT = join(FONT_DIR, "JetBrainsMono-VF.ttf");

const ARGS = process.argv.slice(2);
const TEST_MODE = ARGS.includes("--test");
const PREVIEW_MODE = ARGS.includes("--preview");

// ── Plan constants (markdown/ceu.md) ────────────────────────────────────────

const W = 200, H = 360, PAD = 18, MAXW = W - PAD * 2; // MAXW = 164
const SIZE_LIMIT = 25 * 1024; // "under about 25 KB"
const STAR_COUNT = 7;
const TEXT_CLEARANCE = 8; // px between a star halo and any title/description box
const DESC_COLOR = "#8A97AD";
const TITLE_COLOR = "#E8EDF7";
const DESC_BASELINES = [262, 279, 296];
const TITLE_LAST_BASELINE = 234;
const TITLE_LINE_GAP = 22;
const HAIRLINE_Y = 328;
const ILLUSTRATION_CENTER = { x: 100, y: 112 };
const BG_STOPS = [
  { t: 0, c: [0x16, 0x21, 0x3b] },
  { t: 0.55, c: [0x0a, 0x0f, 0x1c] },
  { t: 1, c: [0x05, 0x07, 0x0d] },
];

const INTRO_LINE =
  "A living list of fields I'm spending time with \u2014 interests, not a claim of active projects.";

const README_BLOCK = `<p align="center">
  <img src="./assets/exploring/01-ai-ml.svg" width="19%" alt="01. AI / ML. Model building, evaluation, and applied experiments.">
  <img src="./assets/exploring/02-full-stack.svg" width="19%" alt="02. Full-Stack Development. Product flows, APIs, and interfaces that hold together.">
  <img src="./assets/exploring/03-data-science.svg" width="19%" alt="03. Data Science. EDA, feature work, and the stories hidden in datasets.">
  <img src="./assets/exploring/04-software-engineering.svg" width="19%" alt="04. Software Engineering. Architecture, clean boundaries, and maintainable systems.">
  <img src="./assets/exploring/05-astronomy.svg" width="19%" alt="05. Astronomy & Space Science. Astrophysics, exoplanets, and the search for life beyond Earth.">
</p>`;

const EXPECTED_COPY = [
  { id: "01-ai-ml", title: "AI / ML", desc: "Model building, evaluation, and applied experiments." },
  { id: "02-full-stack", title: "Full-Stack Development", desc: "Product flows, APIs, and interfaces that hold together." },
  { id: "03-data-science", title: "Data Science", desc: "EDA, feature work, and the stories hidden in datasets." },
  { id: "04-software-engineering", title: "Software Engineering", desc: "Architecture, clean boundaries, and maintainable systems." },
  { id: "05-astronomy", title: "Astronomy & Space Science", desc: "Astrophysics, exoplanets, and the search for life beyond Earth." },
];

// Star twinkle: three groups (4s / 5.3s / 7s) with the plan's group delays,
// plus one phase offset per card so no two cards twinkle in step.
const TWINKLE_GROUPS = [
  { cls: "ce-tw1", dur: 4, delay: 0 },
  { cls: "ce-tw2", dur: 5.3, delay: -1.7 },
  { cls: "ce-tw3", dur: 7, delay: -3.1 },
];
const CARD_PHASES = [0, -0.9, -1.8, -2.7, -3.6];
const TRAVEL_MIN = 11, TRAVEL_MAX = 16; // seconds, "11-16s, different per card"
const HAIRLINE_DASH = "9s";

// ── Cards ────────────────────────────────────────────────────────────────────

const CARDS = [
  { id: '01-ai-ml', n: '01', accent: '#3984FF', title: ['AI / ML'],
    desc: ['Model building,', 'evaluation, and applied', 'experiments.'],
    glyph: glyphAI, seed: 11, run: '12s' },
  { id: '02-full-stack', n: '02', accent: '#42D9FF', title: ['Full-Stack', 'Development'],
    desc: ['Product flows, APIs, and', 'interfaces that hold', 'together.'],
    glyph: glyphStack, seed: 23, run: '14s' },
  { id: '03-data-science', n: '03', accent: '#9270FF', title: ['Data Science'],
    desc: ['EDA, feature work, and', 'the stories hidden in', 'datasets.'],
    glyph: glyphData, seed: 37, run: '11s' },
  { id: '04-software-engineering', n: '04', accent: '#B9A7FF', title: ['Software', 'Engineering'],
    desc: ['Architecture, clean', 'boundaries, and', 'maintainable systems.'],
    glyph: glyphCode, seed: 41, run: '16s' },
  { id: '05-astronomy', n: '05', accent: '#FFC15E', title: ['Astronomy &', 'Space Science'],
    desc: ['Astrophysics, exoplanets,', 'and the search for life', 'beyond Earth.'],
    glyph: glyphPlanet, seed: 59, run: '13s' },
];

// ── Small helpers ────────────────────────────────────────────────────────────

const assert = (condition, message) => { if (!condition) throw new Error(message); };
const esc = (value) => String(value)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const unesc = (value) => String(value)
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const f1 = (n) => (Math.round(n * 10) / 10).toString();
const fmtSec = (n) => `${f1(n)}s`;
const hexRgb = (hex) => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
];

// ── Fonts: measure with the same files that get subset and embedded ─────────

const SPACE_BUFFER = readFileSync(SPACE_FONT);
const MONO_BUFFER = readFileSync(MONO_FONT);
const metricCache = new Map();
let F_REG = null, F_BOLD = null, F_MONO = null;

async function metricFont(kind, weight) {
  const key = `${kind}:${weight}`;
  if (metricCache.has(key)) return metricCache.get(key);
  const buffer = kind === "space" ? SPACE_BUFFER : MONO_BUFFER;
  const instanced = await subsetFont(buffer, undefined, {
    targetFormat: "sfnt",
    keepAllGlyphs: true,
    variationAxes: { wght: weight },
  });
  const font = opentype.parse(
    instanced.buffer.slice(instanced.byteOffset, instanced.byteOffset + instanced.byteLength),
  );
  metricCache.set(key, font);
  return font;
}

async function loadMetricFonts() {
  F_REG = await metricFont("space", 400);
  F_BOLD = await metricFont("space", 600);
  F_MONO = await metricFont("mono", 500);
}

function missingGlyphs(font, text) {
  const missing = [];
  for (const ch of new Set([...String(text)])) {
    if (ch === "\n" || ch === "\r" || ch === "\t") continue;
    const index = typeof font.charToGlyphIndex === "function" ? font.charToGlyphIndex(ch) : 0;
    if (!index) missing.push(ch);
  }
  return missing;
}

function assertCoverage(font, text, context) {
  const missing = missingGlyphs(font, text);
  assert(missing.length === 0,
    `${context}: font is missing glyph ${missing.map((ch) => `"${ch}" (U+${ch.codePointAt(0).toString(16).toUpperCase()})`).join(", ")}`);
}

const advance = (font, text, size) => font.getAdvanceWidth(text, size, { kerning: true });

/** Plan guard: "Every text line fits within 164px (measured with opentype.js)". */
function fit(font, text, size, context, extra = 0) {
  const width = advance(font, text, size) + extra;
  if (width > MAXW) {
    throw new Error(`${context}: "${text}" is ${width.toFixed(1)}px wide (limit ${MAXW}px)`);
  }
  return width;
}

async function fontCss(groteskText, monoText) {
  const [grotesk, mono] = await Promise.all([
    subsetFont(SPACE_BUFFER, [...new Set(groteskText)].join(""), {
      targetFormat: "woff2",
      variationAxes: { wght: { min: 400, max: 600, default: 400 } },
      keepFeatures: [],
      noHinting: true,
    }),
    subsetFont(MONO_BUFFER, [...new Set(monoText)].join(""), {
      targetFormat: "woff2",
      variationAxes: { wght: 500 },
      keepFeatures: [],
      noHinting: true,
    }),
  ]);
  return {
    css: `@font-face{font-family:'CE Grotesk';font-weight:400 600;font-display:block;src:url(data:font/woff2;base64,${grotesk.toString("base64")}) format('woff2')}` +
      `@font-face{font-family:'CE Mono';font-weight:500;font-display:block;src:url(data:font/woff2;base64,${mono.toString("base64")}) format('woff2')}`,
    bytes: grotesk.length + mono.length,
  };
}

// ── Seeded random + stars ────────────────────────────────────────────────────

function rng(s) {
  return () => {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function starField(seed) {
  const r = rng(seed), out = [];
  for (let i = 0; i < 300 && out.length < STAR_COUNT; i++) {
    const x = 10 + r() * 180, y = 10 + r() * 166, s = 0.6 + r() * 0.9;
    if (Math.abs(x - 100) < 66 && Math.abs(y - 112) < 54) continue; // illustration zone
    if (x < 46 && y < 40) continue;                                  // index label
    if (out.some(p => Math.hypot(p.x - x, p.y - y) < 24)) continue;
    out.push({ x, y, s });
  }
  return out;
}

function starMarkup(field) {
  return field.map((p, k) => {
    const [x, y] = [p.x.toFixed(1), p.y.toFixed(1)];
    return `<g class="ce-tw${(k % 3) + 1}"><circle cx="${x}" cy="${y}" r="${(p.s * 3.4).toFixed(1)}" fill="url(#ce-glow)"/>` +
      `<circle cx="${x}" cy="${y}" r="${p.s.toFixed(1)}" fill="#D6E4FF"/></g>`;
  }).join("");
}

// ── Illustrations (centred on 0,0) ───────────────────────────────────────────

const DOT = (d, a, dur, delay = 0, w = 3) =>
  `<path class="ce-run" d="${d}" pathLength="1" fill="none" stroke="${a}" stroke-width="${w}" style="--d:${dur};--o:-${delay}s"/>`;

function glyphAI(a, dur) {
  const L = [[-44, [-24, 0, 24]], [0, [-36, -12, 12, 36]], [44, [-24, 0, 24]]];
  let e = '', n = '';
  for (let i = 0; i < 2; i++)
    for (const y1 of L[i][1]) for (const y2 of L[i + 1][1])
      e += `<line x1="${L[i][0]}" y1="${y1}" x2="${L[i + 1][0]}" y2="${y2}"/>`;
  for (const [x, ys] of L) for (const y of ys) n += `<circle cx="${x}" cy="${y}" r="4.5"/>`;
  return `<g stroke="${a}" fill="none" stroke-width="1" stroke-linecap="round">
    <g opacity=".28">${e}</g>
    <g fill="#0A0F1C" stroke-width="1.4">${n}</g>
    <circle cx="0" cy="-12" r="2" fill="${a}" stroke="none"/>
    ${DOT('M-44,-24 L0,-12 L44,0', a, dur)}</g>`;
}

function glyphStack(a, dur) {
  const slab = (cy, o) =>
    `<path d="M0,${cy - 16} L42,${cy} L0,${cy + 16} L-42,${cy}Z" fill="#0B1222" stroke="${a}" stroke-opacity="${o}"/>`;
  return `<g stroke-width="1.3" stroke-linejoin="round" fill="none">
    ${slab(22, .45)}${slab(0, .7)}${slab(-22, 1)}
    <path d="M0,-22 L0,22" stroke="${a}" stroke-opacity=".18" stroke-dasharray="2 3"/>
    ${DOT('M0,-22 L0,22', a, dur)}</g>`;
}

function glyphData(a, dur) {
  const pts = [[-34,26],[-24,22],[-14,24],[-4,10],[6,14],[26,2],[36,-16],[-44,30]];
  return `<g fill="none" stroke="${a}" stroke-width="1.2" stroke-linecap="round">
    <path d="M-48,38 V-38 M-48,38 H52" stroke-opacity=".5"/>
    <path d="M-42,30 L46,-20" stroke-opacity=".8"/>
    <g fill="${a}" fill-opacity=".7" stroke="none">${pts.map(([x,y]) => `<circle cx="${x}" cy="${y}" r="2.2"/>`).join('')}</g>
    <circle cx="16" cy="-2" r="3.6" fill="${a}" stroke="none"/>
    <circle class="ce-pulse" cx="16" cy="-2" r="8" stroke-opacity=".6"/>
    ${DOT('M-42,30 L46,-20', a, dur)}</g>`;
}

function glyphCode(a, dur) {
  const frame = 'M-40,-40 H40 Q50,-40 50,-30 V30 Q50,40 40,40 H-40 Q-50,40 -50,30 V-30 Q-50,-40 -40,-40Z';
  return `<g fill="none" stroke="${a}" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">
    <path d="${frame}" stroke-opacity=".3"/>
    <path d="M-50,-24 H50" stroke-opacity=".3"/>
    <g fill="${a}" stroke="none"><circle cx="-41" cy="-32" r="1.6"/><circle cx="-34" cy="-32" r="1.6" opacity=".6"/><circle cx="-27" cy="-32" r="1.6" opacity=".3"/></g>
    <path d="M-16,-8 L-34,8 L-16,24 M16,-8 L34,8 L16,24 M6,-12 L-6,28" stroke-width="1.6"/>
    ${DOT(frame, a, dur, 0, 2.6)}</g>`;
}

function glyphPlanet(a, dur) {
  return `<defs><radialGradient id="ce-pl" cx=".35" cy=".3" r=".8">
      <stop offset="0" stop-color="#4A3818"/><stop offset="1" stop-color="#0A0F1C"/></radialGradient></defs>
    <g transform="rotate(-18)" fill="none" stroke="${a}" stroke-linecap="round">
      <path d="M-54,0 A54,15 0 0 1 54,0" stroke-opacity=".35"/>
      <circle r="24" fill="url(#ce-pl)" stroke-width="1.3"/>
      <path d="M-19,-13 A24,24 0 0 1 8,-23" stroke-width="2" stroke-opacity=".8"/>
      <path d="M-54,0 A54,15 0 0 0 54,0" stroke-opacity=".9" stroke-width="1.3"/>
      ${DOT('M-54,0 A54,15 0 0 0 54,0', a, dur, 0, 2.6)}
    </g>
    <g class="ce-tw2" transform="translate(58 -36)" stroke="${a}" stroke-width="1" stroke-linecap="round">
      <path d="M0,-6 V6 M-6,0 H6"/><circle r="1.4" fill="${a}" stroke="none"/></g>`;
}

// ── CSS (classes prefixed ce-) ───────────────────────────────────────────────

function cardCss(phase) {
  const twinkle = TWINKLE_GROUPS
    .map((g) => `.${g.cls}{animation:ce-tw ${g.dur}s ease-in-out ${fmtSec(g.delay + phase)} infinite}`)
    .join("\n");
  return `
text{font-family:'CE Grotesk','Space Grotesk',-apple-system,'Segoe UI',Arial,sans-serif}
.ce-idx{font-family:'CE Mono','JetBrains Mono',ui-monospace,Menlo,monospace}
${twinkle}
@keyframes ce-tw{0%,100%{opacity:.35}50%{opacity:1}}
.ce-run{stroke-dasharray:.004 .996;stroke-linecap:round;animation:ce-run var(--d,${TRAVEL_MAX}s) linear var(--o,0s) infinite}
@keyframes ce-run{to{stroke-dashoffset:-1}}
.ce-pulse{transform-box:fill-box;transform-origin:center;animation:ce-pulse 4.5s ease-out infinite}
@keyframes ce-pulse{0%{transform:scale(.6);opacity:.6}100%{transform:scale(1.8);opacity:0}}
@media (prefers-reduced-motion:reduce){.ce-tw1,.ce-tw2,.ce-tw3,.ce-run,.ce-pulse{animation:none}}`;
}

// ── Card ─────────────────────────────────────────────────────────────────────

function textBox(font, text, size, x, baseline, extra = 0) {
  const width = advance(font, text, size) + extra;
  const upem = font.unitsPerEm;
  return {
    x, y: baseline - (font.ascender / upem) * size,
    w: width, h: ((font.ascender - font.descender) / upem) * size,
  };
}

function rectGap(a, b) {
  const dx = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w), 0);
  const dy = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h), 0);
  return Math.hypot(dx, dy);
}

function pointRectGap(px, py, rect) {
  const dx = Math.max(rect.x - px, px - (rect.x + rect.w), 0);
  const dy = Math.max(rect.y - py, py - (rect.y + rect.h), 0);
  return Math.hypot(dx, dy);
}

async function card(c, phase) {
  const a = c.accent;
  if (c.desc.length > 3 || c.title.length > 2) throw new Error('Too many lines: ' + c.id);
  c.title.forEach(t => fit(F_BOLD, t, 18, `${c.id} title`));
  c.desc.forEach(t => fit(F_REG, t, 12.2, `${c.id} description`));
  fit(F_MONO, c.n, 10, `${c.id} index`, 2 * c.n.length); // letter-spacing 2

  const tY = c.title.map((_, i) => TITLE_LAST_BASELINE - (c.title.length - 1 - i) * TITLE_LINE_GAP);
  const title = c.title.map((t, i) =>
    `<text x="${PAD}" y="${tY[i]}" font-size="18" font-weight="600" fill="${TITLE_COLOR}">${esc(t)}</text>`).join('');
  const desc = c.desc.map((t, i) =>
    `<text x="${PAD}" y="${DESC_BASELINES[i]}" font-size="12.2" fill="${DESC_COLOR}">${esc(t)}</text>`).join('');

  const stars = starField(c.seed);
  const ariaLabel = `${c.n}. ${c.title.join(' ')}. ${c.desc.join(' ')}`;
  const fonts = await fontCss(c.title.join('') + c.desc.join(''), c.n);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(ariaLabel)}">
<style>${fonts.css}${cardCss(phase)}</style>
<defs>
  <linearGradient id="ce-bg" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#16213B"/><stop offset=".55" stop-color="#0A0F1C"/><stop offset="1" stop-color="#05070D"/></linearGradient>
  <radialGradient id="ce-bloom" cx="100" cy="112" r="90" gradientUnits="userSpaceOnUse">
    <stop offset="0" stop-color="${a}" stop-opacity=".16"/><stop offset="1" stop-color="${a}" stop-opacity="0"/></radialGradient>
  <radialGradient id="ce-glow"><stop offset="0" stop-color="#9DB8FF" stop-opacity=".45"/><stop offset="1" stop-color="#9DB8FF" stop-opacity="0"/></radialGradient>
  <linearGradient id="ce-edge" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#fff" stop-opacity=".16"/><stop offset="1" stop-color="#fff" stop-opacity=".03"/></linearGradient>
  <linearGradient id="ce-line" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="${a}" stop-opacity="0"/><stop offset=".5" stop-color="${a}" stop-opacity=".55"/><stop offset="1" stop-color="${a}" stop-opacity="0"/></linearGradient>
</defs>
<rect x=".5" y=".5" width="${W - 1}" height="${H - 1}" rx="18" fill="url(#ce-bg)"/>
<rect x=".5" y=".5" width="${W - 1}" height="${H - 1}" rx="18" fill="url(#ce-bloom)"/>
${starMarkup(stars)}
<g transform="translate(${ILLUSTRATION_CENTER.x} ${ILLUSTRATION_CENTER.y})">${c.glyph(a, c.run)}</g>
<text class="ce-idx" x="${PAD}" y="28" font-size="10" font-weight="500" letter-spacing="2" fill="${a}" fill-opacity=".7">${c.n}</text>
${title}${desc}
<path d="M${PAD},${HAIRLINE_Y} H${W - PAD}" stroke="url(#ce-line)" stroke-width="1" fill="none"/>
<circle cx="${ILLUSTRATION_CENTER.x}" cy="${HAIRLINE_Y}" r="1.6" fill="${a}"/>
<path class="ce-run" d="M${PAD},${HAIRLINE_Y} H${W - PAD}" pathLength="1" stroke="${a}" stroke-width="2" fill="none" style="--d:${HAIRLINE_DASH}"/>
<rect x=".5" y=".5" width="${W - 1}" height="${H - 1}" rx="18" fill="none" stroke="url(#ce-edge)"/>
</svg>`;

  return {
    item: c,
    svg,
    phase,
    stars,
    fontBytes: fonts.bytes,
    boxes: {
      index: textBox(F_MONO, c.n, 10, PAD, 28, 2 * c.n.length),
      titles: c.title.map((t, i) => textBox(F_BOLD, t, 18, PAD, tY[i])),
      descs: c.desc.map((t, i) => textBox(F_REG, t, 12.2, PAD, DESC_BASELINES[i])),
    },
  };
}

async function buildCards() {
  await loadMetricFonts();
  const cards = [];
  for (let i = 0; i < CARDS.length; i += 1) cards.push(await card(CARDS[i], CARD_PHASES[i]));
  return cards;
}

// ── CSS / markup parsing helpers ─────────────────────────────────────────────

function extractCss(svg) {
  const match = svg.match(/<style>([\s\S]*?)<\/style>/);
  return match ? match[1] : "";
}

function parseCss(css) {
  const out = [];
  let i = 0;
  while (i < css.length) {
    const open = css.indexOf("{", i);
    if (open < 0) break;
    const prelude = css.slice(i, open).trim();
    let depth = 1, j = open + 1;
    while (j < css.length && depth > 0) {
      if (css[j] === "{") depth += 1;
      else if (css[j] === "}") depth -= 1;
      j += 1;
    }
    const body = css.slice(open + 1, j - 1);
    if (prelude.startsWith("@keyframes")) out.push({ type: "keyframes", name: prelude.slice("@keyframes".length).trim(), body });
    else if (prelude.startsWith("@media")) out.push({ type: "media", condition: prelude.slice(5).trim(), body: parseCss(body) });
    else if (prelude.startsWith("@")) out.push({ type: "at", prelude, body });
    else out.push({ type: "rule", selector: prelude, body });
    i = j;
  }
  return out;
}

function walkRules(nodes, fn, media = null) {
  for (const node of nodes) {
    if (node.type === "media") walkRules(node.body, fn, node.condition);
    else fn(node, media);
  }
}

const hasAnimation = (body) => /(^|[;{])\s*animation\s*:/.test(body);
const classesOf = (selector) => [...selector.matchAll(/\.([A-Za-z0-9_-]+)/g)].map((m) => m[1]);
const PURE_CE_SELECTOR = /^(\s*\.ce-[A-Za-z0-9_-]+\s*)(,\s*\.ce-[A-Za-z0-9_-]+\s*)*$/;

function elementTree(svg) {
  const root = { name: "svg", attrs: {}, parent: null, children: [] };
  const stack = [root];
  const re = /<(\/?)([A-Za-z][\w:.-]*)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>/g;
  let m;
  while ((m = re.exec(svg))) {
    const [, closing, name, rawAttrs, selfClose] = m;
    if (closing) { if (stack.length > 1) stack.pop(); continue; }
    const attrs = {};
    for (const am of rawAttrs.matchAll(/([\w:.-]+)\s*=\s*"([^"]*)"/g)) attrs[am[1]] = am[2];
    const node = { name, attrs, parent: stack[stack.length - 1], children: [] };
    stack[stack.length - 1].children.push(node);
    if (!selfClose) stack.push(node);
  }
  return root;
}

function* walkElements(node) {
  yield node;
  for (const child of node.children) yield* walkElements(child);
}

function textRuns(svg) {
  const runs = [];
  for (const m of svg.matchAll(/<text\b([^>]*)>([\s\S]*?)<\/text>/g)) {
    runs.push({ attrs: m[1], value: unesc(m[2].replace(/<[^>]+>/g, "")) });
  }
  return runs;
}

// ── Guards (markdown/ceu.md → GUARDS) ───────────────────────────────────────

function guardCopy(cards) {
  for (const card of cards) {
    const expected = EXPECTED_COPY.find((entry) => entry.id === card.item.id);
    assert(expected, `${card.item.id}: no expected copy recorded`);
    const joined = `${card.item.title.join(" ")} ${card.item.desc.join(" ")}`;
    assert(joined === `${expected.title} ${expected.desc}`, `${card.item.id}: copy drift ("${joined}")`);

    const runs = textRuns(card.svg);
    const index = runs.find((run) => run.attrs.includes('class="ce-idx"'));
    const titles = runs.filter((run) => run.attrs.includes('font-weight="600"')).map((run) => run.value);
    const descs = runs.filter((run) => run.attrs.includes('font-size="12.2"')).map((run) => run.value);
    assert(index && index.value === card.item.n, `${card.item.id}: index text mismatch`);
    assert(titles.join(" ") === card.item.title.join(" "), `${card.item.id}: title text is not verbatim`);
    assert(descs.join(" ") === card.item.desc.join(" "), `${card.item.id}: description lines do not rebuild the copy`);

    const aria = (card.svg.match(/aria-label="([^"]*)"/) || [])[1];
    assert(unesc(aria || "") === `${card.item.n}. ${card.item.title.join(" ")}. ${card.item.desc.join(" ")}`,
      `${card.item.id}: aria-label mismatch`);
  }
  return "five titles and descriptions word for word, index and aria-label match";
}

function guardReadme() {
  const readme = readFileSync(README_FILE, "utf8").replace(/\r\n/g, "\n");
  assert(readme.split(README_BLOCK).length - 1 === 1, "README must contain the five-card 19% block exactly once");
  const heading = readme.indexOf("## Currently Exploring");
  const intro = readme.indexOf(INTRO_LINE);
  const block = readme.indexOf(README_BLOCK);
  assert(heading >= 0, "README is missing the ## Currently Exploring heading");
  assert(intro > heading, "README is missing the intro line under the heading");
  assert(block > intro, "README card block must follow the heading and intro line");
  assert((readme.match(/assets\/exploring\//g) || []).length === 5,
    "README must reference exactly five exploring SVGs");
  const after = readme.slice(block);
  assert(after.indexOf("assets/cosmic-divider.svg") >= 0 &&
    after.indexOf("assets/cosmic-divider.svg") < after.indexOf("## Featured Projects"),
    "the orbit ornament must sit between the cards and ## Featured Projects");
  return "heading, intro line, one five-card row at width=19% and the trailing orbit ornament";
}

function guardRemoved(cards) {
  const script = readFileSync(SCRIPT_FILE, "utf8");
  const banned = ["draw" + "Header", "draw" + "Nexus", "FX_" + "HEADER", "FX_" + "NEXUS"];
  for (const token of banned) assert(!script.includes(token), `script still contains ${token}`);
  assert(!existsSync(join(OUT_DIR, "header.svg")), "assets/exploring/header.svg must be deleted");
  assert(!existsSync(join(OUT_DIR, "nexus.svg")), "assets/exploring/nexus.svg must be deleted");
  const readme = readFileSync(README_FILE, "utf8");
  assert(!/header\.svg|nexus\.svg/.test(readme), "README still references the header or Nexus strip");
  const all = cards.map((card) => card.svg).join("\n");
  assert(!/CH\s+0/.test(all), "old CH 01 / 05 channel wording must be gone");
  assert(!/ce-tile|ce-chip|ce-grid|ce-bracket|ce-caption|ce-sweep|ce-radar|reticle|bus-tag/i.test(all),
    "holographic HUD leftovers (tile/grid/bracket/radar/caption/chip/reticle) must be gone");
  return "header.svg, nexus.svg, their code, CH labels and the HUD tile/grid/radar set are gone";
}

function guardLayout(cards) {
  for (const card of cards) {
    const { svg, item } = card;
    assert(svg.includes(`width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"`), `${item.id}: viewBox must be 200x360`);
    assert(svg.includes(`class="ce-idx" x="${PAD}" y="28" font-size="10" font-weight="500" letter-spacing="2"`),
      `${item.id}: index must sit at x=18,y=28 in 10px mono with letter-spacing 2`);
    assert(svg.includes(`fill-opacity=".7"`), `${item.id}: index must use the accent at 70%`);

    const expectedTitles = item.title.map((_, i) => TITLE_LAST_BASELINE - (item.title.length - 1 - i) * TITLE_LINE_GAP);
    const titleRuns = textRuns(svg).filter((run) => run.attrs.includes('font-weight="600"'));
    assert(titleRuns.length === item.title.length, `${item.id}: title line count`);
    titleRuns.forEach((run, i) => {
      assert(run.attrs.includes(`y="${expectedTitles[i]}"`), `${item.id}: title line ${i + 1} baseline must be ${expectedTitles[i]}`);
      assert(run.attrs.includes(`font-size="18"`) && run.attrs.includes(`fill="${TITLE_COLOR}"`),
        `${item.id}: title must be 18px ${TITLE_COLOR}`);
    });
    assert(expectedTitles[expectedTitles.length - 1] === TITLE_LAST_BASELINE,
      `${item.id}: last title baseline must be y=234`);

    const descRuns = textRuns(svg).filter((run) => run.attrs.includes('font-size="12.2"'));
    assert(descRuns.length === item.desc.length, `${item.id}: description line count`);
    descRuns.forEach((run, i) => {
      assert(run.attrs.includes(`y="${DESC_BASELINES[i]}"`), `${item.id}: description line ${i + 1} baseline must be ${DESC_BASELINES[i]}`);
      assert(run.attrs.includes(`fill="${DESC_COLOR}"`), `${item.id}: description must be ${DESC_COLOR}`);
    });

    assert(svg.includes(`<g transform="translate(${ILLUSTRATION_CENTER.x} ${ILLUSTRATION_CENTER.y})">`),
      `${item.id}: illustration must be centred at (100,112)`);
    assert(svg.includes(`d="M${PAD},${HAIRLINE_Y} H${W - PAD}" stroke="url(#ce-line)"`),
      `${item.id}: decorative hairline must run x=18..182 at y=328`);
    assert(svg.includes(`<circle cx="100" cy="${HAIRLINE_Y}" r="1.6" fill="${item.accent}"`),
      `${item.id}: 1.6px accent dot must sit at the centre of the hairline`);
    assert((svg.match(/rx="18"/g) || []).length >= 3, `${item.id}: rx=18 card corners`);
    for (const stop of ["#16213B", "#0A0F1C", "#05070D"]) assert(svg.includes(stop), `${item.id}: background gradient stop ${stop}`);
    assert(svg.includes('stop-opacity=".16"'), `${item.id}: accent bloom must be about 16%`);
    assert(svg.includes('stop-opacity=".16"/><stop offset="1" stop-color="#fff" stop-opacity=".03"'),
      `${item.id}: glass edge must fade white 16% → 3%`);
  }
  return "200x360, index at (18,28), title last line y=234, description y=262/279/296, hairline y=328";
}

function guardIllustrations(cards) {
  const byId = Object.fromEntries(cards.map((card) => [card.item.id, card.svg]));
  const ai = byId["01-ai-ml"];
  assert((ai.match(/r="4\.5"/g) || []).length === 10, "01: 3-4-3 network must draw 10 nodes");
  assert((ai.match(/<line /g) || []).length === 24, "01: network must draw its 24 edges");
  assert(ai.includes('<g opacity=".28">'), "01: edges must sit at 28% opacity");

  const stack = byId["02-full-stack"];
  assert((stack.match(/stroke-opacity="(0\.45|0\.7|1)"/g) || []).length === 3,
    "02: three isometric slabs at 45%/70%/100% stroke opacity");
  assert(stack.includes('stroke-dasharray="2 3"'), "02: dashed centre axis");

  const data = byId["03-data-science"];
  assert((data.match(/r="2\.2"/g) || []).length === 8, "03: eight scatter dots");
  assert(data.includes('class="ce-pulse"'), "03: highlighted point needs its pulse ring");
  assert(data.includes('d="M-48,38 V-38 M-48,38 H52"'), "03: L-shaped axes");
  assert(data.includes('d="M-42,30 L46,-20"'), "03: trend line");

  const code = byId["04-software-engineering"];
  assert(code.includes('d="M-50,-24 H50"'), "04: title-bar line");
  assert((code.match(/cy="-32" r="1\.6"/g) || []).length === 3, "04: three window dots");
  assert(code.includes('M-16,-8 L-34,8 L-16,24 M16,-8 L34,8 L16,24 M6,-12 L-6,28'),
    "04: < / > chevrons and slash");

  const planet = byId["05-astronomy"];
  assert(planet.includes('transform="rotate(-18)"'), "05: ring tilted -18 degrees");
  assert(planet.includes('id="ce-pl"'), "05: offset radial shading on the planet");
  assert(planet.includes('d="M-19,-13 A24,24 0 0 1 8,-23"'), "05: thin crescent highlight");
  assert((planet.match(/A54,15/g) || []).length >= 2, "05: ring drawn as a back half and a front half");
  assert(planet.includes('transform="translate(58 -36)"'), "05: 4-point glint beside the planet");
  return "one subject drawing per card: network, slabs, scatter+trend, window, ringed planet";
}

function guardTextFit(cards) {
  let worst = { width: 0, text: "" };
  for (const card of cards) {
    for (const run of textRuns(card.svg)) {
      const size = Number((run.attrs.match(/font-size="([\d.]+)"/) || [])[1]);
      const extra = run.attrs.includes('class="ce-idx"') ? 2 * run.value.length : 0;
      const font = size >= 18 ? F_BOLD : size >= 12.1 ? F_REG : F_MONO;
      const width = advance(font, run.value, size) + extra;
      if (width > worst.width) worst = { width, text: run.value };
      assert(width <= MAXW, `${card.item.id}: "${run.value}" is ${width.toFixed(1)}px (limit ${MAXW}px)`);
    }
  }
  return `widest line ${worst.width.toFixed(1)}px of ${MAXW}px ("${worst.text}")`;
}

function guardStars(cards) {
  for (const card of cards) {
    const { item, stars, boxes } = card;
    assert(stars.length === STAR_COUNT, `${item.id}: ${stars.length} stars (need ${STAR_COUNT})`);
    stars.forEach((star, i) => {
      assert(star.y < 180, `${item.id}: star ${i + 1} at y=${f1(star.y)} must stay above y=180`);
      assert(!(Math.abs(star.x - 100) < 66 && Math.abs(star.y - 112) < 54),
        `${item.id}: star ${i + 1} is inside the illustration zone`);
      assert(!(star.x < 46 && star.y < 40), `${item.id}: star ${i + 1} is too near the index label`);
      const halo = star.s * 3.4;
      const indexGap = pointRectGap(star.x, star.y, boxes.index) - halo;
      assert(indexGap >= 0, `${item.id}: star ${i + 1} halo overlaps the index label`);
      for (const [kind, list] of [["title", boxes.titles], ["description", boxes.descs]]) {
        for (const box of list) {
          const gap = pointRectGap(star.x, star.y, box) - halo;
          assert(gap >= TEXT_CLEARANCE,
            `${item.id}: star ${i + 1} is ${gap.toFixed(1)}px from a ${kind} box (need ${TEXT_CLEARANCE}px)`);
        }
      }
    });
    for (let i = 0; i < stars.length; i += 1) {
      for (let j = i + 1; j < stars.length; j += 1) {
        const d = Math.hypot(stars[i].x - stars[j].x, stars[i].y - stars[j].y);
        assert(d >= 24, `${item.id}: stars ${i + 1}/${j + 1} are only ${d.toFixed(1)}px apart`);
      }
    }
  }
  return `${STAR_COUNT} per card, above y=180, outside the illustration zone, index and text boxes`;
}

function guardMotion(cards) {
  const seenRuns = new Set();
  const seenPhases = new Set();
  for (const card of cards) {
    const { item, svg, phase } = card;
    const seconds = parseFloat(item.run);
    assert(seconds >= TRAVEL_MIN && seconds <= TRAVEL_MAX,
      `${item.id}: travelling dot ${item.run} must be ${TRAVEL_MIN}-${TRAVEL_MAX}s`);
    assert(!seenRuns.has(item.run), `${item.id}: travelling dot duration must differ per card`);
    seenRuns.add(item.run);
    assert(svg.includes(`--d:${item.run}`), `${item.id}: illustration is missing its travelling dot (${item.run})`);
    assert(svg.includes(`--d:${HAIRLINE_DASH}`), `${item.id}: hairline dash must run at ${HAIRLINE_DASH}`);
    assert((svg.match(/class="ce-run"/g) || []).length >= 2,
      `${item.id}: one travelling dot per illustration plus the hairline dash`);

    const css = extractCss(svg);
    const groups = [...css.matchAll(/\.ce-tw(\d)\{animation:ce-tw ([\d.]+)s ease-in-out (-?[\d.]+)s infinite\}/g)]
      .map((m) => ({ cls: `ce-tw${m[1]}`, dur: m[2], delay: m[3] }));
    assert(groups.length === 3, `${item.id}: three twinkle groups`);
    TWINKLE_GROUPS.forEach((expected, i) => {
      assert(groups[i].cls === expected.cls && Number(groups[i].dur) === expected.dur,
        `${item.id}: ${expected.cls} must run at ${expected.dur}s`);
    });
    const key = groups.map((g) => g.delay).join("|");
    assert(!seenPhases.has(key), `${item.id}: twinkle phase must differ per card (phase ${phase}s)`);
    seenPhases.add(key);
    for (const cls of ["ce-tw1", "ce-tw2", "ce-tw3"]) {
      assert(new RegExp(`<g class="${cls}">`).test(svg), `${item.id}: no star in twinkle group ${cls}`);
    }
  }
  return `travelling dots ${[...seenRuns].join("/")} (11-16s), twinkle 4/5.3/7s with a distinct phase per card`;
}

function guardReducedMotion(cards) {
  for (const card of cards) {
    const css = extractCss(card.svg);
    const at = css.indexOf("@media");
    assert(at >= 0, `${card.item.id}: missing prefers-reduced-motion block`);
    const media = css.slice(at);
    assert(/prefers-reduced-motion\s*:\s*reduce/.test(media), `${card.item.id}: reduced-motion condition`);
    assert(/animation\s*:\s*none/.test(media), `${card.item.id}: reduced motion must set animation:none`);
    for (const cls of ["ce-tw1", "ce-tw2", "ce-tw3", "ce-run", "ce-pulse"]) {
      assert(media.includes(`.${cls}`), `${card.item.id}: ${cls} is not stopped under reduced motion`);
    }
  }
  return "every ce- animation is switched off by prefers-reduced-motion: reduce";
}

function guardFirstFrame(cards) {
  for (const card of cards) {
    const css = extractCss(card.svg);
    const rules = parseCss(css);
    walkRules(rules, (node) => {
      if (node.type !== "rule") return;
      assert(!/(^|[;{])\s*opacity\s*:\s*0(\s*;|\s*$)/.test(node.body),
        `${card.item.id}: static rule "${node.selector}" starts at opacity 0`);
      assert(!/display\s*:\s*none|visibility\s*:\s*hidden/.test(node.body),
        `${card.item.id}: static rule "${node.selector}" hides content`);
      if (hasAnimation(node.body)) assert(/stroke-dasharray/.test(node.body) || node.selector.includes("ce-tw") || node.selector.includes("ce-pulse"),
        `${card.item.id}: "${node.selector}" animates from an invisible state`);
    });
    walkRules(rules, (node) => {
      if (node.type !== "keyframes") return;
      const first = node.body.match(/(?:^|})\s*(?:0%(?:\s*,\s*100%)?|from)\s*\{([^}]*)\}/);
      if (first && /opacity\s*:\s*0(\s*;|\s*$)/.test(first[1])) {
        throw new Error(`${card.item.id}: @keyframes ${node.name} starts invisible`);
      }
    });
    assert(!/(?<![-\w])opacity="0"/.test(card.svg), `${card.item.id}: an element starts invisible`);
    for (const run of card.svg.match(/<path[^>]*class="ce-run"[^>]*>/g) || []) {
      assert(run.includes("stroke="), `${card.item.id}: travelling dot without a stroke would be invisible`);
    }
  }
  return "no element starts at opacity 0, hidden or un-stroked";
}

function guardAllowlist(cards) {
  for (const card of cards) {
    const css = extractCss(card.svg);
    const rules = parseCss(css);
    walkRules(rules, (node) => {
      if (node.type === "keyframes") {
        assert(/^ce-/.test(node.name), `${card.item.id}: @keyframes ${node.name} is not ce- prefixed`);
        return;
      }
      if (node.type !== "rule" || !hasAnimation(node.body)) return;
      assert(PURE_CE_SELECTOR.test(node.selector),
        `${card.item.id}: animation declared on non-ce- selector "${node.selector}"`);
    });
    const tree = elementTree(card.svg);
    for (const el of walkElements(tree)) {
      assert(!/(^|[;{])\s*animation\s*:/.test(el.attrs.style || ""),
        `${card.item.id}: inline animation on <${el.name}>`);
    }
  }
  return "only .ce-* classes and ce-* keyframes animate, never inline styles";
}

function guardNoTextAnimation(cards) {
  for (const card of cards) {
    const css = extractCss(card.svg);
    const animated = new Set();
    walkRules(parseCss(css), (node) => {
      if (node.type === "rule" && hasAnimation(node.body)) classesOf(node.selector).forEach((cls) => animated.add(cls));
    });
    const tree = elementTree(card.svg);
    for (const el of walkElements(tree)) {
      if (el.name !== "text") continue;
      for (let node = el; node; node = node.parent) {
        const classes = (node.attrs.class || "").split(/\s+/).filter(Boolean);
        const hit = classes.find((cls) => animated.has(cls));
        assert(!hit, `${card.item.id}: <text> or an ancestor carries the animated class .${hit}`);
        assert(!/(^|[;{])\s*animation\s*:/.test(node.attrs.style || ""),
          `${card.item.id}: <text> or an ancestor has an inline animation`);
      }
    }
  }
  return "no <text> and no ancestor of a <text> animates";
}

function guardNoFilters(cards) {
  const forbiddenTags = ["filter", "mask", "foreignObject", "script", "image",
    "animate", "animateMotion", "animateColor", "animateTransform", "set"];
  for (const card of cards) {
    const tree = elementTree(card.svg);
    for (const el of walkElements(tree)) {
      assert(!forbiddenTags.includes(el.name), `${card.item.id}: <${el.name}> is forbidden`);
      for (const [name, value] of Object.entries(el.attrs)) {
        if (name === "xmlns" || name === "xmlns:xlink") continue;
        assert(!/^(?:https?:)?\/\//i.test(value.trim()) && !/^https?:/i.test(value.trim()),
          `${card.item.id}: external URL in ${name}="${value}"`);
      }
    }
    const css = extractCss(card.svg);
    assert(!/@import/.test(css) && !/url\(\s*["']?(?:https?:)?\/\//i.test(css),
      `${card.item.id}: external URL in CSS`);
    assert(!/<feGaussianBlur|feGaussianBlur/.test(card.svg), `${card.item.id}: blur filter`);
    assert(!/\bforeignObject\b|<script\b/i.test(card.svg), `${card.item.id}: foreignObject/script`);
  }
  return "no <filter>, <mask>, <foreignObject>, <script>, SMIL animation or external URL";
}

function guardContrast(cards) {
  const lum = (rgb) => {
    const [r, g, b] = rgb.map((v) => {
      const c = v / 255;
      return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => {
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  const bgAt = (x, y, accent) => {
    const t = Math.min(1, Math.max(0, y / H));
    let i = 0;
    while (i < BG_STOPS.length - 2 && t > BG_STOPS[i + 1].t) i += 1;
    const from = BG_STOPS[i], to = BG_STOPS[i + 1];
    const k = (t - from.t) / (to.t - from.t);
    let rgb = from.c.map((v, j) => v + (to.c[j] - v) * k);
    const d = Math.hypot(x - ILLUSTRATION_CENTER.x, y - ILLUSTRATION_CENTER.y);
    const bloom = d < 90 ? 0.16 * (1 - d / 90) : 0;
    if (bloom > 0) {
      const accentRgb = hexRgb(accent);
      rgb = rgb.map((v, j) => v + (accentRgb[j] - v) * bloom);
    }
    return rgb;
  };

  let worst = { ratio: Infinity, id: "" };
  const text = hexRgb(DESC_COLOR);
  for (const card of cards) {
    for (const box of card.boxes.descs) {
      for (let sx = 0; sx <= 4; sx += 1) {
        for (let sy = 0; sy <= 3; sy += 1) {
          const x = box.x + (box.w * sx) / 4;
          const y = box.y + (box.h * sy) / 3;
          const ratio = contrast(text, bgAt(x, y, card.item.accent));
          if (ratio < worst.ratio) worst = { ratio, id: card.item.id };
        }
      }
    }
  }
  assert(worst.ratio >= 4.5,
    `description contrast ${worst.ratio.toFixed(2)}:1 on the darkest background behind it (${worst.id}) is under 4.5:1`);
  return `description ${worst.ratio.toFixed(2)}:1 ≥ 4.5:1 on the darkest background`;
}

function guardFonts(cards) {
  let bytes = 0;
  for (const card of cards) {
    const { svg, item } = card;
    assert(svg.includes("font-family:'CE Grotesk'"), `${item.id}: Space Grotesk face missing`);
    assert(svg.includes("font-family:'CE Mono'"), `${item.id}: JetBrains Mono face missing`);
    const grotesk = item.title.join("") + item.desc.join("");
    assertCoverage(F_BOLD, grotesk, `${item.id} title/description at 600`);
    assertCoverage(F_REG, grotesk, `${item.id} title/description at 400`);
    assertCoverage(F_MONO, item.n, `${item.id} index`);
    assert(card.fontBytes > 0, `${item.id}: embedded font size not reported`);
    bytes += card.fontBytes;
  }
  return `Space Grotesk 400/600 + JetBrains Mono 500 subset to ${(bytes / 1024).toFixed(1)} KB of glyphs`;
}

function xmlProblems(svg) {
  const problems = [];
  const stack = [];
  const tagRe = /<(\/?)([A-Za-z][\w:.-]*)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>/g;
  let match;
  while ((match = tagRe.exec(svg))) {
    const [, closing, name, , selfClose] = match;
    if (closing) {
      const open = stack.pop();
      if (open !== name) problems.push(`unexpected </${name}>${open ? ` (open: <${open}>)` : ""}`);
    } else if (!selfClose) stack.push(name);
  }
  if (stack.length > 0) problems.push(`unclosed: ${stack.join(", ")}`);
  if (!/<svg\b/.test(svg.trim())) problems.push("missing svg root");
  const withoutEntities = svg.replace(/&(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);/g, "");
  if (withoutEntities.includes("&")) problems.push("unescaped ampersand");
  if (/<text\b[^>]*>[\s\S]*?&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/.test(svg)) {
    problems.push("unescaped ampersand in text");
  }
  return problems;
}

function guardValidity(cards) {
  let worst = { bytes: 0, id: "" };
  for (const card of cards) {
    const problems = xmlProblems(card.svg);
    assert(problems.length === 0, `${card.item.id}: ${problems.join("; ")}`);
    const bytes = Buffer.byteLength(card.svg, "utf8");
    if (bytes > worst.bytes) worst = { bytes, id: card.item.id };
    assert(bytes <= SIZE_LIMIT, `${card.item.id}: ${(bytes / 1024).toFixed(1)} KB exceeds 25 KB`);
  }
  let checker = "internal XML checker";
  const xmllint = spawnSync("xmllint", ["--noout", "-"], { input: cards[0].svg, encoding: "utf8" });
  if (!xmllint.error || xmllint.error.code !== "ENOENT") {
    if (xmllint.status !== 0) throw new Error(`xmllint: ${(xmllint.stderr || "failed").trim()}`);
    checker = "xmllint";
  } else {
    const probe = spawnSync("python", ["-c", "import sys, xml.etree.ElementTree as ET; ET.fromstring(sys.stdin.read())"],
      { input: cards[0].svg, encoding: "utf8" });
    if (!probe.error && probe.status === 0) checker = "Python ElementTree";
  }
  for (const card of cards) {
    if (checker === "Python ElementTree") {
      const probe = spawnSync("python", ["-c", "import sys, xml.etree.ElementTree as ET; ET.fromstring(sys.stdin.read())"],
        { input: card.svg, encoding: "utf8" });
      assert(probe.status === 0, `${card.item.id}: XML parse failed (${(probe.stderr || "").trim()})`);
    } else if (checker === "xmllint") {
      const probe = spawnSync("xmllint", ["--noout", "-"], { input: card.svg, encoding: "utf8" });
      assert(probe.status === 0, `${card.item.id}: xmllint: ${(probe.stderr || "failed").trim()}`);
    }
  }
  return `well-formed (${checker}), largest ${(worst.bytes / 1024).toFixed(1)} KB of 25 KB (${worst.id})`;
}

// ── Preview page ─────────────────────────────────────────────────────────────

function previewSection(theme) {
  const [bg, fg] = theme === "dark" ? ["#0d1117", "#e6edf3"] : ["#ffffff", "#1f2328"];
  return `<div class="markdown-body" style="background:${bg};color:${fg}">
<h2>Currently Exploring</h2>
<p>${INTRO_LINE}</p>
${README_BLOCK}
<img src="./assets/cosmic-divider.svg" width="100%" alt="" style="max-width:100%;height:auto;display:block">
<h2>Featured Projects</h2>
<p>Selected work across product engineering, applied AI, and insurance workflows.</p>
</div>`;
}

function renderPreview() {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Currently Exploring — minimal cards preview</title>
<style>
  body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif; }
  .markdown-body { max-width: 1012px; margin: 0 auto; padding: 16px; font-size: 16px; line-height: 1.5; }
  @media (min-width: 768px) { .markdown-body { padding: 24px; } }
  .markdown-body h2 { font-size: 20px; margin: 24px 0 8px; font-weight: 600; }
  .markdown-body p { margin: 0 0 16px; }
  .markdown-body img { max-width: 100%; height: auto; }
  .light { border-top: 1px solid #d1d9e0; }
</style>
</head>
<body>
${previewSection("dark")}
${previewSection("light")}
</body>
</html>`;
}

// ── Runner ───────────────────────────────────────────────────────────────────

const results = [];
function record(name, fn) {
  try {
    results.push({ name, ok: true, detail: fn() });
  } catch (error) {
    results.push({ name, ok: false, detail: error.message });
  }
}

function report({ quiet = false } = {}) {
  const failed = results.filter((entry) => !entry.ok);
  for (const entry of results) {
    if (quiet && entry.ok) continue;
    console.log(`${entry.ok ? "PASS" : "FAIL"}  ${entry.name} — ${entry.detail}`);
  }
  if (failed.length > 0) process.exitCode = 1;
  return failed.length === 0;
}

async function main() {
  const cards = await buildCards();

  record("copy — titles and descriptions, word for word", () => guardCopy(cards));
  record("README — heading, intro, one five-card row, orbit ornament", () => guardReadme());
  record("removed — header/Nexus strips and holographic leftovers", () => guardRemoved(cards));
  record("layout — index, illustration, title, description, hairline", () => guardLayout(cards));
  record("illustrations — one drawing per subject", () => guardIllustrations(cards));
  record("text fit — every line within 164px (opentype.js)", () => guardTextFit(cards));
  record("stars — 7 per card, clear of illustration, index and text", () => guardStars(cards));
  record("motion — twinkle groups and one travelling dot per illustration", () => guardMotion(cards));
  record("reduced motion — every animation stops", () => guardReducedMotion(cards));
  record("first frame — every card is finished at frame 0", () => guardFirstFrame(cards));
  record("animation allowlist — only ce- classes animate", () => guardAllowlist(cards));
  record("no text animation — <text> and its ancestors are still", () => guardNoTextAnimation(cards));
  record("no filters — no filter/mask/foreignObject/script/SMIL/URL", () => guardNoFilters(cards));
  record("contrast — description ≥ 4.5:1 on the darkest background", () => guardContrast(cards));
  record("fonts — Space Grotesk and JetBrains Mono, fully covered", () => guardFonts(cards));
  record("validity — well-formed XML, each SVG under 25 KB", () => guardValidity(cards));

  const clean = results.every((entry) => entry.ok);
  if (!clean) {
    report({ quiet: !TEST_MODE });
    console.error("build failed — every guard from markdown/ceu.md must pass");
    process.exitCode = 1;
    return;
  }

  mkdirSync(OUT_DIR, { recursive: true });
  for (const card of cards) writeFileSync(join(OUT_DIR, `${card.item.id}.svg`), card.svg);

  // Plan guard: "Two runs of the script produce byte-identical files."
  const second = await buildCards();
  record("determinism — two runs produce byte-identical files", () => {
    for (let i = 0; i < cards.length; i += 1) {
      const disk = readFileSync(join(OUT_DIR, `${cards[i].item.id}.svg`), "utf8");
      assert(disk === cards[i].svg, `${cards[i].item.id}: file does not match the first run`);
      assert(second[i].svg === cards[i].svg, `${cards[i].item.id}: second run differs`);
    }
    return "five files match a fresh second run byte for byte";
  });

  if (PREVIEW_MODE) {
    writeFileSync(PREVIEW_FILE, renderPreview());
    console.log(`wrote ${PREVIEW_FILE}`);
  }

  const ok = report({ quiet: !TEST_MODE });
  if (ok) {
    const sizes = cards.map((card) => `${card.item.id} ${(Buffer.byteLength(card.svg) / 1024).toFixed(1)}KB`);
    console.log(`built ${cards.length} cards (200x360, width=19% in the README): ${sizes.join(", ")}`);
  }
}

main().catch((error) => {
  console.error(`FAIL  build — ${error.message}`);
  process.exitCode = 1;
});
