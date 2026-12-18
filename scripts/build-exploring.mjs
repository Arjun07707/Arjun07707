import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import opentype from "opentype.js";
import subsetFont from "subset-font";

// ── Feature flags ───────────────────────────────────────────────────────────
// Edit these flags to turn one layer or class of motion off at a time. The
// static art stays complete when a motion flag is off.
const FX_GLYPH = true; // 01 signal, 02 orbit dots, 03 slow spiral, 04 ring runner
const FX_STARS = true; // background star twinkle
const FX_TRANSIT = true; // 05 light-curve marker and star dimming
const FX_GLASS = true; // plate glass layer, top highlight and inner stroke
const FX_GRID = true; // HUD tile 12px grid
const FX_SWEEP = true; // 05 radar sweep rotation
const FX_SCAN = true; // tile scan band
// ────────────────────────────────────────────────────────────────────────────

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const DATA_FILE = join(ROOT, "data", "exploring.json");
const FONT_DIR = join(ROOT, "assets-src", "fonts");
const OUT_DIR = join(ROOT, "assets", "exploring");
const PREVIEW_FILE = join(ROOT, "exploring-preview.html");

const SPACE_FONT = join(FONT_DIR, "SpaceGrotesk-VF.ttf");
const MONO_FONT = join(FONT_DIR, "JetBrainsMono-VF.ttf");

const VIEW = { w: 410, h: 176 };
const PLATE = { x: 0, y: 0, w: 410, h: 176, r: 20 };
const CHIP = { x: 22, y: 14, w: 56, h: 20, r: 10 };
const TILE = { x: 234, y: 14, w: 160, h: 74, r: 14 };
// Top part of the tile (above the caption strip), used for grid, glyph and
// scan band clipping so none of them touch the caption text.
const TILE_CONTENT = { x: 234, y: 14, w: 160, h: 51.5, bottom: 65.5 };
const TILE_CONTENT_PATH = "M248 14 H380 A14 14 0 0 1 394 28 V65.5 H234 V28 A14 14 0 0 1 248 14 Z";
const CAPTION_STRIP = { x: 234, y: 70, w: 160, h: 18 };
const BLOOM_BOUNDS = { x: 224, y: 6, w: 180, h: 82 };
const GLYPH_CENTER = { x: 314, y: 40 };
const GLYPH_SCALE = 0.8;
const RADAR_CENTER = { x: 314, y: 38 };
const RADAR_RADII = [20, 13.5, 7];

const TEXT = {
  x: 24,
  chip: { centerX: CHIP.x + CHIP.w / 2, baseline: 27.9, size: 11, weight: 500, tracking: 0.4 },
  title: { x: 24, baseline: 114, size: 22, weight: 600 },
  desc: { x: 24, baselines: [138, 158], size: 14.5, weight: 400, maxWidth: 362, maxLines: 2 },
  caption: { centerX: TILE.x + TILE.w / 2, baseline: 82.5, size: 11, weight: 500, maxWidth: 134 },
};
const STARS = { count: 12, minR: 0.6, maxR: 1.4, clearance: 8, tileMargin: 4, chipMargin: 4 };
const SIZE_LIMIT = 20 * 1024;
const PREVIEW_WIDTHS = [1000, 700, 390];

const COLORS = {
  panelTop: "#0D1424",
  panelBottom: "#070B14",
  border: "#1B2740",
  title: "#E8EDF7",
  desc: "#8A97AD",
  caption: "#7A8AA6",
  grid: "#3984FF",
  tileBase: "#0A0F1C",
  starDim: "#3C4A66",
  starBright: "#B7C5DE",
};
const GLASS = { layer: 0.04, highlight: 0.14, innerStroke: 0.03 };
const TILE_STYLE = { tint: 0.07, border: 0.08, bracket: 0.5, bloom: 0.15 };

const GLYPHS = new Set(["network", "orbits", "spiral", "boundary", "transit"]);
const BANNED_CLAIMS = /active|status|expedition|mission|channel/i;

const STAR_PERIODS = ["4s", "5.3s", "7s"];
const STAR_DELAYS = [
  ["0s", "0.8s", "1.9s"],
  ["0.2s", "1.1s", "2.3s"],
  ["0.4s", "1.4s", "2.7s"],
  ["0.6s", "1.7s", "3.1s"],
  ["0.8s", "2s", "3.5s"],
];
const SCAN_SPECS = [
  { period: "9s", delay: "0s" },
  { period: "10s", delay: "-2.1s" },
  { period: "11s", delay: "-4.3s" },
  { period: "12s", delay: "-6.7s" },
  { period: "13s", delay: "-8.9s" },
];

const ARGS = process.argv.slice(2).filter((arg) => arg !== "--");
const TEST_MODE = ARGS.includes("--test");
const PREVIEW_MODE = ARGS.includes("--preview");

const pad2 = (value) => String(value).padStart(2, "0");

const esc = (value) =>
  String(value).replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&#39;";
    }
  });

const unesc = (value) =>
  String(value)
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, ">")
    .replace(/&lt;/g, "<")
    .replace(/&amp;/g, "&");

const f = (value) => {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? "0" : String(rounded);
};
const f1 = (value) => {
  const rounded = Math.round(value * 10) / 10;
  return Object.is(rounded, -0) ? "0" : String(rounded);
};

const channels = (hex) => {
  const value = Number.parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
};
const toHex = (rgb) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
const luminanceOf = (hex) => {
  const [r, g, b] = channels(hex).map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrastOf = (a, b) => {
  const first = luminanceOf(a);
  const second = luminanceOf(b);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
};
const composite = (fg, bg, alpha) => {
  const front = channels(fg);
  const back = channels(bg);
  return toHex(front.map((v, index) => v * alpha + back[index] * (1 - alpha)));
};

function hash(value) {
  let h = 2166136261;
  for (const ch of String(value)) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function validateData(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("data/exploring.json must be an object with an items array");
  }
  if (!Array.isArray(data.items) || data.items.length !== 5) {
    throw new Error("data/exploring.json: items must contain exactly 5 entries");
  }
  const seenIds = new Set();
  data.items.forEach((item, index) => {
    const label = `item ${index + 1}`;
    if (!item || typeof item !== "object") throw new Error(`${label}: must be an object`);
    if (typeof item.id !== "string" || !/^\d{2}-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(item.id)) {
      throw new Error(`${label}: id must look like "01-ai-ml"`);
    }
    const prefix = pad2(index + 1);
    if (!item.id.startsWith(`${prefix}-`)) {
      throw new Error(`${label}: id "${item.id}" must start with "${prefix}-"`);
    }
    if (seenIds.has(item.id)) throw new Error(`${label}: duplicate id "${item.id}"`);
    seenIds.add(item.id);
    if (typeof item.title !== "string" || item.title.trim() === "") {
      throw new Error(`${label}: title must be a non-empty string`);
    }
    if (typeof item.desc !== "string" || item.desc.trim() === "") {
      throw new Error(`${label}: desc must be a non-empty string`);
    }
    if (!/^#[0-9A-Fa-f]{6}$/.test(item.accent || "")) {
      throw new Error(`${label}: accent must be a six-digit hex colour`);
    }
    if (!GLYPHS.has(item.glyph)) {
      throw new Error(`${label}: glyph must be one of ${[...GLYPHS].join(", ")}`);
    }
    if (typeof item.caption !== "string" || item.caption.trim() === "") {
      throw new Error(`${label}: caption must be "auto" or a short catalogue caption`);
    }
    if (item.caption !== "auto") {
      if (!/^[A-Za-z0-9 ·+°′-]+$/.test(item.caption) || item.caption.length > 40) {
        throw new Error(`${label}: caption uses unsupported characters or is too long`);
      }
      if (typeof item.captionSource !== "string" || item.captionSource.trim().length < 10) {
        throw new Error(`${label}: catalogue caption requires a captionSource note`);
      }
    }
    if (item.captionSource !== undefined) {
      if (typeof item.captionSource !== "string" || item.captionSource.trim().length < 10) {
        throw new Error(`${label}: captionSource must be a source note`);
      }
    }
    for (const [field, value] of [
      ["title", item.title],
      ["desc", item.desc],
      ["caption", item.caption],
      ["captionSource", item.captionSource || ""],
    ]) {
      if (BANNED_CLAIMS.test(value)) {
        throw new Error(`${label}: banned wording in ${field}: "${value}"`);
      }
    }
  });
}

// ── Fonts: measure with the same files that get subset and embedded ─────────

const fontBuffers = {
  space: readFileSync(SPACE_FONT),
  mono: readFileSync(MONO_FONT),
};
const metricCache = new Map();

async function metricsFont(kind, weight) {
  const key = `${kind}-${weight}`;
  if (metricCache.has(key)) return metricCache.get(key);
  const buffer = kind === "space" ? fontBuffers.space : fontBuffers.mono;
  const instanced = await subsetFont(buffer, undefined, {
    targetFormat: "sfnt",
    keepAllGlyphs: true,
    variationAxes: { wght: weight },
  });
  const parsed = opentype.parse(
    instanced.buffer.slice(instanced.byteOffset, instanced.byteOffset + instanced.byteLength),
  );
  metricCache.set(key, parsed);
  return parsed;
}

function missingGlyphs(font, text) {
  const missing = [];
  for (const ch of new Set([...String(text)])) {
    if (ch === "\n" || ch === "\r" || ch === "\t") continue;
    const index =
      typeof font.charToGlyphIndex === "function"
        ? font.charToGlyphIndex(ch)
        : font.charToGlyph
          ? font.charToGlyph(ch).index
          : 0;
    if (!index) missing.push(ch);
  }
  return missing;
}

function assertFontCoverage(font, text, context) {
  const missing = missingGlyphs(font, text);
  if (missing.length > 0) {
    const detail = missing
      .map((ch) => `"${ch}" (U+${ch.codePointAt(0).toString(16).toUpperCase().padStart(4, "0")})`)
      .join(", ");
    throw new Error(`${context}: font is missing glyph ${detail}`);
  }
}

async function embeddedFonts(item, indexText, caption) {
  const spaceText = [...new Set(`${item.title} ${item.desc}`)].join("");
  const monoText = [...new Set(`${indexText}${caption}`)].join("");
  const spaceBase = await metricsFont("space", TEXT.desc.weight);
  const monoBase = await metricsFont("mono", TEXT.caption.weight);
  assertFontCoverage(spaceBase, spaceText, `${item.id} title/description (Space Grotesk)`);
  assertFontCoverage(monoBase, monoText, `${item.id} index/caption (JetBrains Mono)`);
  const [spaceSubset, monoSubset] = await Promise.all([
    subsetFont(fontBuffers.space, spaceText, {
      targetFormat: "woff2",
      variationAxes: { wght: { min: 400, max: 600, default: 400 } },
      keepFeatures: [],
      noHinting: true,
    }),
    subsetFont(fontBuffers.mono, monoText, {
      targetFormat: "woff2",
      variationAxes: { wght: 500 },
      keepFeatures: [],
      noHinting: true,
    }),
  ]);
  return {
    space: spaceSubset.toString("base64"),
    mono: monoSubset.toString("base64"),
    spaceBytes: spaceSubset.length,
    monoBytes: monoSubset.length,
  };
}

function balancedWrap(text, font, size, maxWidth, maxLines, context) {
  const words = text.trim().split(/\s+/);
  const widthOf = (value) => font.getAdvanceWidth(value, size, { kerning: true });

  const minimumLines = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (widthOf(candidate) <= maxWidth) {
      current = candidate;
      continue;
    }
    if (!current) {
      throw new Error(`${context}: the word "${word}" is wider than ${maxWidth}px at ${size}px`);
    }
    minimumLines.push(current);
    current = word;
    if (widthOf(current) > maxWidth) {
      throw new Error(`${context}: the word "${word}" is wider than ${maxWidth}px at ${size}px`);
    }
  }
  if (current) minimumLines.push(current);

  if (minimumLines.length > maxLines) {
    throw new Error(
      `${context}: description needs ${minimumLines.length} lines (max ${maxLines}); ` +
        "shorten it or split the entry",
    );
  }
  if (minimumLines.length === 1) return minimumLines;

  let best = null;
  for (let cut = 1; cut < words.length; cut += 1) {
    const first = words.slice(0, cut).join(" ");
    const second = words.slice(cut).join(" ");
    const w1 = widthOf(first);
    const w2 = widthOf(second);
    if (w1 > maxWidth || w2 > maxWidth) continue;
    const score = Math.max(w1, w2);
    const imbalance = Math.abs(w1 - w2);
    if (!best || score < best.score || (score === best.score && imbalance < best.imbalance)) {
      best = { lines: [first, second], score, imbalance };
    }
  }
  if (!best) {
    throw new Error(`${context}: could not balance the description into ${minimumLines.length} lines`);
  }
  return best.lines;
}

function textBox(font, text, x, baseline, size, tracking = 0) {
  const path = font.getPath(text, x, baseline, size, { kerning: true });
  const bb = path.getBoundingBox();
  const advance = font.getAdvanceWidth(text, size, { kerning: true });
  const extra = tracking * [...text].length;
  const right = Math.max(bb.x2 + tracking * Math.max(0, [...text].length - 1), x + advance + extra);
  return {
    x: Math.min(x, bb.x1),
    y: bb.y1,
    w: right - Math.min(x, bb.x1),
    h: bb.y2 - bb.y1,
  };
}

// ── Geometry helpers for glyphs, curves and clearance ───────────────────────

function ellipsePath(cx, cy, rx, ry) {
  return (
    `M${f(cx - rx)},${f(cy)} ` +
    `A${f(rx)},${f(ry)} 0 1,1 ${f(cx + rx)},${f(cy)} ` +
    `A${f(rx)},${f(ry)} 0 1,1 ${f(cx - rx)},${f(cy)} Z`
  );
}

function cubicPoint(p0, p1, p2, p3, t) {
  const u = 1 - t;
  return [
    u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
    u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
  ];
}

function viewBoundsAround(minX, minY, maxX, maxY, scale = GLYPH_SCALE) {
  const c = GLYPH_CENTER;
  const s = scale;
  return {
    x: c.x + (minX - c.x) * s,
    y: c.y + (minY - c.y) * s,
    w: (maxX - minX) * s,
    h: (maxY - minY) * s,
  };
}

