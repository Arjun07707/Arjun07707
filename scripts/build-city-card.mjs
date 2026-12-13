import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const CARD = { w: 960, h: 400 };
const FONT = {
  eyebrow: 18,
  total: 80,
  totalLabel: 20,
  stat: 52,
  statLabel: 20,
  statSub: 16,
  footer: 16,
  radarLabel: 16,
  radarTick: 14,
};
const LAYOUT = {
  textX: 32,
  textColW: 340,
  gutter: 24,
  cityX: 364,
  cityW: 580,
  cityY: 20,
  cityH: 360,
  statColW: 160,
  eyebrowY: 54,
  totalY: 145,
  totalLabelY: 180,
  ruleY: 200,
  statsY: 268,
  statLabelY: 296,
  statSubY: 320,
  handleY: 352,
  creditY: 376,
};
const RADAR = { cx: 824, cy: 124, R: 60, scale: 1 };
const RING_LABELS = ["10", "100", "1K", "10K"];
// Axis label, GraphQL field, and angle in degrees clockwise from up.
const AXES = [
  ["Commit", "totalCommitContributions", -90],
  ["Issue", "totalIssueContributions", -18],
  ["PullReq", "totalPullRequestContributions", 54],
  ["Review", "totalPullRequestReviewContributions", 126],
  ["Repo", "totalRepositoryContributions", 198],
];

// One isometric tile per day, matching the original city's proportions.
const CITY = {
  originX: 440,
  originY: 42,
  stepX: 9.4,
  stepY: 5.43,
  halfW: 8.46,
  halfH: 4.885,
  maxH: 30,
  wave: 1.2,
};

// ccityu.md Step 2: galaxy palette shared with the stats and graph cards.
const THEME = {
  bg: ["#05070D", "#080C16", "#0A0F1C"],
  border: ["#3984FF", "#9270FF"],
  borderOpacity: 0.5,
  divider: "#202C40",
  nebulaBlue: "#3984FF",
  nebulaViolet: "#9270FF",
  nebulaBlueOpacity: 0.16,
  nebulaVioletOpacity: 0.14,
  eyebrow: "#9BA8BD",
  number: "#F5F7FF",
  label: "#5B9BFF",
  meta: "#9BA8BD",
  radarFill: "#42D9FF",
  radarFillOpacity: 0.3,
  radarStroke: "#9FEBFF",
  radarGrid: "#2A3A5C",
  radarTick: "#9BA8BD",
  radarLabel: "#F5F7FF",
  shimmer: "#42D9FF",
  glint: "#EAF8FF",
  beacon: "#9FEBFF",
  star: "#BFE9FF",
};

// Five levels, like star temperatures: top, left face, right face.
const RAMP = [
  { top: "#18284A", left: "#12203C", right: "#0D182E" },
  { top: "#3984FF", left: "#2C67C7", right: "#214D94" },
  { top: "#42D9FF", left: "#34ADCC", right: "#267F94" },
  { top: "#9270FF", left: "#7459CC", right: "#554299" },
  { top: "#E6DCFF", left: "#B8B0CC", right: "#8A8499" },
];

// ccityu.md Step 1 inventory: the teal ramp the scene used before this pass.
// The scene is built with these values and mapped through COLOR_MAP, so an
// unknown shade surfaces as an unmapped hex instead of shipping as teal.
const LEGACY_RAMP = [
  { top: "#0F5C54", left: "#0D4D46", right: "#0B403B" },
  { top: "#1B8E80", left: "#17776B", right: "#13635A" },
  { top: "#22AC9B", left: "#1C9082", right: "#18786D" },
  { top: "#2BC9B0", left: "#24A893", right: "#1E8D7B" },
  { top: "#7DE8D5", left: "#69C2B2", right: "#58A295" },
];

const COLOR_MAP = new Map();
LEGACY_RAMP.forEach((level, index) => {
  for (const face of ["top", "left", "right"]) {
    COLOR_MAP.set(level[face].toUpperCase(), RAMP[index][face]);
  }
});

// Ambient cycles from ccityu.md Step 5.
const SHIMMER = { cycle: 14, travel: 10, band: 1.15, opacity: 0.15 };
const BEACON = { cycle: 6, ringR: 8 };
const SWEEP = { cycle: 9, span: 42, opacity: 0.1 };
const VERTEX = { cycle: 5, r: 2.4 };
const STAR = { cycles: [5, 7, 11], r: 1.5 };

// Off by default: the plan wants the first frame to be the finished card.
const RISE_ONCE = false;

const MODE = (process.env.MODE || "readme").toLowerCase() === "web" ? "web" : "readme";
const IS_WEB = MODE === "web";

const ARGS = process.argv.slice(2).filter((arg) => arg !== "--");
const SAMPLE = ARGS.includes("--sample");
const COLOR_MODE = ARGS.includes("--colors");
const TEST_MODE = ARGS.includes("--test");
const OUT_ARG = ARGS.find((arg) => arg.startsWith("--out="));

const OUTPUT = OUT_ARG
  ? OUT_ARG.slice("--out=".length)
  : process.env.OUT_FILE
    ? process.env.OUT_FILE
    : fileURLToPath(
        new URL(
          IS_WEB ? "../docs/contribution-city-web.svg" : "../assets/contribution-city.svg",
          import.meta.url,
        ),
      );

const TOKEN = process.env.GITHUB_TOKEN;
const USERNAME = process.env.USERNAME || "Arjun07707";

const QUERY = `query($login: String!) {
  user(login: $login) {
    contributionsCollection {
      totalCommitContributions
      totalIssueContributions
      totalPullRequestContributions
      totalPullRequestReviewContributions
      totalRepositoryContributions
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount } }
      }
    }
  }
}`;

const nf = new Intl.NumberFormat("en-US");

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

