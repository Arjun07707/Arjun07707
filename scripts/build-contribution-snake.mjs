import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const CARD = { w: 760, h: 300 };
const GRID = { x: 70, y: 56, cols: 53, rows: 7, colW: 12.4, rowH: 16, pad: 6 };

const LEVELS = [
  null,
  { r: 3, color: "#3984FF", style: "rocky" },
  { r: 4, color: "#42D9FF", style: "ocean" },
  { r: 5.2, color: "#9270FF", style: "gas" },
  { r: 6.2, color: "#E6DCFF", style: "ringed" },
];

const THEME = {
  bg: ["#05070D", "#080C16", "#0A0F1C"],
  border: ["#3984FF", "#9270FF"],
  borderOpacity: 0.5,
  line: "#202C40",
  label: "#9BA8BD",
  text: "#F5F7FF",
  empty: "#1D2F55",
  star: "#BFE9FF",
  nebulaBlue: "#3984FF",
  nebulaViolet: "#9270FF",
  nebulaBlueOpacity: 0.16,
  nebulaVioletOpacity: 0.14,
  asteroid: ["#5A6478", "#2A3142"],
  asteroidEdge: "#9BA8BD",
  glow: "#42D9FF",
};

const AST = {
  speed: 320,
  feed: 0.28,
  intro: 0.6,
  outro: 2.2,
  radius: 7,
  trail: 12,
  trailGap: 0.06,
  spin: 6,
  grow: 0.02,
  growMax: 1.4,
  shrink: 0.18,
  ring: 0.4,
  frag: 0.3,
  fade: 0.6,
  regrowDelay: 1,
  regrow: 0.6,
};

const REGISTRY = {
  x: 24,
  y: 204,
  iconY: 238,
  nameY: 242,
  metaY: 262,
  colW: 142,
  iconX: 9,
  nameX: 22,
  nameSize: 16,
  metaSize: 14,
};

const LABEL = { size: 14, monthY: 36, weekdayX: 24, dividerY: 178 };
const STAR = { count: 44, seed: 7719, cycles: [5, 7, 11] };
const MAX_ANIMATED = 150;
const SIZE_LIMIT = 120 * 1024;

const NAME = {
  openers: [
    "Ba", "Ca", "Da", "Fa", "Go", "Hu", "Ka", "La", "Ma", "Na", "Pa", "Ra",
    "Sa", "Ta", "Va", "Ya", "Za", "Be", "De", "Fe", "Ge", "Ke", "Le", "Me",
    "Ne", "Po", "Re", "So", "Te", "Ve", "Ze", "Xa",
  ],
  middles: [
    "la", "ri", "tho", "ra", "li", "no", "ro", "mi", "sa", "vi", "ne", "da",
    "lo", "ta", "sha", "vo", "zu", "ma", "ny", "re", "so", "lu", "pha", "po",
    "ry", "ly", "tha", "mo", "nu", "se", "te", "va",
  ],
  closers: [
    "ra", "th", "on", "ix", "us", "ar", "el", "is", "or", "an", "in", "os",
    "ax", "en", "ir", "ul", "am", "ex", "ov", "un", "ys", "al", "er", "om",
    "ae", "yn",
  ],
  k: 7919,
  offset: 1013,
};
NAME.n = NAME.openers.length * NAME.middles.length * NAME.closers.length;

const BLOCKED = [
  "ass", "anal", "anus", "arse", "bitch", "boob", "cock", "coon", "cum",
  "cunt", "dick", "dyke", "fag", "gay", "hentai", "jap", "kike", "kill",
  "kkk", "nazi", "nig", "nip", "paki", "piss", "porn", "rape", "retard",
  "sex", "shit", "slut", "spic", "tit", "twat", "vag", "wank", "whore",
  "fuk", "fuc", "dic", "suc", "kum", "puta", "molest", "gash", "hash",
  "penis", "semen", "moron", "idiot", "lame", "valium", "xanax", "heroin",
];

const ARGS = process.argv.slice(2).filter((arg) => arg !== "--");
const SAMPLE = ARGS.includes("--sample");
const TEST_MODE = ARGS.includes("--test");
const OUT_ARG = ARGS.find((arg) => arg.startsWith("--out="));
const REGISTRY_ARG = ARGS.find((arg) => arg.startsWith("--registry="));
const OUTPUT = OUT_ARG
  ? OUT_ARG.slice("--out=".length)
  : fileURLToPath(new URL("../assets/contribution-snake.svg", import.meta.url));
const REGISTRY_OUTPUT = REGISTRY_ARG
  ? REGISTRY_ARG.slice("--registry=".length)
  : fileURLToPath(new URL("../assets/planet-registry.md", import.meta.url));

const TOKEN = process.env.GITHUB_TOKEN;
const USERNAME = process.env.USERNAME || "Arjun07707";

const QUERY = `query($login: String!) {
  user(login: $login) {
    contributionsCollection {
      contributionCalendar {
        totalContributions
        weeks {
          contributionDays { date contributionCount contributionLevel }
        }
      }
    }
  }
}`;

const nf = new Intl.NumberFormat("en-US");

/* ------------------------------------------------------------------ helpers */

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

const frac = (value) => {
  const rounded = Math.round(value * 10000) / 10000;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
};

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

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

function shade(hex, factor) {
  return toHex(rgbOf(hex).map((channel) => channel * factor));
}

function mix(a, b, t) {
  const ca = rgbOf(a);
  const cb = rgbOf(b);
  return toHex(ca.map((value, index) => value + (cb[index] - value) * t));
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

function textWidth(text, size, spacing = 0, bold = false) {
  const chars = [...String(text)].length;
  const factor = /^[A-Z0-9 ·]+$/.test(text) ? 0.62 : bold ? 0.6 : 0.56;
  return chars * size * factor + Math.max(0, chars - 1) * spacing;
}

function textBox(entry) {
  const width = textWidth(entry.text, entry.size, entry.spacing || 0, entry.bold);
  const x0 =
    entry.anchor === "end"
      ? entry.x - width
      : entry.anchor === "middle"
        ? entry.x - width / 2
        : entry.x;
  return {
    role: entry.role,
    text: entry.text,
    x0,
    x1: x0 + width,
    y0: entry.y - entry.size * 0.72,
    y1: entry.y + entry.size * 0.2,
    size: entry.size,
    maxX: entry.maxX,
  };
}

function overlaps(a, b) {
  return a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
}

const shift = (box, pad) => ({
  ...box,
  x0: box.x0 - pad,
  x1: box.x1 + pad,
  y0: box.y0 - pad,
  y1: box.y1 + pad,
});

/* -------------------------------------------------------------------- names */

function nameForIndex(index) {
  return (
    NAME.openers[index % 32] +
    NAME.middles[Math.floor(index / 32) % 32] +
    NAME.closers[Math.floor(index / 1024)]
  );
}

function planetName(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  const dayNo = Math.floor(Date.UTC(y, m - 1, d) / 86400000);
  const index = (((dayNo * NAME.k + NAME.offset) % NAME.n) + NAME.n) % NAME.n;
  return nameForIndex(index);
}

function isBlocked(name) {
  const lower = name.toLowerCase();
  return BLOCKED.find((word) => lower.includes(word)) || "";
}

function namespaceReport() {
  const names = new Set();
  let shortest = Infinity;
  let longest = 0;
  let blocked = "";
  for (let index = 0; index < NAME.n; index += 1) {
    const name = nameForIndex(index);
    shortest = Math.min(shortest, name.length);
    longest = Math.max(longest, name.length);
    const hit = isBlocked(name);
    if (hit && !blocked) blocked = `${name} (${hit})`;
    names.add(name);
  }
  return { total: NAME.n, distinct: names.size, shortest, longest, blocked };
}

/* --------------------------------------------------------------------- data */

function levelFromEnum(value) {
  switch (String(value)) {
    case "FIRST_QUARTILE":
      return 1;
    case "SECOND_QUARTILE":
      return 2;
    case "THIRD_QUARTILE":
      return 3;
    case "FOURTH_QUARTILE":
      return 4;
    default:
      return 0;
  }
}

function levelFromCount(count) {
  if (count <= 0) return 0;
  if (count >= 10) return 4;
  if (count >= 5) return 3;
  if (count >= 3) return 2;
  return 1;
}

function isoToday() {
  return new Date().toISOString().slice(0, 10);
}

async function fetchCalendar() {
  if (!TOKEN) throw new Error("GITHUB_TOKEN is empty");

  const response = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      Authorization: `bearer ${TOKEN}`,
      "Content-Type": "application/json",
      "User-Agent": "planet-harvest",
    },
    body: JSON.stringify({ query: QUERY, variables: { login: USERNAME } }),
  });

  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload || payload.errors) {
    const detail = payload?.errors ? JSON.stringify(payload.errors) : `HTTP ${response.status}`;
    throw new Error(`GitHub GraphQL failed: ${detail}`);
  }

  const calendar = payload.data?.user?.contributionsCollection?.contributionCalendar;
  if (!calendar || !Array.isArray(calendar.weeks)) {
    throw new Error("GitHub GraphQL returned no contribution calendar");
  }

  const days = [];
  calendar.weeks.forEach((week, weekIndex) => {
    (week.contributionDays || []).forEach((day) => {
      const date = day.date;
      const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
      const count = Number(day.contributionCount) || 0;
      const level = levelFromEnum(day.contributionLevel) || levelFromCount(count);
      days.push({ date, count, level: count > 0 ? level : 0, weekIndex, dow });
    });
  });
  if (days.length === 0) throw new Error("contribution calendar is empty");

  const total = Number(calendar.totalContributions) || days.reduce((sum, day) => sum + day.count, 0);
  return {
    total,
    activeDays: days.filter((day) => day.count > 0).length,
    days,
    today: isoToday(),
  };
}

