import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const CARD = { w: 760, h: 300 };
const GRID = {
  cols: 53,
  rows: 7,
  cell: 12.4,
  rowH: 10.5,
  rowSkew: 4,
  centerX: 380,
  topY: 118,
  liftX: 0,
  liftY: -0.9,
  maxH: 26,
};
const LEVEL_HEIGHT = [0, 8, 13, 19, 26];

const THEME = {
  bg: ["#05070D", "#080C16", "#0A0F1C"],
  border: ["#3984FF", "#9270FF"],
  borderOpacity: 0.5,
  board: "#101A30",
  boardEdge: "#18284A",
  label: "#9BA8BD",
  nebulaBlue: "#3984FF",
  nebulaViolet: "#9270FF",
  nebulaBlueOpacity: 0.16,
  nebulaVioletOpacity: 0.14,
  glow: "#42D9FF",
  star: "#BFE9FF",
  constellation: "#7FA8FF",
  burst: "#BFE9FF",
  shadow: "#000000",
};

const RAMP = [
  null,
  { top: "#3984FF", front: "#2C67C7", right: "#214D94" },
  { top: "#42D9FF", front: "#34ADCC", right: "#267F94" },
  { top: "#9270FF", front: "#7459CC", right: "#554299" },
  { top: "#E6DCFF", front: "#B8B0CC", right: "#8A8499" },
];

const SERPENT = {
  length: 9,
  headR: 6.5,
  tailR: 2.6,
  lift: 10,
  colors: ["#EAF8FF", "#42D9FF", "#3984FF", "#9270FF"],
};

const TIMING = {
  intro: 0.8,
  step: 0.1,
  outro: 2.4,
  burst: 0.5,
  collapse: 0.25,
  fade: 0.25,
  fadeGap: 0.08,
  regrow: 0.8,
  minLoop: 10,
  maxLoop: 60,
};

const LABEL = { size: 14, monthY: 90, weekdayX: 46, legendY: 270 };
const STAR = { count: 50, seed: 7719, cycles: [7, 9, 13] };
const MAX_BURSTS = 90;

const ARGS = process.argv.slice(2).filter((arg) => arg !== "--");
const SAMPLE = ARGS.includes("--sample");
const TEST_MODE = ARGS.includes("--test");
const OUT_ARG = ARGS.find((arg) => arg.startsWith("--out="));
const OUTPUT = OUT_ARG
  ? OUT_ARG.slice("--out=".length)
  : fileURLToPath(new URL("../assets/contribution-snake.svg", import.meta.url));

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