const coord = (value) => {
  const rounded = Math.round(value * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
};

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

function formatDate(iso) {
  if (!iso) return "\u2014";
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

/* ------------------------------------------------------------------ colour */

function rgbOf(hex) {
  const clean = String(hex).replace("#", "");
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((ch) => ch + ch)
          .join("")
      : clean;
  return [0, 2, 4].map((index) => Number.parseInt(full.slice(index, index + 2), 16));
}

const clampByte = (value) => Math.min(255, Math.max(0, Math.round(value)));

const toHex = ([r, g, b]) =>
  `#${[r, g, b].map((channel) => clampByte(channel).toString(16).padStart(2, "0")).join("").toUpperCase()}`;

/** Keep the relative brightness; used to derive the left/right faces. */
function shade(hex, factor) {
  return toHex(rgbOf(hex).map((channel) => channel * factor));
}

function channel(value) {
  const scaled = value / 255;
  return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
}

function luminance(hex) {
  const [r, g, b] = rgbOf(hex);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrastRatio(foreground, background) {
  const a = luminance(foreground);
  const b = luminance(background);
  const light = Math.max(a, b);
  const dark = Math.min(a, b);
  return (light + 0.05) / (dark + 0.05);
}

function brightness(hex) {
  const [r, g, b] = rgbOf(hex);
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function hueAndSaturation(hex) {
  const [r, g, b] = rgbOf(hex).map((value) => value / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  if (delta === 0) return { hue: 0, saturation: 0 };
  let hue;
  if (max === r) hue = ((g - b) / delta) % 6;
  else if (max === g) hue = (b - r) / delta + 2;
  else hue = (r - g) / delta + 4;
  hue *= 60;
  if (hue < 0) hue += 360;
  return { hue, saturation: max === 0 ? 0 : delta / max };
}

/* -------------------------------------------------------------------- text */

function textWidth(text, size, spacing = 0) {
  const chars = [...String(text)].length;
  const factor = /^[A-Z0-9 ]+$/.test(text) ? 0.62 : 0.56;
  return chars * size * factor + Math.max(0, chars - 1) * spacing;
}

function textBox(entry) {
  const width = textWidth(entry.text, entry.size, entry.spacing || 0);
  const x0 =
    entry.anchor === "end"
      ? entry.x - width
      : entry.anchor === "middle"
        ? entry.x - width / 2
        : entry.x;
  // Ticks use dominant-baseline="middle", so their box is centred on y.
  const top = entry.middle ? entry.size * 0.36 : entry.size * 0.72;
  const bottom = entry.middle ? entry.size * 0.36 : entry.size * 0.2;
  return {
    role: entry.role,
    text: entry.text,
    x0,
    x1: x0 + width,
    y0: entry.y - top,
    y1: entry.y + bottom,
  };
}

function boxesOverlap(a, b) {
  return a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
}

/* -------------------------------------------------------------------- data */

async function fetchCalendar() {
  if (!TOKEN) throw new Error("GITHUB_TOKEN is empty");

  const response = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      Authorization: `bearer ${TOKEN}`,
      "Content-Type": "application/json",
      "User-Agent": "contribution-city-card",
    },
    body: JSON.stringify({ query: QUERY, variables: { login: USERNAME } }),
  });

  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload || payload.errors) {
    const detail = payload?.errors ? JSON.stringify(payload.errors) : `HTTP ${response.status}`;
    throw new Error(`GitHub GraphQL failed: ${detail}`);
  }

  const collection = payload.data?.user?.contributionsCollection;
  const calendar = collection?.contributionCalendar;
  if (!calendar || !Array.isArray(calendar.weeks)) {
    throw new Error("GitHub GraphQL returned no contribution calendar");
  }

  const days = [];
  calendar.weeks.forEach((week, weekIndex) => {
    (week.contributionDays || []).forEach((day) => {
      const date = day.date;
      const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
      days.push({
        date,
        count: Number(day.contributionCount) || 0,
        weekIndex,
        dow,
      });
    });
  });
  if (days.length === 0) throw new Error("contribution calendar is empty");

  const sum = days.reduce((total, day) => total + day.count, 0);
  const total = Number(calendar.totalContributions) || sum;
  if (sum !== total) {
    console.warn(`city card: calendar sum ${sum} differs from total ${total}; using total`);
  }

  return {
    total,
    activeDays: days.filter((day) => day.count > 0).length,
    busiest: busiestOf(days),
    mix: Object.fromEntries(
      AXES.map(([, field]) => [field, Math.max(0, Number(collection?.[field]) || 0)]),
    ),
    days,
  };
}

/** Ties go to the most recent day, matching the rest of the profile. */
function busiestOf(days) {
  let busiest = { count: 0, date: null };
  for (const day of days) {
    if (day.count <= 0) continue;
    if (
      day.count > busiest.count ||
      (day.count === busiest.count && String(day.date) > String(busiest.date))
    ) {
      busiest = { count: day.count, date: day.date };
    }
  }
  return busiest;
}

function sampleStats() {
  const pattern = [0, 0, 1, 0, 0, 2, 0, 0, 0, 3, 0, 0, 0, 1, 0, 0, 4, 0, 0, 0, 2, 0, 0, 0, 0, 5, 0, 0, 0, 1];
  const days = [];
  for (let weekIndex = 0; weekIndex < 53; weekIndex += 1) {
    for (let dow = 0; dow < 7; dow += 1) {
      const index = weekIndex * 7 + dow;
      const count = index < 365 ? pattern[index % pattern.length] : 0;
      days.push({
        date: `2026-01-${String((index % 28) + 1).padStart(2, "0")}`,
        count,
        weekIndex,
        dow,
      });
    }
  }

  return {
    total: days.reduce((sum, day) => sum + day.count, 0),
    activeDays: days.filter((day) => day.count > 0).length,
    busiest: busiestOf(days),
    mix: {
      totalCommitContributions: 120,
      totalIssueContributions: 8,
      totalPullRequestContributions: 20,
      totalPullRequestReviewContributions: 4,
      totalRepositoryContributions: 12,
    },
    days,
  };
}

/** Test fixture: 365 consecutive days from a count array. */
function daysFromCounts(counts) {
  const start = Date.UTC(2025, 11, 14);
  return counts.map((count, index) => ({
    date: new Date(start + index * 86400000).toISOString().slice(0, 10),
    count,
    weekIndex: Math.floor(index / 7),
    dow: index % 7,
  }));
}

function statsFrom(days, mix = {}) {
  return {
    total: days.reduce((sum, day) => sum + day.count, 0),
    activeDays: days.filter((day) => day.count > 0).length,
    busiest: busiestOf(days),
    mix: {
      totalCommitContributions: 0,
      totalIssueContributions: 0,
      totalPullRequestContributions: 0,
      totalPullRequestReviewContributions: 0,
      totalRepositoryContributions: 0,
      ...mix,
    },
    days,
  };
}

/* -------------------------------------------------------------------- city */

function levelFor(count) {
  if (count <= 0) return 0;
  if (count <= 2) return 1;
  if (count <= 5) return 2;
  if (count <= 9) return 3;
  return 4;
}

function heightFor(count) {
  if (count <= 0) return 0;
  return Math.min(CITY.maxH, 3 + Math.log2(count + 1) * 4.2);
}

const pointAt = (a, b) => [
  CITY.originX + (a - b) * CITY.stepX,
  CITY.originY + (a + b) * CITY.stepY,
];

/**
 * ccityu.md Step 5: the shimmer band follows the strip's long axis (weeks) and
 * its long edges are parallel to the iso short axis (days). The translate is
 * derived from the strip's corner points, so it always crosses the whole city.
 */
const SHIMMER_BAND = (() => {
  const start = -3;
  const end = 55;
  const corners = [
    pointAt(start, -1.2),
    pointAt(start + SHIMMER.band, -1.2),
    pointAt(start + SHIMMER.band, 7.2),
    pointAt(start, 7.2),
  ];
  return {
    points: corners.map(([x, y]) => `${coord(x)},${coord(y)}`).join(" "),
    dx: (end - start) * CITY.stepX,
    dy: (end - start) * CITY.stepY,
  };
})();

/** Inverse isometric mapping: is (x, y) over the tile strip? */
function onStrip(x, y, marginA = 0, marginB = 0) {
  const sum = (y - CITY.originY) / CITY.stepY; // a + b
  const diff = (x - CITY.originX) / CITY.stepX; // a - b
  const a = (sum + diff) / 2;
  const b = (sum - diff) / 2;
  return a > -marginA && a < 52 + marginA && b > -marginB && b < 6 + marginB;
}

function buildCity(days) {
  const cells = days.map((day) => ({
    ...day,
    x: CITY.originX + (day.weekIndex - day.dow) * CITY.stepX,
    y: CITY.originY + (day.weekIndex + day.dow) * CITY.stepY,
  }));

  const xs = cells.map((cell) => cell.x);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const spanX = Math.max(1, maxX - minX);

  // A tile under every day, so a collapsed bar never exposes the card background.
  const ground = cells
    .map(
      ({ x, y }) =>
        `M${coord(x)} ${coord(y)}` +
        `L${coord(x + CITY.halfW)} ${coord(y - CITY.halfH)}` +
        `L${coord(x)} ${coord(y - CITY.halfH * 2)}` +
        `L${coord(x - CITY.halfW)} ${coord(y - CITY.halfH)}Z`,
    )
    .join("");

  const lit = cells
    .filter((cell) => cell.count > 0)
    .sort((a, b) => a.y - b.y || a.x - b.x);

  // One reusable block per distinct count; days only translate it into place.
  const p = (x, y) => `${coord(x)},${coord(y)}`;
  const counts = [...new Set(lit.map((cell) => cell.count))].sort((a, b) => a - b);
  const symbols = counts
    .map((count) => {
      const height = heightFor(count);
      const level = LEGACY_RAMP[levelFor(count)];
      const w = CITY.halfW;
      const hh = CITY.halfH;
      return (
        `<g id="cc-b${count}">` +
        `<polygon fill="${level.left}" points="${p(-w, -hh)} ${p(0, 0)} ${p(0, -height)} ${p(-w, -hh - height)}"/>` +
        `<polygon fill="${level.right}" points="${p(0, 0)} ${p(w, -hh)} ${p(w, -height - hh)} ${p(0, -height)}"/>` +
        `<polygon fill="${level.top}" points="${p(0, -height)} ${p(w, -hh - height)} ${p(0, -hh * 2 - height)} ${p(-w, -hh - height)}"/>` +
        `</g>`
      );
    })
    .join("\n    ");

  const bars = lit
    .map(({ x, y, count, dow }) => {
      const phase = (x - minX) / spanX;
      // Web mode waits for the observer, so a positive delay waves left to right.
      const delay = IS_WEB
        ? CITY.wave * phase + dow * 0.01
        : -(CITY.wave * (1 - phase));
      return (
        `<g class="cc-bar" style="animation-delay:${coord(delay)}s">` +
        `<use href="#cc-b${count}" transform="translate(${coord(x)} ${coord(y)})"/>` +
        `</g>`
      );
    })
    .join("");

  const groundUse = `<use href="#cc-ground" fill="${LEGACY_RAMP[0].top}"/>`;
  const body = `<g class="cc-city">
      ${groundUse}${bars}
    </g>`;

  // Beacon: tallest building, which is the busiest day; ties go to the newest.
  const busiest = busiestOf(cells);
  let beacon = null;
  if (busiest.count > 0) {
    const target = cells.find((cell) => cell.date === busiest.date);
    const height = heightFor(busiest.count);
    beacon = {
      x: clamp(target.x, 12, CARD.w - 12),
      y: clamp(target.y - CITY.halfH - height - 3, 12, CARD.h - 12),
      count: busiest.count,
      date: busiest.date,
      level: levelFor(busiest.count),
      height,
      id: `cc-b${busiest.count}`,
    };
  }

  // Ground outline for the clearance guard.
  const hullPoints = [];
  cells.forEach(({ x, y }) => {
    hullPoints.push([x + CITY.halfW, y - CITY.halfH], [x, y - CITY.halfH * 2], [x - CITY.halfW, y - CITY.halfH], [x, y]);
  });

  return {
    ground,
    symbols,
    body,
    beacon,
    strip: convexHull(hullPoints),
  };
}

/* ------------------------------------------------------------------- radar */

function buildRadar(mix) {
  const R = RADAR.R * RADAR.scale;
  const { cx, cy } = RADAR;
  const rad = (deg) => (deg * Math.PI) / 180;
  const radiusFor = (value) => R * Math.min(1, Math.log10(Math.max(value, 1)) / 4);
  const vertex = (deg, radius) => [radius * Math.cos(rad(deg)), radius * Math.sin(rad(deg))];

  const axes = AXES.map(([label, field, deg]) => ({
    label,
    deg,
    value: Math.max(0, Number(mix[field]) || 0),
  }));

  const rings = RING_LABELS.map((label, index) => {
    const radius = (R * (index + 1)) / 4;
    const points = axes
      .map((axis) => vertex(axis.deg, radius).map(coord).join(","))
      .join(" ");
    return `<polygon class="cc-radar-ring" points="${points}"/>`;
  });

  const lines = axes.map((axis) => {
    const [x, y] = vertex(axis.deg, R);
    return `<line class="cc-radar-axis" x1="0" y1="0" x2="${coord(x)}" y2="${coord(y)}"/>`;
  });

  const ticks = RING_LABELS.map((label, index) => {
    const radius = (R * (index + 1)) / 4;
    return `<text class="cc-radar-tick" x="7" y="${coord(-radius)}" dominant-baseline="middle">${label}</text>`;
  });

  const allZero = axes.every((axis) => axis.value === 0);
  const shape = allZero
    ? `<circle class="cc-radar-shape cc-radar-dot" cx="0" cy="0" r="2.5"/>`
    : `<polygon class="cc-radar-shape" points="${axes
        .map((axis) => vertex(axis.deg, radiusFor(axis.value)).map(coord).join(","))
        .join(" ")}"/>`;

  const placeLabel = (deg, x, y) => {
    if (deg === -90) return [x, y - 12, "middle"];
    if (deg === -18) return [x + 5, y + 5, "start"];
    if (deg === 198) return [x - 5, y + 5, "end"];
    return [x, y + 20, "middle"];
  };

  const labelLocal = axes.map((axis) => {
    const [vx, vy] = vertex(axis.deg, R);
    const [x, y, anchor] = placeLabel(axis.deg, vx, vy);
    return { text: axis.label, x, y, anchor };
  });

  const labels = labelLocal.map(
    (entry) =>
      `<text class="cc-radar-label" x="${coord(entry.x)}" y="${coord(entry.y)}" text-anchor="${entry.anchor}">${esc(entry.text)}</text>`,
  );

  const tickEntries = ticks.map((_, index) => ({
    role: "tick",
    text: RING_LABELS[index],
    x: cx + 7,
    y: cy - (R * (index + 1)) / 4,
    size: FONT.radarTick,
    anchor: "start",
    middle: true,
  }));

  const outer = axes.map((axis) => vertex(axis.deg, R));
  const sweepStart = -118;
  const [sx0, sy0] = vertex(sweepStart, R);
  const [sx1, sy1] = vertex(sweepStart + SWEEP.span, R);
  const sweep =
    `<g clip-path="url(#cc-radar-clip)"><path class="cc-sweep" fill="${THEME.radarFill}" fill-opacity="${SWEEP.opacity}" ` +
    `d="M${coord(cx)} ${coord(cy)}L${coord(cx + sx0)} ${coord(cy + sy0)}` +
    `A${coord(R)} ${coord(R)} 0 0 1 ${coord(cx + sx1)} ${coord(cy + sy1)}Z"/></g>`;

  const vertices = outer
    .map(([vx, vy], index) => {
      const delay = index === 0 ? "0" : `-${coord(index * 1.1)}`;
      return (
        `<circle class="cc-vtx" cx="${coord(cx + vx)}" cy="${coord(cy + vy)}" r="${VERTEX.r}" ` +
        `fill="${THEME.beacon}" style="animation-delay:${delay}s"/>`
      );
    })
    .join("");

  const markup = `<g class="cc-radar">
      <g transform="translate(${cx} ${cy})">
        <g class="cc-radar-grid">
          ${rings.join("\n          ")}
          ${lines.join("\n          ")}
        </g>
        <g class="cc-radar-grow">
          <rect x="${-R}" y="${-R}" width="${R * 2}" height="${R * 2}" fill="none"/>
          ${shape}
        </g>
        <g class="cc-radar-ticks">
          ${ticks.join("\n          ")}
        </g>
        <g class="cc-radar-labels">
          ${labels.join("\n          ")}
        </g>
      </g>
      ${vertices}
    </g>`;

  const all = [
    ...labelLocal.map((entry) => ({
      role: "radar",
      text: entry.text,
      x: cx + entry.x,
      y: cy + entry.y,
      size: FONT.radarLabel,
      anchor: entry.anchor,
    })),
    ...tickEntries,
  ];
  return {
    markup,
    sweep,
    clip: `<polygon points="${outer
      .map(([vx, vy]) => `${coord(cx + vx)},${coord(cy + vy)}`)
      .join(" ")}"/>`,
    boxes: all.map(textBox),
    labelBoxes: all.filter((entry) => entry.role === "radar").map(textBox),
  };
}

/* --------------------------------------------------------------- animation */

function ambientCss() {
  const shimmerOpacity = SHIMMER.opacity.toFixed(2);
  const travel = `translate(${coord(SHIMMER_BAND.dx)}px,${coord(SHIMMER_BAND.dy)}px)`;
  return (
    `.cc-shimmer{animation:cc-shimmer ${SHIMMER.cycle}s linear infinite;opacity:0}` +
    `@keyframes cc-shimmer{0%{transform:translate(0px,0px);opacity:0}` +
    `6%{opacity:${shimmerOpacity}}66%{opacity:${shimmerOpacity}}` +
    `72%,100%{transform:${travel};opacity:0}}` +
    `.cc-beacon-ring{transform-box:fill-box;transform-origin:center;animation:cc-beacon ${BEACON.cycle}s ease-out infinite}` +
    `@keyframes cc-beacon{0%{transform:scale(.4);opacity:.7}100%{transform:scale(2.6);opacity:0}}` +
    `.cc-sweep{transform-box:view-box;transform-origin:${RADAR.cx}px ${RADAR.cy}px;animation:cc-sweep ${SWEEP.cycle}s linear infinite}` +
    `@keyframes cc-sweep{to{transform:rotate(360deg)}}` +
    `.cc-vtx{animation:cc-vtx ${VERTEX.cycle}s ease-in-out infinite}` +
    `@keyframes cc-vtx{0%,100%{opacity:.45}50%{opacity:1}}` +
    `.cc-tw1{animation:cc-twinkle ${STAR.cycles[0]}s ease-in-out infinite}` +
    `.cc-tw2{animation:cc-twinkle ${STAR.cycles[1]}s ease-in-out infinite}` +
    `.cc-tw3{animation:cc-twinkle ${STAR.cycles[2]}s ease-in-out infinite}` +
    `@keyframes cc-twinkle{0%,100%{opacity:.25}50%{opacity:.95}}`
  );
}

const AMBIENT_CLASSES = [
  "cc-shimmer",
  "cc-beacon-ring",
  "cc-sweep",
  "cc-vtx",
  "cc-tw1",
  "cc-tw2",
  "cc-tw3",
];

function animationCss() {
  const ambient = ambientCss();
  const rise = `.cc-bar, .cc-radar-grow { transform-box: fill-box; }
    .cc-bar { transform-origin: 50% 100%; }
    .cc-radar-grow { transform-origin: 50% 50%; }`;

  if (IS_WEB) {
    const reduced = [
      ...AMBIENT_CLASSES.map((name) => `.${name}`),
      ".cc-armed .cc-bar",
      ".cc-armed .cc-radar-grow",
    ].join(",");
    return `${rise}
    .cc-armed .cc-bar { transform: scale(1, 0); }
    .cc-armed .cc-radar-grow { transform: scale(0); }
    .cc-armed.cc-play .cc-bar { animation: cc-rise 0.9s cubic-bezier(.2, .8, .2, 1) both; }
    .cc-armed.cc-play .cc-radar-grow { animation: cc-grow 1.1s cubic-bezier(.2, .8, .2, 1) 1s both; }
    @keyframes cc-rise { from { transform: scale(1, 0); } to { transform: scale(1, 1); } }
    @keyframes cc-grow { from { transform: scale(0); } to { transform: scale(1); } }
    ${ambient}
    @media (prefers-reduced-motion: reduce) {
      ${reduced} { animation: none !important; transform: none; }
    }`;
  }

  const oneShot = RISE_ONCE
    ? `.cc-bar { animation: cc-rise 1.5s cubic-bezier(.2, .8, .2, 1) both; }
    @keyframes cc-rise { from { transform: scale(1, 0); } to { transform: scale(1, 1); } }`
    : "";
  const reduced = [
    ...AMBIENT_CLASSES.map((name) => `.${name}`),
    ...(RISE_ONCE ? [".cc-bar"] : []),
  ].join(",");
  return `${rise}${oneShot}${ambient}
    @media (prefers-reduced-motion: reduce) {
      ${reduced} { animation: none; }
    }`;
}

/* -------------------------------------------------------------------- card */

function recolorScene(markup, unmapped) {
  return markup.replace(/#[0-9A-Fa-f]{6}\b/g, (hex) => {
    const key = hex.toUpperCase();
    const mapped = COLOR_MAP.get(key);
    if (!mapped) {
      unmapped.add(key);
      return hex;
    }
    return mapped;
  });
}