function buildGrid(stats) {
  const today = stats.today || isoToday();
  const cells = Array.from({ length: GRID.rows }, () => Array(GRID.cols).fill(null));
  const weekStart = [];

  for (const day of stats.days) {
    if (day.weekIndex == null || day.dow == null) continue;
    if (day.weekIndex >= GRID.cols || day.dow >= GRID.rows) continue;
    if (day.date > today) continue;
    const level = day.count > 0 ? day.level || levelFromCount(day.count) : 0;
    cells[day.dow][day.weekIndex] = {
      c: day.weekIndex,
      r: day.dow,
      count: day.count,
      level,
      date: day.date,
      name: day.count > 0 ? planetName(day.date) : "",
    };
    if (day.dow === 0) weekStart[day.weekIndex] = day.date;
  }

  for (let c = 0; c < GRID.cols; c += 1) {
    if (weekStart[c]) continue;
    for (let r = 0; r < GRID.rows; r += 1) {
      const cell = cells[r][c];
      if (!cell) continue;
      const sunday = new Date(Date.parse(`${cell.date}T00:00:00Z`) - r * 86400000);
      weekStart[c] = sunday.toISOString().slice(0, 10);
      break;
    }
  }

  const active = [];
  for (let r = 0; r < GRID.rows; r += 1) {
    for (let c = 0; c < GRID.cols; c += 1) {
      const cell = cells[r][c];
      if (cell && cell.count > 0) active.push(cell);
    }
  }
  active.sort((a, b) => a.c - b.c || a.r - b.r);
  return { cells, weekStart, active };
}

/* ---------------------------------------------------------------- geometry */

const colX = (c) => GRID.x + (c + 0.5) * GRID.colW;
const rowY = (r) => GRID.y + r * GRID.rowH;
const planetPoint = (c, r) => [colX(c), rowY(r)];

const ABS_RECT = {
  x0: GRID.x - GRID.pad,
  x1: GRID.x + GRID.cols * GRID.colW + GRID.pad,
  y0: rowY(0) - GRID.pad,
  y1: rowY(GRID.rows - 1) + GRID.pad,
};

const START = [ABS_RECT.x0, rowY(3)];
const CRUISE_END = [ABS_RECT.x1, rowY(3)];

/* ------------------------------------------------------------------- flight */

function catmullRom(points) {
  const padded = [points[0], ...points, points[points.length - 1]];
  const segments = [];
  for (let i = 1; i < padded.length - 2; i += 1) {
    const p0 = padded[i - 1];
    const p1 = padded[i];
    const p2 = padded[i + 1];
    const p3 = padded[i + 2];
    segments.push({
      p0: p1,
      c1: [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6],
      c2: [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6],
      p1: p2,
    });
  }
  return segments;
}

function bezierPoint(segment, t) {
  const u = 1 - t;
  return [0, 1].map(
    (axis) =>
      u * u * u * segment.p0[axis] +
      3 * u * u * t * segment.c1[axis] +
      3 * u * t * t * segment.c2[axis] +
      t * t * t * segment.p1[axis],
  );
}

function buildFlight(active) {
  const targetPoints = active.map((cell) => planetPoint(cell.c, cell.r));
  const anchors = [START, ...(targetPoints.length ? targetPoints : [CRUISE_END])];
  const relative = anchors.map(([x, y]) => [x - START[0], y - START[1]]);
  const bounds = {
    x0: ABS_RECT.x0 - START[0],
    x1: ABS_RECT.x1 - START[0],
    y0: ABS_RECT.y0 - START[1],
    y1: ABS_RECT.y1 - START[1],
  };
  const clampPoint = ([x, y]) => [clamp(x, bounds.x0, bounds.x1), clamp(y, bounds.y0, bounds.y1)];

  const segments = catmullRom(relative.map(clampPoint)).map((segment) => ({
    p0: clampPoint(segment.p0),
    c1: clampPoint(segment.c1),
    c2: clampPoint(segment.c2),
    p1: clampPoint(segment.p1),
  }));

  const cumulative = [];
  let length = 0;
  for (const segment of segments) {
    let previous = segment.p0;
    for (let step = 1; step <= 24; step += 1) {
      const point = bezierPoint(segment, step / 24);
      length += Math.hypot(point[0] - previous[0], point[1] - previous[1]);
      previous = point;
    }
    cumulative.push(length);
  }

  const n = targetPoints.length;
  const speed = AST.speed;
  const travel = length / speed;
  const moveEnd = AST.intro + travel + n * AST.feed;
  const total = moveEnd + AST.outro;
  const arrivals = active.map(
    (_, index) => AST.intro + cumulative[index] / speed + index * AST.feed,
  );

  const keyPoints = [0, 0];
  const keyTimes = [0, AST.intro];
  if (n === 0) {
    keyPoints.push(1, 1);
    keyTimes.push(AST.intro + travel, total);
  } else {
    for (let index = 0; index < n; index += 1) {
      const point = cumulative[index] / length;
      keyPoints.push(point, point);
      keyTimes.push(arrivals[index], arrivals[index] + AST.feed);
    }
    keyPoints.push(1);
    keyTimes.push(total);
  }

  const pathData = segments
    .map((segment, index) => {
      const start = index === 0 ? `M${coord(segment.p0[0])},${coord(segment.p0[1])}` : "";
      return `${start}C${coord(segment.c1[0])},${coord(segment.c1[1])} ${coord(segment.c2[0])},${coord(segment.c2[1])} ${coord(segment.p1[0])},${coord(segment.p1[1])}`;
    })
    .join(" ");

  return {
    pathData,
    segments,
    anchors,
    relative,
    bounds,
    length,
    speed,
    travel,
    moveEnd,
    total,
    arrivals,
    keyPoints,
    keyTimes,
    targetPoints,
  };
}

/* ----------------------------------------------------------------- render */

const pointsAttr = (points) =>
  points.map(([x, y]) => `${coord(x)},${coord(y)}`).join(" ");

function planetGradients() {
  return LEVELS.slice(1)
    .map((level, index) => {
      const id = index + 1;
      return (
        `<radialGradient id="ga-g${id}" cx="34%" cy="30%" r="78%">` +
        `<stop offset="0" stop-color="${mix(level.color, "#FFFFFF", 0.62)}"/>` +
        `<stop offset="0.5" stop-color="${level.color}"/>` +
        `<stop offset="1" stop-color="${shade(level.color, 0.5)}"/>` +
        `</radialGradient>`
      );
    })
    .join("\n    ");
}