function brightness(hex) {
  const [r, g, b] = rgbOf(hex);
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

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
  return {
    role: entry.role,
    text: entry.text,
    x0,
    x1: x0 + width,
    y0: entry.y - entry.size * 0.72,
    y1: entry.y + entry.size * 0.2,
    size: entry.size,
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

/* ----------------------------------------------------------------- geometry */

const rowScale = (r) => 0.9 + 0.1 * (r / 6);

function project(c, r, h = 0) {
  return [
    GRID.centerX +
      (c - 26.5) * GRID.cell * rowScale(r) +
      r * GRID.rowSkew +
      h * GRID.liftX,
    GRID.topY + r * GRID.rowH + h * GRID.liftY,
  ];
}

function cellCorners(c, r, h = 0) {
  return {
    A: project(c, r, h),
    B: project(c + 1, r, h),
    C: project(c + 1, r + 1, h),
    D: project(c, r + 1, h),
  };
}

const poly = (points) => points.map(([x, y]) => `${coord(x)},${coord(y)}`).join(" ");

function boardOutline(h = 0) {
  return [
    project(0, 0, h),
    project(GRID.cols, 0, h),
    project(GRID.cols, GRID.rows, h),
    project(0, GRID.rows, h),
  ];
}

function pointInPolygon([x, y], polygon) {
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
  const lengthSq = dx * dx + dy * dy;
  const t = lengthSq === 0 ? 0 : clamp(((px - ax) * dx + (py - ay) * dy) / lengthSq, 0, 1);
  const x = ax + t * dx;
  const y = ay + t * dy;
  return Math.hypot(px - x, py - y);
}

function polygonDistance(point, polygon) {
  let best = Infinity;
  for (let i = 0; i < polygon.length; i += 1) {
    const [ax, ay] = polygon[i];
    const [bx, by] = polygon[(i + 1) % polygon.length];
    best = Math.min(best, pointSegmentDistance(point[0], point[1], ax, ay, bx, by));
  }
  return best;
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
      "User-Agent": "contribution-snake",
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

/** 7 rows by 53 columns; null marks a future day that is not drawn. */
function buildGrid(stats) {
  const today = stats.today || isoToday();
  const cells = Array.from({ length: GRID.rows }, () => Array(GRID.cols).fill(null));
  const weekStart = [];
  for (const day of stats.days) {
    if (day.weekIndex == null || day.dow == null) continue;
    if (day.weekIndex >= GRID.cols || day.dow >= GRID.rows) continue;
    if (day.date > today) continue;
    cells[day.dow][day.weekIndex] = {
      c: day.weekIndex,
      r: day.dow,
      count: day.count,
      level: day.count > 0 ? day.level || levelFromCount(day.count) : 0,
      date: day.date,
    };
    if (day.dow === 0) weekStart[day.weekIndex] = day.date;
  }
  return { cells, weekStart };
}

/* ------------------------------------------------------------------- planner */

const keyOf = (c, r) => `${c},${r}`;
const sameCell = (a, b) => a.c === b.c && a.r === b.r;

/** Boustrophedon rank: ties prefer the next cell in a row-wise sweep. */
const rankOf = (c, r) => r * GRID.cols + (r % 2 === 0 ? c : GRID.cols - 1 - c);

function neighbours(cell, cols, rows) {
  const out = [];
  if (cell.r > 0) out.push({ c: cell.c, r: cell.r - 1 });
  if (cell.r < rows - 1) out.push({ c: cell.c, r: cell.r + 1 });
  if (cell.c > 0) out.push({ c: cell.c - 1, r: cell.r });
  if (cell.c < cols - 1) out.push({ c: cell.c + 1, r: cell.r });
  return out;
}

/**
 * Breadth-first route from the head to the nearest unvisited target.
 * Body cells (everything except the head) are walls. Ties go to the cell that
 * comes first in a boustrophedon sweep, which keeps long straight runs.
 */
function nearestRoute(head, body, targets, grid) {
  const { cols, rows } = grid;
  const blocked = new Set(body.slice(1).map((cell) => keyOf(cell.c, cell.r)));
  const targetSet = new Set(targets.map((cell) => keyOf(cell.c, cell.r)));
  const parent = new Map();
  const distance = new Map();
  const startKey = keyOf(head.c, head.r);
  distance.set(startKey, 0);
  const queue = [head];
  let best = null;
  let bestDistance = Infinity;
  let bestRank = Infinity;

  for (let index = 0; index < queue.length; index += 1) {
    const cell = queue[index];
    const dist = distance.get(keyOf(cell.c, cell.r));

    if (targetSet.has(keyOf(cell.c, cell.r)) && !sameCell(cell, head)) {
      const rank = rankOf(cell.c, cell.r);
      if (dist < bestDistance || (dist === bestDistance && rank < bestRank)) {
        best = cell;
        bestDistance = dist;
        bestRank = rank;
      }
    }

    for (const next of neighbours(cell, cols, rows)) {
      const key = keyOf(next.c, next.r);
      if (parent.has(key) || blocked.has(key)) continue;
      parent.set(key, cell);
      distance.set(key, dist + 1);
      queue.push(next);
    }
  }

  if (!best) return null;
  const route = [];
  let cursor = best;
  while (!sameCell(cursor, head)) {
    route.unshift(cursor);
    cursor = parent.get(keyOf(cursor.c, cursor.r));
  }
  return route;
}

/** A free neighbour that shortens the distance to the nearest remaining target. */
function escapeStep(head, body, targets, grid) {
  const blocked = new Set(body.slice(1).map((cell) => keyOf(cell.c, cell.r)));
  const options = neighbours(head, grid.cols, grid.rows).filter(
    (cell) => !blocked.has(keyOf(cell.c, cell.r)),
  );
  if (options.length === 0) return null;
  const distanceTo = (cell) => {
    let best = Infinity;
    for (const target of targets) {
      best = Math.min(best, Math.abs(target.c - cell.c) + Math.abs(target.r - cell.r));
    }
    return best;
  };
  options.sort((a, b) => distanceTo(a) - distanceTo(b) || rankOf(a.c, a.r) - rankOf(b.c, b.r));
  return options[0];
}

/**
 * Walk the board, eating the nearest target each time. The body trails the head
 * and blocks it, which is what makes the route a snake rather than a scan.
 */
function planPath(grid, options = {}) {
  const cols = grid.cols || GRID.cols;
  const rows = grid.rows || GRID.rows;
  const length = options.length || SERPENT.length;
  const start = options.start || { c: 0, r: 3 };
  const cells = grid.cells || grid;
  const levelAt = (c, r) => {
    const row = cells[r];
    if (!row) return 0;
    const cell = row[c];
    return cell ? cell.level || 0 : 0;
  };

  const targets = [];
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) if (levelAt(c, r) > 0) targets.push({ c, r });
  }
  const targetKeys = new Set(targets.map((cell) => keyOf(cell.c, cell.r)));
  const eaten = new Set();
  const eatOrder = [];
  const path = [{ c: start.c, r: start.r }];
  const body = options.body
    ? options.body.map((cell) => ({ c: cell.c, r: cell.r }))
    : [{ c: start.c, r: start.r }];
  if (!options.body) {
    for (let i = 1; i < length; i += 1) {
      const c = Math.min(start.c + i, cols - 1);
      body.push({ c, r: start.r });
    }
  }

  if (targetKeys.has(keyOf(start.c, start.r))) {
    eaten.add(keyOf(start.c, start.r));
    eatOrder.push({ c: start.c, r: start.r, step: 0 });
  }

  let waits = 0;
  let escapes = 0;
  let replans = 0;

  const apply = (cell) => {
    path.push({ c: cell.c, r: cell.r });
    body.unshift({ c: cell.c, r: cell.r });
    body.length = length;
    if (targetKeys.has(keyOf(cell.c, cell.r)) && !eaten.has(keyOf(cell.c, cell.r))) {
      eaten.add(keyOf(cell.c, cell.r));
      eatOrder.push({ c: cell.c, r: cell.r, step: path.length - 1 });
    }
  };

  while (eaten.size < targets.length && path.length < 6000) {
    const remaining = targets.filter((cell) => !eaten.has(keyOf(cell.c, cell.r)));
    const head = path[path.length - 1];
    const route = nearestRoute(head, body, remaining, { cols, rows });
    if (route) {
      for (const cell of route) apply(cell);
      continue;
    }

    // No target can be reached right now: pause for one step, look again, and
    // if the body is still in the way, step into free space and re-plan.
    waits += 1;
    path.push({ c: head.c, r: head.r });
    const retry = nearestRoute(head, body, remaining, { cols, rows });
    if (retry) {
      for (const cell of retry) apply(cell);
      continue;
    }
    replans += 1;
    const step = escapeStep(head, body, remaining, { cols, rows });
    if (!step) break;
    escapes += 1;
    apply(step);
  }

  const trail = [];
  for (let i = length - 1; i >= 1; i -= 1) {
    trail.push({ c: clamp(start.c + i, 0, cols - 1), r: start.r });
  }
  trail.push(...path);

  return {
    path,
    trail,
    start,
    bodyLength: length,
    targets,
    eatOrder,
    eaten: eaten.size,
    waits,
    escapes,
    replans,
    complete: eaten.size === targets.length,
  };
}

/* ------------------------------------------------------------------ timeline */

function buildTimeline(steps) {
  let step = TIMING.step;
  let total = TIMING.intro + steps * step + TIMING.outro;
  if (total > TIMING.maxLoop) {
    step = Math.max(0.02, (TIMING.maxLoop - TIMING.intro - TIMING.outro) / Math.max(1, steps));
    total = TIMING.intro + steps * step + TIMING.outro;
  }
  const hold = Math.max(0, TIMING.minLoop - total);
  const moveEnd = TIMING.intro + steps * step;
  const T = moveEnd + hold + TIMING.outro;
  return {
    step,
    hold,
    moveEnd,
    total: T,
    regrowStart: moveEnd + hold + TIMING.intro + 0.2,
    regrowEnd: moveEnd + hold + TIMING.intro + 0.2 + TIMING.regrow,
    fadeStart: moveEnd + hold,
  };
}

/* ---------------------------------------------------------------- rendering */

const serpentPoint = (cell) =>
  project(cell.c + 0.5, cell.r + 0.5, SERPENT.lift);

function orbColor(index, length) {
  const t = (index - 1) / Math.max(1, length - 2);
  return t <= 0.5
    ? mix(SERPENT.colors[1], SERPENT.colors[2], t * 2)
    : mix(SERPENT.colors[2], SERPENT.colors[3], (t - 0.5) * 2);
}

function orbRadius(index, length) {
  if (index === 0) return SERPENT.headR;
  const t = (index - 1) / Math.max(1, length - 2);
  return SERPENT.headR - 0.5 - (SERPENT.headR - 0.5 - SERPENT.tailR) * t;
}

function buildOrbGradients() {
  const out = [];
  out.push(
    `<radialGradient id="sn-orb-0" cx="52%" cy="38%" r="62%">
      <stop offset="0" stop-color="#FFFFFF"/>
      <stop offset="0.45" stop-color="#E4FDFF"/>
      <stop offset="1" stop-color="${SERPENT.colors[1]}"/>
    </radialGradient>`,
  );
  for (let index = 1; index < SERPENT.length; index += 1) {
    const color = orbColor(index, SERPENT.length);
    out.push(
      `<radialGradient id="sn-orb-${index}" cx="34%" cy="30%" r="78%">
      <stop offset="0" stop-color="${mix(color, "#FFFFFF", 0.72)}"/>
      <stop offset="0.42" stop-color="${color}"/>
      <stop offset="1" stop-color="${shade(color, 0.62)}"/>
    </radialGradient>`,
    );
  }
  return out.join("\n    ");
}

function cellCenter(c, r) {
  const A = project(c, r);
  const C = project(c + 1, r + 1);
  return [(A[0] + C[0]) / 2, (A[1] + C[1]) / 2];
}

/** One tower symbol per level and row, so dense boards stay small. */
function towerSymbol(level, row) {
  const h = LEVEL_HEIGHT[level];
  const A = project(0, row);
  const B = project(1, row);
  const C = project(1, row + 1);
  const D = project(0, row + 1);
  const A2 = project(0, row, h);
  const B2 = project(1, row, h);
  const C2 = project(1, row + 1, h);
  const D2 = project(0, row + 1, h);
  const cx = (A[0] + C[0]) / 2;
  const cy = (A[1] + C[1]) / 2;
  const local = (point) => [point[0] - cx, point[1] - cy];
  const face = (points, fill) => `<polygon points="${poly(points.map(local))}" fill="${fill}"/>`;
  const ramp = RAMP[level];
  return (
    `<g id="sn-t${level}-${row}">` +
    `<ellipse cx="1.4" cy="3.2" rx="${coord(5.6 * rowScale(row))}" ry="2.8" fill="url(#sn-floor)"/>` +
    face([B, C, C2, B2], ramp.right) +
    face([C, D, D2, C2], ramp.front) +
    face([A2, B2, C2, D2], ramp.top) +
    `</g>`
  );
}

function buildSymbols() {
  const towers = [];
  for (let level = 1; level <= 4; level += 1) {
    for (let row = 0; row < GRID.rows; row += 1) towers.push(towerSymbol(level, row));
  }
  const burst =
    `<g id="sn-burst-mark">` +
    `<circle r="9" fill="none" stroke="${THEME.burst}" stroke-width="1.3"/>` +
    [0, 1, 2, 3]
      .map((index) => {
        const angle = (Math.PI / 2) * index + Math.PI / 4;
        const x0 = Math.cos(angle) * 5;
        const y0 = Math.sin(angle) * 5;
        const x1 = Math.cos(angle) * 9;
        const y1 = Math.sin(angle) * 9;
        return `<line x1="${coord(x0)}" y1="${coord(y0)}" x2="${coord(x1)}" y2="${coord(y1)}" stroke="${THEME.burst}" stroke-width="1.2" stroke-linecap="round"/>`;
      })
      .join("") +
    `</g>`;
  return towers.join("\n    ") + "\n    " + burst;
}

function buildBoardPath(cells) {
  const empty = (c, r) =>
    c >= 0 && c < GRID.cols && r >= 0 && r < GRID.rows && cells[r][c] && cells[r][c].level === 0;
  const parts = [];
  for (let r = 0; r < GRID.rows; r += 1) {
    let startCol = null;
    for (let c = 0; c <= GRID.cols; c += 1) {
      const isCell = c < GRID.cols && empty(c, r);
      if (isCell && startCol === null) startCol = c;
      if (!isCell && startCol !== null) {
        const endCol = c - 1;
        parts.push(
          `M${poly([
            project(startCol, r),
            project(endCol + 1, r),
            project(endCol + 1, r + 1),
            project(startCol, r + 1),
          ]).replaceAll(" ", " L")}Z`,
        );
        startCol = null;
      }
    }
  }

  const edges = [];
  for (let r = 0; r < GRID.rows; r += 1) {
    for (let c = 1; c < GRID.cols; c += 1) {
      if (!empty(c - 1, r) || !empty(c, r)) continue;
      const [x0, y0] = project(c, r);
      const [x1, y1] = project(c, r + 1);
      edges.push(`M${coord(x0)},${coord(y0)}L${coord(x1)},${coord(y1)}`);
    }
  }
  for (let c = 0; c < GRID.cols; c += 1) {
    for (let r = 1; r < GRID.rows; r += 1) {
      if (!empty(c, r - 1) || !empty(c, r)) continue;
      const [x0, y0] = project(c, r);
      const [x1, y1] = project(c + 1, r);
      edges.push(`M${coord(x0)},${coord(y0)}L${coord(x1)},${coord(y1)}`);
    }
  }

  const outline = boardOutline(0);
  return {
    base: `<polygon points="${poly(outline)}" fill="${THEME.board}" stroke="${THEME.boardEdge}" stroke-width="0.7"/>`,
    tiles: parts.length ? `<path d="${parts.join("")}" fill="${THEME.board}"/>` : "",
    grid: edges.length
      ? `<path d="${edges.join("")}" fill="none" stroke="${THEME.boardEdge}" stroke-width="0.55" stroke-opacity="0.75"/>`
      : "",
  };
}

function buildTowers(cells, timeline, targetCount) {
  const T = timeline.total;
  const compact = targetCount > 150;
  const out = [];
  for (let r = 0; r < GRID.rows; r += 1) {
    for (let c = GRID.cols - 1; c >= 0; c -= 1) {
      const cell = cells[r][c];
      if (!cell || cell.level <= 0) continue;
      const [cx, cy] = cellCenter(c, r);
      const eat = (TIMING.intro + cell.step * timeline.step) / T;
      const collapse = TIMING.collapse / T;
      const regrowStart = timeline.regrowStart / T;
      const regrowEnd = timeline.regrowEnd / T;
      const scale = compact
        ? `<animateTransform attributeName="transform" type="scale" calcMode="discrete" dur="${coord(T)}s" repeatCount="indefinite" ` +
          `values="1 1;0 0;1 1" keyTimes="0;${frac(eat)};${frac(regrowStart)}"/>`
        : `<animateTransform attributeName="transform" type="scale" dur="${coord(T)}s" repeatCount="indefinite" ` +
          `values="1 1;1 1;0 0;0 0;1 1;1 1" ` +
          `keyTimes="0;${frac(eat)};${frac(eat + collapse)};${frac(regrowStart)};${frac(regrowEnd)};1"/>`;
      out.push(
        `<g transform="translate(${coord(cx)},${coord(cy)})"><g class="sn-tw"${compact ? "" : ` data-date="${cell.date}"`}>` +
          scale +
          `<use href="#sn-t${cell.level}-${r}"/></g></g>`,
      );
    }
  }
  return out.join("\n      ");
}

function buildBursts(plan, timeline, cells) {
  if (plan.targets.length === 0 || plan.targets.length > MAX_BURSTS) return "";
  const T = timeline.total;
  const out = [];
  for (const eaten of plan.eatOrder) {
    const cell = cells[eaten.r][eaten.c];
    if (!cell) continue;
    const height = LEVEL_HEIGHT[cell.level] || 0;
    const [cx, cy] = cellCenter(eaten.c, eaten.r);
    const y = cy - height * 0.5 * Math.abs(GRID.liftY);
    const start = (TIMING.intro + eaten.step * timeline.step) / T;
    const grow = start + TIMING.burst / T;
    out.push(
      `<g transform="translate(${coord(cx)},${coord(y)})"><g class="sn-burst">` +
        `<animateTransform attributeName="transform" type="scale" dur="${coord(T)}s" repeatCount="indefinite" ` +
        `values="0.25;0.25;1.55;1.55" keyTimes="0;${frac(start)};${frac(grow)};1"/>` +
        `<animate attributeName="opacity" dur="${coord(T)}s" repeatCount="indefinite" ` +
        `values="0;0;1;0;0" keyTimes="0;${frac(start)};${frac(start + 0.15 / T)};${frac(grow)};1"/>` +
        `<use href="#sn-burst-mark"/></g></g>`,
    );
  }
  return out.join("\n      ");
}

function compressPoints(points) {
  if (points.length <= 2) return points;
  const keep = [points[0]];
  for (let index = 1; index < points.length - 1; index += 1) {
    const a = points[index - 1];
    const b = points[index];
    const c = points[index + 1];
    const sameA = a.x === b.x && a.y === b.y;
    const sameC = b.x === c.x && b.y === c.y;
    if (sameA || sameC) continue;
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) > 1e-9) keep.push(b);
  }
  const last = points[points.length - 1];
  if (keep[keep.length - 1].x !== last.x || keep[keep.length - 1].y !== last.y) keep.push(last);
  return keep;
}