function transitCurve() {
  const high = 60.5;
  const low = 63.3;
  const segments = [
    { type: "line", from: [246, high], to: [296, high] },
    { type: "cubic", p0: [296, high], p1: [302, high], p2: [304, low], p3: [308, low] },
    { type: "line", from: [308, low], to: [320, low] },
    { type: "cubic", p0: [320, low], p1: [324, low], p2: [326, high], p3: [332, high] },
    { type: "line", from: [332, high], to: [382, high] },
  ];

  let total = 0;
  const walk = (x, lowY, spacing) => {
    let best = { length: 0, distance: Infinity };
    let walked = 0;
    for (const segment of segments) {
      const count = segment.type === "line" ? spacing.line : spacing.cubic;
      let previous =
        segment.type === "line"
          ? segment.from
          : cubicPoint(segment.p0, segment.p1, segment.p2, segment.p3, 0);
      for (let i = 1; i <= count; i += 1) {
        const t = i / count;
        const point =
          segment.type === "line"
            ? [
                segment.from[0] + (segment.to[0] - segment.from[0]) * t,
                segment.from[1] + (segment.to[1] - segment.from[1]) * t,
              ]
            : cubicPoint(segment.p0, segment.p1, segment.p2, segment.p3, t);
        const step = Math.hypot(point[0] - previous[0], point[1] - previous[1]);
        walked += step;
        const distance = Math.hypot(point[0] - x, point[1] - lowY);
        if (distance < best.distance) best = { length: walked, distance };
        previous = point;
      }
    }
    return { total: walked, length: best.length };
  };
  const peakWalk = walk(314, low, { line: 40, cubic: 120 });
  total = peakWalk.total;
  const peak = peakWalk.length / total;
  const span = 0.055;
  const path =
    `M246 ${f(high)} H296 ` +
    `C302 ${f(high)} 304 ${f(low)} 308 ${f(low)} ` +
    `H320 ` +
    `C324 ${f(low)} 326 ${f(high)} 332 ${f(high)} ` +
    `H382`;
  return {
    path,
    curveBounds: { x: 246, y: high, w: 136, h: low - high },
    peakFraction: peak,
    startFraction: Math.max(0, peak - span),
    endFraction: Math.min(1, peak + span),
    totalLength: total,
  };
}

function sweepGeometry() {
  const { x: cx, y: cy } = RADAR_CENTER;
  const r = RADAR_RADII[0];
  const tailAngle = (-55 * Math.PI) / 180;
  const armX = cx + r;
  const armY = cy;
  const tx = cx + r * Math.cos(tailAngle);
  const ty = cy + r * Math.sin(tailAngle);
  const path = `M${f(cx)} ${f(cy)} L${f(armX)} ${f(armY)} A${f(r)} ${f(r)} 0 0 0 ${f(tx)} ${f(ty)} Z`;
  return { cx, cy, r, armX, armY, tx, ty, path };
}

// ── The five glyphs (drawn in local glyph coordinates, then translated and
// scaled into the tile content area) ────────────────────────────────────────

function drawGlyphNetwork(fx) {
  const { x: cx, y: cy } = GLYPH_CENTER;
  const nodes = [
    [cx - 29, cy - 15],
    [cx - 8, cy - 28],
    [cx + 24, cy - 20],
    [cx - 21, cy + 6],
    [cx + 3, cy - 4],
    [cx + 32, cy + 13],
    [cx - 5, cy + 27],
  ];
  const edges = [
    [0, 1],
    [1, 2],
    [0, 3],
    [1, 3],
    [1, 4],
    [2, 4],
    [3, 4],
    [3, 6],
    [4, 5],
    [4, 6],
    [5, 6],
  ];
  const lines = edges
    .map(
      ([a, b]) =>
        `<line class="ce-edge" x1="${f(nodes[a][0])}" y1="${f(nodes[a][1])}" x2="${f(nodes[b][0])}" y2="${f(nodes[b][1])}" stroke="${fx.accent}" stroke-width="1" stroke-opacity="0.42"/>`,
    )
    .join("\n");
  const dots = nodes
    .map(
      ([x, y]) =>
        `<circle class="ce-node" cx="${f(x)}" cy="${f(y)}" r="1.85" fill="${fx.accent}" fill-opacity="0.92"/>`,
    )
    .join("\n");
  const signal = fx.glyph
    ? `\n<path class="ce-run ce-signal-a" d="M${f(nodes[0][0])} ${f(nodes[0][1])} L${f(nodes[1][0])} ${f(nodes[1][1])} L${f(nodes[2][0])} ${f(nodes[2][1])}" pathLength="1" fill="none" stroke="${fx.accent}" stroke-width="2.2" stroke-opacity="0.9"/>`
    : "";
  return {
    body: `<g class="ce-glyph" aria-hidden="true">
${lines}
${dots}${signal}
</g>`,
    meta: {
      nodes: nodes.length,
      edges: edges.length,
      signals: fx.glyph ? 1 : 0,
      autoCaption: `NODES ${pad2(nodes.length)} · EDGES ${pad2(edges.length)}`,
      bounds: viewBoundsAround(cx - 31.4, cy - 30.4, cx + 34.4, cy + 29.4),
    },
  };
}

function drawGlyphOrbits(fx) {
  const { x: cx, y: cy } = GLYPH_CENTER;
  const orbits = [
    { rx: 34, ry: 12, cls: "ce-orbit-a" },
    { rx: 23, ry: 8.2, cls: "ce-orbit-b" },
    { rx: 12.5, ry: 4.5, cls: "ce-orbit-c" },
  ];
  const rings = orbits
    .map(({ rx, ry }) => {
      const d = ellipsePath(cx, cy, rx, ry);
      return `<path class="ce-orbit-ring" d="${d}" fill="none" stroke="${fx.accent}" stroke-width="1" stroke-opacity="0.42"/>`;
    })
    .join("\n");
  const dots = orbits
    .map(({ rx, ry, cls }) => {
      const d = ellipsePath(cx, cy, rx, ry);
      return `<path class="ce-run ce-orbit-dot${fx.glyph ? ` ${cls}` : ""}" d="${d}" pathLength="1" fill="none" stroke="${fx.accent}" stroke-width="2.8"/>`;
    })
    .join("\n");
  return {
    body: `<g class="ce-glyph" aria-hidden="true">
<g transform="rotate(-18 ${f(cx)} ${f(cy)})">
${rings}
${dots}
</g>
</g>`,
    meta: {
      rings: orbits.length,
      dots: orbits.length,
      autoCaption: `LAYERS ${pad2(orbits.length)}`,
      bounds: viewBoundsAround(cx - 34.3, cy - 17.6, cx + 34.3, cy + 17.6),
    },
  };
}

function drawGlyphSpiral(fx, seed) {
  const { x: cx, y: cy } = GLYPH_CENTER;
  const random = mulberry32(seed);
  const points = [];
  const totalPoints = 70;
  for (let arm = 0; arm < 2; arm += 1) {
    for (let i = 0; i < totalPoints / 2; i += 1) {
      const t = (i + 0.35) / (totalPoints / 2);
      const radius = 1.6 + 29.2 * t + (random() - 0.5) * 1.3;
      const angle = arm * Math.PI + t * Math.PI * 2.2 + (random() - 0.5) * 0.12;
      const x = cx + Math.cos(angle) * radius;
      const y = cy + Math.sin(angle) * radius * 0.9;
      const isInsight = arm === 0 && i === totalPoints / 2 - 1;
      points.push({
        x,
        y,
        r: isInsight ? 2.35 : 0.45 + (1 - t) * 0.55 + random() * 0.28,
        opacity: isInsight ? 1 : 0.28 + t * 0.5 + random() * 0.12,
        isInsight,
      });
    }
  }
  const groups = new Map();
  let insight = null;
  for (const point of points) {
    if (point.isInsight) continue;
    const opacity = Math.round(Math.min(0.9, Math.max(0.3, point.opacity)) * 10) / 10;
    if (!groups.has(opacity)) groups.set(opacity, []);
    groups.get(opacity).push(
      `<circle cx="${f1(point.x)}" cy="${f1(point.y)}" r="${f1(point.r)}"/>`,
    );
  }
  const special = points.find((point) => point.isInsight);
  const ix = special.x;
  const iy = special.y;
  const leaderEnd = { x: ix + 15, y: iy - 6 };
  const crosshair = `M${f(ix - 4)} ${f(iy)} H${f(ix - 2.2)} M${f(ix + 2.2)} ${f(iy)} H${f(ix + 4)} M${f(ix)} ${f(iy - 4)} V${f(iy - 2.2)} M${f(ix)} ${f(iy + 2.2)} V${f(iy + 4)}`;
  const leader = `M${f(ix + 2.6)} ${f(iy - 2.1)} L${f(ix + 7)} ${f(iy - 6)} H${f(leaderEnd.x)}`;
  const circles = [
    ...[...groups.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(
        ([opacity, dots]) =>
          `<g class="ce-galaxy-point" fill="${fx.accent}" fill-opacity="${opacity.toFixed(1)}">\n${dots.join("\n")}\n</g>`,
      ),
    `<path class="ce-insight-cross" d="${crosshair}" fill="none" stroke="${fx.accent}" stroke-width="0.8" stroke-opacity="0.85"/>`,
    `<path class="ce-insight-leader" d="${leader}" fill="none" stroke="${fx.accent}" stroke-width="0.7" stroke-opacity="0.5"/>`,
    `<circle class="ce-insight-target" cx="${f(leaderEnd.x)}" cy="${f(leaderEnd.y)}" r="0.9" fill="${fx.accent}" fill-opacity="0.7"/>`,
    `<circle class="ce-insight" cx="${f(ix)}" cy="${f(iy)}" r="${f(special.r)}" fill="${fx.accent}"/>`,
  ].join("\n");
  const spin = fx.glyph ? ' class="ce-spin"' : "";
  let spinRadius = 0;
  const reach = (x, y, pad = 0) => Math.hypot(x - cx, y - cy) + pad;
  for (const point of points) {
    spinRadius = Math.max(spinRadius, reach(point.x, point.y, point.r));
  }
  spinRadius = Math.max(
    spinRadius,
    reach(ix - 4, iy, 0.4),
    reach(ix + 4, iy, 0.4),
    reach(ix, iy - 4, 0.4),
    reach(ix, iy + 4, 0.4),
    reach(leaderEnd.x, leaderEnd.y, 1.25),
    reach(ix + 7, iy - 6, 0.35),
  );
  // The spiral is clipped to the tile content area, so its clearance bounds
  // are the intersection of its full-turn envelope with that area.
  const envelope = spinRadius * GLYPH_SCALE;
  const left = Math.max(TILE_CONTENT.x, cx - envelope);
  const top = Math.max(TILE_CONTENT.y, cy - envelope);
  const right = Math.min(TILE_CONTENT.x + TILE_CONTENT.w, cx + envelope);
  const bottom = Math.min(TILE_CONTENT.bottom, cy + envelope);
  return {
    body: `<g class="ce-glyph" aria-hidden="true">
<g${spin}>
${circles}
</g>
</g>`,
    meta: {
      points: points.length,
      insight: { x: ix, y: iy, leaderEnd },
      spinRadius,
      bounds: {
        x: left,
        y: top,
        w: right - left,
        h: bottom - top,
      },
    },
  };
}

function drawGlyphBoundaries(fx) {
  const { x: cx, y: cy } = GLYPH_CENTER;
  const half = 28;
  const square = `M${f(cx - half)} ${f(cy - half)} H${f(cx + half)} V${f(cy + half)} H${f(cx - half)} Z`;
  const circle = ellipsePath(cx, cy, half, half);
  const nodes = [
    [cx, cy - half],
    [cx + half, cy],
    [cx, cy + half],
    [cx - half, cy],
  ];
  const dots = nodes
    .map(
      ([x, y]) =>
        `<circle class="ce-boundary-node" cx="${f(x)}" cy="${f(y)}" r="1.9" fill="${fx.accent}"/>`,
    )
    .join("\n");
  const runner = `<path class="ce-run ce-ring-run${fx.glyph ? " ce-ring-live" : ""}" d="${circle}" pathLength="1" fill="none" stroke="${fx.accent}" stroke-width="2.8"/>`;
  return {
    body: `<g class="ce-glyph" aria-hidden="true">
<path class="ce-boundary-square" d="${square}" fill="none" stroke="${fx.accent}" stroke-width="1" stroke-opacity="0.42"/>
<path class="ce-boundary-ring" d="${circle}" fill="none" stroke="${fx.accent}" stroke-width="1" stroke-opacity="0.58"/>
${dots}
${runner}
</g>`,
    meta: {
      nodes: nodes.length,
      square: 1,
      circle: 1,
      autoCaption: `BOUNDS ${pad2(nodes.length)}`,
      bounds: viewBoundsAround(cx - 30.4, cy - 30.4, cx + 30.4, cy + 30.4),
    },
  };
}

function drawGlyphTransit(fx) {
  const { x: cx, y: cy } = RADAR_CENTER;
  const curve = transitCurve();
  const ringOpacity = ["0.32", "0.4", "0.5"];
  const ringWidth = ["0.6", "0.7", "0.8"];
  const rings = RADAR_RADII.map(
    (radius, index) =>
      `<circle class="ce-range-ring" cx="${cx}" cy="${cy}" r="${f(radius)}" fill="none" stroke="${fx.accent}" stroke-width="${ringWidth[index]}" stroke-opacity="${ringOpacity[index]}"/>`,
  ).join("\n");
  const star = `<g class="ce-glyph-star${fx.transit ? " ce-transit-star" : ""}">
<path d="M${cx} ${cy - 16} V${cy + 16} M${cx - 16} ${cy} H${cx + 16} M${cx - 8} ${cy - 8} L${cx + 8} ${cy + 8} M${cx - 8} ${cy + 8} L${cx + 8} ${cy - 8}" fill="none" stroke="${fx.accent}" stroke-width="1" stroke-opacity="0.72" stroke-linecap="round"/>
<circle cx="${cx}" cy="${cy}" r="2.8" fill="${fx.accent}"/>
</g>`;
  const marker = `<path class="ce-run ce-transit-run${fx.transit ? " ce-transit-live" : ""}" d="${curve.path}" pathLength="1" fill="none" stroke="${fx.accent}" stroke-width="1.6"/>`;
  const body = `<g class="ce-glyph" aria-hidden="true">
${rings}
${star}
<path class="ce-transit-curve" d="${curve.path}" fill="none" stroke="${fx.accent}" stroke-width="0.8" stroke-opacity="0.48"/>
${marker}
</g>`;
  const pct = (value) => `${(value * 100).toFixed(1)}%`;
  return {
    body,
    meta: {
      rings: RADAR_RADII.length,
      curveBounds: curve.curveBounds,
      bounds: { x: 245, y: 17.5, w: 138, h: 46.8 },
      transit: {
        peakFraction: curve.peakFraction,
        startFraction: curve.startFraction,
        endFraction: curve.endFraction,
        peakPct: pct(curve.peakFraction),
        startPct: pct(curve.startFraction),
        endPct: pct(curve.endFraction),
      },
    },
  };
}

function drawSweep(fx) {
  const g = sweepGeometry();
  return `<g class="ce-sweep">
<g class="ce-sweep-rot">
<circle class="ce-sweep-anchor" cx="${f(g.cx)}" cy="${f(g.cy)}" r="${f(g.r)}" fill="none" stroke="none"/>
<path class="ce-sweep-wedge" d="${g.path}" fill="url(#ce-sweep-grad)"/>
<path class="ce-sweep-arm" d="M${f(g.cx)} ${f(g.cy)} L${f(g.armX)} ${f(g.armY)}" fill="none" stroke="${fx.accent}" stroke-width="0.9" stroke-opacity="0.7" stroke-linecap="round"/>
</g>
</g>`;
}

// ── Plate, tile and captions ────────────────────────────────────────────────

function drawGlassPlate(fx) {
  const parts = [
    `<g class="ce-plate">`,
    `<rect class="ce-panel" x="${PLATE.x}" y="${PLATE.y}" width="${PLATE.w}" height="${PLATE.h}" rx="${PLATE.r}" fill="url(#ce-panel-grad)"/>`,
  ];
  if (fx.glass) {
    parts.push(
      `<rect class="ce-glass" x="${PLATE.x}" y="${PLATE.y}" width="${PLATE.w}" height="${PLATE.h}" rx="${PLATE.r}" fill="#FFFFFF" fill-opacity="${GLASS.layer}"/>`,
    );
    parts.push(
      `<rect class="ce-highlight" x="0.5" y="0.5" width="409" height="175" rx="19.5" fill="none" stroke="url(#ce-glass-top)" stroke-width="1"/>`,
    );
    parts.push(
      `<rect class="ce-inner-stroke" x="1.5" y="1.5" width="407" height="173" rx="18.5" fill="none" stroke="#FFFFFF" stroke-opacity="${GLASS.innerStroke}" stroke-width="1"/>`,
    );
  }
  parts.push(
    `<rect class="ce-panel-border" x="0.5" y="0.5" width="409" height="175" rx="19.5" fill="none" stroke="${COLORS.border}" stroke-width="1"/>`,
    `</g>`,
  );
  return parts.join("\n");
}

function drawChip(card) {
  const number = card.item.id.slice(0, 2);
  return `<g class="ce-chip">
<rect class="ce-chip-pill" x="${CHIP.x}" y="${CHIP.y}" width="${CHIP.w}" height="${CHIP.h}" rx="${CHIP.r}" fill="#FFFFFF" fill-opacity="0.04" stroke="#FFFFFF" stroke-opacity="0.10" stroke-width="1"/>
<text class="ce-index" x="${f(TEXT.chip.centerX)}" y="${TEXT.chip.baseline}" text-anchor="middle"><tspan class="ce-index-num">${number}</tspan> / 05</text>
</g>`;
}

function drawGrid(fx) {
  if (!fx.grid) return "";
  const parts = [];
  for (let x = 240; x <= 384; x += 12) parts.push(`M${x} 14 V${f(TILE_CONTENT.bottom)}`);
  for (let y = 18; y < TILE_CONTENT.bottom; y += 12) parts.push(`M234 ${y} H394`);
  return `<path class="ce-grid" d="${parts.join(" ")}" fill="none" stroke="url(#ce-grid-fade)" stroke-width="1" clip-path="url(#ce-tile-clip)"/>`;
}

function drawBrackets(accent) {
  const d = "M239 25 V19 H245 M383 19 H389 V25 M239 77 V83 H245 M389 77 V83 H383";
  return `<path class="ce-brackets" d="${d}" fill="none" stroke="${accent}" stroke-opacity="${TILE_STYLE.bracket}" stroke-width="1.2"/>`;
}

function drawCaption(card) {
  const tickBits = [];
  for (let x = 244; x <= 384; x += 4) {
    const major = (x - 244) % 24 === 0;
    tickBits.push(`M${x} 70.5 V${major ? 67.2 : 69.1}`);
  }
  const ruler = `M240 70.5 H388 ${tickBits.join(" ")}`;
  return `<g class="ce-caption-strip">
<path class="ce-ruler" d="${ruler}" fill="none" stroke="${COLORS.caption}" stroke-opacity="0.34" stroke-width="0.7"/>
<g class="ce-caption-frame" transform="translate(${f(TEXT.caption.centerX)} ${f(TEXT.caption.baseline)}) scale(${f(card.captionScale)} 1)">
<text class="ce-caption" x="0" y="0" text-anchor="middle">${esc(card.caption)}</text>
</g>
</g>`;
}

function drawScanBand(card, fx) {
  if (!fx.scan) return "";
  return `<g class="ce-scan-clip" clip-path="url(#ce-tile-clip)">
<rect class="ce-scan" x="${TILE.x}" y="${TILE.y}" width="24" height="${TILE_CONTENT.h}" fill="url(#ce-scan-grad)"/>
</g>`;
}

function drawTile(card, fx) {
  const { item } = card;
  const parts = [
    `<g class="ce-tile">`,
    `<rect class="ce-tile-base" x="${TILE.x}" y="${TILE.y}" width="${TILE.w}" height="${TILE.h}" rx="${TILE.r}" fill="${COLORS.tileBase}"/>`,
    `<rect class="ce-tile-tint" x="${TILE.x}" y="${TILE.y}" width="${TILE.w}" height="${TILE.h}" rx="${TILE.r}" fill="${item.accent}" fill-opacity="${TILE_STYLE.tint}"/>`,
    `<g clip-path="url(#ce-tile-full)"><rect class="ce-caption-bg" x="${CAPTION_STRIP.x}" y="${CAPTION_STRIP.y}" width="${CAPTION_STRIP.w}" height="${CAPTION_STRIP.h}" fill="${COLORS.panelBottom}" fill-opacity="0.45"/></g>`,
  ];
  const grid = drawGrid(fx);
  if (grid) parts.push(grid);
  if (item.glyph === "transit") parts.push(drawSweep({ accent: item.accent, sweep: fx.sweep }));
  parts.push(card.glyph.html);
  const scan = drawScanBand(card, fx);
  if (scan) parts.push(scan);
  parts.push(drawCaption(card));
  parts.push(drawBrackets(item.accent));
  parts.push(
    `<rect class="ce-tile-border" x="234.5" y="14.5" width="159" height="73" rx="13.5" fill="none" stroke="#FFFFFF" stroke-opacity="${TILE_STYLE.border}" stroke-width="1"/>`,
  );
  parts.push(`</g>`);
  return parts.join("\n");
}

// ── Stars ───────────────────────────────────────────────────────────────────

const rectIntersects = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const distancePointRect = (x, y, rect) => {
  const dx = Math.max(rect.x - x, 0, x - (rect.x + rect.w));
  const dy = Math.max(rect.y - y, 0, y - (rect.y + rect.h));
  return Math.hypot(dx, dy);
};
const distanceRectRect = (a, b) => {
  const dx = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w), 0);
  const dy = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h), 0);
  return Math.hypot(dx, dy);
};