function planetSymbols() {
  const rocky = shade(LEVELS[1].color, 0.55);
  const ocean = LEVELS[2].color;
  const gas = LEVELS[3].color;
  const ringed = LEVELS[4].color;
  return [
    `<g id="ga-p1"><circle r="3" fill="url(#ga-g1)"/>` +
      `<circle cx="-0.9" cy="-0.8" r="0.7" fill="${rocky}" opacity="0.75"/>` +
      `<circle cx="1" cy="0.9" r="0.45" fill="${rocky}" opacity="0.65"/></g>`,
    `<g id="ga-p2"><circle r="4" fill="url(#ga-g2)"/>` +
      `<ellipse cx="-1.4" cy="-1.4" rx="1.5" ry="0.75" fill="#EAFBFF" opacity="0.35"/>` +
      `<path d="M-2.3,1.4 Q0,2.6 2.4,1.1" fill="none" stroke="${shade(ocean, 0.55)}" stroke-width="0.9" stroke-linecap="round" opacity="0.65"/></g>`,
    `<g id="ga-p3"><circle r="5.2" fill="url(#ga-g3)"/>` +
      `<g clip-path="url(#ga-c3)"><rect x="-6" y="-1.5" width="12" height="3" fill="${mix(gas, "#FFFFFF", 0.3)}" opacity="0.42" transform="rotate(-8)"/></g>` +
      `<ellipse cx="-1.8" cy="-2" rx="1.6" ry="1" fill="#E9E2FF" opacity="0.35"/></g>`,
    `<g id="ga-p4"><ellipse rx="8.6" ry="2.2" fill="none" stroke="${ringed}" stroke-opacity="0.55" stroke-width="1.2" transform="rotate(-18)"/>` +
      `<circle r="6.2" fill="url(#ga-g4)"/>` +
      `<ellipse rx="8.6" ry="2.2" fill="none" stroke="#FFFFFF" stroke-opacity="0.22" stroke-width="0.9" transform="rotate(-18)"/>` +
      `<ellipse cx="-2" cy="-2.4" rx="2" ry="1.2" fill="#FFFFFF" opacity="0.4"/></g>`,
  ].join("\n    ");
}

function asteroidSymbol() {
  const points = Array.from({ length: 9 }, (_, index) => {
    const angle = -Math.PI / 2 + (index * 2 * Math.PI) / 9;
    const radius = 6.1 + ((index * 37) % 5) * 0.26;
    return [Math.cos(angle) * radius, Math.sin(angle) * radius];
  });
  return (
    `<linearGradient id="ga-rock-fill" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0" stop-color="${THEME.asteroid[0]}"/>` +
    `<stop offset="1" stop-color="${THEME.asteroid[1]}"/>` +
    `</linearGradient>` +
    `<radialGradient id="ga-glow-grad"><stop offset="0" stop-color="${THEME.glow}" stop-opacity="0.28"/><stop offset="1" stop-color="${THEME.glow}" stop-opacity="0"/></radialGradient>` +
    `<g id="ga-rock-body"><polygon points="${pointsAttr(points)}" fill="url(#ga-rock-fill)" stroke="${THEME.asteroidEdge}" stroke-opacity="0.55" stroke-width="0.8"/>` +
    `<ellipse cx="-2.1" cy="-1.4" rx="1.5" ry="1.1" fill="${THEME.asteroid[1]}" opacity="0.7"/>` +
    `<ellipse cx="1.9" cy="1.2" rx="1" ry="0.8" fill="${THEME.asteroid[1]}" opacity="0.65"/></g>`
  );
}

function ambientCss() {
  return (
    `<style>\n    ` +
    `@keyframes ga-tw{0%,100%{opacity:.25}50%{opacity:1}}` +
    `@keyframes ga-spin{to{transform:rotate(360deg)}}` +
    `@keyframes ga-breathe{0%,100%{opacity:.12}50%{opacity:.3}}` +
    `@keyframes ga-drift{from{transform:translate(0,0)}to{transform:translate(4px,-3px)}}` +
    `.ga-tw1{animation:ga-tw ${STAR.cycles[0]}s ease-in-out infinite}` +
    `.ga-tw2{animation:ga-tw ${STAR.cycles[1]}s ease-in-out infinite}` +
    `.ga-tw3{animation:ga-tw ${STAR.cycles[2]}s ease-in-out infinite}` +
    `.ga-spin{animation:ga-spin ${AST.spin}s linear infinite;transform-box:fill-box;transform-origin:center}` +
    `.ga-glow{animation:ga-breathe 5.6s ease-in-out infinite}` +
    `.ga-neb{animation:ga-drift 34s ease-in-out infinite alternate}` +
    `.ga-label{font-family:'Segoe UI',-apple-system,Helvetica,Arial,sans-serif;font-size:${LABEL.size}px;fill:${THEME.label}}` +
    `.ga-header{letter-spacing:1.5px}` +
    `.ga-name{font-size:${REGISTRY.nameSize}px;font-weight:700;fill:${THEME.text}}` +
    `.ga-meta{font-size:${REGISTRY.metaSize}px;fill:${THEME.label}}` +
    `@media (prefers-reduced-motion: reduce){` +
    `.ga-tw1,.ga-tw2,.ga-tw3,.ga-spin,.ga-glow,.ga-neb{animation:none}` +
    `}` +
    `\n  </style>`
  );
}

function buildDefs(flight) {
  return (
    `<defs>\n    ` +
    `<linearGradient id="ga-bg" x1="0" y1="0" x2="0.35" y2="1">` +
    `<stop offset="0" stop-color="${THEME.bg[0]}"/>` +
    `<stop offset="0.55" stop-color="${THEME.bg[1]}"/>` +
    `<stop offset="1" stop-color="${THEME.bg[2]}"/></linearGradient>` +
    `<linearGradient id="ga-border" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0" stop-color="${THEME.border[0]}"/>` +
    `<stop offset="1" stop-color="${THEME.border[1]}"/></linearGradient>` +
    `<radialGradient id="ga-neb-blue"><stop offset="0" stop-color="${THEME.nebulaBlue}" stop-opacity="${THEME.nebulaBlueOpacity}"/><stop offset="1" stop-color="${THEME.nebulaBlue}" stop-opacity="0"/></radialGradient>` +
    `<radialGradient id="ga-neb-violet"><stop offset="0" stop-color="${THEME.nebulaViolet}" stop-opacity="${THEME.nebulaVioletOpacity}"/><stop offset="1" stop-color="${THEME.nebulaViolet}" stop-opacity="0"/></radialGradient>` +
    `<radialGradient id="ga-field"><stop offset="0" stop-color="${THEME.glow}" stop-opacity="0.1"/><stop offset="1" stop-color="${THEME.glow}" stop-opacity="0"/></radialGradient>` +
    `<clipPath id="ga-clip"><rect x="1" y="1" width="${CARD.w - 2}" height="${CARD.h - 2}" rx="17"/></clipPath>` +
    `<clipPath id="ga-c3"><circle r="5.2"/></clipPath>` +
    `<path id="ga-flight" d="${flight.pathData}" fill="none"/>` +
    `<circle id="ga-dot" r="1.3" fill="${THEME.empty}"/>` +
    planetGradients() +
    `\n    ` +
    planetSymbols() +
    `\n    ` +
    asteroidSymbol() +
    `\n    ` +
    ambientCss() +
    `\n  </defs>`
  );
}