function buildSerpent(plan, timeline) {
  const T = timeline.total;
  const last = SERPENT.length - 1;
  const N = plan.path.length - 1;
  const trail = plan.trail;
  const out = [];
  for (let index = last; index >= 0; index -= 1) {
    const cellWindow = trail.slice(last - index, last - index + N + 1);
    const points = [{ t: 0, cell: cellWindow[0] }];
    cellWindow.forEach((cell, step) => {
      points.push({ t: TIMING.intro + step * timeline.step, cell });
    });
    points.push({ t: T, cell: cellWindow[cellWindow.length - 1] });
    const projected = points.map((point) => {
      const [x, y] = serpentPoint(point.cell);
      return { t: point.t, x, y };
    });
    const keep = compressPoints(projected);
    const values = keep.map((point) => `${coord(point.x)},${coord(point.y)}`).join(";");
    const keyTimes = keep.map((point) => frac(point.t / T)).join(";");

    const fadeStart = (timeline.fadeStart + index * TIMING.fadeGap) / T;
    const fadeEnd = fadeStart + TIMING.fade / T;
    const introAt = TIMING.intro / T;
    const opacityTimes =
      fadeStart <= introAt
        ? `0;${frac(fadeStart)};${frac(fadeEnd)};1`
        : `0;${frac(introAt)};${frac(fadeStart)};${frac(fadeEnd)};1`;
    const opacityValues =
      fadeStart <= introAt ? "0.25;1;0;0" : "0.25;1;1;0;0";

    const radius = orbRadius(index, SERPENT.length);
    const start = projected[0];
    const core =
      index === 0
        ? `<circle r="2.5" fill="#FFFFFF" fill-opacity="0.95"/>`
        : "";
    out.push(
      `<g class="sn-seg" transform="translate(${coord(start.x)},${coord(start.y)})">` +
        `<animateTransform attributeName="transform" type="translate" dur="${coord(T)}s" repeatCount="indefinite" ` +
        `values="${values}" keyTimes="${keyTimes}"/>` +
        `<animate attributeName="opacity" dur="${coord(T)}s" repeatCount="indefinite" ` +
        `values="${opacityValues}" keyTimes="${opacityTimes}"/>` +
        `<ellipse cy="${coord(radius * 0.92)}" rx="${coord(radius * 0.9)}" ry="${coord(radius * 0.32)}" fill="${THEME.shadow}" fill-opacity="0.35"/>` +
        `<circle r="${coord(radius)}" fill="url(#sn-orb-${index})"/>` +
        core +
        `</g>`,
    );
  }
  return out.join("\n      ");
}

