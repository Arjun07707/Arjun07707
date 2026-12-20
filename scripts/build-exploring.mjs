#!/usr/bin/env node
/**
 * scripts/build-exploring.mjs
 *
 * Builds assets/currently-exploring.svg: one night sky seen through five
 * windows (markdown/ceu.md — "Classic-galaxy makeover of Currently Exploring").
 *
 * Usage:
 *   node scripts/build-exploring.mjs            build + guards
 *   node scripts/build-exploring.mjs --layout   refresh exploring.layout.json
 *   node scripts/build-exploring.mjs --test     one PASS line per guard + snapshot test
 *   node scripts/build-exploring.mjs --preview  also write exploring-preview.html
 */

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import opentype from "opentype.js";
import subsetFont from "subset-font";
import { DRAWERS } from "./exploring-art.mjs";

// ── Paths / CLI ──────────────────────────────────────────────────────────────

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const DATA_FILE = join(ROOT, "data", "exploring.json");
const OUT_FILE = join(ROOT, "assets", "currently-exploring.svg");
const LAYOUT_FILE = join(ROOT, "exploring.layout.json");
const README_FILE = join(ROOT, "README.md");
const PREVIEW_FILE = join(ROOT, "exploring-preview.html");
const SPACE_FONT = join(ROOT, "assets-src", "fonts", "SpaceGrotesk-VF.ttf");
const MONO_FONT = join(ROOT, "assets-src", "fonts", "JetBrainsMono-VF.ttf");

const ARGS = process.argv.slice(2);
const LAYOUT_MODE = ARGS.includes("--layout");
const TEST_MODE = ARGS.includes("--test");
const PREVIEW_MODE = ARGS.includes("--preview");

// ── Geometry / plan constants ────────────────────────────────────────────────

const CARD_W = 200, CARD_H = 360, GAP = 10, COUNT = 5;
const W = CARD_W * COUNT + GAP * (COUNT - 1); // 1040
const H = CARD_H;
const PAD = 18;
const MAX_TEXT_W = CARD_W - PAD * 2; // 164
const TAG_Y = 28, TITLE_LAST = 234, TITLE_GAP = 22, DESC_Y = [262, 279, 296];
const RULE_Y = 328, DOT_DX = 6, ICON_CX = 100, ICON_CY = 112;
const SIZE_LIMIT = 60 * 1024;
const MAX_STARS = 28, MAX_SPIKED = 2, MAX_ELEMENTS = 80;
const STAR_PAD = 6;
const BAND_PEAK = 0.08; // "about 9% peak", clamped to <= 8% behind text
const TEMPS = ["#CFE0FF", "#FFFFFF", "#FFF3D6", "#FFD2A1"];
const TITLE_COLOR = "#F5F7FF";
const DESC_COLOR = "#9BA8BD";
const SURFACE_TOP = "#0B1328";
const SURFACE_BOTTOM = "#05070D";
const BORDER = "#1A2744";

// Icon local bounding boxes, from the resting geometry of each drawer
// (matching the old cards' icon extents; strokes included).
const ICON_BBOX = {
  ai: [-48.6, -40.6, 48.6, 40.6],
  stack: [-42.63, -38.63, 42.63, 38.63],
  data: [-48.4, -38.4, 52.4, 38.4],
  code: [-50.63, -40.4, 50.63, 40.4],
  astronomy: [-52.2, -42.4, 64.4, 24.63],
};

const ALLOWED_KEYFRAMES = ["ex-run", "ex-tw", "ex-spin", "ex-breathe", "ex-shoot", "ex-orbit"];

// Optional plan flag (Step 6): off — fades interrupt reading.
const NEBULA_BREATH = false;

// ── Helpers ──────────────────────────────────────────────────────────────────

const assert = (ok, msg) => { if (!ok) throw new Error(msg); };
const esc = (v) => String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const unesc = (v) => String(v).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const n2 = (v) => { const r = Math.round(v * 100) / 100; return Object.is(r, -0) ? "0" : String(r); };
const rnd = (v, d = 2) => Number(v.toFixed(d));
const cardX = (i) => i * (CARD_W + GAP);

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
function hexRgb(hex) {
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}

// ── Fonts ────────────────────────────────────────────────────────────────────

const SPACE_BUFFER = readFileSync(SPACE_FONT);
const MONO_BUFFER = readFileSync(MONO_FONT);
let F_REG, F_BOLD, F_MONO;
const metricCache = new Map();

async function metricFont(kind, weight) {
  const key = `${kind}:${weight}`;
  if (metricCache.has(key)) return metricCache.get(key);
  const buffer = kind === "space" ? SPACE_BUFFER : MONO_BUFFER;
  const instanced = await subsetFont(buffer, undefined, {
    targetFormat: "sfnt", keepAllGlyphs: true, variationAxes: { wght: weight },
  });
  const font = opentype.parse(instanced.buffer.slice(instanced.byteOffset, instanced.byteOffset + instanced.byteLength));
  metricCache.set(key, font);
  return font;
}

async function loadMetricFonts() {
  F_REG = await metricFont("space", 400);
  F_BOLD = await metricFont("space", 600);
  F_MONO = await metricFont("mono", 500);
}

const advance = (font, text, size) => font.getAdvanceWidth(text, size, { kerning: true });

function textBox(font, text, size, x, baseline, extra = 0) {
  const width = advance(font, text, size) + extra;
  const upem = font.unitsPerEm;
  return {
    x, y: baseline - (font.ascender / upem) * size,
    w: width, h: ((font.ascender - font.descender) / upem) * size,
  };
}

function missingGlyphs(font, text) {
  const out = [];
  for (const ch of new Set([...String(text)])) {
    if (ch === "\n" || ch === "\r" || ch === "\t") continue;
    const idx = typeof font.charToGlyphIndex === "function" ? font.charToGlyphIndex(ch) : 0;
    if (!idx) out.push(ch);
  }
  return out;
}

function assertCoverage(font, text, ctx) {
  const miss = missingGlyphs(font, text);
  assert(miss.length === 0, `${ctx}: font missing ${miss.join(", ")}`);
}

async function fontCss(groteskText, monoText) {
  const [grotesk, mono] = await Promise.all([
    subsetFont(SPACE_BUFFER, [...new Set(groteskText)].join(""), {
      targetFormat: "woff2", variationAxes: { wght: { min: 400, max: 600, default: 400 } },
      keepFeatures: [], noHinting: true,
    }),
    subsetFont(MONO_BUFFER, [...new Set(monoText)].join(""), {
      targetFormat: "woff2", variationAxes: { wght: 500 }, keepFeatures: [], noHinting: true,
    }),
  ]);
  return {
    css: `@font-face{font-family:'CE Grotesk';font-weight:400 600;font-display:block;src:url(data:font/woff2;base64,${grotesk.toString("base64")}) format('woff2')}` +
      `@font-face{font-family:'CE Mono';font-weight:500;font-display:block;src:url(data:font/woff2;base64,${mono.toString("base64")}) format('woff2')}`,
    bytes: grotesk.length + mono.length,
  };
}

// ── Card geometry ────────────────────────────────────────────────────────────

function titleBaselines(lines) {
  return lines.map((_, i) => TITLE_LAST - (lines.length - 1 - i) * TITLE_GAP);
}

