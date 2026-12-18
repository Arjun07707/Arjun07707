import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import opentype from "opentype.js";
import subsetFont from "subset-font";

// ── Feature flags ───────────────────────────────────────────────────────────
// Edit these flags to turn one class of motion off at a time. The static
// art stays complete when motion is off.
const FX_GLYPH = true; // 01 signal, 02 orbit dots, 03 slow spiral, 04 ring runner
const FX_STARS = true; // background star twinkle
const FX_TRANSIT = true; // 05 light-curve marker and star dimming
const FX_HEADER = true; // header ruler scan band
const FX_RETICLE = true; // plate reticle tick breathing
const FX_TRACE = true; // 01-04 telemetry trace markers
const FX_NEXUS = true; // nexus constellation pulse
// ────────────────────────────────────────────────────────────────────────────

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const DATA_FILE = join(ROOT, "data", "exploring.json");
const FONT_DIR = join(ROOT, "assets-src", "fonts");
const OUT_DIR = join(ROOT, "assets", "exploring");
const PREVIEW_FILE = join(ROOT, "exploring-preview.html");

const SPACE_FONT = join(FONT_DIR, "SpaceGrotesk-VF.ttf");
const MONO_FONT = join(FONT_DIR, "JetBrainsMono-VF.ttf");

const VIEW = { w: 410, h: 176 };
const PANEL = { x: 5, y: 5, w: 400, h: 166, r: 10 };
const GLYPH_ZONE = { x: 305, y: 9, w: 84, h: 80 };
const GLYPH_CENTER = { x: GLYPH_ZONE.x + GLYPH_ZONE.w / 2, y: GLYPH_ZONE.y + GLYPH_ZONE.h / 2 };
const HEADER_VIEW = { w: 846, h: 48 };
const NEXUS_VIEW = { w: 846, h: 84 };
const TEXT = {
  x: 24,
  index: { x: 38, baseline: 29, size: 11, weight: 500, tracking: 1.2 },
  micro: { baseline: 103, size: 8, weight: 500, tracking: 0.35, right: 386 },
  title: { x: 24, baseline: 112, size: 22, weight: 600 },
  desc: { x: 24, baselines: [135, 155], size: 14.5, weight: 400, maxWidth: 362, maxLines: 2 },
};
const BRACKET = { x1: 16, y1: 30, x2: 16, y2: 16, x3: 30, y3: 16 };
const STARS = { count: 12, minR: 0.6, maxR: 1.4, clearance: 6 };
const SIZE_LIMIT = 20 * 1024;
const PREVIEW_WIDTHS = [1000, 700, 390];

const COLORS = {
  panel: "#070B14",
  border: "#1B2740",
  indexTotal: "#7A8AA6",
  title: "#E8EDF7",
  desc: "#8A97AD",
  starDim: "#3C4A66",
  starBright: "#B7C5DE",
};

const GLYPHS = new Set(["network", "orbits", "spiral", "boundary", "transit"]);
const TRACES = new Set(["pulse", "wave", "ripple", "step", "transit"]);
const GROUPS = {
  intelligence: { color: "#9270FF" },
  engineering: { color: "#42D9FF" },
  cosmos: { color: "#FFC15E" },
};
const EXPECTED_GROUPS = {
  "01-ai-ml": "intelligence",
  "02-full-stack": "engineering",
  "03-data-science": "intelligence",
  "04-software-engineering": "engineering",
  "05-astronomy": "cosmos",
};
const BANNED_CLAIMS = /active|expedition|status|mission complete/i;

// Card 01 uses the 4 / 5.3 / 7 s periods from the plan; the other plates shift
// them slightly so the five grids never pulse in unison.
const STAR_PERIODS = [
  ["4s", "5.3s", "7s"],
  ["4.2s", "5.5s", "7.3s"],
  ["4.4s", "5.7s", "7.6s"],
  ["4.6s", "5.9s", "7.9s"],
  ["4.8s", "6.1s", "8.2s"],
];
const STAR_DELAYS = [
  ["0s", "0.8s", "1.9s"],
  ["0.2s", "1.1s", "2.3s"],
  ["0.4s", "1.4s", "2.7s"],
  ["0.6s", "1.7s", "3.1s"],
  ["0.8s", "2s", "3.5s"],
];
const RETICLE_DELAYS = ["0s", "-1.1s", "-2.2s", "-3.3s", "-4.4s"];