function seededRandom(seed) {
  let value = seed >>> 0;
  return () => {
    value = (value + 0x6d2b79f5) >>> 0;
    let t = value;
    t = Math.imul(t ^ (t >>> 15), 1 | t);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seedStars(boxes) {
  const random = seededRandom(STAR.seed);
  const board = boardOutline(0);
  const stars = [];
  const lines = [];
  for (let attempt = 0; attempt < 900 && stars.length < STAR.count; attempt += 1) {
    const x = 12 + random() * (CARD.w - 24);
    const y = 12 + random() * (CARD.h - 24);
    const [px, py] = [x, y];
    if (pointInPolygon([px, py], board) || polygonDistance([px, py], board) < 10) continue;
    if (boxes.some((box) => overlaps({ x0: px, x1: px, y0: py, y1: py }, shift(box, 7)))) continue;
    if (stars.some((star) => Math.hypot(star.x - px, star.y - py) < 13)) continue;
    stars.push({
      x: px,
      y: py,
      r: 0.55 + random() * 0.95,
      opacity: 0.35 + random() * 0.55,
      group: stars.length % 3,
    });
  }

  for (let i = 0; i < stars.length && lines.length < 4; i += 1) {
    for (let j = i + 1; j < stars.length && lines.length < 4; j += 1) {
      const a = stars[i];
      const b = stars[j];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (dist < 46 || dist > 130) continue;
      let clear = true;
      for (let k = 1; k <= 4 && clear; k += 1) {
        const x = a.x + ((b.x - a.x) * k) / 5;
        const y = a.y + ((b.y - a.y) * k) / 5;
        if (pointInPolygon([x, y], board) || polygonDistance([x, y], board) < 8) clear = false;
        if (boxes.some((box) => overlaps({ x0: x, x1: x, y0: y, y1: y }, shift(box, 10)))) clear = false;
      }
      if (clear) lines.push([a, b]);
    }
  }
  return { stars, lines };
}

function buildLabels(weekStart) {
  const labels = [];
  let previousMonth = -1;
  let previousColumn = -10;
  for (let week = 0; week < GRID.cols; week += 1) {
    const iso = weekStart[week];
    if (!iso) continue;
    const month = new Date(`${iso}T00:00:00Z`).getUTCMonth();
    if (month === previousMonth) continue;
    previousMonth = month;
    if (week - previousColumn < 2) continue;
    previousColumn = week;
    const [x] = project(week, 0);
    labels.push({
      role: "month",
      text: new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", {
        month: "short",
        timeZone: "UTC",
      }),
      x,
      y: LABEL.monthY,
      size: LABEL.size,
      anchor: "start",
    });
  }

  const weekdays = [
    [1, "Mon"],
    [3, "Wed"],
    [5, "Fri"],
  ];
  for (const [row, text] of weekdays) {
    labels.push({
      role: "weekday",
      text,
      x: LABEL.weekdayX,
      y: project(0, row)[1] + 5,
      size: LABEL.size,
      anchor: "end",
    });
  }

  const less = "Less";
  const more = "More";
  const square = 9;
  const gap = 3;
  const moreWidth = textWidth(more, LABEL.size);
  const lessWidth = textWidth(less, LABEL.size);
  const totalWidth = lessWidth + 8 + 5 * square + 4 * gap + 8 + moreWidth;
  let cursor = CARD.w - 22 - totalWidth;
  labels.push({
    role: "legend",
    text: less,
    x: cursor,
    y: LABEL.legendY,
    size: LABEL.size,
    anchor: "start",
  });
  const squaresX = cursor + lessWidth + 8;
  cursor = squaresX + 5 * square + 4 * gap + 8;
  labels.push({
    role: "legend",
    text: more,
    x: cursor,
    y: LABEL.legendY,
    size: LABEL.size,
    anchor: "start",
  });

  const markup = labels
    .map(
      (entry) =>
        `<text class="sn-label sn-${entry.role}" x="${coord(entry.x)}" y="${coord(entry.y)}" text-anchor="${entry.anchor}">${esc(entry.text)}</text>`,
    )
    .join("\n      ");

  const squares = [];
  const ramp = ["#101A30", RAMP[1].top, RAMP[2].top, RAMP[3].top, RAMP[4].top];
  for (let index = 0; index < 5; index += 1) {
    squares.push(
      `<rect x="${coord(squaresX + index * (square + gap))}" y="${coord(LABEL.legendY - square + 1)}" width="${square}" height="${square}" rx="1.5" fill="${ramp[index]}" ${index === 0 ? `stroke="${THEME.boardEdge}" stroke-width="0.7"` : ""}/>`,
    );
  }

  return {
    markup: markup + "\n      " + squares.join(""),
    boxes: labels.map(textBox),
    labels,
    squaresX,
    squares,
  };
}