function buildCardGeometry(data) {
  return data.items.map((item, i) => {
    const cx = cardX(i);
    const tY = titleBaselines(item.titleLines);
    const tagBox = textBox(F_MONO, item.n, 10, cx + PAD, TAG_Y, 2 * item.n.length);
    const titleBoxes = item.titleLines.map((t, k) => textBox(F_BOLD, t, 18, cx + PAD, tY[k]));
    const descBoxes = item.descLines.map((t, k) => textBox(F_REG, t, 12.2, cx + PAD, DESC_Y[k]));
    const ib = ICON_BBOX[item.motif];
    const iconBox = {
      x: cx + ICON_CX + ib[0], y: ICON_CY + ib[1],
      w: ib[2] - ib[0], h: ib[3] - ib[1],
    };
    return { item, i, cx, tY, tagBox, titleBoxes, descBoxes, iconBox };
  });
}

function inZone(x, y, card, pad = STAR_PAD) {
  const boxes = [card.tagBox, ...card.titleBoxes, ...card.descBoxes, card.iconBox];
  for (const b of boxes) {
    if (x > b.x - pad && x < b.x + b.w + pad && y > b.y - pad && y < b.y + b.h + pad) return true;
  }
  return false;
}

// ── Sky (one field in strip coordinates, clipped into the five cards) ────────

function generateStars(cards, rngFn) {
  const stars = [];
  const counts = cards.map(() => 0);
  const spiked = cards.map(() => 0);
  let attempts = 0;
  while (counts.some((c) => c < 24) && attempts < 40000) {
    attempts += 1;
    const x = rngFn() * W;
    const y = rngFn() * H;
    const ci = cards.findIndex((c) => x >= c.cx && x <= c.cx + CARD_W);
    if (ci < 0 || counts[ci] >= MAX_STARS) continue;
    if (inZone(x, y, cards[ci])) continue;
    // Quasi-random tier sequence keeps the 70 / 22 / 8 shares steady
    // across the whole strip while positions stay seeded.
    const tierRoll = (((stars.length + 1) * 0.6180339887498949) % 1 + 1) % 1;
    let tier, r, op, spike = false;
    if (tierRoll < 0.70) { tier = "far"; r = 0.5 + rngFn() * 0.2; op = 0.35 + rngFn() * 0.2; }
    else if (tierRoll < 0.92) { tier = "mid"; r = 0.8 + rngFn() * 0.3; op = 0.6 + rngFn() * 0.2; }
    else {
      tier = "near"; r = 1.3 + rngFn() * 0.4; op = 0.9;
      if (spiked[ci] < MAX_SPIKED) { spike = true; spiked[ci] += 1; }
    }
    const color = TEMPS[Math.floor(rngFn() * TEMPS.length)];
    const tw = ((stars.length + ci) % 3) + 1;
    stars.push({ x, y, r, op, tier, spike, color, tw, card: ci });
    counts[ci] += 1;
  }
  // "one or two per card with diffraction spikes": if a card drew no near
  // star by chance, promote one of its far stars deterministically.
  cards.forEach((_, ci) => {
    if (spiked[ci] > 0) return;
    const idx = stars.findIndex((s) => s.card === ci && s.tier === "far");
    if (idx < 0) return;
    const s = stars[idx];
    s.tier = "near";
    s.r = 1.3 + ((idx * 0.137) % 1) * 0.4;
    s.op = 0.9;
    s.spike = true;
    spiked[ci] = 1;
  });
  return { stars, counts, spiked };
}

function generateDust(cards, rngFn) {
  const dots = [];
  const slope = Math.tan((-16 * Math.PI) / 180);
  for (let k = 0; k < 90; k += 1) {
    const x = rngFn() * W;
    const y = 180 + (x - W / 2) * slope + (rngFn() - 0.5) * 56;
    if (y < 4 || y > H - 4) continue;
    const ci = cards.findIndex((c) => x >= c.cx && x <= c.cx + CARD_W);
    if (ci < 0 || inZone(x, y, cards[ci])) continue;
    dots.push([x, y]);
  }
  return dots;
}

function starMarkup(stars) {
  return stars.map((s) => {
    const cls = `ex-tw${s.tw}`;
    let out = `<circle class="${cls}" cx="${n2(s.x)}" cy="${n2(s.y)}" r="${n2(s.r)}" fill="${s.color}" opacity="${n2(s.op)}"/>`;
    if (s.spike) {
      const len = 6 + (s.r - 1.3) * 6; // 6..~8.4 units
      const l = n2(len);
      out += `<path class="${cls}" d="M${n2(s.x - len)},${n2(s.y)} H${n2(s.x + len)} M${n2(s.x)},${n2(s.y - len)} V${n2(s.y + len)}" fill="none" stroke="${s.color}" stroke-width=".6" stroke-linecap="round"/>`;
    }
    return out;
  }).join("");
}

function galaxyDots(cx, cy) {
  const dots = [];
  for (let arm = 0; arm < 2; arm += 1) {
    for (let k = 0; k < 30; k += 1) {
      const t = k / 29;
      const ang = arm * Math.PI + t * Math.PI * 2.1;
      const rad = 3 + t * 36;
      dots.push(`M${n2(cx + Math.cos(ang) * rad)},${n2(cy + Math.sin(ang) * rad * 0.45)}h0`);
    }
  }
  return dots.join("");
}

// ── CSS ──────────────────────────────────────────────────────────────────────

function buildCss(fonts) {
  return `${fonts.css}
text{font-family:'CE Grotesk','Space Grotesk',-apple-system,'Segoe UI',Arial,sans-serif}
.ex-tag{font-family:'CE Mono','JetBrains Mono',ui-monospace,Menlo,monospace;font-weight:500}
.ex-beam{fill:none;stroke-linecap:butt;stroke-dasharray:.14 2;stroke-dashoffset:.14;animation:ex-run 7s linear infinite}
.ex-b2{animation-delay:1.3s}
.ex-b3{animation-delay:2.6s}
.ex-c02 .ex-beam{animation-duration:8s}
.ex-c03 .ex-beam{animation-duration:9s}
.ex-c04 .ex-beam{animation-duration:9s}
.ex-bead{fill:none;stroke-linecap:round;stroke-dasharray:.01 .99;animation:ex-orbit 16s linear infinite}
.ex-tw1{animation:ex-tw 5s ease-in-out infinite}
.ex-tw2{animation:ex-tw 7s ease-in-out -2s infinite}
.ex-tw3{animation:ex-tw 11s ease-in-out -5s infinite}
@keyframes ex-tw{0%,100%{opacity:.5}50%{opacity:1}}
.ex-binary{transform-box:fill-box;transform-origin:center;animation:ex-spin 14s linear infinite}
@keyframes ex-spin{to{transform:rotate(360deg)}}
.ex-spark{transform-box:fill-box;transform-origin:center;animation:ex-breathe 6s ease-in-out infinite}
@keyframes ex-breathe{0%,100%{transform:scale(.9)}50%{transform:scale(1.1)}}
.ex-ring{animation:ex-tw 7s ease-in-out infinite}
.ex-l1{animation:ex-tw 8s ease-in-out -3.2s infinite}
.ex-l2{animation:ex-tw 8s ease-in-out -1.8s infinite}
.ex-l3{animation:ex-tw 8s ease-in-out -.4s infinite}
.ex-shoot{animation:ex-shoot 29s linear infinite}
.ex-s03{animation-duration:37s}
.ex-s05{animation-duration:47s}
@keyframes ex-shoot{0%,97.5%{opacity:0;transform:translate(0,0)}97.9%{opacity:1;transform:translate(5px,2px)}100%{opacity:0;transform:translate(55.7px,22.3px)}}
@media (prefers-reduced-motion:reduce){[class*="ex-"]{animation:none}.ex-shoot{opacity:0}}
@keyframes ex-run{0%{stroke-dashoffset:.14}55%,100%{stroke-dashoffset:-1}}
@keyframes ex-orbit{to{stroke-dashoffset:-1}}${NEBULA_BREATH ? "\n.ex-neb{animation:ex-tw 12s ease-in-out infinite}" : ""}`;
}