/** ccityu.md: stars live in the margins, never over text or the tile strip. */
const STAR_SPOTS = [
  [402, 320],
  [418, 356],
  [760, 330],
  [912, 246],
  [700, 96],
  [560, 52],
  [612, 34],
  [940, 96],
  [392, 210],
];

function starField(textBoxes) {
  const spots = STAR_SPOTS.filter(([x, y]) => {
    if (x < 12 || x > CARD.w - 12 || y < 12 || y > CARD.h - 12) return false;
    if (onStrip(x, y, 2, 2.5)) return false;
    return !textBoxes.some(
      (box) =>
        x > box.x0 - 6 && x < box.x1 + 6 && y > box.y0 - 6 && y < box.y1 + 6,
    );
  });

  const delays = [0, -1.3, -2.1, -0.6, -3.2, -1.8, -2.9, -0.9, -4.1];
  return spots
    .map(([x, y], index) => {
      const group = (index % 3) + 1;
      const radius = index % 4 === 0 ? STAR.r + 0.4 : STAR.r;
      return `<circle class="cc-tw${group}" cx="${x}" cy="${y}" r="${coord(radius)}" fill="${THEME.star}" fill-opacity=".85" style="animation-delay:${delays[index % delays.length]}s"/>`;
    })
    .join("");
}