function ambientCss() {
  return (
    `<style>\n    ` +
    `@keyframes sn-tw{0%,100%{opacity:.28}50%{opacity:1}}` +
    `@keyframes sn-drift{from{transform:translate(0,0)}to{transform:translate(5px,-3px)}}` +
    `.sn-tw1{animation:sn-tw ${STAR.cycles[0]}s ease-in-out infinite}` +
    `.sn-tw2{animation:sn-tw ${STAR.cycles[1]}s ease-in-out infinite}` +
    `.sn-tw3{animation:sn-tw ${STAR.cycles[2]}s ease-in-out infinite}` +
    `.sn-neb{animation:sn-drift 34s ease-in-out infinite alternate}` +
    `.sn-label{font-family:'Segoe UI',-apple-system,Helvetica,Arial,sans-serif;font-size:${LABEL.size}px;fill:${THEME.label}}` +
    `@media (prefers-reduced-motion: reduce){` +
    `.sn-tw1,.sn-tw2,.sn-tw3,.sn-neb{animation:none}` +
    `}` +
    `\n  </style>`
  );
}

function buildDefs() {
  return (
    `<defs>\n    ` +
    `<linearGradient id="sn-bg" x1="0" y1="0" x2="0.35" y2="1">` +
    `<stop offset="0" stop-color="${THEME.bg[0]}"/>` +
    `<stop offset="0.55" stop-color="${THEME.bg[1]}"/>` +
    `<stop offset="1" stop-color="${THEME.bg[2]}"/></linearGradient>` +
    `<linearGradient id="sn-border" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0" stop-color="${THEME.border[0]}"/>` +
    `<stop offset="1" stop-color="${THEME.border[1]}"/></linearGradient>` +
    `<radialGradient id="sn-neb-blue"><stop offset="0" stop-color="${THEME.nebulaBlue}" stop-opacity="${THEME.nebulaBlueOpacity}"/><stop offset="1" stop-color="${THEME.nebulaBlue}" stop-opacity="0"/></radialGradient>` +
    `<radialGradient id="sn-neb-violet"><stop offset="0" stop-color="${THEME.nebulaViolet}" stop-opacity="${THEME.nebulaVioletOpacity}"/><stop offset="1" stop-color="${THEME.nebulaViolet}" stop-opacity="0"/></radialGradient>` +
    `<radialGradient id="sn-glow"><stop offset="0" stop-color="${THEME.glow}" stop-opacity="0.2"/><stop offset="1" stop-color="${THEME.glow}" stop-opacity="0"/></radialGradient>` +
    `<radialGradient id="sn-floor"><stop offset="0" stop-color="#000000" stop-opacity="0.38"/><stop offset="1" stop-color="#000000" stop-opacity="0"/></radialGradient>` +
    `<clipPath id="sn-clip"><rect x="1" y="1" width="${CARD.w - 2}" height="${CARD.h - 2}" rx="17"/></clipPath>` +
    buildOrbGradients() +
    `\n    ` +
    buildSymbols() +
    `\n    ` +
    ambientCss() +
    `\n  </defs>`
  );
}