function buildLabels(grid) {
  const labels = [];
  let previousMonth = -1;
  let previousColumn = -10;

  for (let week = 0; week < GRID.cols; week += 1) {
    const iso = grid.weekStart[week];
    if (!iso) continue;
    const month = new Date(`${iso}T00:00:00Z`).getUTCMonth();
    if (month === previousMonth) continue;
    previousMonth = month;
    if (week - previousColumn < 2) continue;
    previousColumn = week;
    labels.push({
      role: "month",
      text: new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", {
        month: "short",
        timeZone: "UTC",
      }),
      x: GRID.x + week * GRID.colW,
      y: LABEL.monthY,
      size: LABEL.size,
      anchor: "start",
    });
  }

  for (const [row, text] of [
    [1, "Mon"],
    [3, "Wed"],
    [5, "Fri"],
  ]) {
    labels.push({
      role: "weekday",
      text,
      x: LABEL.weekdayX,
      y: rowY(row) + 5,
      size: LABEL.size,
      anchor: "start",
    });
  }

  const markup = labels
    .map(
      (entry) =>
        `<text class="ga-label ga-${entry.role}" x="${coord(entry.x)}" y="${coord(entry.y)}" text-anchor="${entry.anchor}">${esc(entry.text)}</text>`,
    )
    .join("\n      ");

  return { markup, labels, boxes: labels.map(textBox) };
}