function makeStars(item, cardIndex, textBoxes) {
  const seed = hash(`${item.id}|${item.title}|${item.accent}`);
  const random = mulberry32(seed);
  const brightCount = 2 + (seed % 2);
  const brightIndices = new Set();
  while (brightIndices.size < brightCount) {
    brightIndices.add(Math.floor(random() * STARS.count));
  }
  const stars = [];
  let attempts = 0;
  const area = { x: PLATE.x + 5, y: PLATE.y + 5, w: PLATE.w - 10, h: PLATE.h - 10 };
  const avoidTile = {
    x: TILE.x - STARS.tileMargin,
    y: TILE.y - STARS.tileMargin,
    w: TILE.w + STARS.tileMargin * 2,
    h: TILE.h + STARS.tileMargin * 2,
  };
  const avoidChip = {
    x: CHIP.x - STARS.chipMargin,
    y: CHIP.y - STARS.chipMargin,
    w: CHIP.w + STARS.chipMargin * 2,
    h: CHIP.h + STARS.chipMargin * 2,
  };
  while (stars.length < STARS.count) {
    attempts += 1;
    if (attempts > 60000) {
      throw new Error(`${item.id} "${item.title}": could not place ${STARS.count} stars`);
    }
    const x = area.x + random() * area.w;
    const y = area.y + random() * area.h;
    const r = STARS.minR + random() * (STARS.maxR - STARS.minR);
    const density = 0.12 + 0.88 * Math.exp(-((x - 160) ** 2 + (y - 46) ** 2) / (2 * 78 * 78));
    if (random() > density) continue;
    if (x - r < area.x + 1 || x + r > area.x + area.w - 1) continue;
    if (y - r < area.y + 1 || y + r > area.y + area.h - 1) continue;
    if (rectIntersects({ x: x - r, y: y - r, w: r * 2, h: r * 2 }, avoidTile)) continue;
    if (rectIntersects({ x: x - r, y: y - r, w: r * 2, h: r * 2 }, avoidChip)) continue;
    if (textBoxes.some((box) => distancePointRect(x, y, box) < STARS.clearance + r + 0.2)) continue;
    if (stars.some((star) => Math.hypot(star.x - x, star.y - y) < 3.2)) continue;

    stars.push({
      x: Number(x.toFixed(2)),
      y: Number(y.toFixed(2)),
      r: Number(r.toFixed(2)),
      bright: brightIndices.has(stars.length),
      group: (stars.length % 3) + 1,
    });
  }
  return { stars, periods: STAR_PERIODS, delays: STAR_DELAYS[cardIndex], seed };
}

// ── Layout, CSS and markup ──────────────────────────────────────────────────

function resolveFx(options = {}) {
  return {
    glyph: options.fxGlyph ?? FX_GLYPH,
    stars: options.fxStars ?? FX_STARS,
    transit: options.fxTransit ?? FX_TRANSIT,
    glass: options.fxGlass ?? FX_GLASS,
    grid: options.fxGrid ?? FX_GRID,
    sweep: options.fxSweep ?? FX_SWEEP,
    scan: options.fxScan ?? FX_SCAN,
  };
}

function resolveCaption(item, glyphMeta) {
  if (item.caption === "auto") {
    if (!glyphMeta.autoCaption) {
      throw new Error(
        `item ${item.id}: glyph "${item.glyph}" has no auto caption; give an explicit caption and captionSource`,
      );
    }
    return glyphMeta.autoCaption;
  }
  return item.caption;
}

function renderStyle(card, fx) {
  const { item } = card;
  const rules = [];
  const keyframes = [];
  const animated = [];
  const addAnimation = (selector, animation) => {
    rules.push(`${selector} { animation: ${animation}; }`);
    if (!animated.includes(selector)) animated.push(selector);
  };
  const addKeyframe = (name, body) => {
    if (!keyframes.some((entry) => entry.name === name)) keyframes.push({ name, body });
  };

  rules.push(
    `@font-face { font-family: "Space Grotesk"; font-style: normal; font-weight: 400 600; font-display: block; src: url("data:font/woff2;base64,${card.fonts.space}") format("woff2"); }`,
  );
  rules.push(
    `@font-face { font-family: "JetBrains Mono"; font-style: normal; font-weight: 500; font-display: block; src: url("data:font/woff2;base64,${card.fonts.mono}") format("woff2"); }`,
  );
  rules.push(
    `.ce-index { font-family: "JetBrains Mono", "SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace; font-size: ${TEXT.chip.size}px; font-weight: ${TEXT.chip.weight}; letter-spacing: ${TEXT.chip.tracking}px; fill: ${COLORS.caption}; }`,
  );
  rules.push(`.ce-index-num { fill: ${item.accent}; }`);
  rules.push(
    `.ce-caption { font-family: "JetBrains Mono", "SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace; font-size: ${TEXT.caption.size}px; font-weight: ${TEXT.caption.weight}; fill: ${COLORS.caption}; }`,
  );
  rules.push(
    `.ce-title { font-family: "Space Grotesk", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; font-size: ${TEXT.title.size}px; font-weight: ${TEXT.title.weight}; fill: ${COLORS.title}; }`,
  );
  rules.push(
    `.ce-desc { font-family: "Space Grotesk", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; font-size: ${TEXT.desc.size}px; font-weight: ${TEXT.desc.weight}; fill: ${COLORS.desc}; }`,
  );
  rules.push(`.ce-run { stroke-dasharray: .002 .998; stroke-linecap: round; }`);

  if (fx.stars) {
    addKeyframe("ce-twinkle", "0%, 100% { opacity: 1; } 50% { opacity: .35; }");
    for (let group = 1; group <= 3; group += 1) {
      addAnimation(
        `.ce-tw-${group}`,
        `ce-twinkle ${card.starPeriods[group - 1]} ease-in-out ${card.starDelays[group - 1]} infinite`,
      );
    }
  }

  let needsRun = false;
  if (item.glyph === "network" && fx.glyph) {
    needsRun = true;
    addAnimation(".ce-signal-a", "ce-run 7s linear infinite");
  } else if (item.glyph === "orbits" && fx.glyph) {
    needsRun = true;
    addAnimation(".ce-orbit-a", "ce-run 9s linear -1s infinite");
    addAnimation(".ce-orbit-b", "ce-run 12s linear -4s infinite");
    addAnimation(".ce-orbit-c", "ce-run 16s linear -7s infinite");
  } else if (item.glyph === "spiral" && fx.glyph) {
    rules.push(
      `.ce-spin { transform-box: view-box; transform-origin: ${f(GLYPH_CENTER.x)}px ${f(GLYPH_CENTER.y)}px; animation: ce-spin 120s linear infinite; }`,
    );
    animated.push(".ce-spin");
    addAnimation(".ce-insight", "ce-twinkle 4.2s ease-in-out infinite");
    addKeyframe("ce-spin", "to { transform: rotate(360deg); }");
    addKeyframe("ce-twinkle", "0%, 100% { opacity: 1; } 50% { opacity: .35; }");
  } else if (item.glyph === "boundary" && fx.glyph) {
    needsRun = true;
    addAnimation(".ce-ring-live", "ce-run 15s linear -2s infinite");
  }
  if (item.glyph === "transit" && fx.transit) {
    needsRun = true;
    addAnimation(".ce-transit-live", "ce-run 8s linear infinite");
    const transit = card.glyphMeta.transit;
    addAnimation(".ce-transit-star", "ce-dim 8s linear infinite");
    addKeyframe(
      "ce-dim",
      `0%, ${transit.startPct} { opacity: 1; } ${transit.peakPct} { opacity: .55; } ${transit.endPct}, 100% { opacity: 1; }`,
    );
  }
  if (item.glyph === "transit" && fx.sweep) {
    rules.push(`.ce-sweep-rot { transform-box: fill-box; transform-origin: center; }`);
    addAnimation(".ce-sweep-rot", "ce-sweep 8s linear infinite");
    addKeyframe("ce-sweep", "to { transform: rotate(360deg); }");
  }
  if (fx.scan) {
    rules.push(`.ce-scan { transform: translateX(${TILE.w}px); }`);
    addAnimation(".ce-scan", `ce-scan ${card.scan.period} linear ${card.scan.delay} infinite`);
    addKeyframe(
      "ce-scan",
      `0% { transform: translateX(0); } 38%, 100% { transform: translateX(${TILE.w}px); }`,
    );
  }
  if (needsRun) addKeyframe("ce-run", "to { stroke-dashoffset: -1; }");

  for (const frame of keyframes) {
    rules.push(`@keyframes ${frame.name} { ${frame.body} }`);
  }
  if (animated.length > 0) {
    rules.push(
      `@media (prefers-reduced-motion: reduce) { ${animated.join(", ")} { animation: none; } }`,
    );
  }
  return `<style>\n${rules.join("\n")}\n</style>`;
}

function renderStars(card, fx) {
  return card.stars
    .map((star) => {
      const fill = star.bright ? COLORS.starBright : COLORS.starDim;
      const cls = fx.stars ? `ce-star ce-tw-${star.group}` : "ce-star";
      return `<circle class="${cls}" cx="${f(star.x)}" cy="${f(star.y)}" r="${f(star.r)}" fill="${fill}"/>`;
    })
    .join("\n");
}