const ARGS = process.argv.slice(2).filter((arg) => arg !== "--");
const TEST_MODE = ARGS.includes("--test");
const PREVIEW_MODE = ARGS.includes("--preview");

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
    const prefix = String(index + 1).padStart(2, "0");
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
    if (!Object.hasOwn(GROUPS, item.group || "")) {
      throw new Error(`${label}: group must be one of ${Object.keys(GROUPS).join(", ")}`);
    }
    if (
      typeof item.microLabel !== "string" ||
      !/^[A-Za-z0-9][A-Za-z0-9 .+·-]{1,23}$/.test(item.microLabel)
    ) {
      throw new Error(`${label}: microLabel must be a short catalogue designation`);
    }
    if (!TRACES.has(item.trace)) {
      throw new Error(`${label}: trace must be one of ${[...TRACES].join(", ")}`);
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

async function embeddedFonts(item) {
  const spaceText = [...new Set(`${item.title} ${item.desc}`)].join("");
  const indexText = `CH ${item.id.slice(0, 2)} / 05`;
  const monoText = [...new Set(`${indexText}${item.microLabel}`)].join("");
  const [spaceSubset, monoSubset] = await Promise.all([
    subsetFont(fontBuffers.space, spaceText, {
      targetFormat: "woff2",
      variationAxes: { wght: { min: 400, max: 600, default: 400 } },
      noHinting: true,
    }),
    subsetFont(fontBuffers.mono, monoText, {
      targetFormat: "woff2",
      variationAxes: { wght: 500 },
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

async function embeddedMonoFont(text) {
  const uniqueText = [...new Set(text)].join("");
  const monoSubset = await subsetFont(fontBuffers.mono, uniqueText, {
    targetFormat: "woff2",
    variationAxes: { wght: 500 },
    noHinting: true,
  });
  return { mono: monoSubset.toString("base64"), monoBytes: monoSubset.length };
}

function balancedWrap(text, font, size, maxWidth, maxLines, context) {
  const words = text.trim().split(/\s+/);
  const widthOf = (value) => font.getAdvanceWidth(value, size, { kerning: true });

  // First find the minimum line count with greedy wrapping. This makes the
  // "needs a third line" error independent of how evenly a line could break.
  const minimumLines = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (widthOf(candidate) <= maxWidth) {
      current = candidate;
      continue;
    }
    if (!current) {
      throw new Error(
        `${context}: the word "${word}" is wider than ${maxWidth}px at ${size}px`,
      );
    }
    minimumLines.push(current);
    current = word;
    if (widthOf(current) > maxWidth) {
      throw new Error(
        `${context}: the word "${word}" is wider than ${maxWidth}px at ${size}px`,
      );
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

  // For two lines, evaluate every legal break and pick the most even split.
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
      best = { lines: [first, second], score, imbalance, widths: [w1, w2] };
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

function transitCurve() {
  const high = 165.4;
  const low = 169.4;
  const segments = [
    { type: "line", from: [24, high], to: [212, high] },
    {
      type: "cubic",
      p0: [212, high],
      p1: [228, high],
      p2: [240, low],
      p3: [256, low],
    },
    { type: "line", from: [256, low], to: [270, low] },
    {
      type: "cubic",
      p0: [270, low],
      p1: [286, low],
      p2: [298, high],
      p3: [314, high],
    },
    { type: "line", from: [314, high], to: [386, high] },
  ];

  const lengths = [];
  const samples = [];
  for (const segment of segments) {
    let length = 0;
    let previous = segment.type === "line" ? segment.from : cubicPoint(segment.p0, segment.p1, segment.p2, segment.p3, 0);
    const count = segment.type === "line" ? 1 : 60;
    for (let i = 1; i <= count; i += 1) {
      const t = i / count;
      const point =
        segment.type === "line"
          ? [
              segment.from[0] + (segment.to[0] - segment.from[0]) * t,
              segment.from[1] + (segment.to[1] - segment.from[1]) * t,
            ]
          : cubicPoint(segment.p0, segment.p1, segment.p2, segment.p3, t);
      length += Math.hypot(point[0] - previous[0], point[1] - previous[1]);
      if (segment.type === "cubic") samples.push({ length: length, x: point[0], y: point[1] });
      previous = point;
    }
    lengths.push(length);
  }

  const total = lengths.reduce((sum, value) => sum + value, 0);
  const cum = [0, ...lengths.map((_, index) => lengths.slice(0, index + 1).reduce((a, b) => a + b, 0))];
  const atX = (x) => {
    // Find the closest sampled position along the curve to the dip centre x.
    let best = { length: 0, distance: Infinity };
    // Walk a dense polyline by sampling each segment again.
    let walked = 0;
    for (let s = 0; s < segments.length; s += 1) {
      const segment = segments[s];
      const count = segment.type === "line" ? 40 : 120;
      let previous = segment.type === "line" ? segment.from : cubicPoint(segment.p0, segment.p1, segment.p2, segment.p3, 0);
      for (let i = 1; i <= count; i += 1) {
        const t = i / count;
        const point =
          segment.type === "line"
            ? [segment.from[0] + (segment.to[0] - segment.from[0]) * t, segment.from[1] + (segment.to[1] - segment.from[1]) * t]
            : cubicPoint(segment.p0, segment.p1, segment.p2, segment.p3, t);
        const step = Math.hypot(point[0] - previous[0], point[1] - previous[1]);
        walked += step;
        const distance = Math.hypot(point[0] - x, point[1] - low);
        if (distance < best.distance) best = { length: walked, distance };
        previous = point;
      }
    }
    return best.length / total;
  };

  const peak = atX(263);
  const span = 0.055;
  const path =
    `M24 ${f(high)} H212 ` +
    `C228 ${f(high)} 240 ${f(low)} 256 ${f(low)} ` +
    `H270 ` +
    `C286 ${f(low)} 298 ${f(high)} 314 ${f(high)} ` +
    `H386`;
  return {
    path,
    curveBounds: { x: 24, y: high, w: 362, h: low - high },
    peakFraction: peak,
    startFraction: Math.max(0, peak - span),
    endFraction: Math.min(1, peak + span),
    totalLength: total,
    cum,
  };
}

// ── The five glyphs (all coordinates are absolute inside the 410×176 plate) ─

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
    .map(([x, y]) => `<circle class="ce-node" cx="${f(x)}" cy="${f(y)}" r="1.85" fill="${fx.accent}" fill-opacity="0.92"/>`)
    .join("\n");
  const signal = fx.glyph
    ? `\n<path class="ce-run ce-signal-a" d="M${f(nodes[0][0])} ${f(nodes[0][1])} L${f(nodes[1][0])} ${f(nodes[1][1])} L${f(nodes[2][0])} ${f(nodes[2][1])}" pathLength="1" fill="none" stroke="${fx.accent}" stroke-width="2.2" stroke-opacity="0.9"/>`
    : "";
  return {
    body: `<g class="ce-glyph" aria-hidden="true">
${lines}
${dots}${signal}
</g>`,
    meta: { nodes: nodes.length, edges: edges.length, signals: fx.glyph ? 1 : 0 },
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
    meta: { rings: orbits.length, dots: orbits.length },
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
    if (point.isInsight) {
      insight = `<circle class="ce-galaxy-point ce-insight" cx="${f(point.x)}" cy="${f(point.y)}" r="${f(point.r)}" fill="${fx.accent}"/>`;
      continue;
    }
    const opacity = Math.round(Math.min(0.9, Math.max(0.3, point.opacity)) * 10) / 10;
    if (!groups.has(opacity)) groups.set(opacity, []);
    groups
      .get(opacity)
      .push(
        `<circle class="ce-galaxy-point" cx="${f(point.x)}" cy="${f(point.y)}" r="${f(point.r)}"/>`,
      );
  }
  const circles = [
    ...[...groups.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(
        ([opacity, dots]) =>
          `<g fill="${fx.accent}" fill-opacity="${opacity.toFixed(1)}">\n${dots.join("\n")}\n</g>`,
      ),
    insight,
  ].join("\n");
  const spin = fx.glyph ? ' class="ce-spin"' : "";
  return {
    body: `<g class="ce-glyph" aria-hidden="true">
<g${spin}>
${circles}
</g>
</g>`,
    meta: { points: points.length, insight: 1 },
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
    .map(([x, y]) => `<circle class="ce-boundary-node" cx="${f(x)}" cy="${f(y)}" r="1.9" fill="${fx.accent}"/>`)
    .join("\n");
  const runner = `<path class="ce-run ce-ring-run${fx.glyph ? " ce-ring-live" : ""}" d="${circle}" pathLength="1" fill="none" stroke="${fx.accent}" stroke-width="2.8"/>`;
  return {
    body: `<g class="ce-glyph" aria-hidden="true">
<path class="ce-boundary-square" d="${square}" fill="none" stroke="${fx.accent}" stroke-width="1" stroke-opacity="0.42"/>
<path class="ce-boundary-ring" d="${circle}" fill="none" stroke="${fx.accent}" stroke-width="1" stroke-opacity="0.58"/>
${dots}
${runner}
</g>`,
    meta: { nodes: 4, square: 1, circle: 1 },
  };
}

function drawGlyphTransit(fx) {
  const { x: cx, y: cy } = GLYPH_CENTER;
  const curve = transitCurve();
  const starY = cy - 5;
  const star = `<g class="ce-glyph-star${fx.transit ? " ce-transit-star" : ""}">
<path d="M${f(cx)} ${f(starY - 23)} V${f(starY + 23)} M${f(cx - 23)} ${f(starY)} H${f(cx + 23)} M${f(cx - 12)} ${f(starY - 12)} L${f(cx + 12)} ${f(starY + 12)} M${f(cx - 12)} ${f(starY + 12)} L${f(cx + 12)} ${f(starY - 12)}" fill="none" stroke="${fx.accent}" stroke-width="1" stroke-opacity="0.72" stroke-linecap="round"/>
<circle cx="${f(cx)}" cy="${f(starY)}" r="3.6" fill="${fx.accent}"/>
</g>`;
  const marker = `<path class="ce-run ce-transit-run${fx.transit ? " ce-transit-live" : ""}" d="${curve.path}" pathLength="1" fill="none" stroke="${fx.accent}" stroke-width="2.6"/>`;
  const body = `<g class="ce-glyph" aria-hidden="true">
${star}
<path class="ce-transit-curve" d="${curve.path}" fill="none" stroke="${fx.accent}" stroke-width="1" stroke-opacity="0.48"/>
${marker}
</g>`;
  const pct = (value) => `${(value * 100).toFixed(1)}%`;
  return {
    body,
    meta: {
      curveBounds: curve.curveBounds,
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

// ── Mission Control instruments ─────────────────────────────────────────────

const RETICLE_BOUNDS = { x: 297.6, y: 8.6, w: 99, h: 79.8 };

const TRACE_SPECS = {
  pulse: {
    d: "M24 167.2 H138 L143 166.6 L148 167.2 L154 168.3 L160 165.4 L166 168.8 L172 167.2 H386",
    bounds: { x: 22.8, y: 164.2, w: 364.4, h: 5.8 },
    period: "11s",
    delay: "-1.4s",
  },
  wave: {
    d: "M24 167.2 Q69.25 164 114.5 167.2 T205 167.2 T295.5 167.2 T386 167.2",
    bounds: { x: 22.8, y: 164.4, w: 364.4, h: 5.6 },
    period: "12.5s",
    delay: "-3.7s",
  },
  ripple: {
    d: "M24 167.2 Q44 165.8 64 167.2 Q78 168.4 92 167.2 Q112 165.5 132 167.2 Q154 169 176 167.2 Q206 165.2 236 167.2 Q264 168.9 292 167.2 Q320 165.9 348 167.2 Q366 168 386 167.2",
    bounds: { x: 22.8, y: 164.7, w: 364.4, h: 5.2 },
    period: "14s",
    delay: "-6.1s",
  },
  step: {
    d: "M24 168 H128 V166 H288 V168 H386",
    bounds: { x: 22.8, y: 164.8, w: 364.4, h: 5.2 },
    period: "15.5s",
    delay: "-8.6s",
  },
};

function drawReticle() {
  return {
    html: `<g class="ce-reticle" aria-hidden="true">
<path class="ce-reticle-cross" d="M298 49 H396 M347 9 V88" fill="none" stroke="#7A8AA6" stroke-width=".75" stroke-opacity=".22"/>
<path class="ce-reticle-ticks" d="M341 13 H353 M341 84 H353 M303 43 V55 M391 43 V55" fill="none" stroke="#7A8AA6" stroke-width="1.1" stroke-linecap="round" stroke-opacity=".65"/>
</g>`,
    bounds: RETICLE_BOUNDS,
  };
}

function drawTrace(type) {
  const spec = TRACE_SPECS[type];
  if (!spec) return null;
  return {
    html: `<g class="ce-trace ce-trace-${type}" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
<path class="ce-trace-line" d="${spec.d}" stroke-width=".9" stroke-opacity=".45"/>
<path class="ce-run ce-trace-marker" d="${spec.d}" pathLength="1" stroke-width="2.2"/>
</g>`,
    bounds: spec.bounds,
    period: spec.period,
    delay: spec.delay,
  };
}

function drawGlassEdge() {
  return `<rect class="ce-glass-top" x="${PANEL.x}" y="${PANEL.y}" width="${PANEL.w}" height="${PANEL.h}" rx="${PANEL.r}" fill="url(#ce-glass-top)"/>
<rect class="ce-glass-edge" x="${PANEL.x + 1}" y="${PANEL.y + 1}" width="${PANEL.w - 2}" height="${PANEL.h - 2}" rx="${PANEL.r - 1}" fill="none" stroke="#FFFFFF" stroke-opacity=".08" stroke-width="1"/>`;
}

function drawBusTag(group) {
  const info = GROUPS[group];
  if (!info) throw new Error(`unknown group ${group}`);
  return `<rect class="ce-bus-tag" x="${PANEL.x}" y="18" width="3" height="140" rx="1.5" fill="${info.color}"/>`;
}

function drawHeader() {
  const minor = [];
  const major = [];
  for (let x = 18; x <= 834; x += 12) {
    if ((x - 18) % 60 === 0) major.push(`M${x} 38.5 V30.5`);
    else minor.push(`M${x} 38.5 V34.5`);
  }
  return `<g class="ce-header" aria-hidden="true">
<rect class="ce-header-panel" x="1" y="1" width="844" height="46" rx="8" fill="${COLORS.panel}" stroke="${COLORS.border}" stroke-width="1"/>
<line class="ce-header-rule" x1="18" y1="38.5" x2="834" y2="38.5" stroke="${COLORS.border}" stroke-width="1"/>
<path class="ce-ruler-minor" d="${minor.join(" ")}" fill="none" stroke="#263753" stroke-width="1"/>
<path class="ce-ruler-major" d="${major.join(" ")}" fill="none" stroke="#3C4A66" stroke-width="1"/>
<rect class="ce-header-scan" x="16" y="37.2" width="84" height="2.6" rx="1.3" fill="url(#ce-header-scan-grad)"/>
<text class="ce-header-label" x="20" y="23">MISSION CONTROL</text>
<text class="ce-header-label" x="826" y="23" text-anchor="end">5 CHANNELS</text>
</g>`;
}

function drawNexus(items) {
  const nodes = [
    [102, 38],
    [262.5, 27.5],
    [423, 24],
    [583.5, 27.5],
    [744, 38],
  ];
  const arc = "M102 38 Q423 10 744 38";
  const nodeMarkup = items
    .map((item, index) => {
      const [x, y] = nodes[index];
      const accent = item.accent.toUpperCase();
      const number = String(index + 1).padStart(2, "0");
      return `<g class="ce-nexus-node-group">
<circle class="ce-nexus-ring" cx="${f(x)}" cy="${f(y)}" r="8" fill="none" stroke="${accent}" stroke-width=".8" stroke-opacity=".32"/>
<circle class="ce-nexus-dot" cx="${f(x)}" cy="${f(y)}" r="4.5" fill="${accent}"/>
<text class="ce-nexus-node" x="${f(x)}" y="${f(y + 27)}" text-anchor="middle" fill="${accent}">${number}</text>
</g>`;
    })
    .join("\n");
  return `<g class="ce-nexus" aria-hidden="true">
<rect class="ce-nexus-panel" x="1" y="1" width="844" height="82" rx="8" fill="${COLORS.panel}" stroke="${COLORS.border}" stroke-width="1"/>
<path class="ce-nexus-arc" d="${arc}" fill="none" stroke="#7A8AA6" stroke-width="1" stroke-opacity=".35"/>
${nodeMarkup}
<path class="ce-run ce-nexus-pulse" d="${arc}" pathLength="1" fill="none" stroke="#E8EDF7" stroke-width="2.6" stroke-linecap="round"/>
<text class="ce-nexus-caption" x="423" y="76" text-anchor="middle">FIVE FIELDS · ONE SKY</text>
</g>`;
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

function makeStars(item, cardIndex, textBoxes, glyphMeta) {
  const seed = hash(`${item.id}|${item.title}|${item.accent}`);
  const random = mulberry32(seed);
  const brightCount = 2 + (seed % 2);
  const brightIndices = new Set();
  while (brightIndices.size < brightCount) {
    brightIndices.add(Math.floor(random() * STARS.count));
  }
  const cx = GLYPH_CENTER.x;
  const cy = GLYPH_CENTER.y;
  const stars = [];
  let attempts = 0;
  const insidePanel = PANEL;
  const curveBounds = glyphMeta.curveBounds;

  while (stars.length < STARS.count) {
    attempts += 1;
    if (attempts > 20000) {
      throw new Error(`${item.id} "${item.title}": could not place ${STARS.count} stars`);
    }
    const edge = 2.5;
    const x = insidePanel.x + edge + random() * (insidePanel.w - edge * 2);
    const y = insidePanel.y + edge + random() * (insidePanel.h - edge * 2);
    const r = STARS.minR + random() * (STARS.maxR - STARS.minR);
    const density = 0.005 + 0.995 * Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (2 * 48 * 48));
    if (random() > density) continue;

    if (x - r < insidePanel.x + 2 || x + r > insidePanel.x + insidePanel.w - 2) continue;
    if (y - r < insidePanel.y + 2 || y + r > insidePanel.y + insidePanel.h - 2) continue;
    const coreRadius = item.glyph === "boundary" ? 41 : 36;
    if (Math.hypot(x - cx, y - cy) < coreRadius + r) continue;
    if (
      curveBounds &&
      y + r > curveBounds.y - 3 &&
      y - r < curveBounds.y + curveBounds.h + 3
    ) {
      continue;
    }
    if (textBoxes.some((box) => distancePointRect(x, y, box) < STARS.clearance + r + 0.15)) continue;
    if (stars.some((star) => Math.hypot(star.x - x, star.y - y) < 3.2)) continue;

    stars.push({
      x: Number(x.toFixed(2)),
      y: Number(y.toFixed(2)),
      r: Number(r.toFixed(2)),
      bright: brightIndices.has(stars.length),
      group: (stars.length % 3) + 1,
    });
  }
  return { stars, periods: STAR_PERIODS[cardIndex], delays: STAR_DELAYS[cardIndex], seed };
}

// ── Card layout, CSS and markup ─────────────────────────────────────────────

function resolveFx(options = {}) {
  return {
    glyph: options.fxGlyph ?? FX_GLYPH,
    stars: options.fxStars ?? FX_STARS,
    transit: options.fxTransit ?? FX_TRANSIT,
    header: options.fxHeader ?? FX_HEADER,
    reticle: options.fxReticle ?? FX_RETICLE,
    trace: options.fxTrace ?? FX_TRACE,
    nexus: options.fxNexus ?? FX_NEXUS,
  };
}

function renderStyle(card, fx) {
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
    `.ce-index { font-family: "JetBrains Mono", "SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace; font-size: ${TEXT.index.size}px; font-weight: ${TEXT.index.weight}; letter-spacing: ${TEXT.index.tracking}px; fill: ${COLORS.indexTotal}; }`,
  );
  rules.push(`.ce-index-num { fill: ${card.item.accent}; }`);
  rules.push(
    `.ce-title { font-family: "Space Grotesk", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; font-size: ${TEXT.title.size}px; font-weight: ${TEXT.title.weight}; fill: ${COLORS.title}; }`,
  );
  rules.push(
    `.ce-desc { font-family: "Space Grotesk", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; font-size: ${TEXT.desc.size}px; font-weight: ${TEXT.desc.weight}; fill: ${COLORS.desc}; }`,
  );
  rules.push(
    `.ce-micro { font-family: "JetBrains Mono", "SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace; font-size: ${TEXT.micro.size}px; font-weight: ${TEXT.micro.weight}; letter-spacing: ${TEXT.micro.tracking}px; fill: ${COLORS.indexTotal}; }`,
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
  if (fx.reticle) {
    addKeyframe("ce-reticle-breathe", "0%, 100% { opacity: 1; } 50% { opacity: .6; }");
    addAnimation(
      ".ce-reticle-ticks",
      `ce-reticle-breathe 6s ease-in-out ${RETICLE_DELAYS[card.index]} infinite`,
    );
  }

  if (card.item.glyph === "network" && fx.glyph) {
    needsRun = true;
    addAnimation(".ce-signal-a", "ce-run 7s linear infinite");
  } else if (card.item.glyph === "orbits" && fx.glyph) {
    needsRun = true;
    addAnimation(".ce-orbit-a", "ce-run 9s linear -1s infinite");
    addAnimation(".ce-orbit-b", "ce-run 12s linear -4s infinite");
    addAnimation(".ce-orbit-c", "ce-run 16s linear -7s infinite");
  } else if (card.item.glyph === "spiral" && fx.glyph) {
    rules.push(
      `.ce-spin { transform-box: view-box; transform-origin: ${f(GLYPH_CENTER.x)}px ${f(GLYPH_CENTER.y)}px; animation: ce-spin 120s linear infinite; }`,
    );
    animated.push(".ce-spin");
    addAnimation(".ce-insight", "ce-twinkle 4.2s ease-in-out infinite");
    addKeyframe("ce-spin", "to { transform: rotate(360deg); }");
    addKeyframe("ce-twinkle", "0%, 100% { opacity: 1; } 50% { opacity: .35; }");
  } else if (card.item.glyph === "boundary" && fx.glyph) {
    needsRun = true;
    addAnimation(".ce-ring-live", "ce-run 15s linear -2s infinite");
  } else if (card.item.glyph === "transit" && fx.transit) {
    needsRun = true;
    addAnimation(".ce-transit-live", "ce-run 8s linear infinite");
    const transit = card.glyphMeta.transit;
    addAnimation(".ce-transit-star", "ce-dim 8s linear infinite");
    addKeyframe(
      "ce-dim",
      `0%, ${transit.startPct} { opacity: 1; } ${transit.peakPct} { opacity: .55; } ${transit.endPct}, 100% { opacity: 1; }`,
    );
  }

  if (fx.trace && card.item.trace !== "transit") {
    needsRun = true;
    addAnimation(
      ".ce-trace-marker",
      `ce-run ${card.traceMeta.period} linear ${card.traceMeta.delay} infinite`,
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

function renderDefs() {
  return `<defs>
<radialGradient id="ce-lift" gradientUnits="userSpaceOnUse" cx="${f(GLYPH_CENTER.x)}" cy="${f(GLYPH_CENTER.y)}" r="210">
<stop offset="0" stop-color="#13203A" stop-opacity="0.55"/>
<stop offset="0.55" stop-color="#101A2E" stop-opacity="0.25"/>
<stop offset="1" stop-color="${COLORS.panel}" stop-opacity="0"/>
</radialGradient>
<linearGradient id="ce-glass-top" x1="0" y1="0" x2="0" y2="1">
<stop offset="0" stop-color="#FFFFFF" stop-opacity="0.06"/>
<stop offset="0.35" stop-color="#FFFFFF" stop-opacity="0"/>
<stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/>
</linearGradient>
</defs>`;
}

function renderCardSvg(card, fx) {
  const { item } = card;
  const indexNumber = item.id.slice(0, 2);
  const lines = [];
  lines.push(`<?xml version="1.0" encoding="UTF-8"?>`);
  lines.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${VIEW.w}" height="${VIEW.h}" viewBox="0 0 ${VIEW.w} ${VIEW.h}" role="img" aria-labelledby="ce-title ce-desc">`,
  );
  lines.push(`<title id="ce-title">${esc(item.id)}. ${esc(item.title)}</title>`);
  lines.push(`<desc id="ce-desc">${esc(item.desc)}</desc>`);
  lines.push(renderDefs());
  lines.push(renderStyle(card, fx));
  lines.push(
    `<rect class="ce-panel" x="${PANEL.x}" y="${PANEL.y}" width="${PANEL.w}" height="${PANEL.h}" rx="${PANEL.r}" fill="${COLORS.panel}"/>`,
  );
  lines.push(
    `<rect class="ce-panel-lift" x="${PANEL.x}" y="${PANEL.y}" width="${PANEL.w}" height="${PANEL.h}" rx="${PANEL.r}" fill="url(#ce-lift)"/>`,
  );
  lines.push(drawGlassEdge());
  lines.push(
    `<rect class="ce-panel-border" x="${PANEL.x}" y="${PANEL.y}" width="${PANEL.w}" height="${PANEL.h}" rx="${PANEL.r}" fill="none" stroke="${COLORS.border}" stroke-width="1"/>`,
  );
  lines.push(drawBusTag(item.group));
  lines.push(card.reticleMeta.html);
  lines.push(renderStars(card, fx));
  lines.push(card.glyph.html);
  if (card.traceMeta && card.traceMeta.html) lines.push(card.traceMeta.html);
  lines.push(
    `<path class="ce-bracket" d="M${BRACKET.x1} ${BRACKET.y1} V${BRACKET.y2} H${BRACKET.x3}" fill="none" stroke="${item.accent}" stroke-width="1.2"/>`,
  );
  lines.push(
    `<text class="ce-index" x="${TEXT.index.x}" y="${TEXT.index.baseline}"><tspan class="ce-index-num">CH ${indexNumber} / 05</tspan></text>`,
  );
  lines.push(
    `<text class="ce-micro" x="${f(card.microX)}" y="${TEXT.micro.baseline}">${esc(item.microLabel)}</text>`,
  );
  lines.push(
    `<text class="ce-title" x="${TEXT.title.x}" y="${TEXT.title.baseline}">${esc(item.title)}</text>`,
  );
  card.descLines.forEach((line, lineIndex) => {
    lines.push(
      `<text class="ce-desc" x="${TEXT.desc.x}" y="${TEXT.desc.baselines[lineIndex]}">${esc(line)}</text>`,
    );
  });
  lines.push(`</svg>`);
  return lines.join("\n");
}

function renderHeaderStyle(fonts, fx) {
  const rules = [
    `@font-face { font-family: "JetBrains Mono"; font-style: normal; font-weight: 500; font-display: block; src: url("data:font/woff2;base64,${fonts.mono}") format("woff2"); }`,
    `.ce-header-label { font-family: "JetBrains Mono", "SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace; font-size: 22px; font-weight: 500; letter-spacing: 2.4px; fill: ${COLORS.indexTotal}; }`,
  ];
  if (fx.header) {
    rules.push(
      `.ce-header-scan { animation: ce-header-scan 10s linear infinite; }`,
      `@keyframes ce-header-scan { 0% { transform: translateX(0); } 40%, 100% { transform: translateX(744px); } }`,
      `@media (prefers-reduced-motion: reduce) { .ce-header-scan { animation: none; } }`,
    );
  }
  return `<style>\n${rules.join("\n")}\n</style>`;
}

function renderNexusStyle(fonts, fx) {
  const rules = [
    `@font-face { font-family: "JetBrains Mono"; font-style: normal; font-weight: 500; font-display: block; src: url("data:font/woff2;base64,${fonts.mono}") format("woff2"); }`,
    `.ce-nexus-caption { font-family: "JetBrains Mono", "SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace; font-size: 22px; font-weight: 500; letter-spacing: 1.2px; fill: ${COLORS.title}; }`,
    `.ce-nexus-node { font-family: "JetBrains Mono", "SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace; font-size: 22px; font-weight: 500; }`,
    `.ce-run { stroke-dasharray: .002 .998; stroke-linecap: round; }`,
  ];
  if (fx.nexus) {
    rules.push(
      `.ce-nexus-pulse { animation: ce-run 14s linear -2.8s infinite; }`,
      `@keyframes ce-run { to { stroke-dashoffset: -1; } }`,
      `@media (prefers-reduced-motion: reduce) { .ce-nexus-pulse { animation: none; } }`,
    );
  }
  return `<style>\n${rules.join("\n")}\n</style>`;
}

async function buildHeader(fx) {
  const fonts = await embeddedMonoFont("MISSION CONTROL5 CHANNELS");
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${HEADER_VIEW.w}" height="${HEADER_VIEW.h}" viewBox="0 0 ${HEADER_VIEW.w} ${HEADER_VIEW.h}" role="img" aria-labelledby="ce-header-title">
<title id="ce-header-title">Mission control. 5 channels.</title>
<defs>
<linearGradient id="ce-header-scan-grad" x1="0" y1="0" x2="1" y2="0">
<stop offset="0" stop-color="#B7C5DE" stop-opacity="0"/>
<stop offset="0.5" stop-color="#B7C5DE" stop-opacity="0.55"/>
<stop offset="1" stop-color="#B7C5DE" stop-opacity="0"/>
</linearGradient>
</defs>
${renderHeaderStyle(fonts, fx)}
${drawHeader()}
</svg>`;
  return { item: { id: "header" }, svg, fonts, fx };
}

async function buildNexus(items, fx) {
  const caption = "FIVE FIELDS · ONE SKY";
  const numbers = items.map((_, index) => String(index + 1).padStart(2, "0")).join("");
  const fonts = await embeddedMonoFont(`${caption}${numbers}`);
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${NEXUS_VIEW.w}" height="${NEXUS_VIEW.h}" viewBox="0 0 ${NEXUS_VIEW.w} ${NEXUS_VIEW.h}" role="img" aria-labelledby="ce-nexus-title">
<title id="ce-nexus-title">Five fields, one sky.</title>
${renderNexusStyle(fonts, fx)}
${drawNexus(items)}
</svg>`;
  return { item: { id: "nexus" }, svg, fonts, fx, items };
}

async function buildRaw(data, options = {}) {
  validateData(data);
  const fx = resolveFx(options);
  const cards = [];

  for (let index = 0; index < data.items.length; index += 1) {
    const item = { ...data.items[index], accent: data.items[index].accent.toUpperCase() };
    const spaceTitle = await metricsFont("space", TEXT.title.weight);
    const spaceDesc = await metricsFont("space", TEXT.desc.weight);
    const monoIndex = await metricsFont("mono", TEXT.index.weight);
    const fonts = await embeddedFonts(item);

    const descLines = balancedWrap(
      item.desc,
      spaceDesc,
      TEXT.desc.size,
      TEXT.desc.maxWidth,
      TEXT.desc.maxLines,
      `item ${item.id} "${item.title}"`,
    );
    if (descLines.length > TEXT.desc.maxLines) {
      throw new Error(`item ${item.id} "${item.title}": too many description lines`);
    }

    const indexText = `CH ${item.id.slice(0, 2)} / 05`;
    const indexBox = textBox(monoIndex, indexText, TEXT.index.x, TEXT.index.baseline, TEXT.index.size, TEXT.index.tracking);
    const titleBox = textBox(spaceTitle, item.title, TEXT.title.x, TEXT.title.baseline, TEXT.title.size);
    const descBoxes = descLines.map((line, lineIndex) =>
      textBox(spaceDesc, line, TEXT.desc.x, TEXT.desc.baselines[lineIndex], TEXT.desc.size),
    );
    const microAdvance =
      monoIndex.getAdvanceWidth(item.microLabel, TEXT.micro.size, { kerning: true }) +
      TEXT.micro.tracking * [...item.microLabel].length;
    const microX = TEXT.micro.right - microAdvance;
    const microBox = textBox(
      monoIndex,
      item.microLabel,
      microX,
      TEXT.micro.baseline,
      TEXT.micro.size,
      TEXT.micro.tracking,
    );

    const card = {
      index,
      item,
      fonts,
      descLines,
      microX,
      indexBox,
      microBox,
      titleBox,
      descBoxes,
      textBoxes: [indexBox, titleBox, ...descBoxes, microBox],
      fx,
      starPeriods: STAR_PERIODS[index],
      starDelays: STAR_DELAYS[index],
    };

    const glyphFx = { glyph: fx.glyph, transit: fx.transit, accent: item.accent };
    const seed = hash(`${item.id}|${item.glyph}`);
    let glyph;
    switch (item.glyph) {
      case "network":
        glyph = drawGlyphNetwork(glyphFx);
        break;
      case "orbits":
        glyph = drawGlyphOrbits(glyphFx);
        break;
      case "spiral":
        glyph = drawGlyphSpiral(glyphFx, seed);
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
    card.glyphMeta = glyph.meta;
    card.glyph = { html: glyph.body, meta: glyph.meta };
    card.reticleMeta = drawReticle();
    if (item.trace === "transit") {
      const c = card.glyphMeta.curveBounds;
      if (!c) throw new Error(`item ${item.id}: transit trace needs a light curve`);
      card.traceMeta = {
        html: "",
        bounds: { x: c.x - 1.3, y: c.y - 1.3, w: c.w + 2.6, h: c.h + 2.6 },
        period: "8s",
        delay: "0s",
      };
    } else {
      card.traceMeta = drawTrace(item.trace);
      if (!card.traceMeta) throw new Error(`item ${item.id}: unknown trace ${item.trace}`);
    }

    const field = makeStars(item, index, card.textBoxes, card.glyphMeta);
    card.stars = field.stars;
    card.starMeta = field;

    card.svg = renderCardSvg(card, fx);
    cards.push(card);
  }

  const header = await buildHeader(fx);
  const nexus = await buildNexus(cards.map((card) => card.item), fx);
  return { cards, header, nexus, fx };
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
  const boxes = card.textBoxes.map((box, index) => ({
    label: ["index", "title", ...card.descLines.map((_, line) => `description line ${line + 1}`), "micro-label"][index],
    ...box,
  }));
  for (const box of boxes) {
    assert(
      box.x >= PANEL.x && box.y >= PANEL.y && box.x + box.w <= PANEL.x + PANEL.w && box.y + box.h <= PANEL.y + PANEL.h,
      `${card.item.id}: ${box.label} leaves the panel`,
    );
    const gap = distanceRectRect(box, GLYPH_ZONE);
    assert(gap >= STARS.clearance - 0.001, `${card.item.id}: ${box.label} is only ${gap.toFixed(2)}px from the glyph zone`);
  }
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      assert(!rectIntersects(boxes[i], boxes[j]), `${card.item.id}: ${boxes[i].label} overlaps ${boxes[j].label}`);
    }
  }
  for (const star of card.stars) {
    for (const box of boxes) {
      const gap = distancePointRect(star.x, star.y, box) - star.r;
      assert(
        gap >= STARS.clearance - 0.001,
        `${card.item.id}: a star is ${gap.toFixed(2)}px from ${box.label}`,
      );
    }
    assert(
      star.x - star.r >= PANEL.x && star.x + star.r <= PANEL.x + PANEL.w && star.y - star.r >= PANEL.y && star.y + star.r <= PANEL.y + PANEL.h,
      `${card.item.id}: a star leaves the panel`,
    );
  }
  for (const box of boxes) {
    const reticleGap = distanceRectRect(box, card.reticleMeta.bounds);
    assert(
      reticleGap >= STARS.clearance - 0.001,
      `${card.item.id}: reticle is ${reticleGap.toFixed(2)}px from ${box.label}`,
    );
    const traceGap = distanceRectRect(box, card.traceMeta.bounds);
    assert(
      traceGap >= STARS.clearance - 0.001,
      `${card.item.id}: trace is ${traceGap.toFixed(2)}px from ${box.label}`,
    );
  }
  const traceBounds = card.traceMeta.bounds;
  assert(
    traceBounds.x >= PANEL.x && traceBounds.x + traceBounds.w <= PANEL.x + PANEL.w &&
      traceBounds.y >= PANEL.y && traceBounds.y + traceBounds.h <= PANEL.y + PANEL.h,
    `${card.item.id}: telemetry trace leaves the panel`,
  );
  return `${boxes.length} text boxes clear of glyph, reticle, trace and ${card.stars.length} stars by ≥${STARS.clearance}px`;
}

function guardFirstFrame(card, minText = 3) {
  const svg = card.svg;
  for (const match of svg.matchAll(/\s(?:opacity|fill-opacity|stroke-opacity)="([^"]+)"/g)) {
    const value = Number.parseFloat(match[1]);
    assert(Number.isFinite(value) && value > 0, `${card.item.id}: found a hidden shape at frame zero (${match[1]})`);
  }
  assert(!/\svisibility="hidden"/i.test(svg), `${card.item.id}: found visibility="hidden"`);
  assert(!/\sdisplay="none"/i.test(svg), `${card.item.id}: found display="none"`);
  assert(!/style="[^"]*(?:opacity|visibility|display)\s*:\s*(?:0|hidden|none)/i.test(svg), `${card.item.id}: inline hidden style`);
  const parsed = activeAnimations(extractStyle(svg));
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
    const paintsAccent = [...attrs.matchAll(/\s(?:fill|stroke|stop-color)="(#[0-9A-Fa-f]{6})"/g)].some(
      (entry) => entry[1].toLowerCase() === accent,
    );
    if (paintsAccent && name !== "style") {
      const insideGlyph = stack.some((entry) => entry.classes.includes("ce-glyph")) || classes.includes("ce-glyph");
      const insideTrace = stack.some((entry) => entry.classes.includes("ce-trace")) || classes.includes("ce-trace");
      const allowed =
        insideGlyph ||
        insideTrace ||
        classes.includes("ce-bus-tag") ||
        classes.includes("ce-bracket") ||
        classes.includes("ce-index-num");
      assert(allowed, `${card.item.id}: accent used outside index/glyph/bracket/trace/bus tag on <${rawName}>`);
    }
    if (!selfClose) stack.push({ name, classes });
  }
  return "accent appears only in the index, corner bracket, glyph, trace and bus tag";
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
  assert(index && index.value === `CH ${card.item.id.slice(0, 2)} / 05`, `${card.item.id}: channel code mismatch`);
  const micro = texts.find((entry) => /class="ce-micro"/.test(entry.attrs));
  assert(micro && micro.value === card.item.microLabel, `${card.item.id}: micro-label mismatch`);
  return "title, description, channel code and micro-label match verbatim";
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
  return "no active, expedition, status or mission complete wording";
}

function minEffectiveTextSize(svg, viewport = 390) {
  const sizes = [];
  const css = extractStyle(svg);
  for (const match of css.matchAll(/font-size\s*:\s*([\d.]+)px/g)) {
    sizes.push(Number.parseFloat(match[1]));
  }
  assert(sizes.length > 0, "no CSS font-size declarations found");
  return Math.min(...sizes) * (viewport / 846);
}

function guardHeader(asset) {
  const svg = asset.svg;
  assert(svg.includes('width="846" height="48" viewBox="0 0 846 48"'), "header must be 846×48");
  const text = svgVisibleText(svg);
  assert(text.includes("MISSION CONTROL"), "missing MISSION CONTROL label");
  assert(text.includes("5 CHANNELS"), "missing 5 CHANNELS label");
  const css = extractStyle(svg);
  assert(/\.ce-header-label\s*\{[^}]*font-size:\s*22px/.test(css), "header label must be 22px");
  assert(/\.ce-header-label\s*\{[^}]*fill:\s*#7A8AA6/i.test(css), "header label must be #7A8AA6");
  assert(/\.ce-header-label\s*\{[^}]*letter-spacing:\s*[\d.]+px/.test(css), "header label must be letter-spaced");
  assert(/\.ce-header-label\s*\{[^}]*JetBrains Mono/.test(css), "header label must be mono");
  const minorD = /class="ce-ruler-minor" d="([^"]+)"/.exec(svg)?.[1] || "";
  const majorD = /class="ce-ruler-major" d="([^"]+)"/.exec(svg)?.[1] || "";
  const parseTicks = (d) =>
    [...d.matchAll(/M(\d+(?:\.\d+)?) 38\.5 V([\d.]+)/g)].map((m) => ({
      x: Number.parseFloat(m[1]),
      top: Number.parseFloat(m[2]),
    }));
  const minor = parseTicks(minorD);
  const major = parseTicks(majorD);
  const allX = [...minor, ...major].map((t) => t.x).sort((a, b) => a - b);
  assert(allX.length > 2, "header ruler has no ticks");
  for (let i = 1; i < allX.length; i += 1) {
    assert(Math.abs(allX[i] - allX[i - 1] - 12) < 1e-6, "ruler ticks must be spaced every 12px");
  }
  assert(major.length > 1, "header ruler needs taller ticks");
  for (let i = 1; i < major.length; i += 1) {
    assert(Math.abs(major[i].x - major[i - 1].x - 60) < 1e-6, "taller ticks must be spaced every 60px");
  }
  assert(major.every((t) => t.top === 30.5) && minor.every((t) => t.top === 34.5), "tick heights");
  if (asset.fx.header) {
    assert(/ce-header-scan 10s linear infinite/.test(css), "header scan 10s animation missing");
    assert(/@keyframes ce-header-scan/.test(css), "header scan keyframes missing");
  } else {
    assert(!/animation\s*:/.test(css) && !/@keyframes/.test(css), "FX_HEADER=false still animates");
  }
  const effective = minEffectiveTextSize(svg);
  assert(effective >= 9, `header labels only ${effective.toFixed(2)}px effective at 390px`);
  assert(minEffectiveTextSize(svg, 358) >= 9, "header labels too small with 16px mobile gutters");
  return `846×48 ruler, ${allX.length} ticks, ${effective.toFixed(2)}px effective on phone`;
}

function guardNexus(asset) {
  const svg = asset.svg;
  assert(svg.includes('width="846" height="84" viewBox="0 0 846 84"'), "nexus must be 846×84");
  const css = extractStyle(svg);
  assert((svg.match(/class="ce-nexus-node-group"/g) || []).length === 5, "nexus needs 5 nodes");
  const text = svgVisibleText(svg);
  assert(text.includes("FIVE FIELDS · ONE SKY"), "nexus caption missing");
  for (let i = 1; i <= 5; i += 1) {
    assert(text.includes(String(i).padStart(2, "0")), `nexus node ${i} missing number`);
  }
  assert(/\.ce-nexus-caption\s*\{[^}]*font-size:\s*22px/.test(css), "nexus caption size");
  assert(/\.ce-nexus-node\s*\{[^}]*font-size:\s*22px/.test(css), "nexus node label size");
  assert(/class="ce-nexus-arc" d="M102 38 Q423 10 744 38"/.test(svg), "nexus arc hairline missing");
  assert(/class="ce-run ce-nexus-pulse"[^>]*pathLength="1"/.test(svg), "nexus round-cap pulse missing");
  asset.items.forEach((item, index) => {
    const accent = item.accent.toUpperCase();
    assert(svg.includes(`class="ce-nexus-dot" cx="${[102, 262.5, 423, 583.5, 744][index]}" cy="${[38, 27.5, 24, 27.5, 38][index]}" r="4.5" fill="${accent}"`), `nexus node ${index + 1} accent`);
  });
  if (asset.fx.nexus) {
    assert(/ce-nexus-pulse\s*\{\s*animation:\s*ce-run 14s linear/.test(css), "nexus pulse 14s missing");
    assert(/@keyframes ce-run/.test(css), "nexus pulse keyframes missing");
  } else {
    assert(!/animation\s*:/.test(css) && !/@keyframes/.test(css), "FX_NEXUS=false still animates");
  }
  const effective = minEffectiveTextSize(svg);
  assert(effective >= 9, `nexus labels only ${effective.toFixed(2)}px effective at 390px`);
  assert(minEffectiveTextSize(svg, 358) >= 9, "nexus labels too small with 16px mobile gutters");
  return `846×84, 5 accent nodes, ${effective.toFixed(2)}px effective on phone`;
}

function guardContrast(card) {
  const lift = composite("#13203A", COLORS.panel, 0.55);
  const descWorst = Math.min(contrastOf(COLORS.desc, COLORS.panel), contrastOf(COLORS.desc, lift));
  const titleWorst = Math.min(contrastOf(COLORS.title, COLORS.panel), contrastOf(COLORS.title, lift));
  assert(descWorst >= 5.8, `${card.item.id}: description contrast ${descWorst.toFixed(2)}:1 is under 6:1-ish`);
  assert(titleWorst >= 12, `${card.item.id}: title contrast ${titleWorst.toFixed(2)}:1 is too low`);
  return `description ${descWorst.toFixed(2)}:1, title ${titleWorst.toFixed(2)}:1`;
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
    ["contrast", () => guardContrast(card)],
  ];
  const results = {};
  for (const [name, fn] of checks) results[name] = fn();
  return results;
}

function guardStandalone(asset, minText) {
  const checks = [
    ["allowlist", () => guardAllowlist(asset)],
    ["no text animation", () => guardNoTextAnimation(asset)],
    ["no claims", () => guardNoClaims(asset)],
    ["first frame", () => guardFirstFrame(asset, minText)],
    ["reduced motion", () => guardReducedMotion(asset)],
    ["validity", () => guardValidity(asset)],
  ];
  const results = {};
  for (const [name, fn] of checks) results[name] = fn();
  return results;
}

async function build(data, options = {}) {
  const built = await buildRaw(data, options);
  for (const card of built.cards) guardCard(card);
  guardStandalone(built.header, 2);
  guardHeader(built.header);
  guardStandalone(built.nexus, 6);
  guardNexus(built.nexus);
  return built;
}

// ── Preview page ────────────────────────────────────────────────────────────

function renderPreview(built) {
  const { cards, header, nexus } = built;
  const tag = (id, width, height, alt) =>
    `<img src="./assets/exploring/${id}.svg" width="${width}" height="${height}" alt="${esc(alt)}">`;
  const images = [
    tag("header", 846, 48, "Mission control. 5 channels."),
    ...cards.map((card) =>
      tag(card.item.id, 410, 176, `${card.item.id.slice(0, 2)}. ${card.item.title}. ${card.item.desc}`),
    ),
    tag("nexus", 846, 84, "Five fields, one sky."),
  ].join("\n");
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
<title>Currently Exploring — Mission Control preview</title>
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
<h1>Currently Exploring — Mission Control observation plates</h1>
${widths}
<div class="light">
<h2>Light page wrapper checks (strips and plates keep their own dark surfaces)</h2>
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

const EXPECTED_README_BLOCK = `<p align="center">
  <img src="./assets/exploring/header.svg" width="846" alt="Mission control. 5 channels.">
</p>
<p align="center">
  <img src="./assets/exploring/01-ai-ml.svg" width="410" alt="01. AI / ML. Model building, evaluation, and applied experiments.">
  <img src="./assets/exploring/02-full-stack.svg" width="410" alt="02. Full-Stack Development. Product flows, APIs, and interfaces that hold together.">
  <img src="./assets/exploring/03-data-science.svg" width="410" alt="03. Data Science. EDA, feature work, and the stories hidden in datasets.">
  <img src="./assets/exploring/04-software-engineering.svg" width="410" alt="04. Software Engineering. Architecture, clean boundaries, and maintainable systems.">
  <img src="./assets/exploring/05-astronomy.svg" width="410" alt="05. Astronomy & Space Science. Astrophysics, exoplanets, and the search for life beyond Earth.">
</p>
<p align="center">
  <img src="./assets/exploring/nexus.svg" width="846" alt="Five fields, one sky.">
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

  await check("five plates — 410×176 each, same neutral frame", () => {
    assertTest(built.cards.length === 5, `expected 5 cards, got ${built.cards.length}`);
    for (const card of built.cards) {
      assertTest(card.item.id === EXPECTED_COPY[card.index].id, `card ${card.index + 1} id`);
      assertTest(card.svg.includes('width="410" height="176" viewBox="0 0 410 176"'), `${card.item.id}: viewBox`);
      assertTest(card.svg.includes('rx="10" fill="#070B14"'), `${card.item.id}: panel fill/radius`);
      assertTest(card.svg.includes('stroke="#1B2740" stroke-width="1"'), `${card.item.id}: neutral border`);
      assertTest(card.svg.includes('class="ce-bracket"'), `${card.item.id}: corner bracket`);
      assertTest(card.svg.includes('height="166"'), `${card.item.id}: 5px transparent margins`);
    }
    return "5 equal plates with #070B14 panel, #1B2740 hairline and accent bracket";
  });

  await check("copy match — titles and descriptions verbatim", () => {
    for (const card of built.cards) guardCopy(card);
    assertTest(real.items.length === EXPECTED_COPY.length, "data item count");
    real.items.forEach((item, index) => {
      assertTest(item.id === EXPECTED_COPY[index].id, `id ${index + 1}`);
      assertTest(item.title === EXPECTED_COPY[index].title, `title ${index + 1}`);
      assertTest(item.desc === EXPECTED_COPY[index].desc, `description ${index + 1}`);
    });
    return "all five titles and descriptions equal the current copy word for word";
  });

  await check("README block matches the Mission Control layout", () => {
    const readme = readFileSync(join(ROOT, "README.md"), "utf8").replace(/\r\n/g, "\n");
    assertTest(readme.includes("## Currently Exploring"), "heading missing");
    assertTest(readme.includes("A living list of fields I'm spending time with — interests, not a claim of active projects."), "intro missing");
    assertTest(readme.includes(EXPECTED_README_BLOCK), "README exploring block does not match the planned block");
    assertTest(!readme.includes("currently-exploring.svg"), "old single-card image still referenced");
    const afterBlock = readme.slice(readme.indexOf(EXPECTED_README_BLOCK) + EXPECTED_README_BLOCK.length);
    assertTest(afterBlock.trimStart().startsWith("## Featured Projects"), "Nexus should replace the trailing orbit ornament");
    const divider = readFileSync(join(ROOT, "assets", "cosmic-divider.svg"), "utf8");
    assertTest(divider.includes("#202C40"), "orbit divider should use #202C40");
    return "heading, intro, header, five plates and Nexus in place; trailing divider replaced";
  });

  await check("allowlist — only ce- classes animate, CSS only", async () => {
    for (const asset of [...built.cards, built.header, built.nexus]) guardAllowlist(asset);
    const base = built.cards[0];
    const rogueSelector = base.svg.replace(
      ".ce-tw-1 {",
      ".ex-rogue { animation: ce-twinkle 4s linear infinite; }\n.ce-tw-1 {",
    );
    await throwsTest(
      async () => guardAllowlist({ ...base, svg: rogueSelector }),
      /not a ce- class/,
      "allowlist did not reject a non-ce selector",
    );
    const rogueKeyframe = base.svg.replace("@keyframes ce-run", "@keyframes ex-run");
    await throwsTest(
      async () => guardAllowlist({ ...base, svg: rogueKeyframe }),
      /keyframes ex-run/,
      "allowlist did not reject a non-ce keyframe",
    );
    const smil = base.svg.replace("</svg>", '<animate attributeName="opacity" dur="1s"/></svg>');
    await throwsTest(
      async () => guardAllowlist({ ...base, svg: smil }),
      /SMIL/,
      "allowlist did not reject SMIL",
    );
    return "ce- animation subset, ce- keyframes and no SMIL";
  });

  await check("no text animates — no text or ancestor carries animation", async () => {
    for (const asset of [...built.cards, built.header, built.nexus]) guardNoTextAnimation(asset);
    const base = built.cards[0];
    const wrapped = base.svg.replace(
      /(<text class="ce-title"[^>]*>)/,
      '<g class="ce-tw-1">$1</g>',
    );
    await throwsTest(
      async () => guardNoTextAnimation({ ...base, svg: wrapped }),
      /text element or ancestor/,
      "text guard did not catch an animated ancestor",
    );
    return "every title, description and index text is motionless";
  });

  await check("clearance — text clear of reticles, traces and stars by ≥6px", async () => {
    for (const card of built.cards) guardClearance(card);
    const base = built.cards[0];
    const blocked = structuredClone(base);
    blocked.stars[0] = { ...blocked.stars[0], x: blocked.titleBox.x + 10, y: blocked.titleBox.y + 6, r: 1 };
    await throwsTest(
      async () => guardClearance(blocked),
      /from title/,
      "clearance guard did not catch a star inside the title box",
    );
    const nearGlyph = structuredClone(base);
    nearGlyph.titleBox.x = GLYPH_ZONE.x + 20;
    nearGlyph.titleBox.y = GLYPH_ZONE.y + GLYPH_ZONE.h - 2;
    await throwsTest(
      async () => guardClearance(nearGlyph),
      /glyph zone/,
      "clearance guard did not catch text near the glyph zone",
    );
    const nearReticle = structuredClone(base);
    nearReticle.reticleMeta.bounds = {
      x: base.microBox.x - 10,
      y: base.microBox.y + base.microBox.h + 1,
      w: 40,
      h: 10,
    };
    await throwsTest(
      async () => guardClearance(nearReticle),
      /reticle is/,
      "clearance guard did not catch a reticle near text",
    );
    const nearTrace = structuredClone(base);
    nearTrace.traceMeta.bounds = {
      x: base.microBox.x,
      y: base.microBox.y + base.microBox.h + 2,
      w: 40,
      h: 5,
    };
    await throwsTest(
      async () => guardClearance(nearTrace),
      /trace is/,
      "clearance guard did not catch a trace near text",
    );
    return "all text boxes stay ≥6px from glyph, reticle, trace and every star";
  });

  await check("first frame — all text and shapes visible at time zero", async () => {
    for (const card of built.cards) guardFirstFrame(card);
    guardFirstFrame(built.header, 2);
    guardFirstFrame(built.nexus, 6);
    const base = built.cards[0];
    const hidden = base.svg.replace(/(<circle class="ce-star[^>]*?)"\/>/, '$1" opacity="0"/>');
    await throwsTest(
      async () => guardFirstFrame({ ...base, svg: hidden }),
      /hidden shape|opacity/,
      "first-frame guard did not catch an opacity 0 shape",
    );
    const hiddenKeyframe = base.svg.replace("0%, 100% { opacity: 1; }", "0%, 100% { opacity: 0; }");
    await throwsTest(
      async () => guardFirstFrame({ ...base, svg: hiddenKeyframe }),
      /starts at opacity 0/,
      "first-frame guard did not catch a hidden keyframe start",
    );
    return "no opacity: 0 shapes or hidden text; keyframes start visible";
  });

  await check("reduced motion — every CSS animation stops", async () => {
    for (const asset of [...built.cards, built.header, built.nexus]) guardReducedMotion(asset);
    const base = built.cards[0];
    const reducedBlock = /@media \(prefers-reduced-motion: reduce\) \{[^}]+\}/.exec(base.svg)?.[0] || "";
    const missing = base.svg.replace(reducedBlock, reducedBlock.replace(".ce-tw-1", ".ce-missing"));
    await throwsTest(
      async () => guardReducedMotion({ ...base, svg: missing }),
      /does not stop \.ce-tw-1/,
      "reduced-motion guard did not catch a missing selector",
    );
    return "prefers-reduced-motion: reduce covers every animated selector";
  });

  await check("determinism — rebuilding gives byte-identical files", async () => {
    const again = await buildRaw(real);
    assertTest(again.cards.length === built.cards.length, "card count changed on rebuild");
    built.cards.forEach((card, index) => {
      assertTest(card.svg === again.cards[index].svg, `${card.item.id}: rebuild differed`);
    });
    assertTest(built.header.svg === again.header.svg, "header.svg rebuild differed");
    assertTest(built.nexus.svg === again.nexus.svg, "nexus.svg rebuild differed");
    return "all seven SVGs are byte-identical across two builds";
  });

  await check("validity and size — well-formed XML under 20 KB", async () => {
    let total = 0;
    const assets = [...built.cards, built.header, built.nexus];
    for (const asset of assets) {
      guardValidity(asset);
      total += Buffer.byteLength(asset.svg, "utf8");
    }
    const broken = built.cards[0].svg.replace("</svg>", "");
    await throwsTest(
      async () => guardValidity({ ...built.cards[0], svg: broken }),
      /unclosed/,
      "validity guard did not catch unclosed XML",
    );
    return `${assets.length} well-formed files under 20 KB each, ${(total / 1024).toFixed(1)} KB total`;
  });

  await check("long text — a third description line fails clearly", async () => {
    const bad = structuredClone(real);
    bad.items[2].desc =
      "Exploratory analysis, careful validation, clear charts, and the patient work of turning messy datasets into stories.";
    const message = await throwsTest(
      async () => buildRaw(bad),
      /item 03-data-science "Data Science".*needs 3 lines \(max 2\)/,
      "long description error was not clear",
    );
    return message;
  });

  await check("contrast — description ~6:1 and title higher", async () => {
    const details = built.cards.map((card) => guardContrast(card));
    return details[0];
  });

  await check("stars — 12 seeded, dense near glyph, 2–3 brighter, 3 twinkle groups", async () => {
    const glyphCx = GLYPH_CENTER.x;
    const glyphCy = GLYPH_CENTER.y;
    const allPeriods = new Set();
    for (const card of built.cards) {
      assertTest(card.stars.length === 12, `${card.item.id}: star count`);
      const bright = card.stars.filter((star) => star.bright).length;
      assertTest(bright === 2 || bright === 3, `${card.item.id}: ${bright} brighter stars`);
      assertTest(card.stars.every((star) => star.r >= 0.6 && star.r <= 1.4), `${card.item.id}: star radius range`);
      const groups = new Set(card.stars.map((star) => star.group));
      assertTest(groups.size === 3 && groups.has(1) && groups.has(2) && groups.has(3), `${card.item.id}: twinkle groups`);
      const meanDistance =
        card.stars.reduce((sum, star) => sum + Math.hypot(star.x - glyphCx, star.y - glyphCy), 0) /
        card.stars.length;
      assertTest(meanDistance < 95, `${card.item.id}: stars are not clustered near the glyph (${meanDistance.toFixed(1)})`);
      for (let g = 1; g <= 3; g += 1) {
        const rule = new RegExp(`\\.ce-tw-${g} \\{ animation: ce-twinkle ([^ ]+)`);
        const match = rule.exec(card.svg);
        assertTest(match, `${card.item.id}: missing star group ${g}`);
        allPeriods.add(card.starPeriods[g - 1]);
      }
      assertTest(card.svg.includes("50% { opacity: .35; }"), `${card.item.id}: twinkle range`);
    }
    assertTest(allPeriods.size >= 9, `expected distinct star periods across cards, got ${allPeriods.size}`);
    return "12 stars per plate, seeded, 2–3 bright, periods staggered across plates";
  });

  await check("glyphs — five distinct line-art motifs with the planned timing", () => {
    const network = byId["01-ai-ml"];
    assertTest(network.glyphMeta.nodes === 7 && network.glyphMeta.edges >= 8, "network nodes/edges");
    assertTest((network.svg.match(/class="ce-node"/g) || []).length === 7, "network node markup");
    assertTest(network.svg.includes("ce-signal-a") && network.svg.includes("ce-run 7s linear infinite"), "network signal 7s");

    const orbits = byId["02-full-stack"];
    assertTest((orbits.svg.match(/class="ce-orbit-ring"/g) || []).length === 3, "three orbit rings");
    assertTest((orbits.svg.match(/ce-orbit-dot/g) || []).length === 3, "three orbit dots");
    for (const speed of ["9s", "12s", "16s"]) {
      assertTest(orbits.svg.includes(`ce-run ${speed} linear`), `orbit dot ${speed}`);
    }

    const spiral = byId["03-data-science"];
    assertTest(spiral.glyphMeta.points === 70, `spiral points ${spiral.glyphMeta.points}`);
    assertTest((spiral.svg.match(/ce-galaxy-point/g) || []).length === 70, "spiral point markup");
    assertTest(spiral.svg.includes("ce-insight") && spiral.svg.includes("ce-twinkle 4.2s"), "insight twinkle");
    assertTest(spiral.svg.includes("ce-spin 120s linear infinite"), "spiral 120s spin");

    const boundary = byId["04-software-engineering"];
    assertTest((boundary.svg.match(/class="ce-boundary-node"/g) || []).length === 4, "four boundary nodes");
    assertTest(boundary.svg.includes("ce-boundary-square") && boundary.svg.includes("ce-boundary-ring"), "square + circle");
    assertTest(boundary.svg.includes("ce-run 15s linear"), "boundary runner 15s");

    const transit = byId["05-astronomy"];
    assertTest(transit.glyphMeta.transit, "transit meta missing");
    assertTest(transit.svg.includes('class="ce-transit-curve"'), "light curve missing");
    assertTest(transit.svg.includes("ce-transit-live") && transit.svg.includes("ce-run 8s linear infinite"), "transit marker");
    assertTest(transit.svg.includes("@keyframes ce-dim"), "transit star dim keyframe missing");
    const peak = transit.glyphMeta.transit.peakPct;
    assertTest(transit.svg.includes(`${peak} { opacity: .55; }`), `transit dim peak should be ${peak}`);
    assertTest(parseFloat(peak) > 55 && parseFloat(peak) < 75, `unexpected transit dip position ${peak}`);
    return "7-node net 7s, 3 orbits 9/12/16s, 70-point spiral 120s, boundary ring 15s, transit synced";
  });

  await check("data — groups, micro-labels and trace types", () => {
    const micro = {
      "01-ai-ml": "PSR B1919+21",
      "02-full-stack": "M31 · NGC 224",
      "03-data-science": "M51 · NGC 5194",
      "04-software-engineering": "M57 · NGC 6720",
      "05-astronomy": "HD 209458",
    };
    const traces = {
      "01-ai-ml": "pulse",
      "02-full-stack": "wave",
      "03-data-science": "ripple",
      "04-software-engineering": "step",
      "05-astronomy": "transit",
    };
    for (const item of real.items) {
      assertTest(item.group === EXPECTED_GROUPS[item.id], `${item.id}: group mapping`);
      assertTest(item.microLabel === micro[item.id], `${item.id}: micro-label`);
      assertTest(item.trace === traces[item.id], `${item.id}: trace type`);
    }
    const counts = Object.values(EXPECTED_GROUPS).reduce((acc, group) => {
      acc[group] = (acc[group] || 0) + 1;
      return acc;
    }, {});
    assertTest(counts.intelligence === 2 && counts.engineering === 2 && counts.cosmos === 1, "2-2-1 group shape");
    return "Intelligence 01+03, Engineering 02+04, Cosmos 05; five real catalogue labels and traces";
  });

  await check("plates — channel code, bus, reticle, trace, glass and micro-label", () => {
    const tracePeriods = new Set();
    const traceDelays = new Set();
    const reticleDelays = new Set();
    for (const card of built.cards) {
      const num = card.item.id.slice(0, 2);
      const groupColor = GROUPS[card.item.group].color;
      assertTest(card.svg.includes(`>CH ${num} / 05</tspan>`), `${card.item.id}: CH code`);
      assertTest(card.svg.includes(`class="ce-bus-tag" x="5" y="18" width="3"`) && card.svg.includes(`fill="${groupColor}"`), `${card.item.id}: bus tag`);
      assertTest(card.svg.includes('class="ce-reticle-cross"') && card.svg.includes('class="ce-reticle-ticks"'), `${card.item.id}: reticle`);
      assertTest(/\.ce-reticle-ticks\s*\{\s*animation:\s*ce-reticle-breathe 6s/.test(card.svg), `${card.item.id}: reticle 6s`);
      reticleDelays.add(/\.ce-reticle-ticks\s*\{\s*animation:\s*ce-reticle-breathe 6s ease-in-out ([^ ]+)/.exec(card.svg)?.[1]);
      assertTest(card.svg.includes('class="ce-glass-top"') && card.svg.includes('id="ce-glass-top"'), `${card.item.id}: glass top`);
      assertTest(card.svg.includes('stop-opacity="0.06"'), `${card.item.id}: 6% top gradient`);
      assertTest(/class="ce-glass-edge"[^>]*stroke="#FFFFFF"[^>]*stroke-opacity="\.08"[^>]*stroke-width="1"/.test(card.svg), `${card.item.id}: 1px inner stroke`);
      assertTest(card.svg.includes(`<text class="ce-micro"`) && card.svg.includes(`>${card.item.microLabel}</text>`), `${card.item.id}: micro-label`);
      assertTest(card.microBox.x > GLYPH_ZONE.x && card.microBox.x + card.microBox.w <= TEXT.micro.right + 1, `${card.item.id}: micro-label corner`);
      if (card.item.trace === "transit") {
        assertTest(card.svg.includes('class="ce-transit-curve"'), "05 keeps its transit trace");
        assertTest(!/\.ce-trace-marker\s*\{/.test(card.svg), "05 should not duplicate its trace");
      } else {
        assertTest(card.svg.includes(`class="ce-trace ce-trace-${card.item.trace}"`), `${card.item.id}: trace type ${card.item.trace}`);
        assertTest(/class="ce-run ce-trace-marker"[^>]*pathLength="1"/.test(card.svg), `${card.item.id}: trace marker`);
        const period = new RegExp(`\\.ce-trace-marker\\s*\\{\\s*animation:\\s*ce-run ([^ ]+) linear ([^ ]+)`).exec(card.svg);
        assertTest(period, `${card.item.id}: trace animation missing`);
        tracePeriods.add(period[1]);
        traceDelays.add(period[2]);
        const seconds = Number.parseFloat(period[1]);
        assertTest(seconds >= 11 && seconds <= 16, `${card.item.id}: trace period ${period[1]} outside 11–16s`);
      }
    }
    assertTest(tracePeriods.size === 4, "trace periods must differ per card");
    assertTest(traceDelays.size === 4, "trace delays must be staggered");
    assertTest(reticleDelays.size === 5, "reticle delays must be staggered");
    return "CH codes, 3px group bus tags, 6s reticles, 4 traces 11–16s plus transit, glass edge and micro-labels";
  });

  await check("no invented claims — banned words fail case-insensitively", async () => {
    for (const asset of [...built.cards, built.header, built.nexus]) guardNoClaims(asset);
    for (const banned of ["Active", "EXPEDITION 004", "status", "Mission Complete"]) {
      const bad = { ...built.cards[0], svg: built.cards[0].svg.replace(">AI / ML<", `>${banned}<`) };
      const message = await throwsTest(
        async () => guardNoClaims(bad),
        /banned claim wording/,
        `no-claims guard missed "${banned}"`,
      );
      assertTest(message.includes(banned), `message should echo ${banned}`);
    }
    const badLabel = { ...built.cards[2], svg: built.cards[2].svg.replace("M51 · NGC 5194", "ACTIVE TARGET") };
    await throwsTest(
      async () => guardNoClaims(badLabel),
      /banned claim wording/,
      "no-claims guard missed a micro-label",
    );
    return "active, expedition, status and mission complete all rejected in text and metadata";
  });

  await check("header strip — 846×48 ruler, two 22px labels, 10s scan", () => {
    const detail = guardHeader(built.header);
    assertTest(built.header.svg.includes("ce-header-scan"), "header scan band missing");
    assertTest(/translateX\(744px\)/.test(built.header.svg), "scan band travel");
    return detail;
  });

  await check("Nexus strip — 846×84 arc, five accent nodes, pulse every 14s", () => {
    const detail = guardNexus(built.nexus);
    assertTest(/ce-nexus-pulse\s*\{\s*animation:\s*ce-run 14s linear -[\d.]+s infinite/.test(built.nexus.svg), "pulse 14s timing");
    assertTest(/\.ce-run\s*\{[^}]*stroke-dasharray:[^}]*stroke-linecap:\s*round/.test(built.nexus.svg), "round-cap dash");
    return detail;
  });

  await check("phone — header and Nexus text at least 9px effective at 390px", () => {
    const headerEffective = minEffectiveTextSize(built.header.svg);
    const nexusEffective = minEffectiveTextSize(built.nexus.svg);
    assertTest(headerEffective >= 9, `header ${headerEffective.toFixed(2)}px`);
    assertTest(nexusEffective >= 9, `nexus ${nexusEffective.toFixed(2)}px`);
    assertTest(minEffectiveTextSize(built.header.svg, 358) >= 9, "header with mobile gutters");
    assertTest(minEffectiveTextSize(built.nexus.svg, 358) >= 9, "nexus with mobile gutters");
    return `header ${headerEffective.toFixed(2)}px, Nexus ${nexusEffective.toFixed(2)}px at 390px (≥9px even at 358px)`;
  });

  await check("flags — seven motion flags switch off independently", async () => {
    const offGlyph = await buildRaw(real, { fxGlyph: false, fxStars: true, fxTransit: true });
    const offStars = await buildRaw(real, { fxGlyph: true, fxStars: false, fxTransit: true });
    const offTransit = await buildRaw(real, { fxGlyph: true, fxStars: true, fxTransit: false });
    const offHeader = await buildRaw(real, { fxHeader: false });
    const offReticle = await buildRaw(real, { fxReticle: false });
    const offTrace = await buildRaw(real, { fxTrace: false });
    const offNexus = await buildRaw(real, { fxNexus: false });
    const allOff = await buildRaw(real, {
      fxGlyph: false,
      fxStars: false,
      fxTransit: false,
      fxHeader: false,
      fxReticle: false,
      fxTrace: false,
      fxNexus: false,
    });
    const styleOf = (result, id) => extractStyle(result.cards.find((card) => card.item.id === id).svg);

    const glyphStyle = styleOf(offGlyph, "01-ai-ml");
    assertTest(!/\.ce-signal-a\s*\{/.test(glyphStyle), "FX_GLYPH=false still animates the signal");
    assertTest(/\.ce-tw-1\s*\{/.test(glyphStyle), "FX_GLYPH=false should keep star twinkle");
    const glyphCard = offGlyph.cards.find((card) => card.item.id === "01-ai-ml");
    assertTest((glyphCard.svg.match(/class="ce-node"/g) || []).length === 7, "static network missing when FX_GLYPH=false");

    const starStyle = styleOf(offStars, "01-ai-ml");
    assertTest(!/\.ce-tw-1\s*\{/.test(starStyle), "FX_STARS=false still animates stars");
    assertTest(/ce-signal-a\s*\{/.test(starStyle), "FX_STARS=false should keep glyph motion");

    const transitStyle = styleOf(offTransit, "05-astronomy");
    assertTest(!/\.ce-transit-live\s*\{/.test(transitStyle), "FX_TRANSIT=false still animates marker");
    assertTest(!/@keyframes ce-dim/.test(transitStyle), "FX_TRANSIT=false still dims the star");
    assertTest(/\.ce-tw-1\s*\{/.test(transitStyle), "FX_TRANSIT=false should keep stars");

    const headerStyle = extractStyle(offHeader.header.svg);
    assertTest(!/animation\s*:/.test(headerStyle), "FX_HEADER=false still animates header");
    assertTest(/\.ce-reticle-ticks\s*\{/.test(styleOf(offHeader, "01-ai-ml")), "FX_HEADER=false should keep reticle motion");
    assertTest(/ce-nexus-pulse\s*\{/.test(extractStyle(offHeader.nexus.svg)), "FX_HEADER=false should keep nexus motion");

    const reticleStyle = styleOf(offReticle, "01-ai-ml");
    assertTest(!/\.ce-reticle-ticks\s*\{/.test(reticleStyle), "FX_RETICLE=false still animates reticle");
    assertTest(/ce-header-scan\s*\{/.test(extractStyle(offReticle.header.svg)), "FX_RETICLE=false should keep header motion");
    const reticleCard = offReticle.cards[0];
    assertTest(reticleCard.svg.includes("ce-reticle-ticks") && reticleCard.svg.includes("ce-reticle-cross"), "static reticle missing when FX_RETICLE=false");

    const traceStyle = styleOf(offTrace, "01-ai-ml");
    assertTest(!/\.ce-trace-marker\s*\{/.test(traceStyle), "FX_TRACE=false still animates marker");
    assertTest(/ce-trace-pulse/.test(offTrace.cards[0].svg), "static trace missing when FX_TRACE=false");
    assertTest(/\.ce-tw-1\s*\{/.test(traceStyle), "FX_TRACE=false should keep stars");

    const nexusStyle = extractStyle(offNexus.nexus.svg);
    assertTest(!/animation\s*:/.test(nexusStyle), "FX_NEXUS=false still animates nexus");
    assertTest(offNexus.nexus.svg.includes("ce-nexus-pulse"), "static nexus pulse missing when FX_NEXUS=false");
    assertTest(/ce-header-scan\s*\{/.test(extractStyle(offNexus.header.svg)), "FX_NEXUS=false should keep header motion");

    for (const asset of [...allOff.cards, allOff.header, allOff.nexus]) {
      assertTest(!/animation\s*:/.test(extractStyle(asset.svg)), `${asset.item.id}: animation remained with all flags off`);
      assertTest(!/@keyframes/.test(asset.svg), `${asset.item.id}: keyframes remained with all flags off`);
      guardNoTextAnimation(asset);
      guardFirstFrame(asset, asset.item.id === "header" ? 2 : asset.item.id === "nexus" ? 6 : 3);
      guardAllowlist(asset);
    }
    return "each of the seven motion layers toggles off on its own; static art stays complete";
  });

  await check("font licenses and embedded subsets", () => {
    for (const file of ["OFL-SpaceGrotesk.txt", "OFL-JetBrainsMono.txt", "SpaceGrotesk-VF.ttf", "JetBrainsMono-VF.ttf"]) {
      assertTest(existsSync(join(FONT_DIR, file)), `missing assets-src/fonts/${file}`);
    }
    for (const name of ["OFL-SpaceGrotesk.txt", "OFL-JetBrainsMono.txt"]) {
      const license = readFileSync(join(FONT_DIR, name), "utf8");
      assertTest(/SIL OPEN FONT LICENSE/i.test(license), `${name}: not an OFL license`);
    }
    for (const card of built.cards) {
      assertTest((card.svg.match(/@font-face/g) || []).length === 2, `${card.item.id}: expected 2 embedded fonts`);
      assertTest(card.svg.includes('font-family: "Space Grotesk"'), `${card.item.id}: missing Space Grotesk face`);
      assertTest(card.svg.includes('font-family: "JetBrains Mono"'), `${card.item.id}: missing JetBrains Mono face`);
      assertTest(card.svg.includes("data:font/woff2;base64,"), `${card.item.id}: fonts are not embedded`);
      assertTest(card.fonts.spaceBytes < 9000 && card.fonts.monoBytes < 5000, `${card.item.id}: font subsets too large`);
    }
    for (const asset of [built.header, built.nexus]) {
      assertTest((asset.svg.match(/@font-face/g) || []).length === 1, `${asset.item.id}: expected 1 embedded mono font`);
      assertTest(asset.svg.includes('font-family: "JetBrains Mono"'), `${asset.item.id}: missing JetBrains Mono face`);
      assertTest(asset.svg.includes("data:font/woff2;base64,"), `${asset.item.id}: font is not embedded`);
      assertTest(asset.fonts.monoBytes < 4000, `${asset.item.id}: mono subset too large`);
    }
    return "OFL files kept; plates embed two small woff2 subsets, strips embed mono; fallbacks included";
  });

  await check("accent scope — only intended instrument layers use channel accents", () => {
    for (const card of built.cards) guardAccent(card);
    assertTest(byId["01-ai-ml"].item.accent === "#3984FF", "01 accent");
    assertTest(byId["02-full-stack"].item.accent === "#42D9FF", "02 accent");
    assertTest(byId["03-data-science"].item.accent === "#9270FF", "03 accent");
    assertTest(byId["04-software-engineering"].item.accent === "#B9A7FF", "04 accent");
    assertTest(byId["05-astronomy"].item.accent === "#FFC15E", "05 accent");
    return "palette exact; accents bounded to index, bracket, glyph, trace and bus tag";
  });

  await check("preview — 1000, 700 and 390px views of header, plates and Nexus", () => {
    const html = renderPreview(built);
    for (const width of PREVIEW_WIDTHS) {
      assertTest(html.includes(`width:${width}px`), `missing ${width}px preview`);
    }
    for (const id of ["header", ...built.cards.map((card) => card.item.id), "nexus"]) {
      assertTest(html.includes(`./assets/exploring/${id}.svg`), `missing preview image ${id}`);
    }
    return "preview HTML contains header, five plates and Nexus at 1000, 700 and 390px plus a light wrapper";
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
    for (const asset of [built.header, ...built.cards, built.nexus]) {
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