function dateLabel(iso) {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

function topPlanets(active) {
  return [...active]
    .sort((a, b) => b.count - a.count || b.date.localeCompare(a.date))
    .slice(0, 5);
}

function buildRegistry(active) {
  const entries = topPlanets(active);
  const boxes = [];

  boxes.push(
    textBox({
      role: "header",
      text: "PLANET REGISTRY \u00b7 BUSIEST DAYS",
      x: REGISTRY.x,
      y: REGISTRY.y,
      size: LABEL.size,
      spacing: 1.5,
      anchor: "start",
      maxX: 560,
    }),
  );

  const lessW = textWidth("Fewer", LABEL.size);
  const moreW = textWidth("More", LABEL.size);
  const dotGap = 16;
  const dotRadii = LEVELS.slice(1).map((level) => level.r);
  const dotsWidth = (dotRadii.length - 1) * dotGap + dotRadii[dotRadii.length - 1] * 2;
  const totalW = lessW + 8 + dotsWidth + 8 + moreW;
  const lessX = CARD.w - 24 - totalW;
  let cursor = lessX;

  boxes.push(
    textBox({
      role: "legend",
      text: "Fewer",
      x: cursor,
      y: REGISTRY.y,
      size: LABEL.size,
      anchor: "start",
    }),
  );
  const dotsStart = cursor + lessW + 8 + dotRadii[dotRadii.length - 1];
  cursor = dotsStart - dotRadii[dotRadii.length - 1] + dotsWidth + 8;
  boxes.push(
    textBox({
      role: "legend",
      text: "More",
      x: cursor,
      y: REGISTRY.y,
      size: LABEL.size,
      anchor: "start",
    }),
  );

  const dots = dotRadii
    .map(
      (radius, index) =>
        `<circle cx="${coord(dotsStart + index * dotGap)}" cy="${coord(REGISTRY.y - 4)}" r="${radius}" fill="${LEVELS[index + 1].color}"/>`,
    )
    .join("");

  const entriesMarkup = entries
    .map((cell, index) => {
      const x = REGISTRY.x + index * REGISTRY.colW;
      const nameX = x + REGISTRY.nameX;
      boxes.push(
        textBox({
          role: "planet",
          text: cell.name,
          x: nameX,
          y: REGISTRY.nameY,
          size: REGISTRY.nameSize,
          anchor: "start",
          bold: true,
          maxX: x + REGISTRY.colW - 2,
        }),
      );
      boxes.push(
        textBox({
          role: "meta",
          text: `${dateLabel(cell.date)} \u00b7 ${nf.format(cell.count)}`,
          x: nameX,
          y: REGISTRY.metaY,
          size: REGISTRY.metaSize,
          anchor: "start",
          maxX: x + REGISTRY.colW - 2,
        }),
      );
      return (
        `<use href="#ga-p${cell.level}" x="${coord(x + REGISTRY.iconX)}" y="${coord(REGISTRY.iconY)}"/>` +
        `<text class="ga-label ga-name" x="${coord(nameX)}" y="${coord(REGISTRY.nameY)}" text-anchor="start">${esc(cell.name)}</text>` +
        `<text class="ga-label ga-meta" x="${coord(nameX)}" y="${coord(REGISTRY.metaY)}" text-anchor="start">${esc(`${dateLabel(cell.date)} \u00b7 ${nf.format(cell.count)}`)}</text>`
      );
    })
    .join("\n      ");

  const empty =
    entries.length === 0
      ? `<text class="ga-label ga-meta" x="${REGISTRY.x}" y="${REGISTRY.nameY}" text-anchor="start">No planets discovered yet</text>`
      : "";
  if (entries.length === 0) {
    boxes.push(
      textBox({
        role: "empty",
        text: "No planets discovered yet",
        x: REGISTRY.x,
        y: REGISTRY.nameY,
        size: REGISTRY.metaSize,
        anchor: "start",
        maxX: CARD.w - 24,
      }),
    );
  }

  return {
    markup:
      `<text class="ga-label ga-header" x="${REGISTRY.x}" y="${REGISTRY.y}" text-anchor="start">PLANET REGISTRY \u00b7 BUSIEST DAYS</text>` +
      `<text class="ga-label ga-legend" x="${coord(lessX)}" y="${REGISTRY.y}" text-anchor="start">Fewer</text>` +
      dots +
      `<text class="ga-label ga-legend" x="${coord(cursor)}" y="${REGISTRY.y}" text-anchor="start">More</text>` +
      entriesMarkup +
      empty,
    entries,
    boxes,
  };
}

function seedStars(boxes) {
  let value = STAR.seed >>> 0;
  const random = () => {
    value = (value + 0x6d2b79f5) >>> 0;
    let t = value;
    t = Math.imul(t ^ (t >>> 15), 1 | t);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const stars = [];
  for (let attempt = 0; attempt < 1200 && stars.length < STAR.count; attempt += 1) {
    const x = 12 + random() * (CARD.w - 24);
    const y = 12 + random() * (CARD.h - 24);
    if (
      x > ABS_RECT.x0 - 8 &&
      x < ABS_RECT.x1 + 8 &&
      y > ABS_RECT.y0 - 8 &&
      y < ABS_RECT.y1 + 8
    ) {
      continue;
    }
    if (y > 222 && y < 272) continue;
    if (boxes.some((box) => overlaps({ x0: x, x1: x, y0: y, y1: y }, shift(box, 12)))) continue;
    if (stars.some((star) => Math.hypot(star.x - x, star.y - y) < 12)) continue;
    stars.push({
      x,
      y,
      r: 0.55 + random() * 0.9,
      opacity: 0.35 + random() * 0.5,
      group: stars.length % 3,
    });
  }
  return stars;
}

function buildGridDots(grid) {
  const dots = [];
  for (let r = 0; r < GRID.rows; r += 1) {
    for (let c = 0; c < GRID.cols; c += 1) {
      const cell = grid.cells[r][c];
      if (!cell || cell.count > 0) continue;
      dots.push(`<use href="#ga-dot" x="${coord(colX(c))}" y="${coord(rowY(r))}"/>`);
    }
  }
  return dots.join("");
}

function animatedSelection(active) {
  if (active.length <= MAX_ANIMATED) {
    return {
      individual: new Set(active.map((cell) => `${cell.c},${cell.r}`)),
      groups: [],
    };
  }
  const chosen = [...active]
    .sort((a, b) => b.count - a.count || b.date.localeCompare(a.date))
    .slice(0, MAX_ANIMATED);
  const individual = new Set(chosen.map((cell) => `${cell.c},${cell.r}`));
  const rest = active.filter((cell) => !individual.has(`${cell.c},${cell.r}`));
  const groups = [];
  for (let index = 0; index < rest.length; index += 10) groups.push(rest.slice(index, index + 10));
  return { individual, groups };
}

function buildPlanets(active, flight) {
  const T = flight.total;
  const selection = animatedSelection(active);
  const arrivalOf = new Map();
  active.forEach((cell, index) => arrivalOf.set(`${cell.c},${cell.r}`, flight.arrivals[index]));

  const regrowStart = flight.moveEnd + AST.regrowDelay;
  const regrowEnd = regrowStart + AST.regrow;
  const dense = active.length > MAX_ANIMATED;

  const individualMarkup = active
    .map((cell) => {
      const [cx, cy] = planetPoint(cell.c, cell.r);
      const key = `${cell.c},${cell.r}`;
      if (!selection.individual.has(key)) return "";
      const eat = arrivalOf.get(key);
      const eatTime = eat / T;
      const shrinkTime = (eat + AST.shrink) / T;
      const ringTime = (eat + AST.ring) / T;
      const fragTime = (eat + AST.frag) / T;
      const growStart = regrowStart / T;
      const growEnd = regrowEnd / T;
      const fragments = [45, 135, 225, 315]
        .map((degrees) => {
          const angle = (degrees * Math.PI) / 180;
          return `<circle cx="${coord(Math.cos(angle) * 2.6)}" cy="${coord(Math.sin(angle) * 2.6)}" r="0.9" fill="${THEME.star}"/>`;
        })
        .join("");
      const planet =
        `<g class="ga-planet"><animateTransform attributeName="transform" type="scale" dur="${coord(T)}s" repeatCount="indefinite" ` +
        `values="1 1;1 1;0 0;0 0;1 1;1 1" keyTimes="0;${frac(eatTime)};${frac(shrinkTime)};${frac(growStart)};${frac(growEnd)};1"/>` +
        `<use href="#ga-p${cell.level}"/></g>`;
      const effects = dense
        ? ""
        : `<g class="ga-eat" opacity="0"><circle class="ga-ring" r="4" fill="none" stroke="${THEME.star}" stroke-width="1.2"><animate attributeName="r" dur="${coord(T)}s" repeatCount="indefinite" values="4;4;16;16" keyTimes="0;${frac(eatTime)};${frac(ringTime)};1"/><animate attributeName="opacity" dur="${coord(T)}s" repeatCount="indefinite" values="0;0;0.8;0;0" keyTimes="0;${frac(eatTime)};${frac((eat + 0.02) / T)};${frac(ringTime)};1"/></circle></g>` +
          `<g class="ga-frag" opacity="0">${fragments}<animateTransform attributeName="transform" type="scale" dur="${coord(T)}s" repeatCount="indefinite" values="1;1;0.2;0.2" keyTimes="0;${frac(eatTime)};${frac(fragTime)};1"/><animate attributeName="opacity" dur="${coord(T)}s" repeatCount="indefinite" values="0;0;0.9;0;0" keyTimes="0;${frac(eatTime)};${frac((eat + 0.02) / T)};${frac(fragTime)};1"/></g>`;
      return `<g transform="translate(${coord(cx)},${coord(cy)})">${planet}${effects}</g>`;
    })
    .join("\n      ");

  const groupedMarkup = selection.groups
    .map((group) => {
      const last = group[group.length - 1];
      const at = arrivalOf.get(`${last.c},${last.r}`);
      const start = at / T;
      const end = (at + AST.shrink) / T;
      const growStart = regrowStart / T;
      const growEnd = regrowEnd / T;
      const members = group
        .map((cell) => {
          const [cx, cy] = planetPoint(cell.c, cell.r);
          return `<use href="#ga-p${cell.level}" x="${coord(cx)}" y="${coord(cy)}"/>`;
        })
        .join("");
      return (
        `<g class="ga-group"><animate attributeName="opacity" dur="${coord(T)}s" repeatCount="indefinite" ` +
        `values="1;1;0;0;1;1" keyTimes="0;${frac(start)};${frac(end)};${frac(growStart)};${frac(growEnd)};1"/>` +
        `${members}</g>`
      );
    })
    .join("\n      ");

  return {
    markup: [individualMarkup, groupedMarkup].filter(Boolean).join("\n      "),
    individual: selection.individual.size,
    grouped: selection.groups.reduce((sum, group) => sum + group.length, 0),
    groupCount: selection.groups.length,
  };
}

function shiftedTrailKeyframes(flight, delay) {
  const T = flight.total;
  const shift = delay / T;
  const points = [0];
  const times = [0];
  points.push(0);
  times.push(shift);
  for (let index = 1; index < flight.keyTimes.length; index += 1) {
    const time = flight.keyTimes[index] / T + shift;
    if (time >= 1) break;
    points.push(flight.keyPoints[index]);
    times.push(time);
  }
  if (times[times.length - 1] < 1) {
    points.push(1);
    times.push(1);
  }
  return {
    keyPoints: points.map(frac).join(";"),
    keyTimes: times.map(frac).join(";"),
  };
}

function buildAsteroid(flight, active) {
  const T = flight.total;
  const fadeStart = flight.moveEnd / T;
  const fadeEnd = (flight.moveEnd + AST.fade) / T;
  const trailCount = active.length > MAX_ANIMATED ? 0 : AST.trail;

  const growth =
    active.length > 0
      ? (() => {
          const values = ["1", "1"];
          const times = ["0", frac(flight.arrivals[0] / T)];
          let scale = 1;
          for (let index = 0; index < flight.arrivals.length; index += 1) {
            scale = Math.min(AST.growMax, 1 + AST.grow * (index + 1));
            times.push(frac((flight.arrivals[index] + AST.shrink) / T));
            values.push(coord(scale));
            if (index + 1 < flight.arrivals.length) {
              times.push(frac(flight.arrivals[index + 1] / T));
              values.push(coord(scale));
            }
          }
          times.push(frac(flight.moveEnd / T));
          values.push(coord(scale));
          times.push("1");
          values.push("1");
          return (
            `<g class="ga-grow"><animateTransform attributeName="transform" type="scale" dur="${coord(T)}s" repeatCount="indefinite" ` +
            `values="${values.join(";")}" keyTimes="${times.join(";")}"/>` +
            ``
          );
        })()
      : "";

  const trails = Array.from({ length: trailCount }, (_, index) => {
    const frames = shiftedTrailKeyframes(flight, index * AST.trailGap);
    const opacity = 0.8 - (0.7 * index) / (trailCount - 1);
    const radius = 2.6 - (1.8 * index) / (trailCount - 1);
    return (
      `<g class="ga-trail" transform="translate(${coord(START[0])},${coord(START[1])})">` +
      `<animateMotion dur="${coord(T)}s" repeatCount="indefinite" calcMode="linear" keyPoints="${frames.keyPoints}" keyTimes="${frames.keyTimes}"><mpath href="#ga-flight"/></animateMotion>` +
      `<circle class="ga-speck" r="${coord(radius)}" fill="${THEME.star}" opacity="0">` +
      `<animate attributeName="opacity" dur="${coord(T)}s" repeatCount="indefinite" ` +
      `values="0;0;${coord(opacity)};${coord(opacity)};0;0" ` +
      `keyTimes="0;${frac((index * AST.trailGap) / T)};${frac((index * AST.trailGap + 0.12) / T)};${frac(flight.moveEnd / T)};${frac(Math.min(1, flight.moveEnd / T + 0.4))};1"/>` +
      `</circle></g>`
    );
  }).join("\n      ");

  const end = active.length
    ? planetPoint(active[active.length - 1].c, active[active.length - 1].r)
    : CRUISE_END;
  const sparks = Array.from({ length: 8 }, (_, index) => {
    const angle = (index * Math.PI) / 4 + 0.2;
    const distance = 4 + (index % 3) * 2.2;
    return `<circle cx="${coord(Math.cos(angle) * distance)}" cy="${coord(Math.sin(angle) * distance)}" r="${coord(0.9 + (index % 2) * 0.5)}" fill="${THEME.star}"/>`;
  }).join("");

  return {
    trail: trails,
    sparks:
      `<g transform="translate(${coord(end[0])},${coord(end[1])})"><g class="ga-sparks" opacity="0">` +
      `<animateTransform attributeName="transform" type="scale" dur="${coord(T)}s" repeatCount="indefinite" values="0.5;0.5;1.8;1.8" keyTimes="0;${frac(fadeStart)};${frac(fadeEnd + 0.3 / T)};1"/>` +
      `<animate attributeName="opacity" dur="${coord(T)}s" repeatCount="indefinite" values="0;0;0.9;0;0" keyTimes="0;${frac(fadeStart)};${frac(fadeStart + 0.05 / T)};${frac(fadeEnd)};1"/>` +
      `${sparks}</g></g>`,
    rock:
      `<g class="ga-rock" transform="translate(${coord(START[0])},${coord(START[1])})">` +
      `<animateMotion dur="${coord(T)}s" repeatCount="indefinite" calcMode="linear" keyPoints="${flight.keyPoints.map(frac).join(";")}" keyTimes="${flight.keyTimes.map((time) => frac(time / T)).join(";")}"><mpath href="#ga-flight"/></animateMotion>` +
      `<animate attributeName="opacity" dur="${coord(T)}s" repeatCount="indefinite" values="1;1;0;0" keyTimes="0;${frac(fadeStart)};${frac(fadeEnd)};1"/>` +
      growth +
      `<circle class="ga-glow" r="14" fill="url(#ga-glow-grad)"/>` +
      `<g class="ga-spin"><use href="#ga-rock-body"/></g>` +
      (growth ? `</g>` : ``) +
      `</g>`,
    growth: Boolean(growth),
  };
}

function buildCard(stats) {
  const grid = buildGrid(stats);
  const flight = buildFlight(grid.active);
  const labels = buildLabels(grid);
  const registry = buildRegistry(grid.active);
  const boxes = [...labels.boxes, ...registry.boxes];
  const stars = seedStars(boxes);
  const planets = buildPlanets(grid.active, flight);
  const asteroid = buildAsteroid(flight, grid.active);
  const T = flight.total;

  const starMarkup = stars
    .map(
      (star) =>
        `<circle class="ga-tw${star.group + 1}" cx="${coord(star.x)}" cy="${coord(star.y)}" r="${coord(star.r)}" fill="${THEME.star}" opacity="${coord(star.opacity)}"/>`,
    )
    .join("");

  const title = `Planet harvest \u2014 ${nf.format(stats.total)} contributions across ${nf.format(grid.active.length)} active days`;
  const desc =
    "A flat star map of your contribution year. An asteroid flies across the grid and devours a named planet for every day with contributions.";

  const svg =
    `<svg class="ga-svg" xmlns="http://www.w3.org/2000/svg" width="${CARD.w}" height="${CARD.h}" viewBox="0 0 ${CARD.w} ${CARD.h}" role="img" aria-labelledby="ga-title ga-desc">\n` +
    `<title id="ga-title">${esc(title)}</title>\n` +
    `<desc id="ga-desc">${esc(desc)}</desc>\n` +
    buildDefs(flight) +
    `\n<rect x="0.5" y="0.5" width="${CARD.w - 1}" height="${CARD.h - 1}" rx="18" fill="url(#ga-bg)" stroke="url(#ga-border)" stroke-opacity="${THEME.borderOpacity}"/>\n` +
    `<g clip-path="url(#ga-clip)">\n` +
    `<g class="ga-neb"><ellipse cx="292" cy="104" rx="218" ry="82" fill="url(#ga-neb-blue)"/></g>\n` +
    `<g class="ga-neb"><ellipse cx="562" cy="96" rx="196" ry="76" fill="url(#ga-neb-violet)"/></g>\n` +
    `<ellipse cx="380" cy="112" rx="330" ry="42" fill="url(#ga-field)"/>\n` +
    starMarkup +
    `\n      ${buildGridDots(grid)}\n` +
    `      ${planets.markup}\n` +
    `      ${asteroid.trail}\n` +
    `      ${asteroid.rock}\n` +
    `      ${asteroid.sparks}\n` +
    `      ${labels.markup}\n` +
    `      <line x1="24" y1="${LABEL.dividerY}" x2="${CARD.w - 24}" y2="${LABEL.dividerY}" stroke="${THEME.line}" stroke-width="1"/>\n` +
    `      ${registry.markup}\n` +
    `</g>\n</svg>\n`;

  const animations = (svg.match(/<animate(?:Transform|Motion)?\b/g) || []).length;

  return {
    svg,
    report: {
      total: stats.total,
      activeDays: grid.active.length,
      days: stats.days,
      grid,
      active: grid.active,
      flight,
      registry: registry.entries,
      registryBoxes: registry.boxes,
      boxes,
      labels: labels.labels,
      stars,
      planets,
      animations,
      loopSeconds: T,
      size: Buffer.byteLength(svg),
    },
  };
}

/* ------------------------------------------------------------------- checks */

function wellFormed(svg) {
  const stripped = svg
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<\?[\s\S]*?\?>/g, "")
    .replace(/<!DOCTYPE[\s\S]*?>/gi, "");
  const stack = [];
  const tagRe = /<(\/?)([A-Za-z][\w:.-]*)((?:"[^"]*"|'[^']*'|[^>])*?)(\/?)>/g;
  let match;
  let consumed = 0;
  while ((match = tagRe.exec(stripped))) {
    consumed = tagRe.lastIndex;
    const [, closing, name, attrs, selfClose] = match;
    if (/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/.test(attrs)) {
      throw new Error(`raw ampersand in <${name}>`);
    }
    if (closing) {
      const open = stack.pop();
      if (open !== name) throw new Error(`</${name}> closes <${open}>`);
    } else if (!selfClose) {
      stack.push(name);
    }
  }
  if (stack.length) throw new Error(`unclosed <${stack[stack.length - 1]}>`);
  if (consumed === 0) throw new Error("no tags found");
}

function animationsInsideGa(svg) {
  const tagRe = /<(\/?)([A-Za-z][\w:.-]*)((?:"[^"]*"|'[^']*'|[^>])*?)(\/?)>/g;
  const stack = [];
  const stray = [];
  let match;
  while ((match = tagRe.exec(svg))) {
    const [, closing, name, attrs, selfClose] = match;
    if (closing) {
      stack.pop();
      continue;
    }
    if (/^animate/.test(name)) {
      const parent = stack[stack.length - 1];
      const className = parent?.attrs.match(/class="([^"]*)"/)?.[1] || "";
      if (!parent || !/\bga-/.test(className)) {
        stray.push(`<${name}> inside <${parent?.name || "root"}>`);
      }
    }
    if (!selfClose) stack.push({ name, attrs });
  }
  return stray;
}

function checkCard({ svg, report }, problems) {
  try {
    wellFormed(svg);
  } catch (error) {
    problems.push(`XML is not well formed: ${error.message}`);
  }

  const xmllint = spawnSync("xmllint", ["--noout", "-"], { input: svg, encoding: "utf8" });
  if (!xmllint.error && xmllint.status !== 0) {
    problems.push(`xmllint rejected the file: ${xmllint.stderr.trim()}`);
  }

  if (report.active.length !== report.activeDays) {
    problems.push(`${report.active.length} drawn planets but ${report.activeDays} active days`);
  }
  const names = new Set();
  for (const cell of report.active) {
    if (cell.name.length < 6 || cell.name.length > 11) {
      problems.push(`name "${cell.name}" is ${cell.name.length} letters`);
    }
    const hit = isBlocked(cell.name);
    if (hit) problems.push(`name "${cell.name}" contains "${hit}"`);
    if (names.has(cell.name)) problems.push(`duplicate name "${cell.name}"`);
    names.add(cell.name);
  }

  for (const segment of report.flight.segments) {
    for (const [x, y] of [segment.p0, segment.c1, segment.c2, segment.p1]) {
      const ax = x + START[0];
      const ay = y + START[1];
      if (
        ax < ABS_RECT.x0 - 0.01 ||
        ax > ABS_RECT.x1 + 0.01 ||
        ay < ABS_RECT.y0 - 0.01 ||
        ay > ABS_RECT.y1 + 0.01
      ) {
        problems.push(`flight leaves the clamped grid at ${ax.toFixed(1)},${ay.toFixed(1)}`);
        break;
      }
    }
  }
  const visitKeys = new Set();
  report.active.forEach((cell, index) => {
    const [x, y] = report.flight.targetPoints[index] || [];
    const [ex, ey] = planetPoint(cell.c, cell.r);
    if (Math.abs(x - ex) > 0.01 || Math.abs(y - ey) > 0.01) {
      problems.push(`planet ${cell.name} is out of flight order`);
    }
    const key = `${cell.c},${cell.r}`;
    if (visitKeys.has(key)) problems.push(`planet ${key} is visited twice`);
    visitKeys.add(key);
  });

  const animated = svg.match(/<animate(?:Transform|Motion)?\b/g) || [];
  if (animated.length > 900) problems.push(`${animated.length} SMIL animations is over the 900 limit`);
  if (report.planets.individual > MAX_ANIMATED) {
    problems.push(`${report.planets.individual} individually animated planets over ${MAX_ANIMATED}`);
  }

  const textBlock = svg.match(/<text\b[\s\S]*?<\/text>/g) || [];
  if (textBlock.some((block) => /<animate/.test(block))) problems.push("a text element animates");
  if (textBlock.some((block) => block.includes("#68758A"))) problems.push("text uses the banned #68758A");

  const strayAnimations = animationsInsideGa(svg);
  if (strayAnimations.length > 0) {
    problems.push(`animation sits outside a ga- element: ${strayAnimations[0]}`);
  }

  for (const match of svg.matchAll(/<(animate(?:Transform|Motion)?)\b([^>]*)\/?>/g)) {
    const attrs = match[2];
    const keyTimes = attrs.match(/keyTimes="([^"]+)"/)?.[1];
    if (!keyTimes) continue;
    const times = keyTimes.split(";").map(Number);
    if (
      times.length < 2 ||
      Math.abs(times[0]) > 1e-6 ||
      Math.abs(times[times.length - 1] - 1) > 1e-6 ||
      times.some((time, index) => index > 0 && time < times[index - 1] - 1e-6) ||
      times.some((time) => !Number.isFinite(time) || time < 0 || time > 1)
    ) {
      problems.push(`invalid keyTimes on <${match[1]}>: ${keyTimes.slice(0, 80)}`);
    }
    const values = attrs.match(/values="([^"]+)"/)?.[1];
    if (values && values.split(";").length !== times.length) {
      problems.push(`values/keyTimes count mismatch on <${match[1]}>`);
    }
    const keyPoints = attrs.match(/keyPoints="([^"]+)"/)?.[1];
    if (keyPoints) {
      const points = keyPoints.split(";").map(Number);
      if (
        points.length !== times.length ||
        points.some((point) => !Number.isFinite(point) || point < 0 || point > 1) ||
        points.some((point, index) => index > 0 && point < points[index - 1] - 1e-6)
      ) {
        problems.push(`invalid keyPoints on <${match[1]}>`);
      }
    }
  }

  for (const match of svg.matchAll(/@keyframes\s+([\w-]+)/g)) {
    if (!match[1].startsWith("ga-")) problems.push(`keyframes ${match[1]} is not ga- prefixed`);
  }
  const cssAnimations = [...svg.matchAll(/([^{}@]+)\{[^}]*animation/gi)].map((m) => ({
    selector: m[1].trim(),
    at: m.index,
  }));
  for (const rule of cssAnimations) {
    if (svg[rule.at - 1] === "@") continue;
    if (!rule.selector.split(",").every((part) => /\.ga-/.test(part))) {
      problems.push(`CSS animation on a non-ga selector: ${rule.selector}`);
    }
  }

  for (const box of report.boxes) {
    if (box.x0 < 4 || box.x1 > CARD.w - 4 || box.y0 < 4 || box.y1 > CARD.h - 4) {
      problems.push(`text "${box.text}" leaves the canvas`);
    }
    if (box.size < 14) problems.push(`text "${box.text}" is ${box.size} units`);
    if (box.maxX != null && box.x1 > box.maxX) {
      problems.push(`text "${box.text}" runs into the next column`);
    }
  }
  const labelRatio = contrastRatio(THEME.label, THEME.bg[0]);
  const nameRatio = contrastRatio(THEME.text, THEME.bg[0]);
  if (labelRatio < 4.5) problems.push(`label contrast ${labelRatio.toFixed(2)} is under 4.5`);
  if (nameRatio < 4.5) problems.push(`name contrast ${nameRatio.toFixed(2)} is under 4.5`);

  for (const star of report.stars) {
    if (
      star.x > ABS_RECT.x0 &&
      star.x < ABS_RECT.x1 &&
      star.y > ABS_RECT.y0 &&
      star.y < ABS_RECT.y1
    ) {
      problems.push(`star inside the grid at ${star.x.toFixed(0)},${star.y.toFixed(0)}`);
      break;
    }
    if (report.boxes.some((box) => overlaps({ x0: star.x, x1: star.x, y0: star.y, y1: star.y }, shift(box, 5)))) {
      problems.push(`star behind text at ${star.x.toFixed(0)},${star.y.toFixed(0)}`);
      break;
    }
  }

  if (report.active.length > 0) {
    if (!svg.includes('<use href="#ga-p')) problems.push("no planet instances");
    if (!svg.includes('class="ga-rock" transform="translate(')) {
      problems.push("the asteroid has no static first-frame position");
    }
    if (report.registry.length !== Math.min(5, report.active.length)) {
      problems.push(`${report.registry.length} registry entries for ${report.active.length} planets`);
    }
  } else if (!svg.includes("No planets discovered yet")) {
    problems.push("the empty registry is missing its message");
  }

  if (report.size > SIZE_LIMIT) {
    problems.push(`${(report.size / 1024).toFixed(1)} KB is over the ${(SIZE_LIMIT / 1024).toFixed(0)} KB limit`);
  }

  const reduced = svg.match(/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{([\s\S]*?)\}\s*(?=<\/style>)/);
  if (!reduced) {
    problems.push("missing reduced-motion block");
  } else {
    for (const name of [".ga-tw1", ".ga-tw2", ".ga-tw3", ".ga-spin", ".ga-glow", ".ga-neb"]) {
      if (!reduced[1].includes(name)) problems.push(`reduced motion does not disable ${name}`);
    }
  }

  if (!svg.includes("<title id=\"ga-title\">") || !svg.includes("<desc id=\"ga-desc\">")) {
    problems.push("missing the accessible title or description");
  }
}