function renderDefs(card, fx) {
  const accent = card.item.accent;
  const parts = [];
  parts.push(
    `<linearGradient id="ce-panel-grad" x1="0" y1="0" x2="0" y2="1">\n<stop offset="0" stop-color="${COLORS.panelTop}"/>\n<stop offset="1" stop-color="${COLORS.panelBottom}"/>\n</linearGradient>`,
  );
  if (fx.glass) {
    parts.push(
      `<linearGradient id="ce-glass-top" x1="0" y1="0" x2="0" y2="1">\n<stop offset="0" stop-color="#FFFFFF" stop-opacity="${GLASS.highlight}"/>\n<stop offset="0.45" stop-color="#FFFFFF" stop-opacity="0"/>\n<stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/>\n</linearGradient>`,
    );
  }
  parts.push(
    `<radialGradient id="ce-bloom" gradientUnits="userSpaceOnUse" cx="314" cy="48" r="88">\n<stop offset="0" stop-color="${accent}" stop-opacity="${TILE_STYLE.bloom}"/>\n<stop offset="1" stop-color="${accent}" stop-opacity="0"/>\n</radialGradient>`,
  );
  parts.push(
    `<clipPath id="ce-bloom-clip"><rect x="${BLOOM_BOUNDS.x}" y="${BLOOM_BOUNDS.y}" width="${BLOOM_BOUNDS.w}" height="${BLOOM_BOUNDS.h}" rx="20"/></clipPath>`,
  );
  parts.push(`<clipPath id="ce-tile-clip"><path d="${TILE_CONTENT_PATH}"/></clipPath>`);
  parts.push(
    `<clipPath id="ce-tile-full"><rect x="${TILE.x}" y="${TILE.y}" width="${TILE.w}" height="${TILE.h}" rx="${TILE.r}"/></clipPath>`,
  );
  if (fx.grid) {
    parts.push(
      `<linearGradient id="ce-grid-fade" gradientUnits="userSpaceOnUse" x1="234" y1="0" x2="394" y2="0">\n<stop offset="0" stop-color="${COLORS.grid}" stop-opacity="0.015"/>\n<stop offset="0.5" stop-color="${COLORS.grid}" stop-opacity="0.14"/>\n<stop offset="1" stop-color="${COLORS.grid}" stop-opacity="0.04"/>\n</linearGradient>`,
    );
  }
  if (fx.scan) {
    parts.push(
      `<linearGradient id="ce-scan-grad" x1="0" y1="0" x2="1" y2="0">\n<stop offset="0" stop-color="#B7C5DE" stop-opacity="0"/>\n<stop offset="0.5" stop-color="#B7C5DE" stop-opacity="0.10"/>\n<stop offset="1" stop-color="#B7C5DE" stop-opacity="0"/>\n</linearGradient>`,
    );
  }
  if (card.item.glyph === "transit") {
    const g = sweepGeometry();
    parts.push(
      `<linearGradient id="ce-sweep-grad" gradientUnits="userSpaceOnUse" x1="${f(g.armX)}" y1="${f(g.armY)}" x2="${f(g.tx)}" y2="${f(g.ty)}">\n<stop offset="0" stop-color="${accent}" stop-opacity="0.34"/>\n<stop offset="1" stop-color="${accent}" stop-opacity="0"/>\n</linearGradient>`,
    );
  }
  return `<defs>\n${parts.join("\n")}\n</defs>`;
}

function renderCardSvg(card, fx) {
  const { item } = card;
  const lines = [];
  lines.push(`<?xml version="1.0" encoding="UTF-8"?>`);
  lines.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${VIEW.w}" height="${VIEW.h}" viewBox="0 0 ${VIEW.w} ${VIEW.h}" role="img" aria-labelledby="ce-title ce-desc">`,
  );
  lines.push(`<title id="ce-title">${esc(item.id.slice(0, 2))}. ${esc(item.title)}</title>`);
  lines.push(`<desc id="ce-desc">${esc(item.desc)}</desc>`);
  lines.push(renderDefs(card, fx));
  lines.push(renderStyle(card, fx));
  lines.push(drawGlassPlate(fx));
  lines.push(
    `<g class="ce-bloom" clip-path="url(#ce-bloom-clip)"><rect x="${BLOOM_BOUNDS.x}" y="${BLOOM_BOUNDS.y}" width="${BLOOM_BOUNDS.w}" height="${BLOOM_BOUNDS.h}" rx="20" fill="url(#ce-bloom)"/></g>`,
  );
  lines.push(`<g class="ce-stars" aria-hidden="true">\n${renderStars(card, fx)}\n</g>`);
  lines.push(drawChip(card));
  lines.push(
    `<text class="ce-title" x="${TEXT.title.x}" y="${TEXT.title.baseline}">${esc(item.title)}</text>`,
  );
  card.descLines.forEach((line, lineIndex) => {
    lines.push(
      `<text class="ce-desc" x="${TEXT.desc.x}" y="${TEXT.desc.baselines[lineIndex]}">${esc(line)}</text>`,
    );
  });
  lines.push(drawTile(card, fx));
  lines.push(`</svg>`);
  return lines.join("\n");
}

async function buildRaw(data, options = {}) {
  validateData(data);
  const fx = resolveFx(options);
  const cards = [];

  for (let index = 0; index < data.items.length; index += 1) {
    const item = { ...data.items[index], accent: data.items[index].accent.toUpperCase() };
    const glyphSeed = hash(`${item.id}|${item.glyph}`);
    const glyphFx = { glyph: fx.glyph, transit: fx.transit, accent: item.accent };
    let glyph;
    switch (item.glyph) {
      case "network":
        glyph = drawGlyphNetwork(glyphFx);
        break;
      case "orbits":
        glyph = drawGlyphOrbits(glyphFx);
        break;
      case "spiral":
        glyph = drawGlyphSpiral(glyphFx, glyphSeed);
        break;
      case "boundary":
        glyph = drawGlyphBoundaries(glyphFx);
        break;
      case "transit":
        glyph = drawGlyphTransit(glyphFx);
        break;
      default:
        throw new Error(`unknown glyph ${item.glyph}`);
    }
    const glyphFrame = `<g class="ce-glyph-frame" transform="translate(${f(GLYPH_CENTER.x)} ${f(GLYPH_CENTER.y)}) scale(${f(GLYPH_SCALE)}) translate(${f(-GLYPH_CENTER.x)} ${f(-GLYPH_CENTER.y)})">\n${glyph.body}\n</g>`;
    const glyphHtml =
      item.glyph === "transit"
        ? glyph.body
        : item.glyph === "spiral"
          ? `<g class="ce-glyph-clip" clip-path="url(#ce-tile-clip)">\n${glyphFrame}\n</g>`
          : glyphFrame;

    const caption = resolveCaption(item, glyph.meta);
    const indexText = `${pad2(index + 1)} / 05`;
    const fonts = await embeddedFonts(item, indexText, caption);
    const spaceTitle = await metricsFont("space", TEXT.title.weight);
    const spaceDesc = await metricsFont("space", TEXT.desc.weight);
    const monoIndex = await metricsFont("mono", TEXT.chip.weight);

    const descLines = balancedWrap(
      item.desc,
      spaceDesc,
      TEXT.desc.size,
      TEXT.desc.maxWidth,
      TEXT.desc.maxLines,
      `item ${item.id} "${item.title}"`,
    );
    const chipRaw = textBox(
      monoIndex,
      indexText,
      0,
      TEXT.chip.baseline,
      TEXT.chip.size,
      TEXT.chip.tracking,
    );
    const chipBox = {
      x: TEXT.chip.centerX - chipRaw.w / 2,
      y: chipRaw.y,
      w: chipRaw.w,
      h: chipRaw.h,
    };
    const titleBox = textBox(
      spaceTitle,
      item.title,
      TEXT.title.x,
      TEXT.title.baseline,
      TEXT.title.size,
    );
    const descBoxes = descLines.map((line, lineIndex) =>
      textBox(spaceDesc, line, TEXT.desc.x, TEXT.desc.baselines[lineIndex], TEXT.desc.size),
    );
    const captionAdvance = monoIndex.getAdvanceWidth(caption, TEXT.caption.size, {
      kerning: true,
    });
    const captionScale = Math.min(
      1,
      Math.floor((TEXT.caption.maxWidth / captionAdvance) * 100) / 100,
    );
    const captionPathBox = monoIndex
      .getPath(caption, 0, 0, TEXT.caption.size, { kerning: true })
      .getBoundingBox();
    const captionBox = {
      x: TEXT.caption.centerX - (captionAdvance * captionScale) / 2,
      y: TEXT.caption.baseline + captionPathBox.y1,
      w: captionAdvance * captionScale,
      h: captionPathBox.y2 - captionPathBox.y1,
    };

    const card = {
      index,
      item,
      fonts,
      caption,
      captionScale,
      descLines,
      chipBox,
      titleBox,
      descBoxes,
      captionBox,
      textBoxes: [chipBox, titleBox, ...descBoxes, captionBox],
      fx,
      glyph: { html: glyphHtml, meta: glyph.meta },
      glyphMeta: glyph.meta,
      glyphBounds: glyph.meta.bounds,
      scan: SCAN_SPECS[index],
      starPeriods: STAR_PERIODS,
      starDelays: STAR_DELAYS[index],
    };

    const field = makeStars(item, index, card.textBoxes);
    card.stars = field.stars;
    card.starMeta = field;
    card.svg = renderCardSvg(card, fx);
    cards.push(card);
  }

  return { cards, fx };
}

async function build(data, options = {}) {
  const built = await buildRaw(data, options);
  for (const card of built.cards) guardCard(card);
  return built;
}

// ── Guards ──────────────────────────────────────────────────────────────────

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function extractStyle(svg) {
  const match = /<style>([\s\S]*?)<\/style>/.exec(svg);
  return match ? match[1] : "";
}

function matchBrace(css, open) {
  let depth = 0;
  for (let i = open; i < css.length; i += 1) {
    if (css[i] === "{") depth += 1;
    else if (css[i] === "}") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  throw new Error("unterminated CSS block");
}

function parseCss(css) {
  const rules = [];
  const keyframes = [];
  const media = [];

  const parse = (source, context) => {
    let i = 0;
    while (i < source.length) {
      while (i < source.length && /\s/.test(source[i])) i += 1;
      if (i >= source.length) break;
      const open = source.indexOf("{", i);
      if (open < 0) break;
      const prelude = source.slice(i, open).trim();
      const close = matchBrace(source, open);
      const body = source.slice(open + 1, close);
      if (prelude.startsWith("@keyframes")) {
        const name = prelude.replace(/^@keyframes\s+/, "").trim();
        keyframes.push({ name, body, reduced: context.reduced });
      } else if (prelude.startsWith("@media")) {
        const lower = prelude.toLowerCase();
        const reduced = /prefers-reduced-motion\s*:\s*reduce/.test(lower);
        media.push(prelude);
        parse(body, { ...context, reduced, media: prelude });
      } else if (prelude.startsWith("@")) {
        rules.push({ type: "at", prelude, body, reduced: context.reduced, media: context.media });
      } else {
        rules.push({ type: "rule", selector: prelude, body, reduced: context.reduced, media: context.media });
      }
      i = close + 1;
    }
  };

  parse(css, { reduced: false, media: null });
  return { rules, keyframes, media };
}

function animationValue(body) {
  const match = /(?:^|;)\s*animation\s*:\s*([^;]+)/i.exec(body);
  return match ? match[1].trim() : null;
}

function selectorList(selector) {
  return selector
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

function selectorClasses(selector) {
  return [...selector.matchAll(/\.([A-Za-z_][\w-]*)/g)].map((match) => match[1]);
}

function activeAnimations(css) {
  const parsed = parseCss(css);
  const animations = [];
  const reductions = new Set();
  for (const rule of parsed.rules) {
    if (rule.type !== "rule") continue;
    const value = animationValue(rule.body);
    if (value === null) continue;
    for (const selector of selectorList(rule.selector)) {
      if (rule.reduced) {
        if (value === "none") reductions.add(selector);
      } else if (value !== "none") {
        animations.push({ selector, value });
      }
    }
  }
  return { ...parsed, animations, reductions };
}

function guardAllowlist(card) {
  const css = extractStyle(card.svg);
  assert(!/<(?:animate|animateTransform|animateMotion|set)\b/i.test(card.svg), `${card.item.id}: SMIL is not allowed`);
  assert(!/<script\b/i.test(card.svg), `${card.item.id}: scripts are not allowed`);
  const parsed = activeAnimations(css);
  for (const animation of parsed.animations) {
    assert(
      /^\.ce-[a-z0-9-]+$/.test(animation.selector),
      `${card.item.id}: animated selector ${animation.selector} is not a ce- class`,
    );
  }
  for (const keyframe of parsed.keyframes) {
    assert(/^ce-[a-z0-9-]+$/.test(keyframe.name), `${card.item.id}: keyframes ${keyframe.name} must start with ce-`);
  }
  for (const match of card.svg.matchAll(/\sid="([^"]+)"/g)) {
    assert(match[1].startsWith("ce-"), `${card.item.id}: id ${match[1]} must start with ce-`);
  }
  for (const match of card.svg.matchAll(/\sclass="([^"]*)"/g)) {
    for (const name of match[1].split(/\s+/).filter(Boolean)) {
      assert(name.startsWith("ce-"), `${card.item.id}: class ${name} must start with ce-`);
    }
  }
  assert(!/\b(?:onload|onclick|onmouseover)\s*=/i.test(card.svg), `${card.item.id}: inline event handlers are not allowed`);
  return `${parsed.animations.length} animated selectors, all ce- classes, no SMIL`;
}

function guardNoTextAnimation(card) {
  const parsed = activeAnimations(extractStyle(card.svg));
  const animatedClasses = new Set();
  for (const animation of parsed.animations) {
    for (const name of selectorClasses(animation.selector)) animatedClasses.add(name);
  }
  const tagRe = /<(\/?)([A-Za-z][\w:.-]*)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>/g;
  const stack = [];
  let match;
  while ((match = tagRe.exec(card.svg))) {
    const [, closing, rawName, attrText, selfClose] = match;
    const name = rawName.toLowerCase();
    if (closing) {
      stack.pop();
      continue;
    }
    const attrs = attrText || "";
    const classMatch = /\sclass="([^"]*)"/.exec(attrs);
    const classes = classMatch ? classMatch[1].split(/\s+/).filter(Boolean) : [];
    const styleMatch = /\sstyle="([^"]*)"/.exec(attrs);
    const style = styleMatch ? styleMatch[1] : "";
    if (name === "text") {
      const carriers = [...stack.map((entry) => entry.classes).flat(), ...classes];
      assert(
        !carriers.some((cls) => animatedClasses.has(cls)),
        `${card.item.id}: a text element or ancestor carries an animation`,
      );
      assert(!/animation/i.test(style), `${card.item.id}: a text element has inline animation`);
      for (const entry of stack) {
        assert(!/animation/i.test(entry.style), `${card.item.id}: an ancestor of text has inline animation`);
      }
    }
    if (!selfClose) stack.push({ name, classes, style });
  }
  return "no text node or ancestor carries an animation";
}