const ANIMATED_CLASSES = [];

function buildSnake(stats) {
  const grid = buildGrid(stats);
  const plan = planPath(grid, { length: SERPENT.length });
  const steps = plan.path.length - 1;
  const timeline = buildTimeline(steps);
  const T = timeline.total;

  const stepOf = new Map(plan.eatOrder.map((cell) => [keyOf(cell.c, cell.r), cell.step]));
  for (const row of grid.cells) {
    for (const cell of row) {
      if (cell && cell.level > 0) cell.step = stepOf.get(keyOf(cell.c, cell.r)) ?? 0;
    }
  }

  const labels = buildLabels(grid.weekStart);
  const starField = seedStars(labels.boxes);
  const board = buildBoardPath(grid.cells);
  const towers = buildTowers(grid.cells, timeline, plan.targets.length);
  const bursts = buildBursts(plan, timeline, grid.cells);
  const serpent = buildSerpent(plan, timeline);
  const stars = starField.stars
    .map(
      (star) =>
        `<circle class="sn-tw${star.group + 1}" cx="${coord(star.x)}" cy="${coord(star.y)}" r="${coord(star.r)}" fill="${THEME.star}" opacity="${coord(star.opacity)}"/>`,
    )
    .join("");
  const constellation = starField.lines
    .map(
      ([a, b]) =>
        `<line x1="${coord(a.x)}" y1="${coord(a.y)}" x2="${coord(b.x)}" y2="${coord(b.y)}" stroke="${THEME.constellation}" stroke-opacity="0.18" stroke-width="0.7"/>`,
    )
    .join("");

  const title = `Galaxy contribution snake \u2014 ${nf.format(stats.total)} contributions across ${nf.format(stats.activeDays)} active days`;
  const desc =
    "A comet serpent glides across a tilted 3D star-board, absorbing a glowing tower for every contribution day.";

  const svg =
    `<svg class="sn-svg" xmlns="http://www.w3.org/2000/svg" width="${CARD.w}" height="${CARD.h}" viewBox="0 0 ${CARD.w} ${CARD.h}" role="img" aria-labelledby="sn-title sn-desc">\n` +
    `<title id="sn-title">${esc(title)}</title>\n` +
    `<desc id="sn-desc">${esc(desc)}</desc>\n` +
    buildDefs() +
    `\n<rect x="0.5" y="0.5" width="${CARD.w - 1}" height="${CARD.h - 1}" rx="18" fill="url(#sn-bg)" stroke="url(#sn-border)" stroke-opacity="${THEME.borderOpacity}"/>\n` +
    `<g clip-path="url(#sn-clip)">\n` +
    `<g class="sn-neb"><ellipse cx="300" cy="154" rx="225" ry="104" fill="url(#sn-neb-blue)"/></g>\n` +
    `<g class="sn-neb"><ellipse cx="562" cy="150" rx="205" ry="98" fill="url(#sn-neb-violet)"/></g>\n` +
    `<ellipse cx="378" cy="204" rx="330" ry="30" fill="url(#sn-glow)"/>\n` +
    stars +
    constellation +
    `\n      ${board.base}\n      ${board.tiles}\n      ${board.grid}\n      ${towers}\n      ${bursts}\n      ${labels.markup}\n      ${serpent}\n` +
    `</g>\n</svg>\n`;

  const animations = (svg.match(/<animate(?:Transform)?\b/g) || []).length;

  return {
    svg,
    report: {
      total: stats.total,
      activeDays: stats.activeDays,
      days: stats.days,
      grid,
      plan,
      timeline,
      targetCount: plan.targets.length,
      steps,
      loopSeconds: T,
      waits: plan.waits,
      escapes: plan.escapes,
      complete: plan.complete,
      stars: starField.stars.length,
      starPoints: starField.stars,
      starLines: starField.lines,
      animations,
      labels: labels.labels,
      boxes: labels.boxes,
      boardPolygon: boardOutline(0),
      size: Buffer.byteLength(svg),
    },
  };
}