/* --------------------------------------------------------- registry markdown */

function buildRegistryMarkdown(stats, active) {
  const lines = [
    "# Planet Registry",
    "",
    `Every planet is a day with contributions: **${nf.format(active.length)} planets** across **${nf.format(stats.total)} contributions**.`,
    "",
  ];
  if (active.length === 0) {
    lines.push("No planets discovered yet.", "");
  } else {
    lines.push("| Planet | Date | Contributions | Level |");
    lines.push("| --- | --- | ---: | :---: |");
    for (const cell of active) {
      lines.push(`| ${cell.name} | ${cell.date} | ${cell.count} | ${cell.level} |`);
    }
    lines.push("");
  }
  lines.push("[Back to the profile](../README.md)", "");
  return lines.join("\n");
}

/* --------------------------------------------------------------- sample data */

const SAMPLE_ACTIVE = [
  [2, 1, 1], [5, 3, 3], [8, 5, 2], [10, 2, 5], [13, 4, 1],
  [16, 6, 4], [19, 0, 2], [21, 2, 7], [23, 3, 1], [26, 1, 3],
  [28, 5, 2], [31, 4, 5], [33, 6, 1], [36, 0, 9], [38, 2, 2],
  [41, 3, 4], [43, 1, 1], [46, 4, 3], [48, 5, 2], [50, 6, 6],
];