// ── SVG assembly ─────────────────────────────────────────────────────────────

const SHOOTERS = {
  0: { x: 30, y: 42, cls: "ex-s01", dur: 29 },
  2: { x: 50, y: 36, cls: "ex-s03", dur: 37 },
  4: { x: 26, y: 46, cls: "ex-s05", dur: 47 },
};

function buildSvg(data, cards, stars, dust, fonts) {
  const items = data.items;
  const defs = [];
  defs.push(`<linearGradient id="ex-surface" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${SURFACE_TOP}"/><stop offset="1" stop-color="${SURFACE_BOTTOM}"/></linearGradient>`);
  defs.push(`<linearGradient id="ex-band" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8FA8FF" stop-opacity="0"/><stop offset=".44" stop-color="#8FA8FF" stop-opacity="0"/><stop offset=".5" stop-color="#8FA8FF" stop-opacity="${BAND_PEAK}"/><stop offset=".56" stop-color="#8FA8FF" stop-opacity="0"/><stop offset="1" stop-color="#8FA8FF" stop-opacity="0"/></linearGradient>`);
  defs.push(`<radialGradient id="ex-planet" cx=".35" cy=".3" r=".85"><stop offset="0" stop-color="#FFE9BC"/><stop offset=".5" stop-color="#FFC857"/><stop offset="1" stop-color="#57431A"/></radialGradient>`);
  defs.push(`<clipPath id="ex-planet-clip"><circle r="24"/></clipPath>`);

  const clipRects = cards.map((c) => `<rect x="${n2(c.cx + 0.5)}" y="0.5" width="199" height="359" rx="18"/>`).join("");
  defs.push(`<clipPath id="ex-windows">${clipRects}</clipPath>`);
  defs.push(`<clipPath id="ex-card-clip"><rect x=".5" y=".5" width="199" height="359" rx="18"/></clipPath>`);

  cards.forEach((c, i) => {
    const a = items[i].accent, s = items[i].secondary;
    defs.push(`<radialGradient id="ex-neb-a-${i + 1}"><stop offset="0" stop-color="${a}" stop-opacity=".2"/><stop offset=".45" stop-color="${a}" stop-opacity=".08"/><stop offset="1" stop-color="${a}" stop-opacity="0"/></radialGradient>`);
    defs.push(`<radialGradient id="ex-neb-s-${i + 1}"><stop offset="0" stop-color="${s}" stop-opacity=".08"/><stop offset="1" stop-color="${s}" stop-opacity="0"/></radialGradient>`);
    defs.push(`<linearGradient id="ex-rim-${i + 1}" gradientUnits="userSpaceOnUse" x1="${PAD}" y1="0" x2="${CARD_W - PAD}" y2="0"><stop offset="0" stop-color="${a}" stop-opacity="0"/><stop offset=".5" stop-color="${a}" stop-opacity=".45"/><stop offset="1" stop-color="${a}" stop-opacity="0"/></linearGradient>`);
  });

  const dustPath = dust.map(([x, y]) => `M${n2(x)},${n2(y)}h0`).join("");

  const cardSvgs = cards.map((c, i) => {
    const it = items[i];
    const cx = c.cx;
    const a = it.accent;
    const drawer = DRAWERS[it.motif];
    const icon = drawer({ accent: a, secondary: it.secondary }).svg;
    const tag = `<text class="ex-tag" x="${PAD}" y="${TAG_Y}" font-size="10" font-weight="500" letter-spacing="2" fill="${a}">${esc(it.n)}</text>`;
    const titles = it.titleLines.map((t, k) =>
      `<text class="ex-title" x="${PAD}" y="${c.tY[k]}" font-size="18" font-weight="600" fill="${TITLE_COLOR}">${esc(t)}</text>`).join("");
    const descs = it.descLines.map((t, k) =>
      `<text class="ex-desc" x="${PAD}" y="${DESC_Y[k]}" font-size="12.2" fill="${DESC_COLOR}">${esc(t)}</text>`).join("");
    const galaxy = it.motif === "astronomy"
      ? `<path class="ex-galaxy" d="${galaxyDots(ICON_CX, ICON_CY)}" fill="none" stroke="#F5F7FF" stroke-opacity=".12" stroke-width="1.1" stroke-linecap="round"/>`
      : "";
    const shooter = SHOOTERS[i];
    const shoot = shooter
      ? `<g transform="translate(${n2(shooter.x)} ${shooter.y})"><g class="ex-shoot ${shooter.cls}"><path d="M0,0 L-16,-6.4" fill="none" stroke="#F5F7FF" stroke-width="1.2" stroke-linecap="round"/><circle r="1.4" fill="#F5F7FF"/></g></g>`
      : "";
    const dcls = String(i + 1).padStart(2, "0");

    return `<g class="ex-card ex-c${dcls}" data-id="${it.id}" transform="translate(${cx} 0)" clip-path="url(#ex-card-clip)">
  <ellipse class="ex-neb" cx="${ICON_CX}" cy="${ICON_CY}" rx="118" ry="80" fill="url(#ex-neb-a-${i + 1})"/>
  <ellipse class="ex-neb" cx="${ICON_CX + 12}" cy="${ICON_CY + 8}" rx="92" ry="64" fill="url(#ex-neb-s-${i + 1})"/>
  ${galaxy}
  <g class="ex-icon" transform="translate(${ICON_CX} ${ICON_CY})">
${icon}
  </g>
  ${tag}
  ${titles}
  ${descs}
  <path class="ex-rule" d="M${PAD},${RULE_Y} H${CARD_W - PAD}" fill="none" stroke="${a}" stroke-opacity=".35" stroke-width="1"/>
  <ellipse class="ex-orbit" cx="${ICON_CX}" cy="${RULE_Y}" rx="13" ry="4" fill="none" stroke="${a}" stroke-opacity=".22" stroke-width=".8" transform="rotate(-12 ${ICON_CX} ${RULE_Y})"/>
  <g class="ex-binary">
    <circle class="ex-dot" cx="${ICON_CX - DOT_DX}" cy="${RULE_Y}" r="1.8" fill="${a}"/>
    <circle class="ex-dot" cx="${ICON_CX + DOT_DX}" cy="${RULE_Y}" r="1.4" fill="#FFFFFF"/>
  </g>
  ${shoot}
  <rect class="ex-card-rect" x=".5" y=".5" width="199" height="359" rx="18" fill="none" stroke="${BORDER}" stroke-width="1"/>
  <path class="ex-rim" d="M${PAD},1.2 H${CARD_W - PAD}" fill="none" stroke="url(#ex-rim-${i + 1})" stroke-width="1"/>
</g>`;
  });

  const sky = `<g class="ex-sky" clip-path="url(#ex-windows)">
<rect x="0" y="0" width="${W}" height="${H}" fill="url(#ex-surface)"/>
<rect x="-260" y="-300" width="1560" height="960" fill="url(#ex-band)" transform="rotate(-16 ${W / 2} ${H / 2})"/>
<path class="ex-dust" d="${dustPath}" fill="none" stroke="#8FA8FF" stroke-opacity=".4" stroke-width=".9" stroke-linecap="round"/>
${starMarkup(stars)}
</g>`;

  const titleId = "ex-title", descId = "ex-desc";
  const titleText = `Currently exploring — ${items.map((it) => `${it.n} ${it.title}`).join(", ")}`;
  const descText = `Currently exploring: ${items.map((it) => `${it.n} ${it.title}, ${it.desc}`).join(" ")}`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="${titleId} ${descId}">
<title id="${titleId}">${esc(titleText)}</title>
<desc id="${descId}">${esc(descText)}</desc>
<style>${buildCss(fonts)}</style>
<defs>
${defs.join("\n")}
</defs>
${sky}
${cardSvgs.join("\n")}
</svg>`;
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

function hasClass(node, cls) {
  return (node.attrs.class || "").split(/\s+/).includes(cls);
}

function findFirst(node, pred) {
  for (const el of walk(node)) if (el !== node && pred(el)) return el;
  return null;
}

function findAll(node, pred) {
  const out = [];
  for (const el of walk(node)) if (el !== node && pred(el)) out.push(el);
  return out;
}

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
    else if (prelude.startsWith("@media")) out.push({ type: "media", condition: prelude.slice("@media".length).trim(), body: parseCss(body) });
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

const hasAnimation = (body) => /(^|[;{])\s*animation(-name)?\s*:/.test(body);
const lastSelectorClass = (selector) => {
  const last = selector.split(",").map((s) => s.trim()).pop() || "";
  const classes = [...last.matchAll(/\.([A-Za-z0-9_-]+)/g)].map((m) => m[1]);
  return classes.length ? classes[classes.length - 1] : null;
};
const selectorIsExOnly = (selector) =>
  selector.split(",").map((s) => s.trim()).every((s) =>
    s === '[class*="ex-"]' || /^\.ex-[A-Za-z0-9_-]+(\s+\.ex-[A-Za-z0-9_-]+)*$/.test(s));

// ── Layout snapshot (Step 0) ─────────────────────────────────────────────────

function snapshotFromBuilt(built) {
  const tree = parseTree(built.svg);
  const root = tree.children.find((c) => c.name === "svg");
  assert(root, "no <svg> root");
  const cards = [];
  for (const g of findAll(tree, (el) => el.name === "g" && hasClass(el, "ex-card"))) {
    const id = g.attrs["data-id"];
    const tr = g.attrs.transform || "";
    const tm = tr.match(/translate\(\s*(-?[\d.]+)\s+(-?[\d.]+)\s*\)/);
    assert(tm, `card ${id}: missing translate`);
    const cx = Number(tm[1]);
    const rectEl = findFirst(g, (el) => hasClass(el, "ex-card-rect"));
    const tagEl = findFirst(g, (el) => el.name === "text" && hasClass(el, "ex-tag"));
    const titleEls = findAll(g, (el) => el.name === "text" && hasClass(el, "ex-title"));
    const descEls = findAll(g, (el) => el.name === "text" && hasClass(el, "ex-desc"));
    const dotEls = findAll(g, (el) => el.name === "circle" && hasClass(el, "ex-dot"));
    const item = built.data.items.find((it) => it.id === id);
    const ib = ICON_BBOX[item.motif];
    const textEntry = (el) => ({
      text: elementText(el),
      x: Number(el.attrs.x) + cx,
      y: Number(el.attrs.y),
      font_size: Number(el.attrs["font-size"]),
      text_anchor: el.attrs["text-anchor"] || "start",
      family: "CE Grotesk",
    });
    cards.push({
      id,
      x: cx,
      rect: {
        x: Number(rectEl.attrs.x) + cx, y: Number(rectEl.attrs.y),
        width: Number(rectEl.attrs.width), height: Number(rectEl.attrs.height),
        rx: Number(rectEl.attrs.rx),
      },
      tag: {
        text: elementText(tagEl), x: Number(tagEl.attrs.x) + cx, y: Number(tagEl.attrs.y),
        font_size: Number(tagEl.attrs["font-size"]),
        letter_spacing: Number(tagEl.attrs["letter-spacing"]), family: "CE Mono",
      },
      texts: [
        ...titleEls.map((el) => textEntry(el)),
        ...descEls.map((el) => textEntry(el)),
      ],
      iconBBox: {
        x: rnd(cx + ICON_CX + ib[0]), y: rnd(ICON_CY + ib[1]),
        width: rnd(ib[2] - ib[0]), height: rnd(ib[3] - ib[1]),
      },
      dots: dotEls.map((el) => ({ x: Number(el.attrs.cx) + cx, y: Number(el.attrs.cy) })),
    });
  }
  return { viewBox: root.attrs.viewBox, cards };
}

function firstDiff(actual, expected, path = "") {
  if (typeof actual !== typeof expected || actual === null || expected === null || typeof actual !== "object") {
    if (actual !== expected) return `${path || "value"}: built ${JSON.stringify(actual)}, snapshot ${JSON.stringify(expected)}`;
    return null;
  }
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual) || actual.length !== expected.length) {
      return `${path}: built ${Array.isArray(actual) ? actual.length : "non-array"} entries, snapshot ${expected.length}`;
    }
    for (let i = 0; i < expected.length; i += 1) {
      const label = expected[i] && expected[i].id ? `${path}[${expected[i].id}]` : `${path}[${i}]`;
      const d = firstDiff(actual[i], expected[i], label);
      if (d) return d;
    }
    return null;
  }
  for (const key of Object.keys(expected)) {
    const label = key === "texts" ? `${path}.texts` : path ? `${path}.${key}` : key;
    const d = firstDiff(actual[key], expected[key], label);
    if (d) return d;
  }
  return null;
}

function compareSnapshots(actual, expected) {
  const d = firstDiff(actual, expected);
  if (d) throw new Error(`layout drift — ${d}`);
}

// ── Guards ───────────────────────────────────────────────────────────────────

const TAG = "ex";

function guardAlignment(built) {
  const actual = snapshotFromBuilt(built);
  assert(existsSync(LAYOUT_FILE), "exploring.layout.json is missing — run --layout");
  const expected = JSON.parse(readFileSync(LAYOUT_FILE, "utf8"));
  compareSnapshots(actual, expected);
  // Step 0 proportions: tag ~7%, icon centre ~31%, title bottom ~64%, desc start ~72%, dots ~91%.
  const iconTransforms = [...built.svg.matchAll(/<g class="ex-icon" transform="translate\(([\d.]+) ([\d.]+)\)"/g)];
  assert(iconTransforms.length === COUNT, `expected ${COUNT} icon anchors, found ${iconTransforms.length}`);
  for (const [, ix, iy] of iconTransforms) {
    assert(Number(ix) === ICON_CX && Number(iy) === ICON_CY, `icon anchor (${ix}, ${iy}) moved from (${ICON_CX}, ${ICON_CY})`);
  }
  const titleCount = (c) => built.data.items.find((it) => it.id === c.id).titleLines.length;
  const ratios = [
    ["tag", 7, 2, (c) => (c.tag.y / H) * 100],
    ["icon", 31, 2, () => (Number(iconTransforms[0][2]) / H) * 100],
    ["title bottom", 64, 2, (c) => (Math.max(...c.texts.slice(0, titleCount(c)).map((t) => t.y)) / H) * 100],
    ["desc start", 72, 2, (c) => (Math.min(...c.texts.slice(titleCount(c)).map((t) => t.y)) / H) * 100],
    ["dots", 91, 2, (c) => (c.dots.reduce((s, d) => s + d.y, 0) / c.dots.length / H) * 100],
  ];
  for (const [name, target, tol, get] of ratios) {
    for (const c of actual.cards) {
      const value = get(c);
      assert(Math.abs(value - target) <= tol, `${c.id}: ${name} sits at ${value.toFixed(1)}% of card height, expected ~${target}%`);
    }
  }
  const worst = ratios.map(([name, , , get]) => `${name} ${get(actual.cards[0]).toFixed(1)}%`).join(", ");
  return `viewBox ${actual.viewBox}, 5 card rects, ${actual.cards.reduce((n, c) => n + c.texts.length + 1, 0)} texts, icon boxes and dot anchors match exploring.layout.json (${worst})`;
}

function guardText(built) {
  for (const item of built.data.items) {
    assert(built.svg.includes(`>${esc(item.title)}<`) || item.titleLines.some((l) => built.svg.includes(esc(l))),
      `${item.id}: title text not found verbatim`);
    for (const line of item.descLines) assert(built.svg.includes(`>${esc(line)}<`), `${item.id}: description line not found verbatim`);
  }
  // copy itself, joined with spaces, must equal the data file word for word
  const tree = parseTree(built.svg);
  for (const g of findAll(tree, (el) => el.name === "g" && hasClass(el, "ex-card"))) {
    const id = g.attrs["data-id"];
    const item = built.data.items.find((it) => it.id === id);
    const title = findAll(g, (el) => el.name === "text" && hasClass(el, "ex-title")).map(elementText).join(" ");
    const desc = findAll(g, (el) => el.name === "text" && hasClass(el, "ex-desc")).map(elementText).join(" ");
    assert(title === item.titleLines.join(" "), `${id}: title is "${title}", expected "${item.titleLines.join(" ")}"`);
    assert(desc === item.descLines.join(" "), `${id}: description is "${desc}"`);
    assert(`${title} ${desc}` === `${item.title} ${item.desc}`, `${id}: copy does not rebuild the data wording`);
  }
  assert(built.svg.includes("Astronomy &amp; Space Science"), "the ampersand in Astronomy & Space Science must be escaped as &amp;");
  return "five entries word for word, including &amp;, matching data/exploring.json";
}

function guardTextFit(built) {
  let worst = { width: 0, text: "" };
  for (const card of built.cards) {
    const item = card.item;
    const checks = [
      [F_MONO, item.n, 10, 2 * item.n.length],
      ...item.titleLines.map((t) => [F_BOLD, t, 18, 0]),
      ...item.descLines.map((t) => [F_REG, t, 12.2, 0]),
    ];
    for (const [font, text, size, extra] of checks) {
      const w = advance(font, text, size) + extra;
      if (w > worst.width) worst = { width: w, text };
      assert(w <= MAX_TEXT_W, `${item.id}: "${text}" is ${w.toFixed(1)}px wide (limit ${MAX_TEXT_W}px)`);
    }
  }
  return `widest line ${worst.width.toFixed(1)}px of ${MAX_TEXT_W}px ("${worst.text}")`;
}

function guardReducedMotion(built) {
  const css = extractCss(built.svg);
  assert(/@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)/.test(css), "missing prefers-reduced-motion: reduce block");
  const m = css.match(/@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)\s*\{([^}]*)\}/);
  assert(m && /animation\s*:\s*none/.test(m[1]), "reduced motion must set animation:none");
  assert(/\[class\*="ex-"\]|\.ex-/.test(m[1]), "reduced motion must target the ex- classes");
  return "every ex- animation is switched off by prefers-reduced-motion: reduce";
}

function guardNoForbidden(built) {
  const tree = parseTree(built.svg);
  const forbidden = ["filter", "mask", "foreignObject", "script", "animate", "animateMotion", "animateColor", "animateTransform", "set", "feGaussianBlur"];
  for (const el of walk(tree)) {
    assert(!forbidden.includes(el.name), `<${el.name}> is forbidden`);
    for (const [name, value] of Object.entries(el.attrs)) {
      if (name === "xmlns" || name === "xmlns:xlink") continue;
      assert(!/^(?:https?:)?\/\//i.test(value.trim()), `external URL in ${name}="${value}"`);
      assert(!/^https?:/i.test(value.trim()), `external URL in ${name}="${value}"`);
    }
  }
  const css = extractCss(built.svg);
  assert(!/@import/.test(css) && !/url\(\s*["']?(?:https?:)?\/\//i.test(css), "external URL in CSS");
  assert(!/\bblur\b/i.test(css) || !/filter\s*:/i.test(css), "blur filter in CSS");
  assert(!/prefers-color-scheme/.test(css), "prefers-color-scheme would make light and dark themes differ");
  assert(!/currentColor/i.test(built.svg), "currentColor would inherit the page theme; use explicit colours");
  return "no <filter>/<mask>/<foreignObject>/<script>/SMIL, external URL, theme-dependent colour or blur";
}

function animatedClassesOf(css) {
  const set = new Set();
  for (const node of parseCss(css)) {
    const visit = (n) => {
      if (n.type === "media") { n.body.forEach(visit); return; }
      if (n.type === "rule" && hasAnimation(n.body)) {
        for (const part of n.selector.split(",")) {
          const cls = lastSelectorClass(part);
          if (cls && cls.startsWith("ex-")) set.add(cls);
        }
      }
    };
    visit(node);
  }
  return set;
}

function guardAnimationAllowlist(built) {
  const css = extractCss(built.svg);
  const tree = parseTree(built.svg);
  const parsed = parseCss(css);
  walkRules(parsed, (node, media) => {
    if (node.type === "keyframes") {
      assert(ALLOWED_KEYFRAMES.includes(node.name), `@keyframes ${node.name} is not on the allowlist`);
      return;
    }
    if (node.type !== "rule" || !hasAnimation(node.body)) return;
    if (media && /prefers-reduced-motion/.test(media)) {
      assert(/animation\s*:\s*none/.test(node.body), "reduced-motion rule must only disable animation");
      return;
    }
    assert(selectorIsExOnly(node.selector), `animation declared on non-ex- selector "${node.selector}"`);
  });
  for (const el of walk(tree)) {
    assert(!/(^|[;{])\s*animation\s*:/.test(el.attrs.style || ""), `inline animation on <${el.name}>`);
  }
  for (const tag of ["animate", "animateTransform", "animateMotion", "set"]) {
    assert(!findAll(tree, (el) => el.name === tag).length, `<${tag}> is forbidden`);
  }
  const animated = animatedClassesOf(css);
  for (const el of walk(tree)) {
    if (el.name !== "text") continue;
    for (let node = el; node; node = node.parent) {
      if (node.name === "#root") break;
      const hit = (node.attrs.class || "").split(/\s+/).find((c) => animated.has(c));
      assert(!hit, `<text> or an ancestor carries animated class .${hit}`);
    }
  }
  return `only ex- classes animate; keyframes ${ALLOWED_KEYFRAMES.join(", ")}; no SMIL; no text or ancestor animated`;
}

function guardFirstFrame(built) {
  const css = extractCss(built.svg);
  const tree = parseTree(built.svg);
  for (const node of parseCss(css)) {
    const visit = (n) => {
      if (n.type === "media") { n.body.forEach(visit); return; }
      if (n.type === "rule") {
        if (/(^|[;{])\s*opacity\s*:\s*0(\s*;|\s*$)/.test(n.body)) {
          assert(n.selector.trim() === ".ex-shoot", `static rule "${n.selector}" starts at opacity 0`);
        }
        assert(!/display\s*:\s*none|visibility\s*:\s*hidden/.test(n.body), `rule "${n.selector}" hides content`);
        return;
      }
      if (n.type === "keyframes") {
        for (const block of n.body.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
          const sels = block[1].split(",").map((s) => s.trim());
          if (!sels.includes("0%") && !sels.includes("from")) continue;
          if (/opacity\s*:\s*0(\s*;|\s*$)/.test(block[2])) {
            assert(n.name === "ex-shoot", `@keyframes ${n.name} starts hidden (only ex-shoot may)`);
          }
          const om = block[2].match(/opacity\s*:\s*([\d.]+)/);
          if (om) assert(Number(om[1]) >= 0.5 || n.name === "ex-shoot", `@keyframes ${n.name} starts at opacity ${om[1]} (< 0.5)`);
        }
      }
    };
    visit(node);
  }
  for (const el of walk(tree)) {
    if (el.name === "#root") continue;
    const opacity = el.attrs.opacity !== undefined ? Number(el.attrs.opacity) : 1;
    if (opacity === 0) {
      let allowed = false;
      for (let node = el; node; node = node.parent) {
        if ((node.attrs.class || "").split(/\s+/).includes("ex-shoot")) allowed = true;
      }
      assert(allowed, `<${el.name}> starts at opacity 0 (only shooting stars may)`);
    }
    if (el.name === "text") {
      for (let node = el; node; node = node.parent) {
        if (node.name === "#root") break;
        const op = node.attrs.opacity !== undefined ? Number(node.attrs.opacity) : 1;
        assert(op >= 1, `<text> or an ancestor starts at opacity ${op}`);
      }
    }
  }
  const beamPaths = findAll(tree, (el) => el.name === "path" && (el.attrs.class || "").split(/\s+/).includes("ex-beam"));
  assert(beamPaths.length >= 5, "no travelling beams found");
  for (const p of beamPaths) {
    let hasStroke = false;
    for (let node = p; node && node.name !== "#root"; node = node.parent) {
      if (node.attrs.stroke && node.attrs.stroke !== "none") { hasStroke = true; break; }
    }
    assert(hasStroke, "beam without a stroke would be invisible");
  }
  assert(/stroke-dasharray/.test(extractCss(built.svg)), "beam dasharray missing");
  return "text, card, tag and icon are present at frame 0; only beams rest and shooting stars start hidden";
}

function guardDecor(built) {
  const snap = snapshotFromBuilt(built);
  const boxesByCard = snap.cards.map((c, i) => ({
    id: c.id,
    boxes: [
      { name: "tag", x: c.tag.x, y: c.tag.y - 10, w: advance(F_MONO, c.tag.text, 10) + 2 * c.tag.text.length, h: 12 },
      ...built.cards[i].titleBoxes.map((b, k) => ({ name: `title ${k + 1}`, ...b })),
      ...built.cards[i].descBoxes.map((b, k) => ({ name: `desc ${k + 1}`, ...b })),
      { name: "icon", x: c.iconBBox.x, y: c.iconBBox.y, w: c.iconBBox.width, h: c.iconBBox.height },
    ],
  }));
  const hits = (x, y, cardBoxes, pad) => cardBoxes.some((b) =>
    x > b.x - pad && x < b.x + b.w + pad && y > b.y - pad && y < b.y + b.h + pad);

  for (const s of built.stars) {
    const cb = boxesByCard[s.card];
    assert(!hits(s.x, s.y, cb.boxes, STAR_PAD),
      `star at (${n2(s.x)}, ${n2(s.y)}) is inside the exclusion zone of ${cb.id}`);
    if (s.tier === "far") {
      assert(s.r >= 0.5 - 1e-9 && s.r <= 0.7 + 1e-9 && s.op >= 0.35 - 1e-9 && s.op <= 0.55 + 1e-9,
        `${cb.id}: far star outside r 0.5–0.7 / opacity 0.35–0.55`);
    } else if (s.tier === "mid") {
      assert(s.r >= 0.8 - 1e-9 && s.r <= 1.1 + 1e-9 && s.op >= 0.6 - 1e-9 && s.op <= 0.8 + 1e-9,
        `${cb.id}: mid star outside r 0.8–1.1 / opacity 0.6–0.8`);
    } else {
      assert(s.tier === "near" && s.r >= 1.3 - 1e-9 && s.r <= 1.7 + 1e-9 && s.op === 0.9,
        `${cb.id}: near star outside r 1.3–1.7 / opacity 0.9`);
      if (s.spike) {
        const arm = 6 + (s.r - 1.3) * 6;
        assert(arm >= 6 - 1e-9 && arm <= 9 + 1e-9, `${cb.id}: spiked star arm ${arm.toFixed(1)} outside 6–9`);
      }
    }
  }
  for (const d of built.dust) {
    const ci = built.cards.findIndex((c) => d[0] >= c.cx && d[0] <= c.cx + CARD_W);
    if (ci < 0) continue;
    assert(!hits(d[0], d[1], boxesByCard[ci].boxes, STAR_PAD),
      `dust at (${n2(d[0])}, ${n2(d[1])}) is inside the exclusion zone of ${boxesByCard[ci].id}`);
  }
  built.cards.forEach((c, i) => {
    assert(built.counts[i] <= MAX_STARS, `${boxesByCard[i].id}: ${built.counts[i]} stars (max ${MAX_STARS})`);
    assert(built.spiked[i] >= 1 && built.spiked[i] <= MAX_SPIKED,
      `${boxesByCard[i].id}: ${built.spiked[i]} spiked stars (expected 1–${MAX_SPIKED})`);
    assert(built.counts[i] === built.stars.filter((s) => s.card === i).length, `${boxesByCard[i].id}: star count mismatch`);
  });
  assert(built.dust.length >= 20 && built.dust.length <= 90, `dust stars: ${built.dust.length} (expected a light sprinkle)`);
  const tiers = ["far", "mid", "near"].map((t) => built.stars.filter((s) => s.tier === t).length);
  const shares = tiers.map((n) => n / built.stars.length);
  assert(Math.abs(shares[0] - 0.70) <= 0.04, `far stars are ${Math.round(shares[0] * 100)}% of the field (target ~70%)`);
  assert(Math.abs(shares[1] - 0.22) <= 0.04, `mid stars are ${Math.round(shares[1] * 100)}% of the field (target ~22%)`);
  assert(Math.abs(shares[2] - 0.08) <= 0.04, `near stars are ${Math.round(shares[2] * 100)}% of the field (target ~8%)`);
  const share = shares.map((n) => Math.round(n * 100));
  return `stars/dust clear of text, tag and icon zones +${STAR_PAD}px; ≤${MAX_STARS} stars and ≤${MAX_SPIKED} spiked per card; tiers ${share[0]}/${share[1]}/${share[2]}%; ${built.dust.length} dust stars`;
}

function guardContrast(built) {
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
  const top = hexRgb(SURFACE_TOP), bot = hexRgb(SURFACE_BOTTOM), band = hexRgb("#8FA8FF");
  const bandAt = (y) => {
    const t = Math.min(1, Math.max(0, y / H));
    return t >= 0.4 ? Math.max(0, 0.08 * (1 - Math.abs(t - 0.5) / 0.06)) : 0;
  };
  const bgAt = (x, y, accent, secondary, cx) => {
    const t = Math.min(1, Math.max(0, y / H));
    let rgb = top.map((v, i) => v + (bot[i] - v) * t);
    let decor = 0;
    const d = Math.hypot((x - (cx + ICON_CX)) / 118, (y - ICON_CY) / 80);
    if (d < 1) {
      const k = d < 0.45 ? 0.2 + ((d / 0.45) * -0.12) : 0.08 * (1 - (d - 0.45) / 0.55);
      decor = 1 - (1 - decor) * (1 - k);
      const ar = hexRgb(accent);
      rgb = rgb.map((v, i) => v + (ar[i] - v) * k);
    }
    const d2 = Math.hypot((x - (cx + ICON_CX + 12)) / 92, (y - (ICON_CY + 8)) / 64);
    if (d2 < 1) {
      const k = 0.08 * (1 - d2);
      decor = 1 - (1 - decor) * (1 - k);
      const sr = hexRgb(secondary);
      rgb = rgb.map((v, i) => v + (sr[i] - v) * k);
    }
    const b = Math.max(BAND_PEAK, bandAt(y));
    decor = 1 - (1 - decor) * (1 - b);
    rgb = rgb.map((v, i) => v + (band[i] - v) * b);
    return { rgb, decor };
  };

  let worst = { ratio: Infinity, label: "" };
  let worstDecor = { value: 0, label: "" };
  for (const card of built.cards) {
    const { item, cx } = card;
    const sample = (label, box, colorHex) => {
      const text = hexRgb(colorHex);
      for (let sx = 0; sx <= 4; sx += 1) {
        for (let sy = 0; sy <= 3; sy += 1) {
          const x = box.x + (box.w * sx) / 4;
          const y = box.y + (box.h * sy) / 3;
          const bg = bgAt(x, y, item.accent, item.secondary, cx);
          if (bg.decor > worstDecor.value) worstDecor = { value: bg.decor, label: `${item.id} ${label}` };
          assert(bg.decor <= 0.08 + 1e-9,
            `${item.id} ${label}: backdrop opacity ${(bg.decor * 100).toFixed(1)}% behind text (> 8%)`);
          const ratio = contrast(text, bg.rgb);
          if (ratio < worst.ratio) worst = { ratio, label: `${item.id} ${label} vs ${colorHex}` };
          assert(ratio >= 4.5, `${item.id} ${label}: contrast ${ratio.toFixed(2)}:1 < 4.5:1`);
        }
      }
    };
    const tagW = advance(F_MONO, item.n, 10) + 2 * item.n.length;
    sample("tag", { x: cx + PAD, y: TAG_Y - 10, w: tagW, h: 12 }, item.accent);
    card.titleBoxes.forEach((b, k) => sample(`title ${k + 1}`, b, TITLE_COLOR));
    card.descBoxes.forEach((b, k) => sample(`desc ${k + 1}`, b, DESC_COLOR));
  }
  return `worst text pair ${worst.ratio.toFixed(2)}:1 ≥ 4.5:1 (${worst.label}); backdrop ≤${(worstDecor.value * 100).toFixed(1)}% behind text (${worstDecor.label})`;
}

function countElements(node) {
  let count = 0;
  for (const child of node.children) count += 1 + countElements(child);
  return count;
}

function guardBudget(built) {
  const bytes = Buffer.byteLength(built.svg, "utf8");
  assert(bytes < SIZE_LIMIT, `${(bytes / 1024).toFixed(1)} KB exceeds 60 KB`);
  const tree = parseTree(built.svg);
  const cardGroups = findAll(tree, (el) => el.name === "g" && hasClass(el, "ex-card"));
  let worst = { count: 0, id: "" };
  cardGroups.forEach((g, i) => {
    const id = g.attrs["data-id"];
    const starEls = built.stars.filter((s) => s.card === i).reduce((n, s) => n + 1 + (s.spike ? 1 : 0), 0);
    const count = countElements(g) + starEls + 3; // + shared surface, band, dust
    if (count > worst.count) worst = { count, id };
    assert(count <= MAX_ELEMENTS, `${id}: ${count} elements (max ${MAX_ELEMENTS})`);
  });
  let checker = "internal checker";
  const xmllint = spawnSync("xmllint", ["--noout", "-"], { input: built.svg, encoding: "utf8" });
  if (!xmllint.error || xmllint.error.code !== "ENOENT") {
    assert(xmllint.status === 0, `xmllint: ${(xmllint.stderr || "failed").trim()}`);
    checker = "xmllint";
  } else {
    const py = spawnSync("python", ["-c", "import sys, xml.etree.ElementTree as ET; ET.fromstring(sys.stdin.read())"], { input: built.svg, encoding: "utf8" });
    if (!py.error && py.status === 0) checker = "Python ElementTree";
    assert(!py.error && py.status === 0, `XML parse failed: ${(py.stderr || "").trim()}`);
  }
  return `max ${worst.count} elements per card (≤${MAX_ELEMENTS}), ${(bytes / 1024).toFixed(1)} KB < 60 KB, well-formed (${checker})`;
}

// ── Build ────────────────────────────────────────────────────────────────────

async function build() {
  const data = JSON.parse(readFileSync(DATA_FILE, "utf8"));
  await loadMetricFonts();
  const cards = buildCardGeometry(data);
  const r = rng(hashSeed(data.seed));
  const { stars, counts, spiked } = generateStars(cards, r);
  const dust = generateDust(cards, r);
  const fonts = await fontCss(
    data.items.flatMap((it) => [...it.titleLines, ...it.descLines]).join(""),
    data.items.map((it) => it.n).join(""),
  );
  const svg = buildSvg(data, cards, stars, dust, fonts);
  return { data, cards, stars, counts, spiked, dust, fonts, svg };
}

// ── Preview ──────────────────────────────────────────────────────────────────

function renderPreview() {
  const intro = "A living list of fields I'm spending time with \u2014 interests, not a claim of active projects.";
  const section = (bg, fg) => `<div class="markdown-body" style="background:${bg};color:${fg}">
<h2>Currently Exploring</h2>
<p>${intro}</p>
<p align="center"><img src="./assets/currently-exploring.svg?v=2" width="100%" alt="Currently exploring: 01 AI / ML, 02 Full-Stack Development, 03 Data Science, 04 Software Engineering, 05 Astronomy &amp; Space Science"></p>
<img src="assets/cosmic-divider.svg" width="100%" alt="">
<h2>Featured Projects</h2>
<p>Selected work across product engineering, applied AI, and insurance workflows.</p>
</div>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Currently Exploring — classic-galaxy strip preview</title>
<style>
  body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif; }
  .markdown-body { max-width: 1012px; margin: 0 auto; padding: 16px; font-size: 16px; line-height: 1.5; }
  @media (min-width: 768px) { .markdown-body { padding: 24px; } }
  .markdown-body h2 { font-size: 20px; margin: 24px 0 8px; font-weight: 600; }
  .markdown-body p { margin: 0 0 16px; }
  .markdown-body img { max-width: 100%; height: auto; }