function guardClearance(card) {
  const labelOf = (box) => box.label;
  const outerBoxes = card.textBoxes.slice(0, -1).map((box, index) => ({
    ...box,
    label: ["chip", "title", ...card.descLines.map((_, line) => `description line ${line + 1}`)][index],
  }));
  const captionBox = { ...card.captionBox, label: "caption" };
  const boxes = [...outerBoxes, captionBox];

  for (const box of boxes) {
    assert(
      box.x >= PLATE.x &&
        box.y >= PLATE.y &&
        box.x + box.w <= PLATE.x + PLATE.w &&
        box.y + box.h <= PLATE.y + PLATE.h,
      `${card.item.id}: ${box.label} leaves the plate`,
    );
  }
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      assert(
        !rectIntersects(boxes[i], boxes[j]),
        `${card.item.id}: ${boxes[i].label} overlaps ${boxes[j].label}`,
      );
    }
  }

  const chip = outerBoxes.find((box) => box.label === "chip");
  assert(
    chip.x >= CHIP.x && chip.x + chip.w <= CHIP.x + CHIP.w && chip.y >= CHIP.y && chip.y + chip.h <= CHIP.y + CHIP.h,
    `${card.item.id}: chip text leaves the glass pill`,
  );
  assert(
    captionBox.x >= TILE.x &&
      captionBox.x + captionBox.w <= TILE.x + TILE.w &&
      captionBox.y >= CAPTION_STRIP.y &&
      captionBox.y + captionBox.h <= TILE.y + TILE.h,
    `${card.item.id}: caption leaves the caption strip`,
  );

  const tileRect = { x: TILE.x, y: TILE.y, w: TILE.w, h: TILE.h };
  for (const box of outerBoxes) {
    const tileGap = distanceRectRect(box, tileRect);
    assert(tileGap >= STARS.clearance - 0.001, `${card.item.id}: tile is ${tileGap.toFixed(2)}px from ${box.label}`);
    const bloomGap = distanceRectRect(box, BLOOM_BOUNDS);
    assert(bloomGap >= STARS.clearance - 0.001, `${card.item.id}: bloom is ${bloomGap.toFixed(2)}px from ${box.label}`);
  }
  const chipPill = { x: CHIP.x, y: CHIP.y, w: CHIP.w, h: CHIP.h };
  for (const box of outerBoxes.filter((entry) => entry.label !== "chip")) {
    const pillGap = distanceRectRect(box, chipPill);
    assert(pillGap >= STARS.clearance - 0.001, `${card.item.id}: chip pill is ${pillGap.toFixed(2)}px from ${box.label}`);
  }

  const glyphGap = distanceRectRect(card.glyphBounds, captionBox);
  assert(glyphGap >= STARS.clearance - 0.001, `${card.item.id}: glyph is ${glyphGap.toFixed(2)}px from caption`);
  if (card.item.glyph === "spiral") {
    assert(
      card.svg.includes('<g class="ce-glyph-clip" clip-path="url(#ce-tile-clip)">'),
      `${card.item.id}: rotating spiral must be clipped to the tile content area`,
    );
  }
  const contentGap = distanceRectRect(TILE_CONTENT, captionBox);
  assert(contentGap >= STARS.clearance - 0.001, `${card.item.id}: tile content is ${contentGap.toFixed(2)}px from caption`);
  assert(
    card.glyphBounds.x >= TILE.x &&
      card.glyphBounds.x + card.glyphBounds.w <= TILE.x + TILE.w &&
      card.glyphBounds.y >= TILE.y &&
      card.glyphBounds.y + card.glyphBounds.h <= TILE_CONTENT.bottom,
    `${card.item.id}: glyph leaves the tile content area`,
  );

  for (const star of card.stars) {
    for (const box of boxes) {
      const gap = distancePointRect(star.x, star.y, box) - star.r;
      assert(
        gap >= STARS.clearance - 0.001,
        `${card.item.id}: a star is ${gap.toFixed(2)}px from ${box.label}`,
      );
    }
    assert(
      star.x - star.r >= PLATE.x && star.x + star.r <= PLATE.x + PLATE.w &&
        star.y - star.r >= PLATE.y && star.y + star.r <= PLATE.y + PLATE.h,
      `${card.item.id}: a star leaves the plate`,
    );
  }
  return `${boxes.length} text boxes clear of tile, bloom, glyph and ${card.stars.length} stars by ≥${STARS.clearance}px`;
}

function guardFirstFrame(card, minText = 4) {
  const svg = card.svg;
  for (const match of svg.matchAll(/\s(?:opacity|fill-opacity|stroke-opacity)="([^"]+)"/g)) {
    const value = Number.parseFloat(match[1]);
    assert(Number.isFinite(value) && value > 0, `${card.item.id}: found a hidden shape at frame zero (${match[1]})`);
  }
  assert(!/\svisibility="hidden"/i.test(svg), `${card.item.id}: found visibility="hidden"`);
  assert(!/\sdisplay="none"/i.test(svg), `${card.item.id}: found display="none"`);
  assert(!/style="[^"]*(?:opacity|visibility|display)\s*:\s*(?:0|hidden|none)/i.test(svg), `${card.item.id}: inline hidden style`);
  const parsed = activeAnimations(extractStyle(svg));
  for (const rule of parsed.rules) {
    if (rule.type !== "rule") continue;
    assert(
      !/(?:^|;)\s*opacity\s*:\s*0(?:\s*;|\s*$)/i.test(rule.body),
      `${card.item.id}: CSS rule ${rule.selector} hides content at frame zero`,
    );
  }
  for (const keyframe of parsed.keyframes) {
    const steps = [...keyframe.body.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
    for (const [, stepName, declarations] of steps) {
      if (!/(?:^|,)\s*(?:0%|from)\s*(?:,|$)/.test(stepName.trim())) continue;
      for (const opacityMatch of declarations.matchAll(/opacity\s*:\s*([\d.]+)/g)) {
        const value = Number.parseFloat(opacityMatch[1]);
        assert(value >= 0.35, `${card.item.id}: keyframe ${keyframe.name} starts at opacity ${value}`);
      }
      assert(!/scale\(\s*0\s*\)/.test(declarations), `${card.item.id}: keyframe ${keyframe.name} starts at scale 0`);
    }
  }
  const visibleText = [...svg.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/g)];
  assert(visibleText.length >= minText, `${card.item.id}: expected visible text elements`);
  return "no hidden shape or zero-opacity first frame";
}

function guardReducedMotion(card) {
  const parsed = activeAnimations(extractStyle(card.svg));
  if (parsed.animations.length === 0) return "no animations present";
  assert(parsed.media.some((entry) => /prefers-reduced-motion\s*:\s*reduce/i.test(entry)), `${card.item.id}: missing reduced motion media query`);
  for (const animation of parsed.animations) {
    assert(
      parsed.reductions.has(animation.selector),
      `${card.item.id}: reduced motion does not stop ${animation.selector}`,
    );
  }
  return `reduced motion stops all ${parsed.animations.length} animated selectors`;
}

function guardAccent(card) {
  const accent = card.item.accent.toLowerCase();
  const css = extractStyle(card.svg);
  for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = match[1].trim();
    const body = match[2];
    for (const decl of body.matchAll(/(?:^|;)\s*(?:fill|stroke|stop-color)\s*:\s*([^;]+)/gi)) {
      if (decl[1].trim().toLowerCase() === accent) {
        assert(selector === ".ce-index-num", `${card.item.id}: accent in unexpected CSS rule ${selector}`);
      }
    }
  }
  const allowedGradientIds = new Set(["ce-bloom", "ce-sweep-grad", "ce-grid-fade"]);
  const tagRe = /<(\/?)([A-Za-z][\w:.-]*)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>/g;
  const stack = [];
  let match;
  while ((match = tagRe.exec(card.svg))) {
    const [, closing, rawName, attrText, selfClose] = match;
    const name = rawName.toLowerCase();
    if (closing) {
      stack.pop();
      continue;
    }
    const attrs = attrText || "";
    const classMatch = /\sclass="([^"]*)"/.exec(attrs);
    const classes = classMatch ? classMatch[1].split(/\s+/).filter(Boolean) : [];
    const idMatch = /\sid="([^"]*)"/.exec(attrs);
    const id = idMatch ? idMatch[1] : "";
    const current = { name, classes, id };
    const paintsAccent = [...attrs.matchAll(/\s(?:fill|stroke|stop-color)="(#[0-9A-Fa-f]{6})"/g)].some(
      (entry) => entry[1].toLowerCase() === accent,
    );
    if (paintsAccent && name !== "style") {
      const insideTile = [...stack, current].some((entry) => entry.classes.includes("ce-tile"));
      const gradient = [...stack, current].reverse().find((entry) => /gradient$/i.test(entry.name));
      const insideAllowedGradient = Boolean(gradient && allowedGradientIds.has(gradient.id));
      const allowed = insideTile || insideAllowedGradient;
      assert(allowed, `${card.item.id}: accent used outside chip/tile/bloom on <${rawName}>`);
    }
    if (!selfClose) stack.push(current);
  }
  return "accent appears only in the index chip, tile glyph/tint/bloom and brackets";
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
    } else if (!selfClose) {
      stack.push(name);
    }
  }
  if (stack.length > 0) problems.push(`unclosed: ${stack.join(", ")}`);
  if (!/^<\?xml[^>]*\?>\s*<svg\b/.test(svg.trim())) problems.push("missing XML declaration or svg root");
  const withoutEntities = svg.replace(/&(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);/g, "");
  if (withoutEntities.includes("&")) problems.push("unescaped ampersand");
  return problems;
}

function guardValidity(card) {
  const problems = xmlProblems(card.svg);
  assert(problems.length === 0, `${card.item.id}: ${problems.join("; ")}`);
  const bytes = Buffer.byteLength(card.svg, "utf8");
  assert(bytes <= SIZE_LIMIT, `${card.item.id}: ${(bytes / 1024).toFixed(1)} KB exceeds the 20 KB limit`);
  assert(!/\btextLength\s*=/.test(card.svg), `${card.item.id}: textLength hack is not allowed`);
  const xmllint = spawnSync("xmllint", ["--noout", "-"], { input: card.svg, encoding: "utf8" });
  let checker = "internal XML checker";
  if (!xmllint.error || xmllint.error.code !== "ENOENT") {
    if (xmllint.status !== 0) {
      throw new Error(`${card.item.id}: xmllint: ${(xmllint.stderr || "failed").trim()}`);
    }
    checker = "xmllint";
  }
  return `${(bytes / 1024).toFixed(1)} KB / 20 KB, well-formed (${checker})`;
}

function guardCopy(card) {
  const textRegex = /<text\b([^>]*)>([\s\S]*?)<\/text>/g;
  const texts = [...card.svg.matchAll(textRegex)].map((match) => ({
    attrs: match[1],
    value: unesc(match[2].replace(/<[^>]+>/g, "")),
  }));
  const title = texts.find((entry) => /class="ce-title"/.test(entry.attrs));
  assert(title && title.value === card.item.title, `${card.item.id}: title text is not verbatim`);
  const descs = texts.filter((entry) => /class="ce-desc"/.test(entry.attrs)).map((entry) => entry.value);
  assert(descs.join(" ") === card.item.desc, `${card.item.id}: description lines do not rebuild the verbatim copy`);
  const index = texts.find((entry) => /class="ce-index"/.test(entry.attrs));
  assert(index && index.value === `${card.item.id.slice(0, 2)} / 05`, `${card.item.id}: index chip mismatch`);
  assert(!/CH\s+\d/.test(index ? index.value : ""), `${card.item.id}: old channel code wording is forbidden`);
  const caption = texts.find((entry) => /class="ce-caption"/.test(entry.attrs));
  assert(caption && caption.value === card.caption, `${card.item.id}: caption mismatch`);
  assert(card.item.id.slice(0, 2) === pad2(card.index + 1), `${card.item.id}: index number mismatch`);
  return `title, description, index chip (${index.value}) and caption match`;
}

function svgVisibleText(svg) {
  const chunks = [];
  for (const match of svg.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/g)) {
    chunks.push(unesc(match[1].replace(/<[^>]+>/g, "")));
  }
  for (const match of svg.matchAll(/<(title|desc)\b[^>]*>([\s\S]*?)<\/\1>/g)) {
    chunks.push(unesc(match[2].replace(/<[^>]+>/g, "")));
  }
  for (const match of svg.matchAll(/\s(?:aria-label|alt)="([^"]*)"/g)) chunks.push(unesc(match[1]));
  return chunks;
}

function guardNoClaims(asset) {
  const hit = svgVisibleText(asset.svg).find((text) => BANNED_CLAIMS.test(text));
  assert(!hit, `${asset.item.id}: banned claim wording in "${hit}"`);
  assert(!/\bCH\s+0\d\s*\/\s*05\b/.test(asset.svg), `${asset.item.id}: old CH channel code remains`);
  return "no active, status, expedition, mission or channel wording";
}

function guardCaptionHonesty(card) {
  const { item, glyphMeta } = card;
  if (item.caption === "auto") {
    assert(glyphMeta.autoCaption, `${item.id}: auto caption requested without a computed count`);
    assert(card.caption === glyphMeta.autoCaption, `${item.id}: auto caption does not match the computed count`);
    if (item.glyph === "network") {
      assert(
        card.caption === `NODES ${pad2(glyphMeta.nodes)} · EDGES ${pad2(glyphMeta.edges)}`,
        `${item.id}: network caption must be counted from nodes and edges`,
      );
      assert((card.svg.match(/class="ce-node"/g) || []).length === glyphMeta.nodes, `${item.id}: node count mismatch`);
      assert((card.svg.match(/class="ce-edge"/g) || []).length === glyphMeta.edges, `${item.id}: edge count mismatch`);
    } else if (item.glyph === "orbits") {
      assert(card.caption === `LAYERS ${pad2(glyphMeta.rings)}`, `${item.id}: orbit caption must be counted from rings`);
      assert((card.svg.match(/class="ce-orbit-ring"/g) || []).length === glyphMeta.rings, `${item.id}: ring count mismatch`);
    } else if (item.glyph === "boundary") {
      assert(card.caption === `BOUNDS ${pad2(glyphMeta.nodes)}`, `${item.id}: boundary caption must be counted from nodes`);
      assert((card.svg.match(/class="ce-boundary-node"/g) || []).length === glyphMeta.nodes, `${item.id}: node count mismatch`);
    } else {
      throw new Error(`${item.id}: auto captions are only valid for counted glyphs`);
    }
    return `auto caption "${card.caption}" counted from the drawing`;
  }
  assert(card.caption === item.caption, `${item.id}: catalogue caption mismatch`);
  assert(
    typeof item.captionSource === "string" && item.captionSource.trim().length >= 10,
    `${item.id}: catalogue caption is missing its source note in data/exploring.json`,
  );
  return `catalogue caption "${card.caption}" with source note`;
}

function guardContrast(card) {
  const descBg = composite("#FFFFFF", COLORS.panelTop, GLASS.layer);
  const descRatio = contrastOf(COLORS.desc, descBg);
  const titleRatio = contrastOf(COLORS.title, descBg);
  const captionBg = composite(card.item.accent, COLORS.tileBase, TILE_STYLE.tint);
  const captionRatio = contrastOf(COLORS.caption, captionBg);
  assert(descRatio >= 4.5, `${card.item.id}: description contrast ${descRatio.toFixed(2)}:1 is under 4.5:1`);
  assert(captionRatio >= 4.5, `${card.item.id}: caption contrast ${captionRatio.toFixed(2)}:1 is under 4.5:1`);
  assert(titleRatio >= 12, `${card.item.id}: title contrast ${titleRatio.toFixed(2)}:1 is too low`);
  return `description ${descRatio.toFixed(2)}:1, caption ${captionRatio.toFixed(2)}:1, title ${titleRatio.toFixed(2)}:1`;
}