function matrixOf(count, level = null) {
  return Array.from({ length: GRID.rows }, () =>
    Array.from({ length: GRID.cols }, () => (level == null ? count : level)),
  );
}

function statsFromMatrix(matrix, today = "2026-12-14") {
  const start = Date.UTC(2025, 11, 14);
  const days = [];
  for (let r = 0; r < GRID.rows; r += 1) {
    for (let c = 0; c < GRID.cols; c += 1) {
      const count = matrix[r][c];
      if (count === null || count === undefined) continue;
      const date = new Date(start + (c * 7 + r) * 86400000).toISOString().slice(0, 10);
      days.push({
        date,
        count,
        level: levelFromCount(count),
        weekIndex: c,
        dow: r,
      });
    }
  }
  return {
    total: days.reduce((sum, day) => sum + day.count, 0),
    activeDays: days.filter((day) => day.count > 0).length,
    days,
    today,
  };
}

function sampleStats() {
  const matrix = matrixOf(0);
  for (const [week, dow, count] of SAMPLE_ACTIVE) matrix[dow][week] = count;
  const start = Date.UTC(2025, 11, 14);
  const busiest = Date.UTC(2026, 10, 26);
  const week = Math.floor((busiest - start) / 86400000 / 7);
  const dow = Math.floor((busiest - start) / 86400000) % 7;
  matrix[dow][week] = 29;
  for (let r = 0; r < GRID.rows; r += 1) {
    for (let c = 0; c < GRID.cols; c += 1) {
      const date = new Date(start + (c * 7 + r) * 86400000).toISOString().slice(0, 10);
      if (date > "2026-12-14") matrix[r][c] = null;
    }
  }
  return statsFromMatrix(matrix);
}