</style>
</head>
<body>
${section("#0d1117", "#e6edf3")}
${section("#ffffff", "#1f2328")}
</body>
</html>`;
}

// ── Runner ───────────────────────────────────────────────────────────────────

function main() {
  const results = [];
  const record = (name, fn) => {
    try { results.push({ name, ok: true, detail: fn() }); }
    catch (error) { results.push({ name, ok: false, detail: error.message }); }
  };

  build().then(async (built) => {
    if (LAYOUT_MODE) {
      writeFileSync(LAYOUT_FILE, JSON.stringify(snapshotFromBuilt(built), null, 2) + "\n");
      console.log(`wrote ${LAYOUT_FILE}`);
    }

    record("alignment — layout matches exploring.layout.json", () => guardAlignment(built));
    record("text untouched — copy word for word, & escaped", () => guardText(built));
    record("animation allowlist — only ex- classes, no text, no SMIL", () => guardAnimationAllowlist(built));
    record("first frame — text, card, tag and icon complete at t=0", () => guardFirstFrame(built));
    record("decor — stars clear of text, tag and icon zones", () => guardDecor(built));
    record("contrast — every text pair ≥ 4.5:1", () => guardContrast(built));
    record("budget — ≤80 elements/card, <60 KB, well-formed XML", () => guardBudget(built));
    record("text fit — every line within 164px", () => guardTextFit(built));
    record("reduced motion — all ex- animations stop", () => guardReducedMotion(built));
    record("no filters — no filter/mask/foreignObject/script/SMIL/URL", () => guardNoForbidden(built));

    record("determinism — two runs are byte-identical", () => {
      return build().then((second) => {
        assert(second.svg === built.svg, "second run differs from the first");
        return "two builds match byte for byte";
      });
    });
    // resolve the determinism promise (record captured a promise detail)
    const det = results[results.length - 1];
    try { det.detail = await det.detail; } catch (e) { det.ok = false; det.detail = e.message; }

    if (TEST_MODE) {
      record("snapshot test — a 1px layout change fails and names the element", () => {
        const snap = snapshotFromBuilt(built);
        const altered = JSON.parse(JSON.stringify(snap));
        altered.cards[0].rect.x += 1;
        let message = "";
        try { compareSnapshots(snap, altered); } catch (e) { message = e.message; }
        assert(message.includes("rect.x") && message.includes("01-ai-ml"), "perturbed snapshot did not name the element");
        return message;
      });

      record("sky continuity — one sky field clipped into five windows", () => {
        const tree = parseTree(built.svg);
        const skies = findAll(tree, (el) => el.name === "g" && hasClass(el, "ex-sky"));
        assert(skies.length === 1, `expected one shared sky group, found ${skies.length}`);
        const sky = skies[0];
        const clipId = (sky.attrs["clip-path"] || "").match(/#([^)]+)/)?.[1];
        assert(clipId, "sky group is not clipped");
        const clip = findAll(tree, (el) => el.name === "clipPath" && el.attrs.id === clipId)[0];
        const windows = clip ? findAll(clip, (el) => el.name === "rect") : [];
        assert(windows.length === COUNT, `sky clip has ${windows.length} windows, expected ${COUNT}`);
        windows.forEach((w, i) => {
          assert(Number(w.attrs.x) === cardX(i) + 0.5 && Number(w.attrs.width) === 199,
            `sky window ${i + 1} does not match card ${i + 1}`);
        });
        const band = findAll(sky, (el) => el.name === "rect" && el.attrs.fill === "url(#ex-band)");
        assert(band.length === 1, `expected one Milky Way band, found ${band.length}`);
        assert(Number(band[0].attrs.x) < 0 && Number(band[0].attrs.width) > W,
          "Milky Way band does not span the full strip across the gaps");
        assert(/rotate\(-16 /.test(band[0].attrs.transform || ""), "Milky Way band is not tilted -16°");
        assert(findAll(sky, (el) => hasClass(el, "ex-dust")).length === 1, "dust stars should be drawn once");
        const skyStars = findAll(sky, (el) => el.name === "circle");
        assert(skyStars.length === built.stars.length, "stars are not all in the single shared sky");
        return `1 sky group, ${windows.length} clipped windows, 1 band spanning ${band[0].attrs.width} units at -16°, ${skyStars.length} stars + ${built.dust.length} dust drawn once`;
      });

      record("shooting stars — 01/03/05, top 45%, 29/37/47 s, ≤1.2 s, 60 units", () => {
        const css = extractCss(built.svg);
        const shoots = [...built.svg.matchAll(/<g transform="translate\(([-\d.]+) ([-\d.]+)\)"><g class="ex-shoot (ex-s\d+)">/g)];
        assert(shoots.length === 3, `expected 3 shooting stars, found ${shoots.length}`);
        const expected = { "ex-s01": 29, "ex-s03": 37, "ex-s05": 47 };
        for (const [, xs, ys, cls] of shoots) {
          const x = Number(xs), y = Number(ys);
          const dur = expected[cls];
          assert(dur, `unexpected shooting star class ${cls}`);
          assert(x >= 0 && x < CARD_W, `${cls}: start x ${x} is outside its card`);
          assert(y >= 0 && y < H * 0.45, `${cls}: start y ${y} is below the top 45% (${H * 0.45})`);
          if (cls === "ex-s01") assert(/\.ex-shoot\{animation:ex-shoot 29s linear infinite\}/.test(css), "ex-s01 is not on the 29 s base");
          else assert(new RegExp(`\\.${cls}\\{animation-duration:${dur}s\\}`).test(css), `${cls} is not ${dur} s`);
          assert(dur * 0.025 <= 1.2 + 1e-9, `${cls}: visible for more than 1.2 s`);
        }
        assert(css.includes("0%,97.5%{opacity:0"), "shooting star keyframes changed the visible window");
        const vec = css.match(/100%\{opacity:0;transform:translate\(([\d.]+)px,([\d.]+)px\)\}/);
        assert(vec, "shooting star travel vector missing");
        const dist = Math.hypot(Number(vec[1]), Number(vec[2]));
        assert(Math.abs(dist - 60) <= 0.5, `shooting star crosses ${dist.toFixed(1)} units, expected 60`);
        return `3 streaks on 01/03/05 at 29/37/47 s, starts in top 45%, ${dist.toFixed(1)} units in ≤1.2 s`;
      });
    }

    const failed = results.filter((r) => !r.ok);
    for (const r of results) {
      if (!TEST_MODE && r.ok) continue;
      console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name} — ${r.detail}`);
    }
    if (failed.length > 0) {
      console.error(`${failed.length} guard(s) failed — nothing written`);
      process.exitCode = 1;
      return;
    }

    writeFileSync(OUT_FILE, built.svg);
    if (PREVIEW_MODE) {
      writeFileSync(PREVIEW_FILE, renderPreview());
      console.log(`wrote ${PREVIEW_FILE}`);
    }
    const sizes = built.svg.length;
    console.log(`built ${OUT_FILE} (${sizes} bytes, ${W}x${H}, 5 cards)`);
  }).catch((error) => {
    console.error(`FAIL  build — ${error.message}`);
    process.exitCode = 1;
  });
}

export { build, LAYOUT_FILE };

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