function convexHull(points) {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const build = (list) => {
    const out = [];
    for (const point of list) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], point) <= 0) {
        out.pop();
      }
      out.push(point);
    }
    return out;
  };
  const lower = build(sorted);
  const upper = build([...sorted].reverse());
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

function buildCard(stats) {
  const date = formatDate(stats.busiest.date);
  const mixText = AXES.map(([label, field]) => `${label} ${nf.format(stats.mix[field])}`).join(", ");
  const title = `Contribution City \u2014 ${nf.format(stats.total)} contributions in the last year`;
  const description =
    `${nf.format(stats.total)} contributions, ${nf.format(stats.activeDays)} active days, ` +
    `busiest day ${nf.format(stats.busiest.count)}${stats.busiest.date ? ` on ${date}` : ""}. ` +
    `Public contribution mix: ${mixText}. ` +
    "Animated 3D city where every building is a day.";

  const radar = buildRadar(stats.mix);
  const city = buildCity(stats.days);
  const unmapped = new Set();

  const stat2X = LAYOUT.textX + LAYOUT.statColW;
  const ruleX2 = LAYOUT.textColW - 12;
  const dividerX = LAYOUT.textColW + LAYOUT.gutter / 2;

  const column = [
    {
      role: "eyebrow",
      text: "CONTRIBUTION CITY",
      x: LAYOUT.textX,
      y: LAYOUT.eyebrowY,
      size: FONT.eyebrow,
      spacing: 4.2,
      cls: "cc-eyebrow",
      fill: THEME.eyebrow,
    },
    {
      role: "total",
      text: nf.format(stats.total),
      x: LAYOUT.textX - 2,
      y: LAYOUT.totalY,
      size: FONT.total,
      cls: "cc-big",
      fill: THEME.number,
    },
    {
      role: "totalLabel",
      text: "contributions in the last year",
      x: LAYOUT.textX,
      y: LAYOUT.totalLabelY,
      size: FONT.totalLabel,
      cls: "cc-label",
      fill: THEME.label,
    },
    {
      role: "activeDays",
      text: nf.format(stats.activeDays),
      x: LAYOUT.textX,
      y: LAYOUT.statsY,
      size: FONT.stat,
      cls: "cc-stat",
      fill: THEME.number,
    },
    {
      role: "activeLabel",
      text: "active days",
      x: LAYOUT.textX,
      y: LAYOUT.statLabelY,
      size: FONT.statLabel,
      cls: "cc-stat-label",
      fill: THEME.label,
    },
    {
      role: "busiest",
      text: nf.format(stats.busiest.count),
      x: stat2X,
      y: LAYOUT.statsY,
      size: FONT.stat,
      cls: "cc-stat",
      fill: THEME.number,
    },
    {
      role: "busiestLabel",
      text: "busiest day",
      x: stat2X,
      y: LAYOUT.statLabelY,
      size: FONT.statLabel,
      cls: "cc-stat-label",
      fill: THEME.label,
    },
    {
      role: "date",
      text: date,
      x: stat2X,
      y: LAYOUT.statSubY,
      size: FONT.statSub,
      cls: "cc-date",
      fill: THEME.meta,
    },
    {
      role: "handle",
      text: `@${USERNAME}`,
      x: LAYOUT.textX,
      y: LAYOUT.handleY,
      size: FONT.footer,
      cls: "cc-handle",
      fill: THEME.meta,
    },
    {
      role: "credit",
      text: "3D view: github-profile-3d-contrib (MIT)",
      x: LAYOUT.textX,
      y: LAYOUT.creditY,
      size: FONT.footer,
      cls: "cc-credit",
      fill: THEME.meta,
    },
  ];

  const boxes = column.map(textBox);
  const stars = starField([...boxes, ...radar.boxes]);

  const textMarkup = column
    .map(
      (entry) =>
        `<text class="${entry.cls}" x="${coord(entry.x)}" y="${coord(entry.y)}"` +
        `${entry.spacing ? ` style="letter-spacing:${entry.spacing}px"` : ""}>${esc(entry.text)}</text>`,
    )
    .join("\n    ");

  const glowX = LAYOUT.cityX + LAYOUT.cityW / 2;
  const glowY = LAYOUT.cityY + LAYOUT.cityH / 2;
  const glowRX = LAYOUT.cityW / 2;
  const glowRY = LAYOUT.cityH / 2;

  // The clip lives on a static parent: a clip-path on the animated group would
  // translate with the band and hide it.
  const scene = `${recolorScene(city.body, unmapped)}<g clip-path="url(#cc-strip)"><g class="cc-shimmer"><polygon points="${SHIMMER_BAND.points}" fill="${THEME.shimmer}"/></g></g>`;

  const beacon = city.beacon
    ? `<g class="cc-beacon" transform="translate(${coord(city.beacon.x)} ${coord(city.beacon.y)})">` +
      `<circle class="cc-beacon-ring" r="${BEACON.ringR}" fill="none" stroke="${THEME.beacon}" stroke-width="1.3"/>` +
      `<path fill="${THEME.glint}" d="M0,-4.4 Q.45,-1 4.4,0 Q.45,1 0,4.4 Q-.45,1 -4.4,0 Q-.45,-1 0,-4.4Z"/>` +
      `</g>`
    : "";

  const svg = `<svg class="cc-svg" xmlns="http://www.w3.org/2000/svg" width="${CARD.w}" height="${CARD.h}" viewBox="0 0 ${CARD.w} ${CARD.h}" role="img" aria-labelledby="cc-title cc-desc">
<title id="cc-title">${esc(title)}</title>
<desc id="cc-desc">${esc(description)}</desc>
<defs>
  <linearGradient id="cc-bg" x1="0" y1="0" x2="${CARD.w}" y2="${CARD.h}" gradientUnits="userSpaceOnUse">
    <stop offset="0" stop-color="${THEME.bg[0]}"/>
    <stop offset="0.55" stop-color="${THEME.bg[1]}"/>
    <stop offset="1" stop-color="${THEME.bg[2]}"/>
  </linearGradient>
  <linearGradient id="cc-border" x1="0" y1="0" x2="${CARD.w}" y2="${CARD.h}" gradientUnits="userSpaceOnUse">
    <stop offset="0" stop-color="${THEME.border[0]}"/>
    <stop offset="1" stop-color="${THEME.border[1]}"/>
  </linearGradient>
  <radialGradient id="cc-neb-blue" cx="50%" cy="50%" r="50%">
    <stop offset="0" stop-color="${THEME.nebulaBlue}" stop-opacity="${THEME.nebulaBlueOpacity}"/>
    <stop offset="1" stop-color="${THEME.nebulaBlue}" stop-opacity="0"/>
  </radialGradient>
  <radialGradient id="cc-neb-violet" cx="50%" cy="50%" r="50%">
    <stop offset="0" stop-color="${THEME.nebulaViolet}" stop-opacity="${THEME.nebulaVioletOpacity}"/>
    <stop offset="1" stop-color="${THEME.nebulaViolet}" stop-opacity="0"/>
  </radialGradient>
  <clipPath id="cc-clip"><rect x="0.5" y="0.5" width="${CARD.w - 1}" height="${CARD.h - 1}" rx="22"/></clipPath>
  <clipPath id="cc-strip"><use href="#cc-ground"/></clipPath>
  <clipPath id="cc-radar-clip">${radar.clip}</clipPath>
  <path id="cc-ground" d="${city.ground}"/>
  ${recolorScene(city.symbols, unmapped)}
  <style>
    .cc-card text { font-family: 'Segoe UI', -apple-system, Helvetica, Arial, sans-serif; }
    .cc-eyebrow { font-family: 'Cascadia Mono', 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace; font-size: ${FONT.eyebrow}px; letter-spacing: 4.2px; fill: ${THEME.eyebrow}; }
    .cc-big { font-size: ${FONT.total}px; font-weight: 700; letter-spacing: -2px; fill: ${THEME.number}; }
    .cc-label { font-size: ${FONT.totalLabel}px; fill: ${THEME.label}; }
    .cc-stat { font-size: ${FONT.stat}px; font-weight: 600; fill: ${THEME.number}; }
    .cc-stat-label { font-size: ${FONT.statLabel}px; fill: ${THEME.label}; }
    .cc-date { font-size: ${FONT.statSub}px; letter-spacing: 0.3px; fill: ${THEME.meta}; }
    .cc-handle { font-size: ${FONT.footer}px; fill: ${THEME.meta}; }
    .cc-credit { font-size: ${FONT.footer}px; letter-spacing: 0.2px; fill: ${THEME.meta}; }
    .cc-radar-ring, .cc-radar-axis { fill: none; stroke: ${THEME.radarGrid}; stroke-width: 1; stroke-dasharray: 3 5; }
    .cc-radar-tick { font-size: ${FONT.radarTick}px; fill: ${THEME.radarTick}; }
    .cc-radar-label { font-size: ${FONT.radarLabel}px; fill: ${THEME.radarLabel}; }
    .cc-radar-shape { fill: ${THEME.radarFill}; fill-opacity: ${THEME.radarFillOpacity}; stroke: ${THEME.radarStroke}; stroke-width: 2; stroke-linejoin: round; }
    .cc-radar-dot { fill-opacity: 1; stroke: none; }
    ${animationCss()}
  </style>
</defs>
<rect x="0.5" y="0.5" width="${CARD.w - 1}" height="${CARD.h - 1}" rx="22" fill="url(#cc-bg)" stroke="url(#cc-border)" stroke-opacity="${THEME.borderOpacity}"/>
<g class="cc-card" clip-path="url(#cc-clip)">
  <ellipse cx="${glowX}" cy="${glowY}" rx="${glowRX}" ry="${glowRY}" fill="url(#cc-neb-blue)"/>
  <ellipse cx="${RADAR.cx}" cy="${RADAR.cy}" rx="${RADAR.R * 2.5}" ry="${RADAR.R * 2.1}" fill="url(#cc-neb-violet)"/>
  ${stars}
  ${scene}
  ${beacon}
  <line x1="${dividerX}" y1="44" x2="${dividerX}" y2="356" stroke="${THEME.divider}"/>
  <g>
    ${textMarkup}
    <line x1="${LAYOUT.textX}" y1="${LAYOUT.ruleY}" x2="${ruleX2}" y2="${LAYOUT.ruleY}" stroke="${THEME.divider}"/>
  </g>
  ${radar.sweep}
  ${radar.markup}
</g>
</svg>
`;

  return {
    svg,
    report: {
      mode: MODE,
      unmapped: [...unmapped],
      beacon: city.beacon,
      strip: city.strip,
      boxes: [...boxes, ...radar.boxes],
      radarLabelBoxes: radar.labelBoxes,
      levels: [...new Set(stats.days.filter((day) => day.count > 0).map((day) => levelFor(day.count)))].sort(),
      counts: [...new Set(stats.days.filter((day) => day.count > 0).map((day) => day.count))].sort(
        (a, b) => a - b,
      ),
      columns: column,
      stars: (stars.match(/class="cc-tw/g) || []).length,
      stats,
    },
  };
}

/* ------------------------------------------------------------------ checks */

function pointInPolygon(x, y, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function pointSegmentDistance(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const length = dx * dx + dy * dy;
  const t = length === 0 ? 0 : clamp(((px - ax) * dx + (py - ay) * dy) / length, 0, 1);
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

function boxPolygonDistance(box, polygon) {
  const corners = [
    [box.x0, box.y0],
    [box.x1, box.y0],
    [box.x1, box.y1],
    [box.x0, box.y1],
  ];
  if (corners.some(([x, y]) => pointInPolygon(x, y, polygon))) return 0;
  if (polygon.some(([x, y]) => x > box.x0 && x < box.x1 && y > box.y0 && y < box.y1)) return 0;

  let best = Infinity;
  for (let i = 0; i < polygon.length; i += 1) {
    const [ax, ay] = polygon[i];
    const [bx, by] = polygon[(i + 1) % polygon.length];
    for (const [x, y] of corners) best = Math.min(best, pointSegmentDistance(x, y, ax, ay, bx, by));
  }
  const boxEdges = [
    [corners[0], corners[1]],
    [corners[1], corners[2]],
    [corners[2], corners[3]],
    [corners[3], corners[0]],
  ];
  for (const [x, y] of polygon) {
    for (const [[ax, ay], [bx, by]] of boxEdges) {
      best = Math.min(best, pointSegmentDistance(x, y, ax, ay, bx, by));
    }
  }
  return best;
}

function checkXmlStructure(svg) {
  const stack = [];
  const tagPattern = /<\/?([A-Za-z][A-Za-z0-9:_-]*)(?:\s[^<>]*?)?\/?>/g;
  for (const match of svg.matchAll(tagPattern)) {
    const raw = match[0];
    const name = match[1];
    if (raw.startsWith("</")) {
      const open = stack.pop();
      if (open !== name) throw new Error(`invalid XML: </${name}> closes <${open}>`);
    } else if (!raw.endsWith("/>")) {
      stack.push(name);
    }
  }
  if (stack.length > 0) throw new Error(`invalid XML: unclosed <${stack[stack.length - 1]}>`);
  if (/&(?!(amp|lt|gt|quot|#39|#\d+|#x[0-9a-fA-F]+);)/.test(svg)) {
    throw new Error("invalid XML: unescaped ampersand");
  }
}

const ANIMATED_CLASSES = new Set([
  ...AMBIENT_CLASSES,
  ...(IS_WEB || RISE_ONCE ? ["cc-bar", "cc-radar-grow"] : []),
]);
// Scroll-page state classes may scope an animation but never carry one alone.
const STATE_CLASSES = new Set(["cc-armed", "cc-play"]);
const KEYFRAMES = new Set([
  "cc-shimmer",
  "cc-beacon",
  "cc-sweep",
  "cc-vtx",
  "cc-twinkle",
  ...(IS_WEB ? ["cc-rise", "cc-grow"] : []),
  ...(RISE_ONCE ? ["cc-rise"] : []),
]);

function checkCard({ svg, report }, problems) {
  // No leftover teal: hue 150-185 with real saturation.
  const colours = new Set();
  for (const match of svg.matchAll(/(?:fill|stroke|stop-color)="(#[0-9A-Fa-f]{6})"/g)) {
    colours.add(match[1].toUpperCase());
  }
  for (const hex of colours) {
    const { hue, saturation } = hueAndSaturation(hex);
    if (hue >= 150 && hue <= 185 && saturation > 0.12) {
      problems.push(`leftover teal ${hex} (hue ${hue.toFixed(0)}, sat ${saturation.toFixed(2)})`);
    }
  }

  for (const hex of report.unmapped) {
    problems.push(`unmapped scene colour ${hex}`);
  }

  // The scene may only use the five-level ramp.
  const sceneColours = new Set(
    [...svg.matchAll(/(?:fill|stroke)="(#[0-9A-Fa-f]{6})"/g)].map((m) => m[1].toUpperCase()),
  );
  const allowedScene = new Set(RAMP.flatMap((level) => [level.top, level.left, level.right]));
  for (const hex of sceneColours) {
    if (!allowedScene.has(hex) && !isChromeColour(hex)) {
      problems.push(`scene colour ${hex} is not in the ramp`);
    }
  }

  // Animation guard.
  const keyframes = [...svg.matchAll(/@keyframes\s+([A-Za-z0-9_-]+)\s*\{/g)].map((m) => m[1]);
  for (const name of keyframes) {
    if (!KEYFRAMES.has(name)) problems.push(`@keyframes ${name} is not a cc- effect`);
  }
  const animationRules = [
    ...svg.matchAll(/([^{}]+)\{([^{}]*\banimation\s*:[^{}]*)\}/g),
  ].map((match) => ({ selector: match[1].trim(), body: match[2] }));
  for (const rule of animationRules) {
    if (/animation\s*:\s*none/.test(rule.body)) continue;
    const classes = [...rule.selector.matchAll(/\.([A-Za-z0-9_-]+)/g)].map((m) => m[1]);
    if (classes.length === 0) problems.push(`animation on a non-class selector: ${rule.selector}`);
    const targets = classes.filter((name) => !STATE_CLASSES.has(name));
    if (targets.length === 0) problems.push(`animation on state classes only: ${rule.selector}`);
    for (const name of targets) {
      if (!ANIMATED_CLASSES.has(name)) problems.push(`animation on .${name} is not allowed`);
    }
  }
  if (/<animate(Transform|Motion)?[\s/>]/.test(svg)) problems.push("<animate> is not allowed");

  const reduced = svg.match(
    /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{([\s\S]*?)\}\s*(?=<\/style>)/,
  );
  if (!reduced) {
    problems.push("missing the reduced-motion block");
  } else {
    if (!/animation\s*:\s*none/.test(reduced[1])) {
      problems.push("reduced motion does not stop animations");
    }
    for (const name of ANIMATED_CLASSES) {
      if (!reduced[1].includes(`.${name}`)) {
        problems.push(`reduced motion does not disable .${name}`);
      }
    }
  }

  // Text: at least 14 units, inside the card, no overlaps, no dim grey.
  for (const match of svg.matchAll(/font-size:\s*([\d.]+)px/g)) {
    const size = Number(match[1]);
    if (size < 14) problems.push(`font-size ${size} is below 14`);
  }
  if (/#68758A/i.test(svg)) problems.push("dim grey #68758A is not allowed");
  for (const box of report.boxes) {
    if (box.x0 < 8 || box.x1 > CARD.w - 8 || box.y0 < 4 || box.y1 > CARD.h - 4) {
      problems.push(`text "${box.text}" leaves the card`);
    }
  }
  for (let i = 0; i < report.boxes.length; i += 1) {
    for (let j = i + 1; j < report.boxes.length; j += 1) {
      if (boxesOverlap(report.boxes[i], report.boxes[j])) {
        problems.push(
          `text overlap: ${report.boxes[i].role} "${report.boxes[i].text}" and ${report.boxes[j].role} "${report.boxes[j].text}"`,
        );
      }
    }
  }

  // Radar labels stay at least 10 units clear of the tile strip.
  for (const box of report.radarLabelBoxes) {
    const distance = boxPolygonDistance(box, report.strip);
    if (distance < 10) {
      problems.push(
        `radar label "${box.text}" is ${distance.toFixed(1)} units from the strip (needs 10)`,
      );
    }
  }

  // Contrast: every text colour against both ends of the background.
  for (const entry of report.columns) {
    for (const stop of [THEME.bg[0], THEME.bg[2]]) {
      const ratio = contrastRatio(entry.fill, stop);
      if (ratio < 4.5) {
        problems.push(
          `text "${entry.role}" contrast ${ratio.toFixed(2)}:1 against ${stop}`,
        );
      }
    }
  }

  // Beacon stays on the card.
  if (report.beacon) {
    const { x, y } = report.beacon;
    if (x - 6 < 0 || x + 6 > CARD.w || y - 6 < 0 || y + 6 > CARD.h) {
      problems.push(`beacon at ${x.toFixed(1)},${y.toFixed(1)} leaves the card`);
    }
  }

  checkXmlStructure(svg);
  const size = Buffer.byteLength(svg);
  if (size > 80 * 1024) problems.push(`file is ${(size / 1024).toFixed(1)} KB (limit 80 KB)`);
}

/** Colours used by the frame, text and radar are allowed outside the ramp. */
function isChromeColour(hex) {
  const chrome = new Set([
    ...THEME.bg,
    ...THEME.border,
    THEME.divider,
    THEME.nebulaBlue,
    THEME.nebulaViolet,
    THEME.eyebrow,
    THEME.number,
    THEME.label,
    THEME.meta,
    THEME.radarFill,
    THEME.radarStroke,
    THEME.radarGrid,
    THEME.radarTick,
    THEME.radarLabel,
    THEME.shimmer,
    THEME.glint,
    THEME.beacon,
    THEME.star,
  ]);
  return chrome.has(hex.toUpperCase());
}

/* --------------------------------------------------------------------- cli */

function buildAndCheck(stats) {
  const built = buildCard(stats);
  const problems = [];
  checkCard(built, problems);
  return { ...built, problems };
}

function record(name, fn) {
  try {
    const detail = fn();
    console.log(`PASS  ${name}${detail ? ` \u2014 ${detail}` : ""}`);
    return true;
  } catch (error) {
    console.log(`FAIL  ${name} \u2014 ${error.message}`);
    return false;
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function runTests() {
  let ok = true;
  const check = (stats) => {
    const built = buildAndCheck(stats);
    assert(
      built.problems.length === 0,
      `${built.problems.length} problem(s): ${built.problems.join("; ")}`,
    );
    return built;
  };

  ok =
    record("real data", () => {
      const built = check(sampleStats());
      const levels = built.report.levels;
      assert(levels.length > 0, "no buildings");
      assert(built.report.beacon !== null, "no beacon");
      assert(
        built.report.beacon.count === built.report.stats.busiest.count,
        "beacon is not on the busiest day",
      );
      return `${levels.length} levels, ${built.report.stars} stars, ${(Buffer.byteLength(built.svg) / 1024).toFixed(1)} KB`;
    }) && ok;

  ok =
    record("all zeros", () => {
      const built = check(statsFrom(daysFromCounts(Array(365).fill(0))));
      assert(!built.svg.includes('class="cc-beacon"'), "beacon should be absent");
      assert(!/<g id="cc-b/.test(built.svg), "no buildings expected");
      assert(built.svg.includes('class="cc-radar-shape cc-radar-dot"'), "radar should show a dot");
      assert(built.svg.includes('class="cc-city"'), "tiles should still be drawn");
      return "tiles only, no beacon, radar dot";
    }) && ok;

  ok =
    record("one contribution", () => {
      const counts = Array(365).fill(0);
      counts[40] = 1;
      const built = check(statsFrom(daysFromCounts(counts)));
      assert(/<g id="cc-b1"/.test(built.svg), "level-1 building missing");
      assert(built.report.beacon !== null, "beacon missing");
      assert(built.report.beacon.count === 1, `beacon count ${built.report.beacon.count}`);
      assert(built.report.beacon.level === 1, `beacon level ${built.report.beacon.level}`);
      return "single level-1 building with the beacon on it";
    }) && ok;

  ok =
    record("best day at the strip's far edge", () => {
      const counts = Array(365).fill(0);
      counts[364] = 9;
      const built = check(statsFrom(daysFromCounts(counts)));
      const { x, y } = built.report.beacon;
      return `beacon ${x.toFixed(1)},${y.toFixed(1)} inside ${CARD.w}x${CARD.h}`;
    }) && ok;

  ok =
    record("tied best days", () => {
      const counts = Array(365).fill(0);
      counts[90] = 7;
      counts[300] = 7;
      const built = check(statsFrom(daysFromCounts(counts)));
      const days = daysFromCounts(counts);
      assert(
        built.report.beacon.date === days[300].date,
        `beacon on ${built.report.beacon.date}, expected ${days[300].date}`,
      );
      return "most recent of the tied days gets the beacon";
    }) && ok;

  ok =
    record("reduced motion guard", () => {
      const built = check(sampleStats());
      const block = built.svg.match(
        /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{([\s\S]*?)\}\s*(?=<\/style>)/,
      );
      assert(block, "missing reduced-motion block");
      for (const name of AMBIENT_CLASSES) {
        assert(block[1].includes(`.${name}`), `${name} not disabled`);
      }
      return `stops ${AMBIENT_CLASSES.length} ambient classes`;
    }) && ok;

  ok =
    record("3D shading survives the ramp", () => {
      for (const [index, level] of RAMP.entries()) {
        assert(
          luminance(level.top) > luminance(level.left) &&
            luminance(level.left) > luminance(level.right),
          `level ${index} loses its top/left/right brightness order`,
        );
      }
      assert(shade(RAMP[1].top, 0.78) === "#2C67C7", "level 1 left is not shade(top, 0.78)");
      return "top > left > right at every level";
    }) && ok;

  ok =
    record("frame and text use the galaxy theme", () => {
      const built = check(sampleStats());
      assert(built.svg.includes(`stop-color="${THEME.bg[0]}"`), "card base missing");
      assert(built.svg.includes(`stop-color="${THEME.border[0]}"`), "border blue missing");
      assert(built.svg.includes(`fill: ${THEME.label}`), "blue labels missing");
      assert(built.svg.includes(`fill: ${THEME.meta}`), "meta text colour missing");
      return "navy base, blue-violet border, blue labels";
    }) && ok;

  console.log(ok ? "\nAll city card tests passed." : "\nCity card tests failed.");
  if (!ok) process.exitCode = 1;
  return ok;
}

function colourInventory(svg) {
  const counts = new Map();
  for (const match of svg.matchAll(/(?:fill|stroke|stop-color)="(#[0-9A-Fa-f]{6})"/g)) {
    const hex = match[1].toUpperCase();
    counts.set(hex, (counts.get(hex) || 0) + 1);
  }
  const roles = new Map();
  RAMP.forEach((level, index) => {
    roles.set(level.top, `level ${index} top`);
    roles.set(level.left, `level ${index} left`);
    roles.set(level.right, `level ${index} right`);
  });
  for (const [key, value] of Object.entries(THEME)) {
    if (typeof value === "string" && value.startsWith("#")) roles.set(value.toUpperCase(), key);
    if (Array.isArray(value)) value.forEach((hex) => roles.set(hex.toUpperCase(), key));
  }

  const rows = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  console.log("hex       count  brightness  role");
  for (const [hex, count] of rows) {
    console.log(
      `${hex}  ${String(count).padStart(5)}  ${brightness(hex).toFixed(0).padStart(10)}  ${roles.get(hex) || "-"}`,
    );
  }
  console.log(`${rows.length} distinct colours`);
}

try {
  if (TEST_MODE) {
    runTests();
  } else {
    const stats = SAMPLE ? sampleStats() : await fetchCalendar();
    const { svg, report } = buildCard(stats);
    const problems = [];
    checkCard({ svg, report }, problems);
    if (problems.length > 0) {
      for (const problem of problems) console.error(`city card: check failed \u2014 ${problem}`);
      process.exitCode = 1;
    } else {
      if (COLOR_MODE) colourInventory(svg);
      if (!COLOR_MODE) {
        mkdirSync(dirname(OUTPUT), { recursive: true });
        writeFileSync(OUTPUT, svg);
      }
      const date = formatDate(stats.busiest.date);
      console.log(
        `city card: contribution mix (public, last year): ` +
          AXES.map(([label, field]) => `${label} ${nf.format(stats.mix[field])}`).join(" \u00b7 "),
      );
      console.log(
        `city card: ${COLOR_MODE ? "inspected" : "wrote"} ${OUTPUT} (${MODE} mode, ${nf.format(stats.total)} contributions, ` +
          `${nf.format(stats.activeDays)} active days, busiest ${nf.format(stats.busiest.count)}${stats.busiest.date ? ` on ${date}` : ""})`,
      );
      console.log(
        `city card: ${(Buffer.byteLength(svg) / 1024).toFixed(1)} KB, ` +
          `${report.stars} stars, beacon ${report.beacon ? "on" : "off"}, ` +
          `${report.levels.length} building levels`,
      );
    }
  }
} catch (error) {
  console.error(`city card: ${error.message}`);
  process.exitCode = 1;
}