/* -------------------------------------------------------------------- checks */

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

function checkSnake({ svg, report }, problems) {
  try {
    wellFormed(svg);
  } catch (error) {
    problems.push(`XML is not well formed: ${error.message}`);
  }

  const xmllint = spawnSync("xmllint", ["--noout", "-"], { input: svg, encoding: "utf8" });
  if (!xmllint.error && xmllint.status !== 0) {
    problems.push(`xmllint rejected the file: ${xmllint.stderr.trim()}`);
  }

  if (report.loopSeconds > TIMING.maxLoop + 0.5) {
    problems.push(`loop is ${report.loopSeconds.toFixed(1)}s, over ${TIMING.maxLoop}s`);
  }
  if (!report.complete) problems.push(`planner stopped with ${report.plan.eaten}/${report.targetCount} targets`);

  for (const cell of report.plan.path) {
    if (cell.c < 0 || cell.c >= GRID.cols || cell.r < 0 || cell.r >= GRID.rows) {
      problems.push(`path leaves the board at ${cell.c},${cell.r}`);
      break;
    }
  }

  const targetKeys = new Set(report.plan.targets.map((cell) => keyOf(cell.c, cell.r)));
  const eatenKeys = new Set(report.plan.eatOrder.map((cell) => keyOf(cell.c, cell.r)));
  if (eatenKeys.size !== targetKeys.size) {
    problems.push(`${eatenKeys.size} distinct targets eaten of ${targetKeys.size}`);
  }
  for (const key of targetKeys) {
    if (!eatenKeys.has(key)) problems.push(`target ${key} was never eaten`);
  }

  for (let index = 0; index < report.plan.path.length; index += 1) {
    if (index > 0 && sameCell(report.plan.path[index], report.plan.path[index - 1])) continue;
    const end = (SERPENT.length - 1) + index;
    const window = report.plan.trail.slice(end - (SERPENT.length - 1), end + 1);
    const unique = new Set(window.map((cell) => keyOf(cell.c, cell.r)));
    if (unique.size !== SERPENT.length) {
      problems.push(`segments overlap near step ${index}`);
      break;
    }
  }

  const animated = svg.match(/<animate(?:Transform)?\b/g) || [];
  const limit = report.targetCount > 60 ? report.targetCount + SERPENT.length + 10 : 200;
  if (animated.length > limit) {
    problems.push(`${animated.length} SMIL animations, over the ${limit} limit`);
  }
  const textBlock = svg.match(/<text\b[\s\S]*?<\/text>/g) || [];
  if (textBlock.some((block) => /<animate/.test(block))) problems.push("a text element animates");
  let misplaced = 0;
  for (const match of svg.matchAll(/<animate(?:Transform)?\b/g)) {
    const before = svg.slice(0, match.index);
    const open = before.lastIndexOf("<g ");
    const tag = before.slice(open, before.indexOf(">", open) + 1);
    if (!/class="sn-(?:seg|burst|tw)"/.test(tag)) misplaced += 1;
  }
  if (misplaced > 0) problems.push(`${misplaced} animations sit outside an sn- group`);
  const cssAnimations = [...svg.matchAll(/([^{}@]+)\{[^}]*animation/gi)].map((m) => ({
    selector: m[1].trim(),
    at: m.index,
  }));
  for (const rule of cssAnimations) {
    if (svg[rule.at - 1] === "@") continue;
    if (!rule.selector.split(",").every((part) => /\.sn-/.test(part))) {
      problems.push(`CSS animation on a non-sn selector: ${rule.selector}`);
    }
  }

  for (const box of report.boxes) {
    if (box.x0 < 4 || box.x1 > CARD.w - 4 || box.y0 < 4 || box.y1 > CARD.h - 4) {
      problems.push(`text "${box.text}" leaves the canvas`);
    }
    if (box.size < 14) problems.push(`text "${box.text}" is ${box.size} units`);
  }
  const ratio = contrastRatio(THEME.label, THEME.bg[0]);
  if (ratio < 4.5) problems.push(`label contrast ${ratio.toFixed(2)} is under 4.5`);

  for (const star of report.starPoints) {
    if (pointInPolygon([star.x, star.y], report.boardPolygon)) {
      problems.push(`star inside the board at ${star.x.toFixed(0)},${star.y.toFixed(0)}`);
      break;
    }
    if (report.boxes.some((box) => overlaps({ x0: star.x, x1: star.x, y0: star.y, y1: star.y }, shift(box, 5)))) {
      problems.push(`star behind text at ${star.x.toFixed(0)},${star.y.toFixed(0)}`);
      break;
    }
  }

  if (report.targetCount > 0 && !svg.includes('href="#sn-t')) {
    problems.push("no tower instances");
  }
  if (!svg.includes('class="sn-seg" transform="translate(')) {
    problems.push("the serpent has no static first-frame position");
  }

  const sizeLimit = report.targetCount > 60 ? 130 * 1024 : 100 * 1024;
  if (report.size > sizeLimit) {
    problems.push(`${(report.size / 1024).toFixed(1)} KB is over the ${(sizeLimit / 1024).toFixed(0)} KB limit`);
  }

  const reduced = svg.match(/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{([\s\S]*?)\}\s*(?=<\/style>)/);
  if (!reduced) {
    problems.push("missing reduced-motion block");
  } else {
    for (const name of [".sn-tw1", ".sn-tw2", ".sn-tw3", ".sn-neb"]) {
      if (!reduced[1].includes(name)) problems.push(`reduced motion does not disable ${name}`);
    }
  }
}

/* --------------------------------------------------------------- sample data */