function spiralPointCount(svg) {
  let count = 0;
  for (const group of svg.matchAll(/<g class="ce-galaxy-point"[^>]*>([\s\S]*?)<\/g>/g)) {
    count += (group[1].match(/<circle\b/g) || []).length;
  }
  count += (svg.match(/<circle class="ce-insight"/g) || []).length;
  return count;
}

function guardCard(card) {
  const checks = [
    ["allowlist", () => guardAllowlist(card)],
    ["no text animation", () => guardNoTextAnimation(card)],
    ["no claims", () => guardNoClaims(card)],
    ["clearance", () => guardClearance(card)],
    ["first frame", () => guardFirstFrame(card)],
    ["reduced motion", () => guardReducedMotion(card)],
    ["accent scope", () => guardAccent(card)],
    ["validity", () => guardValidity(card)],
    ["copy", () => guardCopy(card)],
    ["caption honesty", () => guardCaptionHonesty(card)],
    ["contrast", () => guardContrast(card)],
  ];
  const results = {};
  for (const [name, fn] of checks) results[name] = fn();
  return results;
}

// ── Preview page ────────────────────────────────────────────────────────────

function renderPreview(built) {
  const { cards } = built;
  const images = cards
    .map(
      (card) =>
        `<img src="./assets/exploring/${card.item.id}.svg" width="410" height="176" alt="${esc(`${card.item.id.slice(0, 2)}. ${card.item.title}. ${card.item.desc}`)}">`,
    )
    .join("\n");
  const widths = PREVIEW_WIDTHS.map(
    (width) => `<section class="preview">
  <h2>${width}px</h2>
  <div class="frames" style="width:${width}px;max-width:100%">
${images}
  </div>
</section>`,
  ).join("\n");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Currently Exploring — holographic cards preview</title>
<style>
  :root { color-scheme: dark; }
  body { margin: 0; padding: 24px; background: #0d1117; color: #e6edf3; font-family: system-ui, sans-serif; }
  h1 { font-size: 18px; }
  h2 { font-size: 13px; color: #8b949e; margin: 24px 0 8px; }
  .frames { display: flex; flex-wrap: wrap; justify-content: center; align-items: center; gap: 10px; margin: 0 auto; }
  .frames img { display: block; max-width: 100%; height: auto; }
  .light { margin-top: 32px; background: #ffffff; color: #1f2328; padding: 20px; border-radius: 8px; }
  .light h2 { color: #57606a; }
</style>
</head>
<body>
<h1>Currently Exploring — holographic instrument cards</h1>
${widths}
<div class="light">
<h2>Light page wrapper checks (cards keep their own dark surfaces)</h2>
<div class="frames" style="width:1000px;max-width:100%">${images}</div>
</div>
</body>
</html>`;
}

// ── Tests ───────────────────────────────────────────────────────────────────

const EXPECTED_COPY = [
  { id: "01-ai-ml", title: "AI / ML", desc: "Model building, evaluation, and applied experiments." },
  { id: "02-full-stack", title: "Full-Stack Development", desc: "Product flows, APIs, and interfaces that hold together." },
  { id: "03-data-science", title: "Data Science", desc: "EDA, feature work, and the stories hidden in datasets." },
  { id: "04-software-engineering", title: "Software Engineering", desc: "Architecture, clean boundaries, and maintainable systems." },
  { id: "05-astronomy", title: "Astronomy & Space Science", desc: "Astrophysics, exoplanets, and the search for life beyond Earth." },
];

const EXPECTED_CAPTIONS = {
  "01-ai-ml": "NODES 07 · EDGES 11",
  "02-full-stack": "LAYERS 03",
  "03-data-science": "REF M51 · 13h29m +47°11′",
  "04-software-engineering": "BOUNDS 04",
  "05-astronomy": "HD 209458 · 22h03m +18°53′",
};

const EXPECTED_README_BLOCK = `<p align="center">
  <img src="./assets/exploring/01-ai-ml.svg" width="410" alt="01. AI / ML. Model building, evaluation, and applied experiments.">
  <img src="./assets/exploring/02-full-stack.svg" width="410" alt="02. Full-Stack Development. Product flows, APIs, and interfaces that hold together.">
  <img src="./assets/exploring/03-data-science.svg" width="410" alt="03. Data Science. EDA, feature work, and the stories hidden in datasets.">
  <img src="./assets/exploring/04-software-engineering.svg" width="410" alt="04. Software Engineering. Architecture, clean boundaries, and maintainable systems.">
  <img src="./assets/exploring/05-astronomy.svg" width="410" alt="05. Astronomy & Space Science. Astrophysics, exoplanets, and the search for life beyond Earth.">
</p>`;

async function runTests() {
  const failures = [];
  const check = async (name, fn) => {
    try {
      const detail = await fn();
      console.log(`PASS  ${name}${detail ? ` — ${detail}` : ""}`);
    } catch (error) {
      failures.push(name);
      console.log(`FAIL  ${name} — ${error.message}`);
    }
  };
  const assertTest = (condition, message) => {
    if (!condition) throw new Error(message);
  };
  const throwsTest = async (fn, pattern, message) => {
    try {
      await fn();
    } catch (error) {
      if (!pattern.test(error.message)) throw new Error(`${message}: ${error.message}`);
      return error.message;
    }
    throw new Error(message);
  };

  const real = JSON.parse(readFileSync(DATA_FILE, "utf8"));
  const built = await build(real);
  const byId = Object.fromEntries(built.cards.map((card) => [card.item.id, card]));
  const styleOf = (result, id) => extractStyle(result.cards.find((card) => card.item.id === id).svg);
  const svgOf = (result, id) => result.cards.find((card) => card.item.id === id).svg;
  const scriptSource = readFileSync(fileURLToPath(import.meta.url), "utf8");

  await check("five plates — 410×176 glass plates with the new palette", () => {
    assertTest(built.cards.length === 5, `expected 5 cards, got ${built.cards.length}`);
    for (const card of built.cards) {
      assertTest(card.item.id === EXPECTED_COPY[card.index].id, `card ${card.index + 1} id`);
      assertTest(card.svg.includes('width="410" height="176" viewBox="0 0 410 176"'), `${card.item.id}: viewBox`);
      assertTest(card.svg.includes('class="ce-panel" x="0" y="0" width="410" height="176" rx="20" fill="url(#ce-panel-grad)"'), `${card.item.id}: panel gradient/radius`);
      assertTest(card.svg.includes('<stop offset="0" stop-color="#0D1424"/>') && card.svg.includes('<stop offset="1" stop-color="#070B14"/>'), `${card.item.id}: panel stops`);
      assertTest(card.svg.includes('class="ce-panel-border"') && card.svg.includes('stroke="#1B2740" stroke-width="1"'), `${card.item.id}: #1B2740 border`);
      assertTest(card.svg.includes('class="ce-glass"') && card.svg.includes('fill-opacity="0.04"'), `${card.item.id}: 4% glass layer`);
      assertTest(card.svg.includes('id="ce-glass-top"') && card.svg.includes('stop-opacity="0.14"') && card.svg.includes('class="ce-highlight"'), `${card.item.id}: 14% top edge highlight`);
      assertTest(card.svg.includes('class="ce-inner-stroke"') && card.svg.includes('stroke-opacity="0.03"'), `${card.item.id}: 3% inner stroke`);
      assertTest(!/<text\b[^>]*>\s*CH\s+0/.test(card.svg), `${card.item.id}: CH wording`);
    }
    assertTest(!existsSync(join(OUT_DIR, "header.svg")), "header.svg should be removed");
    assertTest(!existsSync(join(OUT_DIR, "nexus.svg")), "nexus.svg should be removed");
    assertTest(!new RegExp("draw" + "(?:Header|Nexus)\\b").test(scriptSource), "old header/nexus draw functions remain in script");
    assertTest(!new RegExp("FX_" + "(?:HEADER|NEXUS)").test(scriptSource), "old header/nexus flags remain in script");
    return "panel #0D1424→#070B14, 20px radius, #1B2740 border, glass 4%, highlight 14%, inner 3%; header/nexus removed";
  });

  await check("copy match — titles, descriptions and README block verbatim", () => {
    for (const card of built.cards) guardCopy(card);
    assertTest(real.items.length === EXPECTED_COPY.length, "data item count");
    real.items.forEach((item, index) => {
      assertTest(item.id === EXPECTED_COPY[index].id, `id ${index + 1}`);
      assertTest(item.title === EXPECTED_COPY[index].title, `title ${index + 1}`);
      assertTest(item.desc === EXPECTED_COPY[index].desc, `description ${index + 1}`);
    });
    const readme = readFileSync(join(ROOT, "README.md"), "utf8").replace(/\r\n/g, "\n");
    assertTest(readme.includes("## Currently Exploring"), "heading missing");
    assertTest(readme.includes("A living list of fields I'm spending time with — interests, not a claim of active projects."), "intro missing");
    assertTest(readme.includes(EXPECTED_README_BLOCK), "README exploring block does not match the five-card block");
    assertTest(!readme.includes("./assets/exploring/header.svg"), "header still referenced in README");
    assertTest(!readme.includes("./assets/exploring/nexus.svg"), "nexus still referenced in README");
    assertTest(!readme.includes("currently-exploring.svg"), "old single-card image still referenced");
    const afterBlock = readme.slice(readme.indexOf(EXPECTED_README_BLOCK) + EXPECTED_README_BLOCK.length);
    assertTest(afterBlock.trimStart().startsWith('<img src="assets/cosmic-divider.svg" width="100%" alt="" />'), "orbit divider should follow the cards");
    const afterDivider = afterBlock.slice(afterBlock.indexOf('/>') + 2);
    assertTest(afterDivider.trimStart().startsWith("## Featured Projects"), "Featured Projects should follow the divider");
    const divider = readFileSync(join(ROOT, "assets", "cosmic-divider.svg"), "utf8");
    assertTest(divider.includes("#202C40"), "orbit divider should use #202C40");
    return "five titles/descriptions verbatim; single five-card block, trailing orbit ornament restored";
  });

  await check("card layout — chip, tile, brackets, grid, caption and text positions", () => {
    for (const card of built.cards) {
      const svg = card.svg;
      const accent = card.item.accent;
      assertTest(svg.includes('class="ce-chip-pill" x="22" y="14" width="56" height="20" rx="10"'), `${card.item.id}: chip pill geometry`);
      assertTest(new RegExp(`<tspan class="ce-index-num">${card.item.id.slice(0, 2)}</tspan> / 05`).test(svg), `${card.item.id}: index chip text`);
      assertTest(new RegExp(`\\.ce-index-num \\{ fill: ${accent}; \\}`).test(svg), `${card.item.id}: accent index number`);
      assertTest(svg.includes('class="ce-tile-base" x="234" y="14" width="160" height="74" rx="14" fill="#0A0F1C"'), `${card.item.id}: tile base geometry`);
      assertTest(svg.includes(`class="ce-tile-tint" x="234" y="14" width="160" height="74" rx="14" fill="${accent}" fill-opacity="0.07"`), `${card.item.id}: 7% accent tint`);
      assertTest(svg.includes(`id="ce-bloom"`) && svg.includes(`stop-color="${accent}" stop-opacity="0.15"`), `${card.item.id}: 15% accent bloom`);
      assertTest(svg.includes('class="ce-tile-border" x="234.5" y="14.5" width="159" height="73" rx="13.5" fill="none" stroke="#FFFFFF" stroke-opacity="0.08" stroke-width="1"'), `${card.item.id}: 8% tile border`);
      assertTest(new RegExp(`class="ce-brackets" d="M239 25 V19 H245 M383 19 H389 V25 M239 77 V83 H245 M389 77 V83 H383"[^>]*stroke="${accent}" stroke-opacity="0.5"`).test(svg), `${card.item.id}: four 6px accent brackets at 50%`);
      assertTest(svg.includes('class="ce-grid"') && svg.includes('stroke="url(#ce-grid-fade)"') && svg.includes('clip-path="url(#ce-tile-clip)"'), `${card.item.id}: grid path`);
      const gridPath = /class="ce-grid" d="([^"]+)"/.exec(svg)?.[1] || "";
      const vLines = [...gridPath.matchAll(/M(\d+(?:\.\d+)?) 14 V65\.5/g)].map((m) => Number(m[1]));
      assertTest(vLines.length === 13, `${card.item.id}: grid vertical count ${vLines.length}`);
      assertTest(vLines.every((x, i) => i === 0 || x - vLines[i - 1] === 12), `${card.item.id}: 12px grid spacing`);
      assertTest(/id="ce-grid-fade"[^>]*x1="234"[^>]*x2="394"/.test(svg), `${card.item.id}: grid gradient direction`);
      assertTest(/id="ce-grid-fade"[\s\S]*?offset="0" stop-color="#3984FF" stop-opacity="0.015"[\s\S]*?offset="0.5" stop-color="#3984FF" stop-opacity="0.14"/.test(svg), `${card.item.id}: grid fades toward left edge at 14%`);
      assertTest(svg.includes('<text class="ce-title" x="24" y="114">') && /\.ce-title \{[^}]*font-size: 22px; font-weight: 600; fill: #E8EDF7/.test(svg), `${card.item.id}: title typography`);
      assertTest(/\.ce-desc \{[^}]*font-size: 14.5px; font-weight: 400; fill: #8A97AD/.test(svg), `${card.item.id}: description typography`);
      assertTest(svg.includes('y="138"') && svg.includes('y="158"'), `${card.item.id}: description baselines`);
      assertTest(/\.ce-index \{[^}]*font-size: 11px; font-weight: 500;[\s\S]*?fill: #7A8AA6/.test(svg), `${card.item.id}: chip typography`);
      assertTest(/\.ce-caption \{[^}]*JetBrains Mono[\s\S]*?font-size: 11px; font-weight: 500; fill: #7A8AA6/.test(svg), `${card.item.id}: caption 11px mono`);
      assertTest(svg.includes('class="ce-caption"') && svg.includes('transform="translate(314 82.5)'), `${card.item.id}: caption strip position`);
      assertTest(svg.includes('class="ce-ruler"'), `${card.item.id}: tick ruler`);
      assertTest(svg.includes('class="ce-caption-bg"'), `${card.item.id}: caption strip bottom 18px`);
    }
    return "exact geometry and typography for chip, tile, brackets, grid and caption strip";
  });

  await check("tiles — five distinct glyphs, captions and 05 radar", () => {
    const network = byId["01-ai-ml"];
    assertTest((network.svg.match(/class="ce-node"/g) || []).length === 7, "network nodes = 7");
    assertTest((network.svg.match(/class="ce-edge"/g) || []).length === 11, "network edges = 11");
    assertTest(network.caption === "NODES 07 · EDGES 11", "network caption");
    assertTest(network.svg.includes("ce-signal-a") && network.svg.includes("ce-run 7s linear infinite"), "network signal 7s");
    assertTest(network.svg.includes('class="ce-grid"'), "network over grid");

    const orbits = byId["02-full-stack"];
    assertTest((orbits.svg.match(/class="ce-orbit-ring"/g) || []).length === 3, "three orbit rings");
    assertTest((orbits.svg.match(/ce-orbit-dot/g) || []).length === 3, "three orbit dots");
    assertTest(orbits.caption === "LAYERS 03", "orbit caption");
    for (const speed of ["9s", "12s", "16s"]) {
      assertTest(orbits.svg.includes(`ce-run ${speed} linear`), `orbit dot ${speed}`);
    }

    const spiral = byId["03-data-science"];
    assertTest(spiralPointCount(spiral.svg) === 70 && spiral.glyphMeta.points === 70, "70 spiral points");
    assertTest(spiral.glyphMeta.insight && Number.isFinite(spiral.glyphMeta.insight.x), "spiral insight coordinate");
    assertTest(spiral.svg.includes('class="ce-insight-cross"') && spiral.svg.includes('class="ce-insight-leader"') && spiral.svg.includes('class="ce-insight-target"'), "spiral crosshair/leader/target");
    assertTest(/class="ce-insight" cx="[\d.]+" cy="[\d.]+" r="[\d.]+" fill="#9270FF"/.test(spiral.svg), "accent insight point");
    assertTest(/class="ce-insight-cross" d="[^"]+" fill="none" stroke="#9270FF"/.test(spiral.svg), "crosshair in accent");
    assertTest(spiral.caption === "REF M51 · 13h29m +47°11′", "M51 caption");
    assertTest(spiral.svg.includes("ce-spin 120s linear infinite"), "spiral 120s spin");
    assertTest(spiral.svg.includes('class="ce-glyph-clip" clip-path="url(#ce-tile-clip)"'), "spiral clipped to tile content area");
    assertTest(spiral.svg.includes("scale(0.8) translate(-314 -40)"), "spiral glyph frame scale");

    const boundary = byId["04-software-engineering"];
    assertTest((boundary.svg.match(/class="ce-boundary-node"/g) || []).length === 4, "four boundary nodes");
    assertTest(boundary.svg.includes("ce-boundary-square") && boundary.svg.includes("ce-boundary-ring"), "square + circle");
    assertTest(boundary.caption === "BOUNDS 04", "bounds caption");
    assertTest(boundary.svg.includes("ce-run 15s linear"), "boundary runner 15s");

    const transit = byId["05-astronomy"];
    assertTest((transit.svg.match(/class="ce-range-ring"/g) || []).length === 3, "three range rings");
    assertTest(transit.svg.includes("ce-glyph-star") && /M314 22 V54 M298 38 H330/.test(transit.svg), "diffraction-spike star");
    assertTest(transit.svg.includes('class="ce-sweep-wedge"') && transit.svg.includes('class="ce-sweep-arm"'), "radar sweep wedge");
    assertTest(/class="ce-sweep-anchor" cx="314" cy="38" r="20" fill="none" stroke="none"/.test(transit.svg), "invisible full-circle sweep anchor");
    const sweepGroup = /<g class="ce-sweep-rot">([\s\S]*?)<\/g>/.exec(transit.svg)?.[1] || "";
    assertTest(/ce-sweep-anchor/.test(sweepGroup) && /ce-sweep-wedge/.test(sweepGroup) && /ce-sweep-arm/.test(sweepGroup), "anchor and wedge in same group");
    assertTest(/class="ce-transit-curve" d="M246 60\.5 H296 C302 60\.5 304 63\.3 308 63\.3 H320 C324 63\.3 326 60\.5 332 60\.5 H382"/.test(transit.svg), "transit trace inside tile bottom");
    assertTest(transit.svg.includes("ce-transit-live") && transit.svg.includes("ce-run 8s linear infinite"), "transit marker 8s");
    assertTest(transit.svg.includes("@keyframes ce-dim"), "transit star dim keyframe");
    const peak = transit.glyphMeta.transit.peakPct;
    assertTest(transit.svg.includes(`${peak} { opacity: .55; }`), `transit dim peak ${peak}`);
    assertTest(parseFloat(peak) > 40 && parseFloat(peak) < 60, `unexpected transit dip position ${peak}`);
    assertTest(transit.caption === "HD 209458 · 22h03m +18°53′", "HD 209458 caption");
    for (const card of built.cards) {
      assertTest(card.caption === EXPECTED_CAPTIONS[card.item.id], `${card.item.id}: caption text`);
    }
    return "7-node/11-edge net, 3 orbits, spiral + crosshair, inscribed circle, radar rings/sweep/transit; captions exact";
  });

  await check("data — auto counts vs catalogue captions with source notes", async () => {
    for (const card of built.cards) guardCaptionHonesty(card);
    const expectedAuto = {
      "01-ai-ml": "auto",
      "02-full-stack": "auto",
      "03-data-science": "REF M51 · 13h29m +47°11′",
      "04-software-engineering": "auto",
      "05-astronomy": "HD 209458 · 22h03m +18°53′",
    };
    for (const item of real.items) {
      assertTest(item.caption === expectedAuto[item.id], `${item.id}: caption entry`);
      if (item.caption === "auto") {
        assertTest(/count|drawing/i.test(item.captionSource || ""), `${item.id}: auto source note`);
      } else {
        assertTest(/SIMBAD|NASA/i.test(item.captionSource || ""), `${item.id}: catalogue source note should cite SIMBAD/NASA`);
      }
    }
    const noAuto = structuredClone(real);
    noAuto.items[2].caption = "auto";
    await throwsTest(async () => buildRaw(noAuto), /no auto caption/, "auto on uncounted glyph was not rejected");
    const noSource = structuredClone(real);
    delete noSource.items[2].captionSource;
    await throwsTest(async () => buildRaw(noSource), /captionSource note/, "catalogue caption without source was not rejected");
    return "01/02/04 counts computed from drawing; M51 and HD 209458 captions stored with source notes";
  });

  await check("motion — stars, scan band, sweep and existing glyph timings", () => {
    const scanPeriods = new Set();
    const scanDelays = new Set();
    const starDelays = new Set();
    for (const card of built.cards) {
      assertTest(card.stars.length === 12, `${card.item.id}: star count`);
      const bright = card.stars.filter((star) => star.bright).length;
      assertTest(bright === 2 || bright === 3, `${card.item.id}: ${bright} brighter stars`);
      assertTest(card.stars.every((star) => star.r >= 0.6 && star.r <= 1.4), `${card.item.id}: star radius range`);
      const groups = new Set(card.stars.map((star) => star.group));
      assertTest(groups.size === 3 && groups.has(1) && groups.has(2) && groups.has(3), `${card.item.id}: twinkle groups`);
      for (let g = 1; g <= 3; g += 1) {
        const rule = new RegExp(`\\.ce-tw-${g} \\{ animation: ce-twinkle ([^ ]+) ease-in-out ([^ ]+) infinite; \\}`).exec(card.svg);
        assertTest(rule, `${card.item.id}: star group ${g} missing`);
        assertTest(rule[1] === STAR_PERIODS[g - 1], `${card.item.id}: star period ${rule[1]}`);
        if (g === 1) starDelays.add(rule[2]);
      }
      assertTest(card.svg.includes("50% { opacity: .35; }"), `${card.item.id}: twinkle range`);
      const scan = /\.ce-scan \{ transform: translateX\(160px\); \}\n\.ce-scan \{ animation: ce-scan ([^ ]+) linear ([^ ]+) infinite; \}/.exec(card.svg);
      assertTest(scan, `${card.item.id}: scan animation missing`);
      scanPeriods.add(scan[1]);
      scanDelays.add(scan[2]);
      const period = Number.parseFloat(scan[1]);
      assertTest(period >= 9 && period <= 13, `${card.item.id}: scan period ${scan[1]} outside 9–13s`);
      assertTest(/@keyframes ce-scan \{ 0% \{ transform: translateX\(0\); \} 38%, 100% \{ transform: translateX\(160px\); \} \}/.test(card.svg), `${card.item.id}: scan crosses then rests`);
      assertTest(card.svg.includes('class="ce-scan-clip" clip-path="url(#ce-tile-clip)"'), `${card.item.id}: scan clipped to tile content`);
      assertTest(card.svg.includes('id="ce-scan-grad"') && card.svg.includes('stop-opacity="0.10"'), `${card.item.id}: scan band gradient`);
      assertTest(
        card.item.glyph === "spiral"
          ? /class="ce-spin"/.test(card.svg)
          : /class="[^"]*\bce-run\b/.test(card.svg),
        `${card.item.id}: glyph motion marker missing`,
      );
    }
    assertTest(scanPeriods.size === 5 && scanDelays.size === 5, "scan must use distinct periods and delays per card");
    assertTest(starDelays.size === 5, "star delays must be staggered across cards");
    assertTest(byId["05-astronomy"].svg.includes(".ce-sweep-rot { transform-box: fill-box; transform-origin: center; }"), "sweep origin/anchor setup");
    assertTest(/\.ce-sweep-rot \{ animation: ce-sweep 8s linear infinite; \}/.test(byId["05-astronomy"].svg), "sweep 8s");
    assertTest(/@keyframes ce-sweep \{ to \{ transform: rotate\(360deg\); \} \}/.test(byId["05-astronomy"].svg), "sweep keyframes");
    assertTest(!/@keyframes ce-sweep/.test(byId["01-ai-ml"].svg), "sweep only on 05");
    for (const card of built.cards) {
      assertTest(!/<(?:filter|mask)\b/.test(card.svg) && !/feGaussianBlur/.test(card.svg), `${card.item.id}: blur filter or mask found`);
      assertTest(!/filter\s*:/.test(card.svg) && !/mask\s*:/.test(extractStyle(card.svg)), `${card.item.id}: CSS filter/mask found`);
    }
    return "stars 4/5.3/7s in 3 groups, scan 9–13s clipped + rest, sweep 8s with full-circle anchor; glyph timings kept";
  });

  await check("guards — allowlist, no text animation, reduced motion, first frame", async () => {
    for (const card of built.cards) {
      guardAllowlist(card);
      guardNoTextAnimation(card);
      guardReducedMotion(card);
      guardFirstFrame(card);
    }
    const base = built.cards[0];
    const rogueSelector = base.svg.replace(
      ".ce-tw-1 {",
      ".ex-rogue { animation: ce-twinkle 4s linear infinite; }\n.ce-tw-1 {",
    );
    await throwsTest(async () => guardAllowlist({ ...base, svg: rogueSelector }), /not a ce- class/, "allowlist did not reject a non-ce selector");
    const rogueKeyframe = base.svg.replace("@keyframes ce-run", "@keyframes ex-run");
    await throwsTest(async () => guardAllowlist({ ...base, svg: rogueKeyframe }), /keyframes ex-run/, "allowlist did not reject a non-ce keyframe");
    const smil = base.svg.replace("</svg>", '<animate attributeName="opacity" dur="1s"/></svg>');
    await throwsTest(async () => guardAllowlist({ ...base, svg: smil }), /SMIL/, "allowlist did not reject SMIL");
    const wrapped = base.svg.replace(/(<text class="ce-title"[^>]*>)/, '<g class="ce-tw-1">$1</g>').replace("</text>", "</text></g>");
    await throwsTest(async () => guardNoTextAnimation({ ...base, svg: wrapped }), /text element or ancestor/, "text guard did not catch an animated ancestor");
    const reducedBlock = /@media \(prefers-reduced-motion: reduce\) \{[^}]+\}/.exec(base.svg)?.[0] || "";
    assertTest(reducedBlock.length > 0, "reduced motion block missing");
    const missingReduced = base.svg.replace(reducedBlock, reducedBlock.replace(".ce-tw-1", ".ce-missing"));
    await throwsTest(async () => guardReducedMotion({ ...base, svg: missingReduced }), /does not stop \.ce-tw-1/, "reduced-motion guard did not catch a missing selector");
    const hidden = base.svg.replace(/(<circle class="ce-star[^>]*?)"\/>/, '$1" opacity="0"/>');
    await throwsTest(async () => guardFirstFrame({ ...base, svg: hidden }), /hidden shape|opacity/, "first-frame guard did not catch an opacity 0 shape");
    const hiddenKeyframe = base.svg.replace("0%, 100% { opacity: 1; }", "0%, 100% { opacity: 0; }");
    await throwsTest(async () => guardFirstFrame({ ...base, svg: hiddenKeyframe }), /starts at opacity 0/, "first-frame guard did not catch a hidden keyframe start");
    const hiddenSheet = base.svg.replace("</style>", "\n.ce-title { opacity: 0; }\n</style>");
    await throwsTest(async () => guardFirstFrame({ ...base, svg: hiddenSheet }), /hides content at frame zero/, "first-frame guard did not catch a hidden CSS rule");
    return "ce- allowlist, no text/ancestor animation, every animation stopped under reduced motion, visible at frame zero";
  });

  await check("clearance — ≥8px between tile/stars/decoration and text boxes", async () => {
    for (const card of built.cards) guardClearance(card);
    const base = built.cards[0];
    const starInTitle = structuredClone(base);
    starInTitle.stars[0] = { ...starInTitle.stars[0], x: starInTitle.titleBox.x + 5, y: starInTitle.titleBox.y + 5, r: 1 };
    await throwsTest(async () => guardClearance(starInTitle), /star is .*title/, "clearance guard did not catch a star near the title");
    const nearTile = structuredClone(base);
    nearTile.textBoxes[1] = { ...nearTile.textBoxes[1], x: 240, y: 90 };
    await throwsTest(async () => guardClearance(nearTile), /tile is .*title/, "clearance guard did not catch text near the tile");
    const nearGlyph = structuredClone(base);
    nearGlyph.glyphBounds = {
      ...nearGlyph.glyphBounds,
      y: nearGlyph.captionBox.y - nearGlyph.glyphBounds.h - 2,
    };
    await throwsTest(async () => guardClearance(nearGlyph), /glyph is .*caption/, "clearance guard did not catch glyph near caption");
    const starInCaption = structuredClone(base);
    starInCaption.stars[0] = { ...starInCaption.stars[0], x: starInCaption.captionBox.x + 5, y: starInCaption.captionBox.y + 4, r: 1 };
    await throwsTest(async () => guardClearance(starInCaption), /star is .*caption/, "clearance guard did not catch a star near the caption");
    return "chip, title, description, caption, tile, bloom, glyph and all stars clear each other by ≥8px";
  });

  await check("determinism, validity and size — byte-identical XML under 20 KB", async () => {
    const again = await buildRaw(real);
    assertTest(again.cards.length === built.cards.length, "card count changed on rebuild");
    built.cards.forEach((card, index) => {
      assertTest(card.svg === again.cards[index].svg, `${card.item.id}: rebuild differed`);
    });
    let total = 0;
    for (const card of built.cards) {
      guardValidity(card);
      total += Buffer.byteLength(card.svg, "utf8");
    }
    const broken = built.cards[0].svg.replace("</svg>", "");
    await throwsTest(async () => guardValidity({ ...built.cards[0], svg: broken }), /unclosed/, "validity guard did not catch unclosed XML");
    const bad = structuredClone(real);
    bad.items[2].desc = "Exploratory analysis, careful validation, clear charts, and the patient work of turning messy datasets into stories.";
    const message = await throwsTest(async () => buildRaw(bad), /item 03-data-science "Data Science".*needs 3 lines \(max 2\)/, "long description error was not clear");
    return `5 SVGs byte-identical, well-formed, ${(total / 1024).toFixed(1)} KB total; long copy rejected (${message})`;
  });

  await check("contrast — description and caption ≥4.5:1, title higher", () => {
    let worstDesc = Infinity;
    let worstCap = Infinity;
    let worstTitle = Infinity;
    for (const card of built.cards) {
      const detail = guardContrast(card);
      const match = /description ([\d.]+):1, caption ([\d.]+):1, title ([\d.]+):1/.exec(detail);
      assertTest(match, `${card.item.id}: contrast detail format`);
      worstDesc = Math.min(worstDesc, Number(match[1]));
      worstCap = Math.min(worstCap, Number(match[2]));
      worstTitle = Math.min(worstTitle, Number(match[3]));
    }
    assertTest(worstDesc >= 4.5, `description contrast ${worstDesc}`);
    assertTest(worstCap >= 4.5, `caption contrast ${worstCap}`);
    assertTest(worstTitle >= 12, `title contrast ${worstTitle}`);
    return `worst description ${worstDesc.toFixed(2)}:1, caption ${worstCap.toFixed(2)}:1, title ${worstTitle.toFixed(2)}:1`;
  });

  await check("no invented claims — active/status/expedition/mission/channel fail", async () => {
    for (const card of built.cards) guardNoClaims(card);
    for (const banned of ["Active", "status", "EXPEDITION 004", "Mission Complete", "channel"]) {
      const bad = { ...built.cards[0], svg: built.cards[0].svg.replace(">AI / ML<", `>${banned}<`) };
      const message = await throwsTest(async () => guardNoClaims(bad), /banned claim wording/, `no-claims guard missed "${banned}"`);
      assertTest(message.toLowerCase().includes(banned.toLowerCase()), `message should echo ${banned}`);
    }
    const badTitle = structuredClone(real);
    badTitle.items[0].title = "Active AI / ML";
    await throwsTest(async () => buildRaw(badTitle), /banned wording/, "data title with banned word was not rejected");
    const badCaption = structuredClone(real);
    badCaption.items[2].caption = "MISSION TARGET";
    await throwsTest(async () => buildRaw(badCaption), /banned wording/, "caption with banned word was not rejected");
    return "all five banned words rejected case-insensitively in SVG text, metadata and data";
  });

  await check("flags — FX_GLASS, FX_GRID, FX_SWEEP, FX_SCAN and glyph/stars/transit toggle independently", async () => {
    assertTest(
      [drawGlassPlate, drawChip, drawTile, drawGrid, drawBrackets, drawCaption, drawSweep, drawScanBand].every(
        (fn) => typeof fn === "function",
      ),
      "required draw helpers are missing",
    );
    const offGlass = await buildRaw(real, { fxGlass: false });
    const glassSvg = svgOf(offGlass, "01-ai-ml");
    assertTest(!/ce-glass\b|ce-highlight|ce-inner-stroke|ce-glass-top/.test(glassSvg), "FX_GLASS=false still renders glass layers");
    assertTest(glassSvg.includes("ce-panel-border") && /\.ce-tw-1 \{/.test(glassSvg), "FX_GLASS=false should keep border and star motion");

    const offGrid = await buildRaw(real, { fxGrid: false });
    const gridSvg = svgOf(offGrid, "01-ai-ml");
    assertTest(!gridSvg.includes('class="ce-grid"') && !gridSvg.includes("ce-grid-fade"), "FX_GRID=false still renders the grid");
    assertTest(gridSvg.includes('class="ce-tile-base"') && /\.ce-tw-1 \{/.test(gridSvg), "FX_GRID=false should keep tile and stars");

    const offSweep = await buildRaw(real, { fxSweep: false });
    const sweepSvg = svgOf(offSweep, "05-astronomy");
    assertTest(!/\.ce-sweep-rot\s*\{/.test(sweepSvg) && !/ce-sweep 8s/.test(sweepSvg) && !/@keyframes ce-sweep/.test(sweepSvg), "FX_SWEEP=false still animates the sweep");
    assertTest(sweepSvg.includes("ce-sweep-anchor") && sweepSvg.includes("ce-sweep-wedge"), "FX_SWEEP=false should keep the static wedge");
    assertTest(/\.ce-tw-1 \{/.test(sweepSvg), "FX_SWEEP=false should keep stars");

    const offScan = await buildRaw(real, { fxScan: false });
    const scanSvg = svgOf(offScan, "01-ai-ml");
    assertTest(!/ce-scan/.test(scanSvg), "FX_SCAN=false still renders scan band or CSS");
    assertTest(scanSvg.includes('class="ce-grid"') && /\.ce-tw-1 \{/.test(scanSvg), "FX_SCAN=false should keep grid and stars");

    const offGlyph = await buildRaw(real, { fxGlyph: false });
    const glyphNet = svgOf(offGlyph, "01-ai-ml");
    assertTest(!glyphNet.includes("ce-signal-a") && (glyphNet.match(/class="ce-node"/g) || []).length === 7 && (glyphNet.match(/class="ce-edge"/g) || []).length === 11, "FX_GLYPH=false network");
    assertTest(/\.ce-tw-1 \{/.test(glyphNet) && /\.ce-scan \{[^}]*animation: ce-scan/.test(glyphNet), "FX_GLYPH=false should keep stars and scan");
    const glyphOrbits = svgOf(offGlyph, "02-full-stack");
    assertTest(!/\.ce-orbit-[abc]\s*\{/.test(glyphOrbits) && !/ce-orbit-[abc]/.test(glyphOrbits), "FX_GLYPH=false still animates orbits");
    assertTest((glyphOrbits.match(/class="ce-orbit-ring"/g) || []).length === 3 && (glyphOrbits.match(/ce-orbit-dot/g) || []).length === 3, "FX_GLYPH=false orbit art");
    const glyphSpiral = svgOf(offGlyph, "03-data-science");
    assertTest(!glyphSpiral.includes("ce-spin") && !/\.ce-insight\s*\{/.test(glyphSpiral), "FX_GLYPH=false still animates spiral/insight");
    assertTest(spiralPointCount(glyphSpiral) === 70, "FX_GLYPH=false spiral points");
    const glyphBoundary = svgOf(offGlyph, "04-software-engineering");
    assertTest(!glyphBoundary.includes("ce-ring-live") && (glyphBoundary.match(/class="ce-boundary-node"/g) || []).length === 4, "FX_GLYPH=false boundary");
    const glyphTransit = svgOf(offGlyph, "05-astronomy");
    assertTest(/\.ce-transit-live \{/.test(glyphTransit) && /\.ce-sweep-rot \{ animation: ce-sweep 8s/.test(glyphTransit), "FX_GLYPH=false should keep transit/sweep");

    const offStars = await buildRaw(real, { fxStars: false });
    const starsSvg = svgOf(offStars, "01-ai-ml");
    assertTest(!/ce-tw-/.test(starsSvg), "FX_STARS=false still renders twinkle classes/rules");
    assertTest((starsSvg.match(/class="ce-star"/g) || []).length === 12, "FX_STARS=false static stars");
    assertTest(/\.ce-signal-a \{/.test(starsSvg), "FX_STARS=false should keep glyph motion");

    const offTransit = await buildRaw(real, { fxTransit: false });
    const transitSvg = svgOf(offTransit, "05-astronomy");
    assertTest(!/\.ce-transit-live\s*\{/.test(transitSvg) && !/\.ce-transit-star\s*\{/.test(transitSvg) && !/@keyframes ce-dim/.test(transitSvg), "FX_TRANSIT=false still animates transit");
    assertTest(transitSvg.includes('class="ce-transit-curve"') && transitSvg.includes('class="ce-glyph-star"'), "FX_TRANSIT=false static transit art");
    assertTest(/\.ce-tw-1 \{/.test(transitSvg), "FX_TRANSIT=false should keep stars");

    const allOff = await buildRaw(real, {
      fxGlyph: false,
      fxStars: false,
      fxTransit: false,
      fxGlass: false,
      fxGrid: false,
      fxSweep: false,
      fxScan: false,
    });
    for (const card of allOff.cards) {
      const style = extractStyle(card.svg);
      assertTest(!/animation\s*:/.test(style), `${card.item.id}: animation remained with all flags off`);
      assertTest(!/@keyframes/.test(card.svg), `${card.item.id}: keyframes remained with all flags off`);
      guardAllowlist(card);
      guardNoTextAnimation(card);
      guardFirstFrame(card);
      guardReducedMotion(card);
      guardNoClaims(card);
      guardCopy(card);
      guardCaptionHonesty(card);
      guardAccent(card);
      guardClearance(card);
      assertTest((card.svg.match(/class="ce-star"/g) || []).length === 12, `${card.item.id}: static stars missing`);
    }
    const staticChecks = [
      ["01-ai-ml", /class="ce-node"/g, 7],
      ["02-full-stack", /class="ce-orbit-ring"/g, 3],
      ["04-software-engineering", /class="ce-boundary-node"/g, 4],
      ["05-astronomy", /class="ce-range-ring"/g, 3],
    ];
    for (const [id, pattern, count] of staticChecks) {
      assertTest((svgOf(allOff, id).match(pattern) || []).length === count, `${id}: static art missing when all flags off`);
    }
    assertTest(spiralPointCount(svgOf(allOff, "03-data-science")) === 70, "03-data-science: static spiral points missing");
    assertTest(svgOf(allOff, "05-astronomy").includes("ce-sweep-wedge") && svgOf(allOff, "05-astronomy").includes("ce-sweep-anchor"), "static sweep wedge missing");
    return "all seven flags switch off independently while static art stays complete";
  });

  await check("fonts — OFL files kept, subsets embedded and glyph coverage enforced", async () => {
    for (const file of ["OFL-SpaceGrotesk.txt", "OFL-JetBrainsMono.txt", "SpaceGrotesk-VF.ttf", "JetBrainsMono-VF.ttf"]) {
      assertTest(existsSync(join(FONT_DIR, file)), `missing assets-src/fonts/${file}`);
    }
    for (const name of ["OFL-SpaceGrotesk.txt", "OFL-JetBrainsMono.txt"]) {
      const license = readFileSync(join(FONT_DIR, name), "utf8");
      assertTest(/SIL OPEN FONT LICENSE/i.test(license), `${name}: not an OFL license`);
    }
    let maxSpace = 0;
    let maxMono = 0;
    for (const card of built.cards) {
      assertTest((card.svg.match(/@font-face/g) || []).length === 2, `${card.item.id}: expected 2 embedded fonts`);
      assertTest(card.svg.includes('font-family: "Space Grotesk"') && card.svg.includes('font-family: "JetBrains Mono"'), `${card.item.id}: missing font face`);
      assertTest(card.svg.includes("data:font/woff2;base64,"), `${card.item.id}: fonts are not embedded`);
      maxSpace = Math.max(maxSpace, card.fonts.spaceBytes);
      maxMono = Math.max(maxMono, card.fonts.monoBytes);
      assertTest(card.fonts.spaceBytes < 10000 && card.fonts.monoBytes < 6000, `${card.item.id}: font subsets too large`);
    }
    const monoFont = await metricsFont("mono", 500);
    assertTest(missingGlyphs(monoFont, "°′·").length === 0, "mono font lacks caption glyphs ° ′ ·");
    assertTest(missingGlyphs(monoFont, "🙂").length === 1, "coverage helper failed to detect a missing glyph");
    const bad = structuredClone(real);
    bad.items[0].title = "AI 🙂 / ML";
    const message = await throwsTest(async () => buildRaw(bad), /font is missing glyph/, "build did not fail on a missing font glyph");
    assertTest(/U\+1F642/.test(message), "missing-glyph error should include the code point");
    return `space ≤ ${(maxSpace / 1024).toFixed(1)} KB, mono ≤ ${(maxMono / 1024).toFixed(1)} KB; ° ′ · covered; missing glyph fails build`;
  });

  await check("accent scope — accents only in index chip and tile glyph/tint/bloom/brackets", async () => {
    for (const card of built.cards) guardAccent(card);
    assertTest(byId["01-ai-ml"].item.accent === "#3984FF", "01 accent");
    assertTest(byId["02-full-stack"].item.accent === "#42D9FF", "02 accent");
    assertTest(byId["03-data-science"].item.accent === "#9270FF", "03 accent");
    assertTest(byId["04-software-engineering"].item.accent === "#B9A7FF", "04 accent");
    assertTest(byId["05-astronomy"].item.accent === "#FFC15E", "05 accent");
    const base = built.cards[0];
    const accent = base.item.accent;
    const badAttr = { ...base, svg: base.svg.replace('<text class="ce-title"', `<text class="ce-title" fill="${accent}"`) };
    await throwsTest(async () => guardAccent(badAttr), /accent used outside/, "accent guard missed accent on the title");
    const badCss = { ...base, svg: base.svg.replace("</style>", `\n.ce-bad { stroke: ${accent}; }\n</style>`) };
    await throwsTest(async () => guardAccent(badCss), /unexpected CSS rule/, "accent guard missed accent in an unrelated CSS rule");
    return "palette accents exact; accent bounded to index number, tile glyph/tint, bloom and brackets";
  });

  await check("preview — five cards only at 1000, 700 and 390px", () => {
    const html = renderPreview(built);
    for (const width of PREVIEW_WIDTHS) {
      assertTest(html.includes(`width:${width}px`), `missing ${width}px preview`);
    }
    for (const card of built.cards) {
      assertTest(html.includes(`./assets/exploring/${card.item.id}.svg`), `missing preview image ${card.item.id}`);
    }
    assertTest(!html.includes("header.svg") && !html.includes("nexus.svg"), "preview should only show the five cards");
    assertTest((html.match(/<img /g) || []).length === 20, "preview should show five cards in each of four frames (3 widths + light)");
    assertTest(html.includes('class="light"'), "light wrapper check missing");
    return "preview HTML contains the five cards at 1000, 700 and 390px plus a light wrapper";
  });

  if (failures.length > 0) {
    console.log(`\nFAIL  ${failures.length} check${failures.length === 1 ? "" : "s"} failed`);
    process.exitCode = 1;
  } else {
    console.log("\nPASS  all checks passed");
  }
}

if (TEST_MODE) {
  await runTests();
} else {
  try {
    const data = JSON.parse(readFileSync(DATA_FILE, "utf8"));
    const built = await build(data);
    mkdirSync(OUT_DIR, { recursive: true });
    for (const asset of built.cards) {
      const out = join(OUT_DIR, `${asset.item.id}.svg`);
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, asset.svg);
      console.log(
        `exploring: wrote assets/exploring/${asset.item.id}.svg ` +
          `(${(Buffer.byteLength(asset.svg, "utf8") / 1024).toFixed(1)} KB)`,
      );
    }
    if (PREVIEW_MODE) {
      writeFileSync(PREVIEW_FILE, renderPreview(built));
      console.log(`exploring: wrote exploring-preview.html (${PREVIEW_WIDTHS.join(", ")}px)`);
    }
  } catch (error) {
    console.error(`exploring: ${error.message}`);
    process.exitCode = 1;
  }
}