/* --------------------------------------------------------------------- tests */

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

function buildAndCheck(stats) {
  const built = buildCard(stats);
  const problems = [];
  checkCard(built, problems);
  return { ...built, problems };
}

function runTests() {
  let ok = true;
  const check = (stats) => {
    const built = buildAndCheck(stats);
    assert(
      built.problems.length === 0,
      `${built.problems.length} problem(s): ${built.problems.slice(0, 6).join("; ")}`,
    );
    return built;
  };

  ok =
    record("planet name namespace", () => {
      const ns = namespaceReport();
      assert(ns.distinct === ns.total, `${ns.total - ns.distinct} duplicate names`);
      assert(ns.shortest >= 6 && ns.longest <= 11, `names span ${ns.shortest}-${ns.longest} letters`);
      assert(!ns.blocked, `blocked name ${ns.blocked}`);
      const start = Date.UTC(2020, 0, 1);
      const window = new Set();
      for (let day = 0; day < 26000; day += 1) {
        window.add(planetName(new Date(start + day * 86400000).toISOString().slice(0, 10)));
      }
      assert(window.size === 26000, `only ${window.size} unique names in 71 years`);
      return `${nf.format(ns.total)} names, ${ns.shortest}-${ns.longest} letters, none blocked`;
    }) && ok;

  ok =
    record("real calendar", () => {
      const built = check(sampleStats());
      const report = built.report;
      assert(report.active.length === 21, `${report.active.length} planets instead of 21`);
      assert(report.registry.length === 5, `${report.registry.length} registry entries`);
      assert(
        report.registry[0].date === "2026-11-26" && report.registry[0].count === 29,
        "Nov 26 with 29 contributions is not the top registry entry",
      );
      for (const cell of report.active) {
        assert(cell.level === levelFromCount(cell.count), `${cell.date} has the wrong level`);
      }
      assert(report.animations <= 200, `${report.animations} animations`);
      return `${report.active.length} planets, ${report.animations} animations, ${report.loopSeconds.toFixed(1)}s, ${(report.size / 1024).toFixed(1)} KB`;
    }) && ok;

  ok =
    record("no contributions", () => {
      const built = check(statsFromMatrix(matrixOf(0)));
      assert(built.report.active.length === 0, "expected an empty map");
      assert(!built.svg.includes('<use href="#ga-p'), "no planets expected");
      assert(built.svg.includes("No planets discovered yet"), "registry message missing");
      assert(built.svg.includes('class="ga-rock"'), "the asteroid should still cruise");
      return "empty map, asteroid cruises, registry says no planets";
    }) && ok;

  ok =
    record("one active day", () => {
      const matrix = matrixOf(0);
      matrix[3][17] = 5;
      const built = check(statsFromMatrix(matrix));
      assert(built.report.active.length === 1, "expected one planet");
      assert(built.report.registry.length === 1, "expected one registry entry");
      assert(built.report.loopSeconds < 8, "the single-planet loop is too long");
      return `one planet, ${built.report.loopSeconds.toFixed(1)}s loop`;
    }) && ok;

  ok =
    record("fewer than five active days", () => {
      const matrix = matrixOf(0);
      matrix[1][4] = 2;
      matrix[3][9] = 4;
      matrix[5][20] = 7;
      const built = check(statsFromMatrix(matrix));
      assert(built.report.registry.length === 3, `${built.report.registry.length} entries for 3 planets`);
      return "registry shows only the three planets that exist";
    }) && ok;

  ok =
    record("all 365 days active", () => {
      const built = check(statsFromMatrix(matrixOf(20)));
      assert(built.report.active.length > 150, "the dense case did not exceed the cap");
      assert(built.report.planets.individual === MAX_ANIMATED, "the 150 cap did not kick in");
      assert(built.report.planets.grouped > 0, "nothing was left for the shared groups");
      return `${built.report.active.length} planets, ${built.report.planets.individual} individual + ${built.report.planets.grouped} grouped, ${(built.report.size / 1024).toFixed(1)} KB`;
    }) && ok;

  ok =
    record("two planets in one column", () => {
      const matrix = matrixOf(0);
      matrix[2][10] = 5;
      matrix[5][10] = 7;
      const built = check(statsFromMatrix(matrix));
      assert(built.report.active.length === 2, "expected two planets");
      assert(built.report.flight.segments.length === 2, "expected two cubic segments");
      return "smooth path, both planets visited once";
    }) && ok;

  ok =
    record("ties for busiest", () => {
      const matrix = matrixOf(0);
      matrix[2][10] = 9;
      matrix[4][10] = 9;
      const built = check(statsFromMatrix(matrix));
      const top = built.report.registry[0];
      assert(top.date === "2026-02-26", `most recent tied day lost (got ${top.date})`);
      return "the most recent tied day leads the registry";
    }) && ok;

  ok =
    record("first frame is complete", () => {
      const built = check(sampleStats());
      assert(built.svg.includes('class="ga-rock" transform="translate('), "no parked asteroid");
      assert(built.svg.includes('values="1 1;1 1;0 0'), "planets do not start whole");
      assert(built.svg.includes("prefers-reduced-motion"), "no reduced-motion guard");
      assert(built.svg.includes("class=\"ga-label ga-name\""), "no registry names");
      return "planets whole, asteroid parked, registry full";
    }) && ok;

  console.log(ok ? "\nAll planet harvest tests passed." : "\nPlanet harvest tests failed.");
  if (!ok) process.exitCode = 1;
  return ok;
}

/* ---------------------------------------------------------------------- main */

function writeIfChanged(path, content) {
  mkdirSync(dirname(path), { recursive: true });
  let existing = "";
  try {
    existing = readFileSync(path, "utf8");
  } catch {
    existing = "";
  }
  if (existing === content) return false;
  writeFileSync(path, content);
  return true;
}

try {
  if (TEST_MODE) {
    runTests();
  } else {
    const stats = SAMPLE ? sampleStats() : await fetchCalendar();
    const built = buildCard(stats);
    const problems = [];
    checkCard(built, problems);

    if (problems.length > 0) {
      for (const problem of problems) console.error(`planet: check failed \u2014 ${problem}`);
      process.exitCode = 1;
    } else {
      const wroteSvg = writeIfChanged(OUTPUT, built.svg);
      const registry = buildRegistryMarkdown(stats, built.report.active);
      const wroteRegistry = writeIfChanged(REGISTRY_OUTPUT, registry);
      const { report } = built;
      console.log(
        `planet: ${nf.format(stats.total)} contributions over ${nf.format(report.activeDays)} active days, ` +
          `${report.active.length} planets, ${report.planets.individual} individual, ${report.planets.grouped} grouped, ` +
          `${report.loopSeconds.toFixed(1)}s loop`,
      );
      console.log(
        `planet: ${wroteSvg ? "wrote" : "unchanged"} ${OUTPUT} (${(report.size / 1024).toFixed(1)} KB, ` +
          `${report.stars.length} stars, ${report.animations} SMIL animations)`,
      );
      console.log(`planet: ${wroteRegistry ? "wrote" : "unchanged"} ${REGISTRY_OUTPUT}`);
    }
  }
} catch (error) {
  console.error(`planet: ${error.message}`);
  process.exitCode = 1;
}