const SAMPLE_ACTIVE = [
  [2, 1, 1],
  [5, 3, 3],
  [8, 5, 2],
  [10, 2, 5],
  [13, 4, 1],
  [16, 6, 4],
  [19, 0, 2],
  [21, 2, 7],
  [23, 3, 1],
  [26, 1, 3],
  [28, 5, 2],
  [31, 4, 5],
  [33, 6, 1],
  [36, 0, 9],
  [38, 2, 2],
  [41, 3, 4],
  [43, 1, 1],
  [46, 4, 3],
  [48, 5, 2],
  [50, 6, 6],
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
  const built = buildSnake(stats);
  const problems = [];
  checkSnake(built, problems);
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
    record("real calendar", () => {
      const built = check(sampleStats());
      const report = built.report;
      const busiest = report.plan.eatOrder.find((cell) => {
        const day = report.days.find(
          (entry) => entry.weekIndex === cell.c && entry.dow === cell.r,
        );
        return day && day.count === 29;
      });
      assert(busiest, "busiest day is not on the serpent's menu");
      assert(report.animations <= 200, `${report.animations} animations`);
      return `${report.targetCount} towers, ${report.steps} steps, ${report.loopSeconds.toFixed(1)}s, ${(report.size / 1024).toFixed(1)} KB`;
    }) && ok;

  ok =
    record("no contributions", () => {
      const built = check(statsFromMatrix(matrixOf(0)));
      assert(built.report.targetCount === 0, "expected an empty board");
      assert(!built.svg.includes('href="#sn-t'), "no towers expected");
      assert(built.svg.includes('class="sn-seg"'), "the serpent should still glide");
      return "empty board, serpent glides along row 3";
    }) && ok;

  ok =
    record("one target", () => {
      const matrix = matrixOf(0);
      matrix[3][17] = 5;
      const built = check(statsFromMatrix(matrix));
      assert(built.report.plan.eaten === 1, "target not eaten");
      assert(built.report.loopSeconds >= TIMING.minLoop, "loop is too short to read");
      return `one tower, ${built.report.steps} steps, ${built.report.loopSeconds.toFixed(1)}s loop`;
    }) && ok;

  ok =
    record("targets at the far edges", () => {
      const matrix = matrixOf(0);
      matrix[0][0] = 4;
      matrix[0][GRID.cols - 1] = 4;
      matrix[GRID.rows - 1][0] = 4;
      matrix[GRID.rows - 1][GRID.cols - 1] = 4;
      const built = check(statsFromMatrix(matrix, "2026-12-31"));
      assert(built.report.plan.eaten === 4, `ate ${built.report.plan.eaten} of 4`);
      return "all four corners eaten, path stayed on the board";
    }) && ok;

  ok =
    record("dense calendar", () => {
      const built = check(statsFromMatrix(matrixOf(20)));
      assert(built.report.loopSeconds <= TIMING.maxLoop + 0.5, "loop over the cap");
      return `${built.report.targetCount} towers, ${built.report.loopSeconds.toFixed(1)}s, ${(built.report.size / 1024).toFixed(1)} KB`;
    }) && ok;

  ok =
    record("snake-blocked corner", () => {
      const cells = Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => ({ level: 0 })));
      cells[0][0] = { level: 4 };
      const body = [
        { c: 2, r: 0 },
        { c: 1, r: 0 },
        { c: 1, r: 1 },
        { c: 0, r: 1 },
        { c: 0, r: 2 },
        { c: 1, r: 2 },
        { c: 2, r: 2 },
        { c: 2, r: 1 },
      ];
      const plan = planPath(
        { cols: 4, rows: 4, cells },
        { start: { c: 2, r: 0 }, body, length: body.length },
      );
      assert(plan.complete, `stopped with ${plan.eaten} target eaten`);
      assert(plan.waits >= 1, "the planner never waited");
      assert(plan.escapes >= 1, "the planner never stepped aside");
      return `${plan.waits} wait(s), ${plan.escapes} re-route(s), target eaten`;
    }) && ok;

  ok =
    record("first frame is complete", () => {
      const built = check(sampleStats());
      assert(built.svg.includes('transform="translate('), "no parked serpent");
      assert(built.svg.includes('values="1 1;1 1;0 0'), "towers do not start standing");
      assert(built.svg.includes("prefers-reduced-motion"), "no reduced-motion guard");
      return "towers stand and the serpent waits at the left edge";
    }) && ok;

  ok =
    record("shaded faces keep their order", () => {
      for (let level = 1; level <= 4; level += 1) {
        const ramp = RAMP[level];
        assert(
          luminance(ramp.top) > luminance(ramp.front) && luminance(ramp.front) > luminance(ramp.right),
          `level ${level} loses its face order`,
        );
      }
      return "top > front > right for every level";
    }) && ok;

  console.log(ok ? "\nAll contribution snake tests passed." : "\nContribution snake tests failed.");
  if (!ok) process.exitCode = 1;
  return ok;
}

/* ---------------------------------------------------------------------- main */

try {
  if (TEST_MODE) {
    runTests();
  } else {
    const stats = SAMPLE ? sampleStats() : await fetchCalendar();
    const built = buildSnake(stats);
    const problems = [];
    checkSnake(built, problems);

    if (problems.length > 0) {
      for (const problem of problems) console.error(`snake: check failed \u2014 ${problem}`);
      process.exitCode = 1;
    } else {
      mkdirSync(dirname(OUTPUT), { recursive: true });
      let existing = "";
      try {
        existing = readFileSync(OUTPUT, "utf8");
      } catch {
        existing = "";
      }
      const changed = existing !== built.svg;
      if (changed) writeFileSync(OUTPUT, built.svg);
      const { report } = built;
      console.log(
        `snake: ${nf.format(stats.total)} contributions over ${nf.format(stats.activeDays)} active days, ` +
          `${report.targetCount} towers, ${report.steps} steps, ${report.loopSeconds.toFixed(1)}s loop`,
      );
      console.log(
        `snake: ${changed ? "wrote" : "unchanged"} ${OUTPUT} (${(report.size / 1024).toFixed(1)} KB, ` +
          `${report.stars} stars, ${report.animations} SMIL animations)`,
      );
    }
  }
} catch (error) {
  console.error(`snake: ${error.message}`);
  process.exitCode = 1;
}
