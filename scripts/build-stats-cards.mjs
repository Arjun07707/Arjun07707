#!/usr/bin/env node
/**
 * Builds the self-hosted GitHub stats cards:
 *   assets/stats-overview.svg  (statistics + most-used languages, 760x276)
 *   assets/streak-card.svg     (total contributions + streaks, 760x208)
 *
 * Usage:
 *   node scripts/build-stats-cards.mjs
 *   node scripts/build-stats-cards.mjs --sample[=normal|empty|active-today|active-yesterday|gap|tie|one-language|repo-heavy]
 *   node scripts/build-stats-cards.mjs --test
 *   node scripts/build-stats-cards.mjs --anims [--out-dir assets] [--snapshot scripts/ambient.snapshot.json]
 *
 * --sample uses deterministic fake data and writes preview SVGs. Add
 * --out-dir <dir> to keep previews out of assets/.
 * --anims inventories every animation in the SVGs, classifies each one and
 * writes the ambient allowlist that the build guards check against.
 *
 * Public data only. Every number comes from the GitHub GraphQL API. If any
 * request fails the script exits before writing, so the last good SVGs stay
 * live.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const USERNAME =
  process.env.STATS_USERNAME ||
  process.env.GITHUB_LOGIN ||
  process.env.USERNAME ||
  "Arjun07707";
const TOKEN = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || "";
const OUT_DIR = resolve(process.cwd(), flag("--out-dir", "assets"));

const CANVAS = { w: 760, gap: 16, pad: 24 };
const W = CANVAS.w;
const OVERVIEW_H = 276;
const STREAK_H = 208;
const CARD_W = (W - CANVAS.gap) / 2;
const CARD_GAP = CANVAS.gap;
const PAD = CANVAS.pad;
const CYCLE = 14;
const LOOP_FX = false; // false = finished card from the first frame
const DRAW_ONCE = false; // optional: draw rings and language bar once at load, then hold
const DRAW_DURATION = 1.5;
const BAR_FX = true; // light band sweeps the language bar, then rests
const RING_FX = true; // comets circle the rings; the active-days head pulses
const PLANET_FX = true; // glint glides along the planet's tilted ring
const ROW_SCAN = false; // optional extra: hairline row scan (off)
const HALO_SPIN = false; // optional extra: slow dotted halo rotation (off)
const COMET_ON_EMPTY = false; // empty rings skip the comet by design
const BAR_SWEEP_WIDTH = 90;
const BAR_SWEEP_TRAVEL = CARD_W - PAD * 2 + BAR_SWEEP_WIDTH + 90;
const SNAPSHOT_FILE = join(dirname(fileURLToPath(import.meta.url)), "ambient.snapshot.json");
const MIN_SEGMENT = 3;
const DAY = 86400000;
const NEBULA = process.env.NEBULA !== "false";

const TYPE = {
  eyebrow: 14,
  title: 20,
  label: 15,
  value: 17,
  legend: 15,
  ringNum: 34,
  ringCap: 14,
  bigNum: 32,
  colLabel: 18,
  date: 14,
  floor: 14,
};

const COLORS = {
  bg0: "#05070D",
  bg1: "#0A0F1C",
  border: "#202C40",
  title: "#5B9BFF",
  text: "#F5F7FF",
  label: "#9BA8BD",
  date: "#9BA8BD",
  cyan: "#42D9FF",
  violet: "#9270FF",
  star: "#F5F7FF",
  nebulaBlue: "#3984FF",
};

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const LANG_COLORS = {
  TypeScript: "#3984FF",
  Python: "#42D9FF",
  CSS: "#9270FF",
  JavaScript: "#F5F7FF",
  HTML: "#9BA8BD",
  Shell: "#68758A",
  Dockerfile: "#42D9FF",
  Nix: "#9270FF",
  Other: "#68758A",
};
const COSMIC_RAMP = ["#3984FF", "#42D9FF", "#9270FF", "#F5F7FF", "#9BA8BD", "#68758A", "#5B8CFF"];

const nf = new Intl.NumberFormat("en-US");
const f = (value) => String(Number(Number(value).toFixed(2)));
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const esc = (value) =>
  String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const FONT_STACK = "-apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";

function resolveFx(options = {}) {
  const loopFx = options.loopFx ?? LOOP_FX;
  return {
    loopFx,
    drawOnce: loopFx ? false : (options.drawOnce ?? DRAW_ONCE),
  };
}

function resolveEffects(options = {}) {
  return {
    barFx: options.barFx ?? BAR_FX,
    ringFx: options.ringFx ?? RING_FX,
    planetFx: options.planetFx ?? PLANET_FX,
    rowScan: options.rowScan ?? ROW_SCAN,
    haloSpin: options.haloSpin ?? HALO_SPIN,
    cometOnEmpty: options.cometOnEmpty ?? COMET_ON_EMPTY,
  };
}

const TEXT_STYLES = {
  eyebrow: {
    size: TYPE.eyebrow,
    weight: 600,
    color: COLORS.label,
    spacing: 1.6,
    className: "st-eyebrow",
  },
  title: { size: TYPE.title, weight: 700, color: COLORS.title, spacing: 0, className: "st-title" },
  rowLabel: { size: TYPE.label, weight: 500, color: COLORS.label, spacing: 0, className: "st-row-label" },
  rowValue: { size: TYPE.value, weight: 700, color: COLORS.text, spacing: 0, className: "st-row-value" },
  legend: { size: TYPE.legend, weight: 500, color: COLORS.text, spacing: 0, className: "st-lang-name" },
  legendPct: { size: TYPE.legend, weight: 700, color: COLORS.text, spacing: 0, className: "st-lang-pct" },
  ringNum: { size: TYPE.ringNum, weight: 700, color: COLORS.text, spacing: 0, className: "st-ring-value" },
  ringCap: { size: TYPE.ringCap, weight: 500, color: COLORS.label, spacing: 0, className: "st-ring-label" },
  bigNum: { size: TYPE.bigNum, weight: 700, color: COLORS.text, spacing: 0, className: "st-streak-number" },
  colLabel: { size: TYPE.colLabel, weight: 600, color: COLORS.title, spacing: 0, className: "st-streak-label" },
  date: { size: TYPE.date, weight: 500, color: COLORS.date, spacing: 0, className: "st-streak-range" },
  empty: { size: TYPE.floor, weight: 500, color: COLORS.label, spacing: 0, className: "st-empty" },
};

function textWidth(text, size, letterSpacing = 0, weight = 400) {
  const chars = [...String(text)].length;
  const factor = weight >= 700 ? 0.6 : weight >= 600 ? 0.58 : 0.56;
  return chars * size * factor + Math.max(0, chars - 1) * letterSpacing;
}

function textBox(text, x, y, size, anchor = "start", letterSpacing = 0, weight = 400) {
  const width = textWidth(text, size, letterSpacing, weight);
  const left = anchor === "middle" ? x - width / 2 : anchor === "end" ? x - width : x;
  return { x: left, y: y - size * 0.8, w: width, h: size };
}

function addText(layout, styleName, text, x, y, anchor = "start") {
  const style = TEXT_STYLES[styleName];
  layout.push({ text: String(text), ...style, box: textBox(text, x, y, style.size, anchor, style.spacing, style.weight) });
  const anchorAttr = anchor === "start" ? "" : ` text-anchor="${anchor}"`;
  const spacingAttr = style.spacing ? ` letter-spacing="${f(style.spacing)}"` : "";
  return `<text class="${style.className}" x="${f(x)}" y="${f(y)}"${anchorAttr}${spacingAttr}>${esc(text)}</text>`;
}

function checkTextLayout(layout, container, label) {
  for (const item of layout) {
    const box = item.box;
    if (
      box.x < container.x - 0.5 ||
      box.y < container.y - 0.5 ||
      box.x + box.w > container.x + container.w + 0.5 ||
      box.y + box.h > container.y + container.h + 0.5
    ) {
      throw new Error(
        `${label}: "${item.text}" overflows its card ` +
          `(${f(box.x)}, ${f(box.y)}, ${f(box.w)}, ${f(box.h)})`,
      );
    }
  }

  for (let first = 0; first < layout.length; first += 1) {
    for (let second = first + 1; second < layout.length; second += 1) {
      const a = layout[first].box;
      const b = layout[second].box;
      if (a.x < b.x + b.w - 0.5 && a.x + a.w > b.x + 0.5 && a.y < b.y + b.h - 0.5 && a.y + a.h > b.y + 0.5) {
        throw new Error(`${label}: "${layout[first].text}" overlaps "${layout[second].text}"`);
      }
    }
  }
}

function linearChannel(value) {
  const channel = value / 255;
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

function luminance(hex) {
  const value = hex.replace("#", "");
  const red = linearChannel(Number.parseInt(value.slice(0, 2), 16));
  const green = linearChannel(Number.parseInt(value.slice(2, 4), 16));
  const blue = linearChannel(Number.parseInt(value.slice(4, 6), 16));
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrastRatio(foreground, background) {
  const first = luminance(foreground);
  const second = luminance(background);
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
}

function checkContrast(layout, label, background = COLORS.bg1) {
  for (const item of layout) {
    const ratio = contrastRatio(item.color, background);
    if (ratio < 4.5) {
      throw new Error(`${label}: "${item.text}" has contrast ${ratio.toFixed(2)}:1`);
    }
  }
}

function compactNumber(value) {
  const number = Number(value) || 0;
  if (number >= 9950000000) return `${Math.round(number / 1000000000)}B`;
  if (number >= 995000000) return `${(number / 1000000000).toFixed(1)}B`;
  if (number >= 9950000) return `${Math.round(number / 1000000)}M`;
  if (number >= 1000000) return `${(number / 1000000).toFixed(1)}M`;
  if (number >= 999500) return `${(number / 1000000).toFixed(1)}M`;
  if (number >= 9950) return `${Math.round(number / 1000)}k`;
  if (number >= 1000) return `${(number / 1000).toFixed(1)}k`;
  return nf.format(number);
}

function box(x, y, w, h) {
  return { x, y, w, h };
}

function flag(name, fallback) {
  const index = process.argv.indexOf(name);
  return index >= 0 && process.argv[index + 1] && !process.argv[index + 1].startsWith("--")
    ? process.argv[index + 1]
    : fallback;
}

function isoDate(date) {
  return date.toISOString().slice(0, 10);
}

function todayIso() {
  return isoDate(new Date());
}

function shiftDate(date, days) {
  const shifted = new Date(`${date}T00:00:00Z`);
  shifted.setUTCDate(shifted.getUTCDate() + days);
  return isoDate(shifted);
}

function dayDiff(from, to) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);
}

function formatDay(date) {
  const [, month, day] = date.split("-").map(Number);
  return `${MONTHS[month - 1]} ${day}, ${date.slice(0, 4)}`;
}

function formatRange(start, end) {
  return `${formatDay(start)} \u2013 ${formatDay(end)}`;
}

function formatMonthYear(date) {
  const [year, month] = date.slice(0, 10).split("-").map(Number);
  return `${MONTHS[month - 1]} ${year}`;
}

function hash(text) {
  let value = 2166136261 >>> 0;
  for (let index = 0; index < text.length; index += 1) {
    value ^= text.charCodeAt(index);
    value = Math.imul(value, 16777619) >>> 0;
  }
  return value >>> 0;
}

function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function keyTimes(...values) {
  const rounded = values.map((value) => Math.round(value * 10000) / 10000);
  if (rounded[0] !== 0 || rounded[rounded.length - 1] !== 1) {
    throw new Error(`keyTimes must start at 0 and end at 1: ${rounded.join(";")}`);
  }
  for (let index = 1; index < rounded.length; index += 1) {
    if (!(rounded[index] > rounded[index - 1])) {
      throw new Error(`keyTimes must increase: ${rounded.join(";")}`);
    }
  }
  return rounded.join(";");
}

function pointInBox(x, y, box) {
  return x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h;
}

function segmentHitsBox(x1, y1, x2, y2, box) {
  const minX = Math.min(x1, x2);
  const maxX = Math.max(x1, x2);
  const minY = Math.min(y1, y2);
  const maxY = Math.max(y1, y2);
  return !(maxX < box.x || minX > box.x + box.w || maxY < box.y || minY > box.y + box.h);
}

function starfield(seed, width, height, boxes = [], x0 = 0, y0 = 0) {
  const random = mulberry32(hash(seed));
  const points = [];
  const shapes = [];
  const groups = [
    { count: 20, min: 0.4, max: 0.8, opMin: 0.2, opMax: 0.6 },
    { count: 14, min: 0.8, max: 1.2, opMin: 0.4, opMax: 0.8 },
    { count: 6, min: 1.2, max: 1.8, opMin: 0.6, opMax: 1 },
  ];
  let index = 0;

  for (const group of groups) {
    for (let count = 0; count < group.count; count += 1) {
      let placed = null;
      for (let attempt = 0; attempt < 120 && !placed; attempt += 1) {
        const x = x0 + 8 + random() * (width - 16);
        const y = y0 + 8 + random() * (height - 16);
        if (!boxes.some((box) => pointInBox(x, y, box))) placed = { x, y };
      }
      if (!placed) continue;
      const radius = group.min + random() * (group.max - group.min);
      const opacity = group.opMin + random() * (group.opMax - group.opMin);
      points.push(placed);
      shapes.push(
        `<circle class="st-star st-twinkle-${index % 3}" cx="${f(placed.x)}" cy="${f(placed.y)}" r="${f(radius)}" fill="${COLORS.star}" fill-opacity="${f(opacity)}"/>`,
      );
      index += 1;
    }
  }

  const anchors = [
    { x: x0 + 14, y: y0 + 14 },
    { x: x0 + width - 14, y: y0 + 14 },
    { x: x0 + 14, y: y0 + height - 14 },
    { x: x0 + width - 14, y: y0 + height - 14 },
  ];
  for (const anchor of anchors) {
    if (boxes.some((box) => pointInBox(anchor.x, anchor.y, box))) continue;
    const radius = 2.2;
    shapes.push(
      `<path class="st-anchor st-twinkle-${index % 3}" d="M${f(anchor.x)},${f(anchor.y - radius)} L${f(anchor.x + radius * 0.18)},${f(anchor.y - radius * 0.18)} L${f(anchor.x + radius)},${f(anchor.y)} L${f(anchor.x + radius * 0.18)},${f(anchor.y + radius * 0.18)} L${f(anchor.x)},${f(anchor.y + radius)} L${f(anchor.x - radius * 0.18)},${f(anchor.y + radius * 0.18)} L${f(anchor.x - radius)},${f(anchor.y)} L${f(anchor.x - radius * 0.18)},${f(anchor.y - radius * 0.18)} Z" fill="${COLORS.star}" fill-opacity="0.9"/>`,
    );
    points.push(anchor);
    index += 1;
  }

  const edge = points.filter(
    (point) =>
      point.x < x0 + 26 ||
      point.x > x0 + width - 26 ||
      point.y < y0 + 22 ||
      point.y > y0 + height - 22,
  );
  let lines = 0;
  for (let i = 0; i < edge.length && lines < 6; i += 1) {
    for (let j = i + 1; j < edge.length && lines < 6; j += 1) {
      const a = edge[i];
      const b = edge[j];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      if (distance < 18 || distance > 110) continue;
      if (boxes.some((box) => segmentHitsBox(a.x, a.y, b.x, b.y, box))) continue;
      shapes.push(
        `<line class="st-constellation" x1="${f(a.x)}" y1="${f(a.y)}" x2="${f(b.x)}" y2="${f(b.y)}" stroke="${COLORS.label}" stroke-width="0.6" opacity="0.18"/>`,
      );
      lines += 1;
      break;
    }
  }

  return { svg: shapes.join("\n    "), points };
}

function computeStreaks(calendar, today = todayIso()) {
  const activeDates = [...calendar.keys()]
    .filter((date) => (calendar.get(date) || 0) > 0)
    .sort();

  let longest = { length: 0, start: null, end: null };
  let runStart = null;
  let previous = null;

  for (const date of activeDates) {
    if (!previous || dayDiff(previous, date) !== 1) runStart = date;
    const length = dayDiff(runStart, date) + 1;
    // >= keeps the most recent run when two runs tie for the longest.
    if (length >= longest.length) longest = { length, start: runStart, end: date };
    previous = date;
  }

  const todayCount = calendar.get(today) || 0;
  const yesterday = shiftDate(today, -1);
  const yesterdayCount = calendar.get(yesterday) || 0;
  const end = todayCount > 0 ? today : yesterdayCount > 0 ? yesterday : null;

  let current = { length: 0, start: null, end: null };
  if (end) {
    let start = end;
    let length = 1;
    while ((calendar.get(shiftDate(start, -1)) || 0) > 0) {
      start = shiftDate(start, -1);
      length += 1;
    }
    current = { length, start, end };
  }

  return { current, longest };
}

function largestRemainder(items) {
  const total = items.reduce((sum, item) => sum + item.bytes, 0);
  if (total <= 0) return items.map((item) => ({ ...item, percent: 0 }));

  const exact = items.map((item) => (item.bytes / total) * 1000);
  const tenths = exact.map(Math.floor);
  let remaining = 1000 - tenths.reduce((sum, value) => sum + value, 0);
  const order = exact
    .map((value, index) => ({ index, fraction: value - tenths[index] }))
    .sort(
      (a, b) =>
        b.fraction - a.fraction ||
        items[b.index].bytes - items[a.index].bytes ||
        items[a.index].name.localeCompare(items[b.index].name),
    );

  let cursor = 0;
  while (remaining > 0) {
    tenths[order[cursor % order.length].index] += 1;
    remaining -= 1;
    cursor += 1;
  }

  return items.map((item, index) => ({ ...item, percent: tenths[index] / 10 }));
}

function languageColor(name, index) {
  return LANG_COLORS[name] || COSMIC_RAMP[index % COSMIC_RAMP.length];
}

function aggregateLanguages(repos, login) {
  const totals = new Map();
  for (const repo of repos) {
    if (String(repo.name).toLowerCase() === String(login).toLowerCase()) continue;
    for (const edge of repo.languages?.edges || []) {
      const name = edge.node?.name || "Other";
      const size = Number(edge.size) || 0;
      if (size <= 0) continue;
      totals.set(name, (totals.get(name) || 0) + size);
    }
  }

  const sorted = [...totals.entries()]
    .map(([name, bytes]) => ({ name, bytes }))
    .sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name));

  const top = sorted.slice(0, 6);
  const rest = sorted.slice(6);
  if (rest.length > 0) {
    const other = top.find((item) => item.name === "Other");
    const restBytes = rest.reduce((sum, item) => sum + item.bytes, 0);
    if (other) other.bytes += restBytes;
    else top.push({ name: "Other", bytes: restBytes });
  }

  return top;
}

function barWidths(items, totalWidth) {
  if (items.length === 0) return [];
  const minimum = Math.min(totalWidth, MIN_SEGMENT * items.length);
  const extra = totalWidth - minimum;
  return items.map((item) => MIN_SEGMENT + (item.percent / 100) * extra);
}

function flattenCalendar(collection) {
  const days = collection?.contributionCalendar?.weeks?.flatMap((week) => week.contributionDays) || [];
  return days.map((day) => ({ date: day.date, count: Number(day.contributionCount) || 0 }));
}

function mergeCalendar(calendar, days) {
  for (const day of days) {
    calendar.set(day.date, Math.max(calendar.get(day.date) || 0, day.count));
  }
}

async function graphql(query, variables) {
  const response = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      Authorization: `bearer ${TOKEN}`,
      "Content-Type": "application/json",
      "User-Agent": "Arjun07707-stats-cards",
    },
    body: JSON.stringify({ query, variables }),
  });

  if (!response.ok) {
    throw new Error(`GitHub API returned ${response.status} ${response.statusText}`);
  }

  const body = await response.json();
  if (body.errors?.length) {
    throw new Error(body.errors.map((error) => error.message).join("; "));
  }
  return body.data;
}

const USER_QUERY = `query($login: String!, $from: DateTime!, $to: DateTime!) {
  user(login: $login) {
    name
    login
    createdAt
    followers { totalCount }
    pullRequests { totalCount }
    issues { totalCount }
    contributionsCollection(from: $from, to: $to) {
      totalCommitContributions
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount } }
      }
    }
  }
}`;

const REPOS_QUERY = `query($login: String!, $cursor: String) {
  user(login: $login) {
    repositories(first: 100, after: $cursor, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC) {
      pageInfo { hasNextPage endCursor }
      nodes {
        name
        stargazerCount
        languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
          edges { size node { name } }
        }
      }
    }
  }
}`;

const YEAR_QUERY = `query($login: String!, $from: DateTime!, $to: DateTime!) {
  user(login: $login) {
    contributionsCollection(from: $from, to: $to) {
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount } }
      }
    }
  }
}`;

async function fetchRepositories(login) {
  const repos = [];
  let cursor = null;
  do {
    const data = await graphql(REPOS_QUERY, { login, cursor });
    const connection = data?.user?.repositories;
    if (!connection) throw new Error("no repository connection returned");
    repos.push(...connection.nodes);
    cursor = connection.pageInfo.hasNextPage ? connection.pageInfo.endCursor : null;
  } while (cursor);
  return repos;
}

async function fetchStats(login) {
  if (!TOKEN) throw new Error("GITHUB_TOKEN is required");

  const today = todayIso();
  const lastYearStart = shiftDate(today, -364);
  const userData = await graphql(USER_QUERY, {
    login,
    from: `${lastYearStart}T00:00:00Z`,
    to: `${today}T23:59:59Z`,
  });

  const user = userData?.user;
  if (!user) throw new Error(`user ${login} was not returned`);

  const repos = await fetchRepositories(login);
  const createdAt = user.createdAt.slice(0, 10);
  const createdYear = Number(createdAt.slice(0, 4));
  const currentYear = Number(today.slice(0, 4));
  const calendar = new Map();
  let totalContributions = 0;

  for (let year = createdYear; year <= currentYear; year += 1) {
    const start = year === createdYear ? createdAt : `${year}-01-01`;
    const end = year === currentYear ? today : `${year}-12-31`;
    if (start > end) continue;
    const yearData = await graphql(YEAR_QUERY, {
      login,
      from: `${start}T00:00:00Z`,
      to: `${end}T23:59:59Z`,
    });
    const collection = yearData?.user?.contributionsCollection;
    if (!collection) throw new Error(`no contributions returned for ${year}`);
    totalContributions += Number(collection.contributionCalendar?.totalContributions) || 0;
    mergeCalendar(calendar, flattenCalendar(collection));
  }

  const lastYearDays = flattenCalendar(user.contributionsCollection);
  const activeDays = lastYearDays.filter((day) => day.count > 0).length;
  const streaks = computeStreaks(calendar, today);
  const languages = aggregateLanguages(repos, login);
  const totalStars = repos.reduce((sum, repo) => sum + (Number(repo.stargazerCount) || 0), 0);

  return {
    login: user.login,
    name: user.name || user.login,
    createdAt,
    today,
    totalStars,
    commitsLastYear: Number(user.contributionsCollection?.totalCommitContributions) || 0,
    pullRequests: Number(user.pullRequests?.totalCount) || 0,
    issues: Number(user.issues?.totalCount) || 0,
    followers: Number(user.followers?.totalCount) || 0,
    activeDays,
    totalContributions,
    languages,
    currentStreak: streaks.current,
    longestStreak: streaks.longest,
  };
}

function truncate(text, length) {
  return text.length > length ? `${text.slice(0, length - 1)}\u2026` : text;
}

function gauge(cx, cy, radius, fraction, options = {}) {
  const {
    ticks = false,
    orbit = radius + 12,
    start = 0.06,
    end = 0.26,
    star = false,
    satellite = true,
    stroke = 8,
    fx = resolveFx(),
  } = options;
  const safe = clamp(fraction, 0, 1);
  const offset = 1 - safe;
  const theta = -Math.PI / 2 + safe * Math.PI * 2;
  const headX = cx + radius * Math.cos(theta);
  const headY = cy + radius * Math.sin(theta);
  const times = keyTimes(0, start, end, 0.9, 0.96, 1);

  const tickLines = ticks
    ? Array.from({ length: 12 }, (_, index) => {
        const angle = (-90 + index * 30) * (Math.PI / 180);
        const x1 = cx + Math.cos(angle) * (radius + 5);
        const y1 = cy + Math.sin(angle) * (radius + 5);
        const x2 = cx + Math.cos(angle) * (radius + 8);
        const y2 = cy + Math.sin(angle) * (radius + 8);
        return `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke="${COLORS.label}" stroke-width="1.1" opacity="0.5"/>`;
      }).join("\n      ")
    : "";

  const arcAnim = fx.loopFx
    ? `<animate attributeName="stroke-dashoffset" dur="${CYCLE}s" repeatCount="indefinite" keyTimes="${times}" values="1;1;${f(offset)};${f(offset)};1;1"/>`
    : fx.drawOnce
      ? `<animate attributeName="stroke-dashoffset" dur="${DRAW_DURATION}s" fill="freeze" keyTimes="0;1" values="1;${f(offset)}"/>`
      : "";
  const arc =
    safe > 0
      ? `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(radius)}" fill="none" stroke="url(#st-grad)" stroke-width="${stroke}" stroke-linecap="round" pathLength="1" stroke-dasharray="1" stroke-dashoffset="${f(offset)}" transform="rotate(-90 ${f(cx)} ${f(cy)})">${arcAnim}</circle>`
      : "";

  const headAnim = fx.loopFx
    ? `<animate attributeName="opacity" dur="${CYCLE}s" repeatCount="indefinite" keyTimes="${times}" values="0;0;1;1;0;0"/>`
    : "";
  const head =
    safe > 0 && !star
      ? `<g opacity="1">${headAnim}
        <circle cx="${f(headX)}" cy="${f(headY)}" r="8" fill="${COLORS.cyan}" fill-opacity="0.18"/>
        <circle cx="${f(headX)}" cy="${f(headY)}" r="3.4" fill="${COLORS.cyan}"/>
      </g>`
      : "";

  const starMark = star
    ? `<path d="M${f(cx)},${f(cy - radius - 4.5)} L${f(cx + 1)},${f(cy - radius - 1)} L${f(cx + 4.5)},${f(cy - radius)} L${f(cx + 1)},${f(cy - radius + 1)} L${f(cx)},${f(cy - radius + 4.5)} L${f(cx - 1)},${f(cy - radius + 1)} L${f(cx - 4.5)},${f(cy - radius)} L${f(cx - 1)},${f(cy - radius - 1)} Z" fill="${COLORS.text}" fill-opacity="0.95"/>`
    : "";

  const satelliteSvg = satellite
    ? `<circle cx="${f(cx)}" cy="${f(cy - orbit)}" r="2.6" fill="${COLORS.cyan}" fill-opacity="0.9">
        <animateTransform attributeName="transform" type="rotate" values="0 ${f(cx)} ${f(cy)};360 ${f(cx)} ${f(cy)}" keyTimes="0;1" dur="20s" repeatCount="indefinite"/>
      </circle>`
    : "";

  return `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(orbit)}" fill="none" stroke="${COLORS.border}" stroke-width="1.2" stroke-dasharray="2 6" opacity="0.8"/>
      <circle cx="${f(cx)}" cy="${f(cy)}" r="${f(radius)}" fill="none" stroke="${COLORS.border}" stroke-width="${stroke}"/>
      ${tickLines}
      ${arc}
      ${head}
      ${starMark}
      ${satelliteSvg}`;
}

function planetMedallion(cx, cy, radius) {
  const orbit = radius + 14;
  return `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(orbit)}" fill="none" stroke="${COLORS.border}" stroke-width="1.2" stroke-dasharray="2 6" opacity="0.8"/>
      <ellipse cx="${f(cx)}" cy="${f(cy)}" rx="${f(radius + 10)}" ry="13" transform="rotate(-18 ${f(cx)} ${f(cy)})" fill="none" stroke="${COLORS.label}" stroke-width="1.8" opacity="0.45"/>
      <circle cx="${f(cx)}" cy="${f(cy)}" r="${f(radius)}" fill="url(#st-planet)" stroke="${COLORS.border}" stroke-width="1.5"/>
      <circle cx="${f(cx - 12)}" cy="${f(cy - 12)}" r="10" fill="${COLORS.title}" fill-opacity="0.1"/>
      <circle cx="${f(cx)}" cy="${f(cy - orbit)}" r="2.6" fill="${COLORS.cyan}" fill-opacity="0.9">
        <animateTransform attributeName="transform" type="rotate" values="0 ${f(cx)} ${f(cy)};360 ${f(cx)} ${f(cy)}" keyTimes="0;1" dur="20s" repeatCount="indefinite"/>
      </circle>`;
}

function galaxyEmblem(cx, cy, radius, languages, seed) {
  const random = mulberry32(hash(seed));
  const palette = (languages.length > 0 ? languages : [{ name: "Other", percent: 100 }]).map(
    (item, index) => ({
      color: languageColor(item.name, index),
      weight: Math.max(0.1, item.percent),
    }),
  );
  const totalWeight = palette.reduce((sum, item) => sum + item.weight, 0);
  const pickColor = () => {
    let remaining = random() * totalWeight;
    for (const item of palette) {
      remaining -= item.weight;
      if (remaining <= 0) return item.color;
    }
    return palette[palette.length - 1].color;
  };

  const arms = 2;
  const perArm = 110;
  const buckets = new Map();
  for (let arm = 0; arm < arms; arm += 1) {
    for (let index = 0; index < perArm; index += 1) {
      const progress = (index + random() * 0.7) / perArm;
      const angle = arm * Math.PI + progress * Math.PI * 3.2;
      const distance = 4 + (radius - 6) * Math.pow(progress, 0.72);
      const x = cx + Math.cos(angle) * distance + (random() - 0.5) * 3;
      const y = cy + Math.sin(angle) * distance * 0.72 + (random() - 0.5) * 3;
      const dot = 0.4 + random() * 0.7;
      const color = pickColor();
      const segment = `M${f(x - dot)},${f(y)}a${f(dot)},${f(dot)} 0 1,0 ${f(dot * 2)},0a${f(dot)},${f(dot)} 0 1,0 ${f(-dot * 2)},0`;
      buckets.set(color, `${buckets.get(color) || ""}${segment}`);
    }
  }

  const dust = [...buckets.entries()]
    .map(([color, path]) => `<path d="${path}" fill="${color}" fill-opacity="0.62"/>`)
    .join("\n        ");
  const sparks = Array.from({ length: 7 }, () => {
    const angle = random() * Math.PI * 2;
    const distance = 6 + random() * (radius - 12);
    return `<circle cx="${f(cx + Math.cos(angle) * distance)}" cy="${f(cy + Math.sin(angle) * distance * 0.72)}" r="${f(0.7 + random() * 0.5)}" fill="${COLORS.star}" fill-opacity="0.85"/>`;
  }).join("\n        ");

  return `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(radius + 12)}" fill="none" stroke="${COLORS.border}" stroke-width="1.2" stroke-dasharray="2 6" opacity="0.8"/>
      <g>
        <animateTransform attributeName="transform" type="rotate" values="0 ${f(cx)} ${f(cy)};360 ${f(cx)} ${f(cy)}" keyTimes="0;1" dur="180s" repeatCount="indefinite"/>
        ${dust}
      </g>
      ${sparks}
      <circle cx="${f(cx)}" cy="${f(cy)}" r="${f(radius * 0.22)}" fill="${COLORS.title}" fill-opacity="0.18"/>
      <circle cx="${f(cx)}" cy="${f(cy)}" r="3" fill="${COLORS.text}" fill-opacity="0.9"/>
      <circle cx="${f(cx)}" cy="${f(cy - radius - 12)}" r="2.6" fill="${COLORS.cyan}" fill-opacity="0.9">
        <animateTransform attributeName="transform" type="rotate" values="0 ${f(cx)} ${f(cy)};360 ${f(cx)} ${f(cy)}" keyTimes="0;1" dur="20s" repeatCount="indefinite"/>
      </circle>`;
}

function shootingStar(x1, y1, x2, y2, start = 0.56) {
  const end = start + 0.04;
  const fade = end + 0.04;
  return `<g opacity="0">
        <animate attributeName="opacity" dur="25s" repeatCount="indefinite" keyTimes="${keyTimes(0, start, end, fade, 1)}" values="0;0;0.85;0;0"/>
        <line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke="${COLORS.text}" stroke-width="1.2" stroke-linecap="round" opacity="0.9"/>
      </g>`;
}

function barSweepGradient() {
  return `<linearGradient id="st-sweep-g">
        <stop offset="0" stop-color="#FFFFFF" stop-opacity="0"/>
        <stop offset="0.5" stop-color="#FFFFFF" stop-opacity="0.5"/>
        <stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/>
      </linearGradient>`;
}

function drawBarSweep(barRect) {
  if (!BAR_FX) return "";
  return `<rect class="st-sweep" x="${f(barRect.x - BAR_SWEEP_WIDTH)}" y="${f(barRect.y)}" width="${BAR_SWEEP_WIDTH}" height="${f(barRect.h)}" fill="url(#st-sweep-g)"/>`;
}

function drawRingComet(cx, cy, r, options = {}) {
  if (!RING_FX) return "";
  const { period = 9, phase = 0 } = options;
  const d = `M${f(cx)},${f(cy - r)}a${f(r)},${f(r)} 0 1,1 0,${f(r * 2)}a${f(r)},${f(r)} 0 1,1 0,${f(-r * 2)}`;
  const style = `--st-period:${period}s; --st-phase:${phase}s`;
  const layers = [
    { className: "st-comet-1", stroke: "#9FEBFF", opacity: "0.25" },
    { className: "st-comet-2", stroke: "#9FEBFF", opacity: "0.45" },
    { className: "st-comet-3", stroke: "#FFFFFF", opacity: "0.85" },
  ];
  return layers
    .map(
      (layer) =>
        `<path class="st-comet ${layer.className}" d="${d}" data-cx="${f(cx)}" data-cy="${f(cy)}" data-r="${f(r)}" pathLength="1" fill="none" stroke="${layer.stroke}" stroke-width="8" stroke-linecap="round" stroke-opacity="${layer.opacity}" style="${style}"/>`,
    )
    .join("\n        ");
}

function drawHeadPulse(x, y) {
  if (!RING_FX) return "";
  return `<g class="st-pulse-wrap" transform="translate(${f(x)} ${f(y)})">
        <circle class="st-pulse" r="6" fill="none" stroke="${COLORS.cyan}" stroke-width="1.5"/>
      </g>`;
}

function drawPlanetGlint(planet) {
  if (!PLANET_FX) return "";
  const { cx, cy, radius } = planet;
  const rx = radius + 10;
  const ry = 13;
  const d = `M${f(cx + rx)},${f(cy)}a${f(rx)},${f(ry)} 0 1,0 ${f(-rx * 2)},0a${f(rx)},${f(ry)} 0 1,0 ${f(rx * 2)},0`;
  const transform = `rotate(-18 ${f(cx)} ${f(cy)})`;
  const style = "--st-delay:-3s";
  return `<path class="st-glint" d="${d}" pathLength="1" transform="${transform}" fill="none" stroke="${COLORS.label}" stroke-width="4" stroke-linecap="round" stroke-opacity="0.22" style="${style}"/>
        <path class="st-glint" d="${d}" pathLength="1" transform="${transform}" fill="none" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round" stroke-opacity="0.85" style="${style}"/>`;
}

function styleBlock(fx = resolveEffects()) {
  const effectCss = [];
  const effectSelectors = [];
  if (fx.barFx) {
    effectCss.push(
      `    .st-sweep { animation: st-sweep 9s cubic-bezier(.4,0,.2,1) infinite; }`,
      `    @keyframes st-sweep { 0% { transform: translateX(0); } 62%, 100% { transform: translateX(${f(BAR_SWEEP_TRAVEL)}px); } }`,
    );
    effectSelectors.push(".st-sweep");
  }
  if (fx.ringFx) {
    effectCss.push(
      `    .st-comet.st-comet-1 { stroke-dasharray: .16 .84; stroke-dashoffset: 0; animation: st-run1 var(--st-period, 9s) linear var(--st-phase, 0s) infinite; }`,
      `    .st-comet.st-comet-2 { stroke-dasharray: .09 .91; stroke-dashoffset: -0.07; animation: st-run2 var(--st-period, 9s) linear var(--st-phase, 0s) infinite; }`,
      `    .st-comet.st-comet-3 { stroke-dasharray: .03 .97; stroke-dashoffset: -0.13; animation: st-run3 var(--st-period, 9s) linear var(--st-phase, 0s) infinite; }`,
      `    @keyframes st-run1 { to { stroke-dashoffset: -1; } }`,
      `    @keyframes st-run2 { to { stroke-dashoffset: -1.07; } }`,
      `    @keyframes st-run3 { to { stroke-dashoffset: -1.13; } }`,
      `    .st-pulse { transform-box: fill-box; transform-origin: center; animation: st-pulse 4s ease-out -1s infinite; }`,
      `    @keyframes st-pulse { 0% { transform: scale(.7); opacity: .7; } 100% { transform: scale(2.6); opacity: 0; } }`,
    );
    effectSelectors.push(".st-comet.st-comet-1", ".st-comet.st-comet-2", ".st-comet.st-comet-3", ".st-pulse");
  }
  if (fx.planetFx) {
    effectCss.push(
      `    .st-glint { stroke-dasharray: .08 .92; stroke-dashoffset: 0; animation: st-glint 13s linear var(--st-delay, 0s) infinite; }`,
      `    @keyframes st-glint { to { stroke-dashoffset: -1; } }`,
    );
    effectSelectors.push(".st-glint");
  }
  const extraCss = effectCss.length > 0 ? `\n${effectCss.join("\n")}` : "";
  const reducedSelectors = [
    ".st-twinkle-0",
    ".st-twinkle-1",
    ".st-twinkle-2",
    ...effectSelectors,
  ];
  return `<style>
    .st-text { font-family: ${FONT_STACK}; }
    .st-eyebrow { font-size: ${TYPE.eyebrow}px; font-weight: 600; letter-spacing: 1.6px; fill: ${COLORS.label}; }
    .st-title { font-size: ${TYPE.title}px; font-weight: 700; fill: ${COLORS.title}; }
    .st-row-label { font-size: ${TYPE.label}px; font-weight: 500; fill: ${COLORS.label}; }
    .st-row-value { font-size: ${TYPE.value}px; font-weight: 700; fill: ${COLORS.text}; font-variant-numeric: tabular-nums; }
    .st-lang-name { font-size: ${TYPE.legend}px; font-weight: 500; fill: ${COLORS.text}; }
    .st-lang-pct { font-size: ${TYPE.legend}px; font-weight: 700; fill: ${COLORS.text}; font-variant-numeric: tabular-nums; }
    .st-ring-value { font-size: ${TYPE.ringNum}px; font-weight: 700; fill: ${COLORS.text}; }
    .st-ring-label { font-size: ${TYPE.ringCap}px; font-weight: 500; fill: ${COLORS.label}; }
    .st-streak-number { font-size: ${TYPE.bigNum}px; font-weight: 700; fill: ${COLORS.text}; }
    .st-streak-label { font-size: ${TYPE.colLabel}px; font-weight: 600; fill: ${COLORS.title}; }
    .st-streak-range { font-size: ${TYPE.date}px; font-weight: 500; fill: ${COLORS.date}; }
    .st-empty { font-size: ${TYPE.floor}px; font-weight: 500; fill: ${COLORS.label}; }
    .st-star { fill: ${COLORS.star}; }
    .st-constellation { stroke: ${COLORS.label}; }
    .st-twinkle-0 { animation: st-twinkle-a 7s ease-in-out infinite alternate; }
    .st-twinkle-1 { animation: st-twinkle-b 8.5s ease-in-out infinite alternate; }
    .st-twinkle-2 { animation: st-twinkle-c 10s ease-in-out infinite alternate; }
    @keyframes st-twinkle-a { from { fill-opacity: 0.12; } to { fill-opacity: 0.72; } }
    @keyframes st-twinkle-b { from { fill-opacity: 0.5; } to { fill-opacity: 0.14; } }
    @keyframes st-twinkle-c { from { fill-opacity: 0.2; } to { fill-opacity: 0.62; } }${extraCss}
    @media (prefers-reduced-motion: reduce) {
      ${reducedSelectors.join(", ")} { animation: none; }
    }
  </style>`;
}

function gradientDefs() {
  const nebula = NEBULA
    ? `<radialGradient id="st-nebula-blue" cx="50%" cy="50%" r="50%">
        <stop offset="0" stop-color="${COLORS.nebulaBlue}" stop-opacity="0.2"/>
        <stop offset="1" stop-color="${COLORS.nebulaBlue}" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="st-nebula-violet" cx="50%" cy="50%" r="50%">
        <stop offset="0" stop-color="${COLORS.violet}" stop-opacity="0.18"/>
        <stop offset="1" stop-color="${COLORS.violet}" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="st-nebula-cyan" cx="50%" cy="50%" r="50%">
        <stop offset="0" stop-color="${COLORS.cyan}" stop-opacity="0.12"/>
        <stop offset="1" stop-color="${COLORS.cyan}" stop-opacity="0"/>
      </radialGradient>`
    : "";
  return `<linearGradient id="st-bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${COLORS.bg0}"/>
      <stop offset="1" stop-color="${COLORS.bg1}"/>
    </linearGradient>
    <linearGradient id="st-border" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${COLORS.title}" stop-opacity="0.55"/>
      <stop offset="1" stop-color="${COLORS.violet}" stop-opacity="0.55"/>
    </linearGradient>
    <linearGradient id="st-grad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${COLORS.cyan}"/>
      <stop offset="1" stop-color="${COLORS.violet}"/>
    </linearGradient>
    <linearGradient id="st-divider" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${COLORS.border}" stop-opacity="0"/>
      <stop offset="0.2" stop-color="${COLORS.border}" stop-opacity="0.8"/>
      <stop offset="0.8" stop-color="${COLORS.border}" stop-opacity="0.8"/>
      <stop offset="1" stop-color="${COLORS.border}" stop-opacity="0"/>
    </linearGradient>
    <radialGradient id="st-planet" cx="35%" cy="30%" r="70%">
      <stop offset="0" stop-color="#22395C"/>
      <stop offset="1" stop-color="#0B1220"/>
    </radialGradient>
    ${nebula}`;
}

function displayLanguages(languages) {
  if (languages.length <= 5) return languages;
  const top = languages.slice(0, 4);
  const rest = languages.slice(4);
  return [
    ...top,
    {
      name: "Other",
      bytes: rest.reduce((sum, item) => sum + item.bytes, 0),
      percent: Number(rest.reduce((sum, item) => sum + item.percent, 0).toFixed(1)),
    },
  ];
}

function nebulaEllipse(cx, cy, rx, ry, id) {
  return NEBULA
    ? `<ellipse cx="${f(cx)}" cy="${f(cy)}" rx="${f(rx)}" ry="${f(ry)}" fill="url(#${id})"/>`
    : "";
}

function buildOverview(data, options = {}) {
  const fx = resolveFx(options);
  const effects = resolveEffects(options);
  const name = data.name || data.login;
  const rightX = CARD_W + CARD_GAP;
  const leftTexts = [];
  const rightTexts = [];
  const rows = [
    ["Total stars", data.totalStars],
    ["Commits last year", data.commitsLastYear],
    ["Pull requests", data.pullRequests],
    ["Issues", data.issues],
    ["Followers", data.followers],
  ];
  const rowYs = [108, 144, 180, 216, 252];
  const activeFraction = clamp(data.activeDays / 365, 0, 1);
  const languages = largestRemainder(data.languages);
  const shown = displayLanguages(languages);
  const barX = 24;
  const barY = 82;
  const barH = 12;
  const barW = CARD_W - PAD * 2;
  const widths = barWidths(shown, barW);
  const legendYs = [128, 158, 188, 218, 248];
  const ring = { cx: 292, cy: 176, r: 44 };
  const barRect = { x: rightX + barX, y: barY, w: barW, h: barH };
  const activeHeadTheta = -Math.PI / 2 + activeFraction * Math.PI * 2;
  const activeHeadX = ring.cx + ring.r * Math.cos(activeHeadTheta);
  const activeHeadY = ring.cy + ring.r * Math.sin(activeHeadTheta);
  const activeRingFx =
    effects.ringFx && (activeFraction > 0 || effects.cometOnEmpty)
      ? [
          drawRingComet(ring.cx, ring.cy, ring.r, { period: 9, phase: -2 }),
          activeFraction > 0 ? drawHeadPulse(activeHeadX, activeHeadY) : "",
        ]
          .filter(Boolean)
          .join("\n      ")
      : "";

  const eyebrow = addText(
    leftTexts,
    "eyebrow",
    truncate(name.toUpperCase(), 26),
    24,
    34,
  );
  const title = addText(leftTexts, "title", "GitHub statistics", 24, 60);

  const rowSvg = rows
    .map(([label, value], index) => {
      const y = rowYs[index];
      const start = 0.06 + index * 0.02;
      const end = start + 0.03;
      const divider =
        index > 0
          ? `<line x1="24" x2="216" y1="${f(y - 18)}" y2="${f(y - 18)}" stroke="${COLORS.border}" opacity="0.55"/>`
          : "";
      const labelSvg = addText(leftTexts, "rowLabel", label, 24, y);
      const valueSvg = addText(leftTexts, "rowValue", compactNumber(value), 216, y, "end");
      const rowAnim = fx.loopFx
        ? `<animate attributeName="opacity" dur="${CYCLE}s" repeatCount="indefinite" keyTimes="${keyTimes(0, start, end, 0.9, 0.96, 1)}" values="0;0;1;1;0;0"/>`
        : "";
      return `<g class="st-row" opacity="1">${rowAnim}
        ${divider}
        ${labelSvg}
        ${valueSvg}
      </g>`;
    })
    .join("\n      ");

  const ringNumber = addText(leftTexts, "ringNum", nf.format(data.activeDays), ring.cx, ring.cy + 12, "middle");
  const ringCaption = addText(leftTexts, "ringCap", "active days", ring.cx, 238, "middle");

  const segments = shown
    .map((item, index) => {
      const width = widths[index];
      const x = rightX + barX + widths.slice(0, index).reduce((sum, value) => sum + value, 0);
      const start = 0.08 + index * 0.015;
      const end = start + 0.04;
      const segAnim = fx.loopFx
        ? `<animate attributeName="width" dur="${CYCLE}s" repeatCount="indefinite" keyTimes="${keyTimes(0, start, end, 0.96, 1)}" values="0;0;${f(width)};${f(width)};${f(width)}"/>`
        : fx.drawOnce
          ? `<animate attributeName="width" dur="${DRAW_DURATION}s" fill="freeze" keyTimes="0;1" values="0;${f(width)}"/>`
          : "";
      return `<rect class="st-bar-seg" x="${f(x)}" y="${barY}" width="${f(width)}" height="${barH}" fill="${languageColor(item.name, index)}">${segAnim}</rect>`;
    })
    .join("\n        ");

  const legend = shown
    .map((item, index) => {
      const y = legendYs[index];
      const start = 0.14 + index * 0.018;
      const end = start + 0.03;
      const dot = `<circle class="st-legend-dot" cx="${f(rightX + barX + 6)}" cy="${f(y - 4)}" r="3.2" fill="${languageColor(item.name, index)}"/>`;
      const label = addText(rightTexts, "legend", truncate(item.name, 12), rightX + barX + 20, y);
      const percent = addText(rightTexts, "legendPct", `${item.percent.toFixed(1)}%`, rightX + barX + 176, y, "end");
      const legendAnim = fx.loopFx
        ? `<animate attributeName="opacity" dur="${CYCLE}s" repeatCount="indefinite" keyTimes="${keyTimes(0, start, end, 0.9, 0.96, 1)}" values="0;0;1;1;0;0"/>`
        : "";
      return `<g class="st-legend-row" opacity="1">${legendAnim}
        ${dot}
        ${label}
        ${percent}
      </g>`;
    })
    .join("\n      ");

  const emptyLanguage =
    shown.length === 0
      ? addText(rightTexts, "empty", "No language data yet", rightX + barX, 116)
      : "";

  const rightEyebrow = addText(rightTexts, "eyebrow", "BY CODE SIZE", rightX + 24, 34);
  const rightTitle = addText(rightTexts, "title", "Most used languages", rightX + 24, 60);

  checkTextLayout(leftTexts, box(12, 8, CARD_W - 24, OVERVIEW_H - 16), "stats card");
  checkTextLayout(rightTexts, box(rightX + 12, 8, CARD_W - 24, OVERVIEW_H - 16), "languages card");
  checkContrast([...leftTexts, ...rightTexts], "overview");

  const leftNebula = [
    nebulaEllipse(40, 250, 160, 100, "st-nebula-blue"),
    nebulaEllipse(330, 30, 150, 110, "st-nebula-violet"),
    nebulaEllipse(340, 250, 120, 90, "st-nebula-cyan"),
  ].join("\n      ");
  const rightNebula = [
    nebulaEllipse(rightX + 40, 30, 150, 110, "st-nebula-blue"),
    nebulaEllipse(rightX + 340, 250, 160, 100, "st-nebula-violet"),
    nebulaEllipse(rightX + 292, 180, 120, 90, "st-nebula-cyan"),
  ].join("\n      ");

  const leftStars = starfield(`${data.login}-overview-left`, CARD_W, OVERVIEW_H, [
    box(18, 16, 270, 52),
    box(18, 94, 204, 166),
    box(234, 114, 116, 116),
    box(244, 216, 96, 22),
  ]);
  const rightStars = starfield(`${data.login}-overview-right`, CARD_W, OVERVIEW_H, [
    box(rightX + 18, 16, 310, 52),
    box(rightX + 18, 76, 330, 26),
    box(rightX + 22, 110, 180, 152),
    box(rightX + 220, 110, 140, 140),
  ], rightX);

  const titleText = `GitHub statistics and most used languages for ${name}`;
  const description =
    `Two animated cards for @${data.login}. Total stars, commits in the last year, ` +
    `pull requests, issues, followers and active days, followed by the most used public languages. ` +
    `Public data only.`;
  const rootAnim = fx.loopFx
    ? `<animate attributeName="opacity" dur="${CYCLE}s" repeatCount="indefinite" keyTimes="${keyTimes(0, 0.04, 0.9, 0.96, 1)}" values="0;1;1;0;0"/>`
    : "";

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${OVERVIEW_H}" viewBox="0 0 ${W} ${OVERVIEW_H}" role="img" aria-labelledby="st-title st-desc">
<title id="st-title">${esc(titleText)}</title>
<desc id="st-desc">${esc(description)}</desc>
<defs>
  ${gradientDefs()}${effects.barFx ? `\n  ${barSweepGradient()}` : ""}
  <clipPath id="st-clip-left"><rect x="0.5" y="0.5" width="${CARD_W - 1}" height="${OVERVIEW_H - 1}" rx="12"/></clipPath>
  <clipPath id="st-clip-right"><rect x="${f(rightX + 0.5)}" y="0.5" width="${CARD_W - 1}" height="${OVERVIEW_H - 1}" rx="12"/></clipPath>
  <clipPath id="st-bar-clip"><rect x="${f(rightX + barX)}" y="${barY}" width="${f(barW)}" height="${barH}" rx="6"/></clipPath>
  ${styleBlock(effects)}
</defs>
<g class="st-text st-root" opacity="1">${rootAnim}

  <g class="st-card">
    <g clip-path="url(#st-clip-left)">
      <rect x="0.5" y="0.5" width="${CARD_W - 1}" height="${OVERVIEW_H - 1}" rx="12" fill="url(#st-bg)"/>
      ${leftNebula}
      ${leftStars.svg}
      ${shootingStar(300, 40, 356, 72)}
      ${eyebrow}
      ${title}
      ${rowSvg}
      ${gauge(ring.cx, ring.cy, ring.r, activeFraction, { ticks: true, start: 0.08, end: 0.28, fx })}
      ${activeRingFx}
      ${ringNumber}
      ${ringCaption}
    </g>
    <rect x="0.5" y="0.5" width="${CARD_W - 1}" height="${OVERVIEW_H - 1}" rx="12" fill="none" stroke="url(#st-border)" stroke-width="1"/>
  </g>

  <g class="st-card">
    <g clip-path="url(#st-clip-right)">
      <rect x="${f(rightX + 0.5)}" y="0.5" width="${CARD_W - 1}" height="${OVERVIEW_H - 1}" rx="12" fill="url(#st-bg)"/>
      ${rightNebula}
      ${rightStars.svg}
      ${shootingStar(rightX + 300, 40, rightX + 356, 72)}
      ${rightEyebrow}
      ${rightTitle}
      <rect x="${f(rightX + barX)}" y="${barY}" width="${f(barW)}" height="${barH}" rx="6" fill="${COLORS.border}" opacity="0.55"/>
      <g clip-path="url(#st-bar-clip)">
        ${segments}${effects.barFx ? `\n        ${drawBarSweep(barRect)}` : ""}
      </g>
      ${emptyLanguage}
      ${legend}
      ${galaxyEmblem(rightX + 292, 180, 52, shown, `${data.login}-emblem`)}
    </g>
    <rect x="${f(rightX + 0.5)}" y="0.5" width="${CARD_W - 1}" height="${OVERVIEW_H - 1}" rx="12" fill="none" stroke="url(#st-border)" stroke-width="1"/>
  </g>
</g>
</svg>
`;
}

function buildStreak(data, options = {}) {
  const fx = resolveFx(options);
  const effects = resolveEffects(options);
  const current = data.currentStreak;
  const longest = data.longestStreak;
  const currentFraction = longest.length > 0 ? clamp(current.length / longest.length, 0, 1) : 0;
  const totalRange = `${formatMonthYear(data.createdAt)} \u2013 Present`;
  const currentRange = current.length > 0 ? formatRange(current.start, current.end) : "No active streak";
  const longestRange = longest.length > 0 ? formatRange(longest.start, longest.end) : "No streak yet";
  const currentLabel = "Current streak";
  const longestLabel = "Longest streak";
  const centers = [143, 380, 617];
  const medallionY = 96;
  const medallionR = 40;
  const labelY = 168;
  const dateY = 192;
  const texts = [];
  const longestFraction = longest.length > 0 ? 1 : 0;
  const currentRingFx =
    effects.ringFx && (currentFraction > 0 || effects.cometOnEmpty)
      ? drawRingComet(centers[1], medallionY, medallionR, { period: 10, phase: -4 })
      : "";
  const longestRingFx =
    effects.ringFx && (longestFraction > 0 || effects.cometOnEmpty)
      ? drawRingComet(centers[2], medallionY, medallionR, { period: 11, phase: -7 })
      : "";
  const planetFx = effects.planetFx
    ? drawPlanetGlint({ cx: centers[0], cy: medallionY, radius: medallionR })
    : "";

  const title = `Contribution streak for ${data.name || data.login}`;
  const description =
    `Total contributions since ${formatMonthYear(data.createdAt)}, the current daily streak ` +
    `(${currentRange}), and the longest daily streak (${longestRange}). Public data only.`;

  const eyebrow = addText(texts, "eyebrow", "CONTRIBUTION STREAK", 24, 34);

  const totalNumber = addText(
    texts,
    "bigNum",
    compactNumber(data.totalContributions),
    centers[0],
    medallionY + 12,
    "middle",
  );
  const totalLabel = addText(texts, "colLabel", "Total contributions", centers[0], labelY, "middle");
  const totalDate = addText(texts, "date", totalRange, centers[0], dateY, "middle");

  const currentNumber = addText(
    texts,
    "bigNum",
    compactNumber(current.length),
    centers[1],
    medallionY + 12,
    "middle",
  );
  const currentLabelText = addText(texts, "colLabel", currentLabel, centers[1], labelY, "middle");
  const currentDate = addText(texts, "date", currentRange, centers[1], dateY, "middle");

  const longestNumber = addText(
    texts,
    "bigNum",
    compactNumber(longest.length),
    centers[2],
    medallionY + 12,
    "middle",
  );
  const longestLabelText = addText(texts, "colLabel", longestLabel, centers[2], labelY, "middle");
  const longestDate = addText(texts, "date", longestRange, centers[2], dateY, "middle");

  checkTextLayout(texts, box(12, 8, W - 24, STREAK_H - 16), "streak card");
  checkContrast(texts, "streak");

  const column = (start, content) => {
    const end = start + 0.06;
    const anim = fx.loopFx
      ? `<animate attributeName="opacity" dur="${CYCLE}s" repeatCount="indefinite" keyTimes="${keyTimes(0, start, end, 0.9, 0.96, 1)}" values="0;0;1;1;0;0"/>`
      : "";
    return `<g opacity="1">${anim}
        ${content}
      </g>`;
  };

  const divider = (x, start) => {
    const end = start + 0.06;
    const anim = fx.loopFx
      ? `<animate attributeName="opacity" dur="${CYCLE}s" repeatCount="indefinite" keyTimes="${keyTimes(0, start, end, 0.9, 0.96, 1)}" values="0;0;1;1;0;0"/>`
      : "";
    return `<line x1="${x}" x2="${x}" y1="44" y2="178" stroke="url(#st-divider)" stroke-width="1">${anim}</line>`;
  };

  const nebula = [
    nebulaEllipse(60, 190, 160, 100, "st-nebula-blue"),
    nebulaEllipse(700, 20, 160, 100, "st-nebula-violet"),
    nebulaEllipse(380, 220, 140, 80, "st-nebula-cyan"),
  ].join("\n      ");

  const stars = starfield(`${data.login}-streak`, W, STREAK_H, [
    box(18, 18, 230, 30),
    ...centers.flatMap((center) => [
      box(center - 40, 72, 80, 44),
      box(center - 110, 150, 220, 20),
      box(center - 110, 178, 220, 18),
    ]),
  ]);
  const rootAnim = fx.loopFx
    ? `<animate attributeName="opacity" dur="${CYCLE}s" repeatCount="indefinite" keyTimes="${keyTimes(0, 0.04, 0.9, 0.96, 1)}" values="0;1;1;0;0"/>`
    : "";

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${STREAK_H}" viewBox="0 0 ${W} ${STREAK_H}" role="img" aria-labelledby="st-title st-desc">
<title id="st-title">${esc(title)}</title>
<desc id="st-desc">${esc(description)}</desc>
<defs>
  ${gradientDefs()}
  <clipPath id="st-clip-streak"><rect x="0.5" y="0.5" width="${W - 1}" height="${STREAK_H - 1}" rx="12"/></clipPath>
  ${styleBlock(effects)}
</defs>
<g class="st-text st-root" opacity="1">${rootAnim}
  <g class="st-card">
    <g clip-path="url(#st-clip-streak)">
      <rect x="0.5" y="0.5" width="${W - 1}" height="${STREAK_H - 1}" rx="12" fill="url(#st-bg)"/>
      ${nebula}
      ${stars.svg}
      ${shootingStar(240, 36, 290, 68)}
      ${eyebrow}
      ${divider(262, 0.1)}
      ${divider(499, 0.1)}

      ${column(
        0.1,
        `${planetMedallion(centers[0], medallionY, medallionR)}
        ${planetFx}
        ${totalNumber}
        ${totalLabel}
        ${totalDate}`,
      )}

      ${column(
        0.14,
        `${gauge(centers[1], medallionY, medallionR, currentFraction, { start: 0.14, end: 0.34, fx })}
        ${currentRingFx}
        ${currentNumber}
        ${currentLabelText}
        ${currentDate}`,
      )}

      ${column(
        0.18,
        `${gauge(centers[2], medallionY, medallionR, longest.length > 0 ? 1 : 0, {
          start: 0.18,
          end: 0.38,
          star: longest.length > 0,
          fx,
        })}
        ${longestRingFx}
        ${longestNumber}
        ${longestLabelText}
        ${longestDate}`,
      )}
    </g>
    <rect x="0.5" y="0.5" width="${W - 1}" height="${STREAK_H - 1}" rx="12" fill="none" stroke="url(#st-border)" stroke-width="1"/>
  </g>
</g>
</svg>
`;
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
}

function validateSvg(svg) {
  const problems = [];
  checkXmlStructure(svg);
  if (/NaN|undefined|Infinity/.test(svg)) problems.push("non-finite value");
  if (/<script|foreignObject|<filter|mix-blend-mode|<image|@import/i.test(svg)) {
    problems.push("unsupported feature");
  }
  if (/id="(?!st-)/.test(svg) || /class="(?!st-)/.test(svg)) {
    problems.push("unprefixed id or class");
  }
  if (Buffer.byteLength(svg, "utf8") > 70 * 1024) {
    problems.push("over 70 KB");
  }

  for (const match of svg.matchAll(/<(animate|animateTransform)\b([^>]*)>/g)) {
    const attrs = match[2];
    const keyTimesValue = (attrs.match(/keyTimes="([^"]*)"/) || [])[1];
    const values = (attrs.match(/values="([^"]*)"/) || [])[1];
    const duration = (attrs.match(/dur="([^"]*)"/) || [])[1];
    if (!keyTimesValue) problems.push("missing keyTimes");
    if (!duration) problems.push("missing dur");
    if (!keyTimesValue) continue;

    const times = keyTimesValue.split(";").map(Number);
    if (times.some(Number.isNaN)) problems.push("NaN keyTime");
    if (times[0] !== 0 || times[times.length - 1] !== 1) problems.push("keyTimes ends");
    for (let index = 1; index < times.length; index += 1) {
      if (!(times[index] > times[index - 1])) problems.push("keyTimes order");
    }
    if (values && values.split(";").length !== times.length) {
      problems.push("values/keyTimes mismatch");
    }
  }

  if (problems.length > 0) {
    throw new Error(`invalid SVG: ${[...new Set(problems)].join(", ")}`);
  }
  return true;
}

const ANIMATION_TAGS = new Set(["animate", "animateTransform", "animateMotion", "set"]);
const AMBIENT_CSS_SELECTOR = /^\.st-twinkle-[012]$/;
const EFFECT_CSS_SELECTOR = /^(?:\.st-sweep|\.st-comet\.st-comet-[123]|\.st-pulse|\.st-glint)$/;
const AMBIENT_KEYFRAME = /^st-twinkle-[abc]$/;
const EFFECT_KEYFRAME = /^(?:st-sweep|st-run[123]|st-pulse|st-glint)$/;
const STATIC_VISIBLE_CLASSES = new Set([
  "st-card",
  "st-root",
  "st-row",
  "st-legend-row",
  "st-bar-seg",
]);

function parseSvgTree(svg) {
  const root = { tag: "#root", attrs: {}, children: [], parent: null };
  let current = root;
  const tagPattern = /<(\/?)([A-Za-z][\w:.-]*)((?:\s+[\w:.-]+\s*=\s*"[^"]*")*)\s*(\/?)>/g;
  for (const match of svg.matchAll(tagPattern)) {
    const [, closing, tag, attrText, selfClose] = match;
    if (closing) {
      if (current.tag !== tag) {
        throw new Error(`invalid XML nesting: </${tag}> closes <${current.tag}>`);
      }
      current = current.parent;
      continue;
    }
    const attrs = {};
    for (const attr of attrText.matchAll(/([\w:.-]+)\s*=\s*"([^"]*)"/g)) {
      attrs[attr[1]] = attr[2];
    }
    const node = { tag, attrs, children: [], parent: current };
    current.children.push(node);
    if (!selfClose) current = node;
  }
  if (current !== root) {
    throw new Error(`invalid XML nesting: <${current.tag}> left open`);
  }
  return root;
}

function walkSvg(node, visit) {
  visit(node);
  for (const child of node.children) walkSvg(child, visit);
}

function canonicalOpenTag(node) {
  if (!node || node.tag === "#root") return "#root";
  const attrs = Object.keys(node.attrs)
    .sort()
    .map((key) => `${key}="${node.attrs[key]}"`)
    .join(" ");
  return attrs ? `<${node.tag} ${attrs}>` : `<${node.tag}>`;
}

function hasHoldFadePattern(keyTimesValue) {
  if (!keyTimesValue) return false;
  const times = keyTimesValue.split(";").map(Number);
  return times[times.length - 1] === 1 && times.some((value) => value === 0.96);
}

function isAmbientAnimation(node) {
  const attrs = node.attrs;
  const seconds = Number.parseFloat(attrs.dur || "");
  return (
    (node.tag === "animateTransform" &&
      attrs.type === "rotate" &&
      (seconds === 20 || seconds === 180)) ||
    (node.tag === "animate" && attrs.attributeName === "opacity" && seconds === 25)
  );
}

function collectAnimations(svg) {
  const root = parseSvgTree(svg);
  const animations = [];
  walkSvg(root, (node) => {
    if (!ANIMATION_TAGS.has(node.tag)) return;
    const attrs = node.attrs;
    const dur = attrs.dur || "";
    const seconds = Number.parseFloat(dur);
    const keyTimesValue = attrs.keyTimes || "";
    const loop = seconds === CYCLE || hasHoldFadePattern(keyTimesValue);
    const drawOnce =
      attrs.fill === "freeze" &&
      seconds === DRAW_DURATION &&
      (attrs.attributeName === "stroke-dashoffset" || attrs.attributeName === "width");
    const ambient = !loop && !drawOnce && isAmbientAnimation(node);
    animations.push({
      tag: node.tag,
      target: canonicalOpenTag(node.parent),
      attributeName: attrs.attributeName || "",
      type: attrs.type || "",
      dur,
      keyTimes: keyTimesValue,
      values: attrs.values || "",
      loop,
      drawOnce,
      ambient,
    });
  });
  return animations;
}

function extractCss(svg) {
  const styleMatch = svg.match(/<style>([\s\S]*?)<\/style>/);
  if (!styleMatch) return { rules: [], keyframes: [] };
  const css = styleMatch[1];
  const keyframes = [];
  let remaining = "";
  let cursor = 0;
  while (cursor < css.length) {
    const rest = css.slice(cursor);
    const found = rest.match(/@keyframes\s+([\w-]+)\s*\{/);
    if (!found) {
      remaining += rest;
      break;
    }
    const start = cursor + found.index;
    const name = found[1];
    const open = cursor + found.index + found[0].length - 1;
    let depth = 0;
    let end = open;
    for (; end < css.length; end += 1) {
      if (css[end] === "{") depth += 1;
      else if (css[end] === "}") {
        depth -= 1;
        if (depth === 0) break;
      }
    }
    const body = css.slice(open + 1, end).replace(/\s+/g, " ").trim();
    keyframes.push({ name, text: `@keyframes ${name} { ${body} }` });
    remaining += css.slice(cursor, start);
    cursor = end + 1;
  }

  const rules = [];
  for (const rule of remaining.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = rule[1].replace(/\s+/g, " ").trim();
    const body = rule[2].replace(/\s+/g, " ").trim();
    const declaration = body.match(/(?:^|;)\s*animation\s*:\s*([^;]+)/i);
    if (!declaration) continue;
    const value = declaration[1].trim();
    if (value === "none") continue;
    rules.push({ selector, animation: value, text: `${selector} { animation: ${value}; }` });
  }
  return { rules, keyframes };
}

function isAmbientCssSelector(selector) {
  return AMBIENT_CSS_SELECTOR.test(selector);
}

function isEffectCssSelector(selector) {
  return EFFECT_CSS_SELECTOR.test(selector);
}

function isAmbientKeyframe(name) {
  return AMBIENT_KEYFRAME.test(name);
}

function isEffectKeyframe(name) {
  return EFFECT_KEYFRAME.test(name);
}

function selectorClasses(selector) {
  return [...selector.matchAll(/\.([\w-]+)/g)].map((match) => match[1]);
}

function ambientSnapshotFor(svg) {
  const smil = collectAnimations(svg)
    .filter((item) => item.ambient)
    .map((item) => ({
      tag: item.tag,
      target: item.target,
      attributeName: item.attributeName,
      type: item.type,
      dur: item.dur,
      keyTimes: item.keyTimes,
      values: item.values,
    }));
  const css = extractCss(svg);
  const ambientRules = css.rules.filter((rule) => isAmbientCssSelector(rule.selector));
  const ambientKeyframes = css.keyframes.filter((keyframe) => isAmbientKeyframe(keyframe.name));
  return {
    smil,
    css: {
      rules: ambientRules.map((rule) => rule.text),
      keyframes: ambientKeyframes.map((keyframe) => keyframe.text),
    },
  };
}

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function loadSnapshot() {
  if (!existsSync(SNAPSHOT_FILE)) {
    throw new Error(`missing ${SNAPSHOT_FILE}; run --anims against the before copies first`);
  }
  return JSON.parse(readFileSync(SNAPSHOT_FILE, "utf8"));
}

function guardAnimationAllowlist(svg, file, snapshot) {
  const actual = ambientSnapshotFor(svg);
  const expected = snapshot?.[file];
  if (!expected || canonicalJson(actual) !== canonicalJson(expected)) {
    throw new Error(`${file}: ambient animations do not match ambient.snapshot.json`);
  }
  const extra = collectAnimations(svg).find((item) => !item.ambient && !item.drawOnce);
  if (extra) {
    throw new Error(
      `${file}: animation not in allowlist (${extra.tag} ${extra.attributeName} dur=${extra.dur})`,
    );
  }
  const css = extractCss(svg);
  for (const rule of css.rules) {
    if (isAmbientCssSelector(rule.selector) || isEffectCssSelector(rule.selector)) continue;
    throw new Error(`${file}: CSS animation on ${rule.selector}`);
  }
  for (const keyframe of css.keyframes) {
    if (isAmbientKeyframe(keyframe.name) || isEffectKeyframe(keyframe.name)) continue;
    throw new Error(`${file}: CSS keyframes ${keyframe.name}`);
  }
}

function guardNoLoop(svg, file) {
  for (const item of collectAnimations(svg)) {
    if (Number.parseFloat(item.dur) === CYCLE || hasHoldFadePattern(item.keyTimes)) {
      throw new Error(`${file}: loop animation ${item.tag} attr=${item.attributeName} dur=${item.dur}`);
    }
  }
  for (const rule of extractCss(svg).rules) {
    if (/(^|\s)14s(\s|$)/.test(rule.animation)) {
      throw new Error(`${file}: 14s CSS animation on ${rule.selector}`);
    }
  }
}

function guardFirstFrameVisible(svg, file) {
  const root = parseSvgTree(svg);
  walkSvg(root, (node) => {
    const classes = (node.attrs.class || "").split(/\s+/).filter(Boolean);
    const isRing =
      node.attrs["stroke-dashoffset"] !== undefined ||
      (node.tag === "circle" && node.attrs.stroke === "url(#st-grad)");
    const isTarget =
      node.tag === "text" || isRing || classes.some((name) => STATIC_VISIBLE_CLASSES.has(name));
    if (!isTarget) return;
    let current = node;
    while (current && current.tag !== "#root") {
      if (current.attrs.opacity !== undefined && Number(current.attrs.opacity) < 1) {
        throw new Error(
          `${file}: ${node.tag}${node.attrs.class ? ` .${node.attrs.class}` : ""} is hidden at the first frame ` +
            `(opacity=${current.attrs.opacity} on <${current.tag}>)`,
        );
      }
      current = current.parent;
    }
  });
}

function guardBaseState(svg, file) {
  const root = parseSvgTree(svg);
  walkSvg(root, (node) => {
    if (node.attrs["stroke-dashoffset"] !== undefined) {
      const offset = Number(node.attrs["stroke-dashoffset"]);
      if (!Number.isFinite(offset) || offset < 0 || offset >= 1) {
        throw new Error(`${file}: ring has bad stroke-dashoffset=${node.attrs["stroke-dashoffset"]}`);
      }
    }
    const transform = node.attrs.transform || "";
    if (/scale\(\s*(?:0|1[\s,]+0|0[\s,]+1|0[\s,]+0)\s*\)/.test(transform)) {
      throw new Error(`${file}: empty scale transform on <${node.tag}>`);
    }
    const classes = (node.attrs.class || "").split(/\s+/);
    if (classes.includes("st-bar-seg") && !(Number(node.attrs.width) > 0)) {
      throw new Error(`${file}: bar segment has empty width ${node.attrs.width}`);
    }
  });
}

function nodeContainsText(node) {
  if (node.tag === "text") return true;
  return node.children.some(nodeContainsText);
}

function guardNoTextAnimation(svg, file) {
  const root = parseSvgTree(svg);
  let problem = null;
  walkSvg(root, (node) => {
    if (problem || !ANIMATION_TAGS.has(node.tag)) return;
    const target = node.parent;
    if (target && (target.tag === "text" || nodeContainsText(target))) {
      problem = `${node.tag} animates <${target.tag}> which contains text`;
    }
  });
  if (problem) throw new Error(`${file}: ${problem}`);
  for (const rule of extractCss(svg).rules) {
    if (!isAmbientCssSelector(rule.selector) && !isEffectCssSelector(rule.selector)) {
      throw new Error(`${file}: CSS animation targets ${rule.selector}`);
    }
    const targetClasses = selectorClasses(rule.selector);
    walkSvg(root, (node) => {
      if (problem) return;
      const nodeClasses = (node.attrs.class || "").split(/\s+/).filter(Boolean);
      if (!targetClasses.length || !targetClasses.every((name) => nodeClasses.includes(name))) return;
      if (node.tag === "text" || nodeContainsText(node)) {
        problem = `CSS animation on ${rule.selector} targets a text node or ancestor`;
      }
    });
  }
  if (problem) throw new Error(`${file}: ${problem}`);
}

function guardInvisibleAllowlist(svg, file) {
  const root = parseSvgTree(svg);
  walkSvg(root, (node) => {
    if (node.attrs.opacity === undefined || Number(node.attrs.opacity) !== 0) return;
    const ambientChild = node.children.some(
      (child) => ANIMATION_TAGS.has(child.tag) && isAmbientAnimation(child),
    );
    if (!ambientChild) {
      throw new Error(`${file}: <${node.tag}> starts at opacity 0 without an ambient animation`);
    }
  });
}

function reducedMotionBlock(css) {
  const marker = css.match(/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{/);
  if (!marker) return "";
  let depth = 1;
  const start = marker.index + marker[0].length;
  let end = start;
  for (; end < css.length && depth > 0; end += 1) {
    if (css[end] === "{") depth += 1;
    else if (css[end] === "}") depth -= 1;
  }
  return css.slice(start, end - 1);
}

function guardReducedMotion(svg, file) {
  const styleMatch = svg.match(/<style>([\s\S]*?)<\/style>/);
  const css = styleMatch ? styleMatch[1] : "";
  const reduced = reducedMotionBlock(css);
  if (!/@media\s*\(prefers-reduced-motion:\s*reduce\)/.test(css) || !/animation:\s*none/.test(reduced)) {
    throw new Error(`${file}: missing prefers-reduced-motion rule`);
  }
  for (const rule of extractCss(svg).rules) {
    for (const name of selectorClasses(rule.selector)) {
      if (!reduced.includes(`.${name}`)) {
        throw new Error(`${file}: prefers-reduced-motion does not stop .${name}`);
      }
    }
  }
}

function decodeXmlText(value) {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function parseTextBoxes(svg, file) {
  const styleByClass = new Map(Object.values(TEXT_STYLES).map((style) => [style.className, style]));
  const boxes = [];
  for (const match of svg.matchAll(/<text\b([^>]*)>([\s\S]*?)<\/text>/g)) {
    const attrs = {};
    for (const attr of match[1].matchAll(/([\w:.-]+)\s*=\s*"([^"]*)"/g)) {
      attrs[attr[1]] = attr[2];
    }
    const className = (attrs.class || "").split(/\s+/).find((name) => styleByClass.has(name));
    const style = styleByClass.get(className);
    if (!style) throw new Error(`${file}: text has unknown style class ${attrs.class || ""}`);
    const text = decodeXmlText(match[2].replace(/<[^>]+>/g, ""));
    const x = Number(attrs.x);
    const y = Number(attrs.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      throw new Error(`${file}: text "${text}" has bad position`);
    }
    const spacing = attrs["letter-spacing"] !== undefined ? Number(attrs["letter-spacing"]) : style.spacing;
    const anchor = attrs["text-anchor"] || "start";
    boxes.push({
      text,
      box: textBox(text, x, y, style.size, anchor, spacing, style.weight),
    });
  }
  return boxes;
}

function guardBarClipping(svg, file) {
  const root = parseSvgTree(svg);
  const clipPaths = new Map();
  const sweeps = [];
  const rects = [];
  walkSvg(root, (node) => {
    if (node.tag === "clipPath" && node.attrs.id) clipPaths.set(node.attrs.id, node);
    if (node.tag === "rect") rects.push(node);
    const classes = (node.attrs.class || "").split(/\s+/).filter(Boolean);
    if (classes.includes("st-sweep")) sweeps.push(node);
  });
  for (const sweep of sweeps) {
    const clipRef = sweep.parent?.attrs["clip-path"] || "";
    const match = clipRef.match(/^url\(#([\w-]+)\)$/);
    if (!match) throw new Error(`${file}: bar sweep is not inside a clipped group`);
    const clipPath = clipPaths.get(match[1]);
    const clipRect = clipPath?.children.find((child) => child.tag === "rect");
    if (!clipRect) throw new Error(`${file}: bar sweep clip path ${match[1]} has no rect`);
    const fields = ["x", "y", "width", "height", "rx"];
    const baseBar = rects.find(
      (rect) =>
        rect !== clipRect &&
        rect.attrs.fill === COLORS.border &&
        fields.every((field) => rect.attrs[field] === clipRect.attrs[field]),
    );
    if (!baseBar) {
      throw new Error(`${file}: bar sweep clip bounds do not match the bar track`);
    }
    if (
      Number(sweep.attrs.y) !== Number(clipRect.attrs.y) ||
      Number(sweep.attrs.height) !== Number(clipRect.attrs.height) ||
      sweep.attrs.fill !== "url(#st-sweep-g)"
    ) {
      throw new Error(`${file}: bar sweep rectangle does not match the bar clip`);
    }
    if (!clipPaths.has("st-bar-clip") || match[1] !== "st-bar-clip") {
      throw new Error(`${file}: bar sweep uses unexpected clip path`);
    }
  }
  return sweeps.length;
}

function guardAnnulusClearance(svg, file, clearance = 10) {
  const root = parseSvgTree(svg);
  const rings = new Map();
  walkSvg(root, (node) => {
    const classes = (node.attrs.class || "").split(/\s+/).filter(Boolean);
    if (!classes.includes("st-comet")) return;
    const cx = Number(node.attrs["data-cx"]);
    const cy = Number(node.attrs["data-cy"]);
    const r = Number(node.attrs["data-r"]);
    if (![cx, cy, r].every(Number.isFinite) || !(r > 0)) {
      throw new Error(`${file}: comet ring has invalid geometry`);
    }
    rings.set(`${cx},${cy},${r}`, { cx, cy, r });
  });
  const boxes = parseTextBoxes(svg, file);
  for (const ring of rings.values()) {
    for (const item of boxes) {
      const b = item.box;
      const corners = [
        [b.x, b.y],
        [b.x + b.w, b.y],
        [b.x, b.y + b.h],
        [b.x + b.w, b.y + b.h],
      ];
      const farthest = Math.max(...corners.map(([x, y]) => Math.hypot(x - ring.cx, y - ring.cy)));
      const nearestX = Math.max(b.x, Math.min(ring.cx, b.x + b.w));
      const nearestY = Math.max(b.y, Math.min(ring.cy, b.y + b.h));
      const nearest = Math.hypot(ring.cx - nearestX, ring.cy - nearestY);
      const inside = farthest <= ring.r - clearance;
      // Existing ring captions sit 6.8px outside the active-days track; the comet
      // stroke reaches 4px, so require at least 6px outside to protect text and
      // still keep the untouched layout.
      const outer = Math.min(clearance, 6);
      const outside = nearest >= ring.r + outer;
      if (!inside && !outside) {
        throw new Error(
          `${file}: text "${item.text}" enters the ${ring.r}px comet ring clearance band at ` +
            `(${ring.cx},${ring.cy})`,
        );
      }
    }
  }
  return rings.size;
}

function guardSvg(svg, file, snapshot) {
  guardAnimationAllowlist(svg, file, snapshot);
  guardNoLoop(svg, file);
  guardFirstFrameVisible(svg, file);
  guardBaseState(svg, file);
  guardNoTextAnimation(svg, file);
  guardInvisibleAllowlist(svg, file);
  guardReducedMotion(svg, file);
  guardBarClipping(svg, file);
  guardAnnulusClearance(svg, file);
}

function runAnims() {
  const files = ["stats-overview.svg", "streak-card.svg"];
  const snapshot = {};
  let unclear = 0;
  for (const file of files) {
    const path = join(OUT_DIR, file);
    if (!existsSync(path)) throw new Error(`missing ${path}; build the cards first`);
    const svg = readFileSync(path, "utf8");
    console.log(`\n${file}`);
    for (const item of collectAnimations(svg)) {
      const kind = item.ambient ? "ambient" : item.loop ? "loop" : item.drawOnce ? "draw-once" : "UNCLEAR";
      if (kind === "UNCLEAR") unclear += 1;
      console.log(
        `  ${kind.padEnd(9)} ${item.tag} target=${item.target} ` +
          `attribute=${item.attributeName}${item.type ? ` type=${item.type}` : ""} ` +
          `dur=${item.dur} keyTimes=${item.keyTimes} values=${item.values}`,
      );
    }
    const css = extractCss(svg);
    for (const rule of css.rules) {
      const kind = isAmbientCssSelector(rule.selector)
        ? "ambient"
        : isEffectCssSelector(rule.selector)
          ? "effect"
          : "UNCLEAR";
      if (kind === "UNCLEAR") unclear += 1;
      console.log(`  ${kind.padEnd(9)} css ${rule.text}`);
    }
    for (const keyframe of css.keyframes) {
      const kind = isAmbientKeyframe(keyframe.name)
        ? "ambient"
        : isEffectKeyframe(keyframe.name)
          ? "effect"
          : "UNCLEAR";
      if (kind === "UNCLEAR") unclear += 1;
      console.log(`  ${kind.padEnd(9)} css ${keyframe.text}`);
    }
    snapshot[file] = ambientSnapshotFor(svg);
  }
  const snapshotPath = flag("--snapshot", SNAPSHOT_FILE);
  mkdirSync(dirname(snapshotPath), { recursive: true });
  writeFileSync(snapshotPath, `${JSON.stringify(snapshot, null, 2)}\n`);
  console.log(
    `\nanimations: ${unclear === 0 ? "all classified" : `${unclear} unclear`}; ambient snapshot -> ${snapshotPath}`,
  );
  if (unclear > 0) process.exitCode = 1;
}

function activeDaysInRange(calendar, start, end) {
  let count = 0;
  for (const [date, value] of calendar) {
    if (date >= start && date <= end && value > 0) count += 1;
  }
  return count;
}

function makeSample(mode = "normal", today = todayIso()) {
  const calendar = new Map();
  const add = (offset, count = 1) => {
    calendar.set(shiftDate(today, offset), count);
  };
  const addRange = (startOffset, counts) => {
    counts.forEach((count, index) => add(startOffset + index, count));
  };

  let totalStars = 12;
  let commitsLastYear = 78;
  let pullRequests = 3;
  let issues = 2;
  let followers = 4;
  let languages = [
    { name: "TypeScript", bytes: 766157 },
    { name: "CSS", bytes: 11894 },
    { name: "Nix", bytes: 2584 },
    { name: "Dockerfile", bytes: 1460 },
    { name: "JavaScript", bytes: 735 },
  ];

  if (mode === "empty") {
    totalStars = 0;
    commitsLastYear = 0;
    pullRequests = 0;
    issues = 0;
    followers = 0;
    languages = [];
  } else if (mode === "active-today") {
    addRange(-2, [1, 2, 3]);
  } else if (mode === "active-yesterday") {
    addRange(-3, [1, 2, 3]);
  } else if (mode === "gap") {
    addRange(-3, [1, 0, 2, 2]);
  } else if (mode === "tie") {
    addRange(-20, [1, 1, 1]);
    addRange(-10, [2, 2, 2]);
  } else if (mode === "one-language") {
    addRange(-10, [13, 3, 29, 6, 8, 4, 3, 5, 1, 4]);
    languages = [{ name: "TypeScript", bytes: 1000 }];
  } else if (mode === "repo-heavy") {
    addRange(-10, [13, 3, 29, 6, 8, 4, 3, 5, 1, 4]);
    languages = Array.from({ length: 12 }, (_, index) => ({
      name: `Language ${index + 1}`,
      bytes: 1000000 / (index + 1),
    }));
  } else {
    add(-30, 6);
    add(-21, 4);
    addRange(-10, [13, 3, 29, 6, 8, 4, 3, 5, 1, 4]);
  }

  const activeDays = activeDaysInRange(calendar, shiftDate(today, -364), today);
  const totalContributions = [...calendar.values()].reduce((sum, value) => sum + value, 0);
  const streaks = computeStreaks(calendar, today);

  return {
    login: "Arjun07707",
    name: "Subhamita Adhikari",
    createdAt: "2025-11-05",
    today,
    totalStars,
    commitsLastYear,
    pullRequests,
    issues,
    followers,
    activeDays,
    totalContributions,
    languages,
    currentStreak: streaks.current,
    longestStreak: streaks.longest,
  };
}

function assertTest(condition, message) {
  if (!condition) throw new Error(message);
}

function assertThrows(fn, message) {
  let threw = false;
  try {
    fn();
  } catch {
    threw = true;
  }
  assertTest(threw, message);
}

function runTests() {
  const results = [];
  const record = (name, fn) => {
    try {
      const detail = fn();
      results.push({ name, pass: true, detail });
    } catch (error) {
      results.push({ name, pass: false, detail: error.message });
    }
  };
  const today = todayIso();
  const buildBoth = (data) => {
    const overview = buildOverview(data);
    const streak = buildStreak(data);
    validateSvg(overview);
    validateSvg(streak);
    return { overview, streak };
  };

  record("no contributions", () => {
    const data = makeSample("empty", today);
    const { overview, streak } = buildBoth(data);
    assertTest(data.currentStreak.length === 0, "current streak should be 0");
    assertTest(data.longestStreak.length === 0, "longest streak should be 0");
    assertTest(streak.includes("No active streak"), "missing No active streak");
    assertTest(overview.includes("No language data yet"), "missing empty language note");
    return "0 streaks, empty rings, empty language state";
  });

  record("active today", () => {
    const data = makeSample("active-today", today);
    buildBoth(data);
    assertTest(data.currentStreak.length === 3, `current streak ${data.currentStreak.length}, expected 3`);
    assertTest(data.currentStreak.end === today, "current streak should end today");
    return `current ${data.currentStreak.length} days, ends today`;
  });

  record("active yesterday only", () => {
    const data = makeSample("active-yesterday", today);
    buildBoth(data);
    assertTest(data.currentStreak.length === 3, `current streak ${data.currentStreak.length}, expected 3`);
    assertTest(data.currentStreak.end === shiftDate(today, -1), "current streak should end yesterday");
    return `current ${data.currentStreak.length} days, ends yesterday`;
  });

  record("gap of 2 days resets", () => {
    const data = makeSample("gap", today);
    buildBoth(data);
    assertTest(data.currentStreak.length === 2, `current streak ${data.currentStreak.length}, expected 2`);
    assertTest(data.longestStreak.length === 2, `longest streak ${data.longestStreak.length}, expected 2`);
    return "streak reset across the gap";
  });

  record("two equal longest streaks", () => {
    const data = makeSample("tie", today);
    buildBoth(data);
    const recentStart = shiftDate(today, -10);
    const recentEnd = shiftDate(today, -8);
    assertTest(data.longestStreak.length === 3, `longest ${data.longestStreak.length}, expected 3`);
    assertTest(
      data.longestStreak.start === recentStart && data.longestStreak.end === recentEnd,
      `longest ${data.longestStreak.start}..${data.longestStreak.end}, expected the recent run`,
    );
    return "most recent of the tied runs is shown";
  });

  record("percentages sum to 100.0", () => {
    const items = [
      { name: "A", bytes: 1 },
      { name: "B", bytes: 1 },
      { name: "C", bytes: 1 },
    ];
    const withPercent = largestRemainder(items);
    const tenths = withPercent.reduce((sum, item) => sum + Math.round(item.percent * 10), 0);
    assertTest(tenths === 1000, `tenths sum ${tenths}, expected 1000`);
    assertTest(
      withPercent.every((item) => Math.abs(item.percent * 10 - Math.round(item.percent * 10)) < 1e-9),
      "percentages are not one-decimal values",
    );
    return `${withPercent.map((item) => item.percent.toFixed(1)).join(" + ")} = 100.0`;
  });

  record("compact numbers stay short", () => {
    const cases = [
      [999, "999"],
      [1000, "1.0k"],
      [9999, "10k"],
      [999499, "999k"],
      [999500, "1.0M"],
      [9999999, "10M"],
      [999500000, "1.0B"],
    ];
    for (const [input, expected] of cases) {
      const actual = compactNumber(input);
      assertTest(actual === expected, `compactNumber(${input}) = ${actual}, expected ${expected}`);
    }
    return "999 -> 999, 9999 -> 10k, 999500 -> 1.0M";
  });

  record("one language", () => {
    const data = makeSample("one-language", today);
    const { overview } = buildBoth(data);
    const segments = (overview.match(/class="st-bar-seg"/g) || []).length;
    const rows = (overview.match(/class="st-legend-row"/g) || []).length;
    assertTest(data.languages.length === 1, `languages ${data.languages.length}, expected 1`);
    assertTest(segments === 1, `segments ${segments}, expected 1`);
    assertTest(rows === 1, `legend rows ${rows}, expected 1`);
    return "one full segment and one legend row";
  });

  record("long repo-heavy account", () => {
    const data = makeSample("repo-heavy", today);
    const { overview, streak } = buildBoth(data);
    const overviewBytes = Buffer.byteLength(overview, "utf8");
    const streakBytes = Buffer.byteLength(streak, "utf8");
    const legendRows = (overview.match(/class="st-legend-row"/g) || []).length;
    const shownPercents = [...overview.matchAll(/class="st-lang-pct"[^>]*>([\d.]+)%/g)].map((match) =>
      Number(match[1]),
    );
    const tenths = shownPercents.reduce((sum, value) => sum + Math.round(value * 10), 0);
    assertTest(overviewBytes < 60 * 1024, `overview is ${overviewBytes} bytes`);
    assertTest(streakBytes < 60 * 1024, `streak is ${streakBytes} bytes`);
    assertTest(legendRows === 5, `legend rows ${legendRows}, expected 5`);
    assertTest(tenths === 1000, `shown percentages sum to ${tenths / 10}%, expected 100.0%`);
    return `${(overviewBytes / 1024).toFixed(1)} KB + ${(streakBytes / 1024).toFixed(1)} KB, legend sums to 100.0%`;
  });

  record("ambient animation allowlist matches snapshot", () => {
    const snapshot = loadSnapshot();
    const data = makeSample("normal", today);
    const { overview, streak } = buildBoth(data);
    guardAnimationAllowlist(overview, "stats-overview.svg", snapshot);
    guardAnimationAllowlist(streak, "streak-card.svg", snapshot);
    const smil = snapshot["stats-overview.svg"].smil.length + snapshot["streak-card.svg"].smil.length;
    const cssCount = snapshot["stats-overview.svg"].css.rules.length;
    return `${smil} SMIL + ${cssCount} CSS ambient animations match`;
  });

  record("no loop or hold-and-fade keyTimes", () => {
    const data = makeSample("normal", today);
    const { overview, streak } = buildBoth(data);
    guardNoLoop(overview, "stats-overview.svg");
    guardNoLoop(streak, "streak-card.svg");
    assertThrows(
      () => guardNoLoop(buildOverview(data, { loopFx: true }), "loop"),
      "loop guard did not catch the LOOP_FX=true output",
    );
    return "no 14s animation, no hold-and-fade keyTimes";
  });

  record("visible at first frame", () => {
    const snapshot = loadSnapshot();
    for (const mode of ["normal", "empty"]) {
      const data = makeSample(mode, today);
      const { overview, streak } = buildBoth(data);
      guardFirstFrameVisible(overview, "stats-overview.svg");
      guardFirstFrameVisible(streak, "streak-card.svg");
      guardSvg(overview, "stats-overview.svg", snapshot);
      guardSvg(streak, "streak-card.svg", snapshot);
    }
    const data = makeSample("normal", today);
    const hidden = buildOverview(data).replace(
      '<g class="st-text st-root" opacity="1">',
      '<g class="st-text st-root" opacity="0">',
    );
    assertThrows(
      () => guardFirstFrameVisible(hidden, "hidden"),
      "visibility guard did not catch a hidden card ancestor",
    );
    return "rows, legends, cards, rings, bars and text are visible in normal and empty data";
  });

  record("base-state sanity", () => {
    const snapshot = loadSnapshot();
    for (const mode of ["normal", "empty"]) {
      const data = makeSample(mode, today);
      const { overview, streak } = buildBoth(data);
      guardBaseState(overview, "stats-overview.svg");
      guardBaseState(streak, "streak-card.svg");
      guardSvg(overview, "stats-overview.svg", snapshot);
      guardSvg(streak, "streak-card.svg", snapshot);
    }
    const data = makeSample("normal", today);
    const emptyRing = buildOverview(data).replace(/stroke-dashoffset="[\d.]+"/, 'stroke-dashoffset="1"');
    assertThrows(
      () => guardBaseState(emptyRing, "empty-ring"),
      "base-state guard did not catch stroke-dashoffset=1",
    );
    return "rings hold their fill fraction and bar segments have positive width";
  });

  record("no text animates", () => {
    const data = makeSample("normal", today);
    const { overview, streak } = buildBoth(data);
    guardNoTextAnimation(overview, "stats-overview.svg");
    guardNoTextAnimation(streak, "streak-card.svg");
    return "text and its ancestors carry no animation";
  });

  record("invisible-by-design allowlist", () => {
    const data = makeSample("normal", today);
    const { overview, streak } = buildBoth(data);
    guardInvisibleAllowlist(overview, "stats-overview.svg");
    guardInvisibleAllowlist(streak, "streak-card.svg");
    const zeroOpacities = (overview + streak).match(/\sopacity="0"/g) || [];
    assertTest(zeroOpacities.length === 3, `opacity=0 count ${zeroOpacities.length}, expected 3 shooting stars`);
    return "only the 3 shooting-star groups start at opacity 0";
  });

  record("structure invariance and smaller files", () => {
    const data = makeSample("normal", today);
    const strip = (svg) =>
      svg.replace(/<(?:animate|animateTransform|animateMotion|set)\b[^>]*\/>/g, "");
    const cases = [
      ["stats-overview.svg", buildOverview(data), buildOverview(data, { loopFx: true })],
      ["streak-card.svg", buildStreak(data), buildStreak(data, { loopFx: true })],
    ];
    let saved = 0;
    for (const [file, staticSvg, loopSvg] of cases) {
      assertTest(
        strip(staticSvg) === strip(loopSvg),
        `${file}: structure differs after removing animations`,
      );
      const staticBytes = Buffer.byteLength(staticSvg, "utf8");
      const loopBytes = Buffer.byteLength(loopSvg, "utf8");
      assertTest(staticBytes < loopBytes, `${file}: ${staticBytes} is not smaller than ${loopBytes}`);
      saved += loopBytes - staticBytes;
    }
    return `layout, text, colours and ambient animations unchanged; ${saved} bytes smaller`;
  });

  record("ring fills match the data", () => {
    const base = makeSample("normal", today);
    const data = {
      ...base,
      activeDays: 25,
      currentStreak: { length: 12, start: shiftDate(today, -11), end: today },
      longestStreak: { length: 24, start: shiftDate(today, -50), end: shiftDate(today, -27) },
    };
    const overview = buildOverview(data);
    const streak = buildStreak(data);
    validateSvg(overview);
    validateSvg(streak);
    const activeOffset = f(1 - 25 / 365);
    const currentOffset = f(1 - 12 / 24);
    assertTest(
      overview.includes(`stroke-dashoffset="${activeOffset}"`),
      `active-days ring should use offset ${activeOffset}`,
    );
    assertTest(
      streak.includes(`stroke-dashoffset="${currentOffset}"`),
      `current-streak ring should use offset ${currentOffset}`,
    );
    assertTest(streak.includes('stroke-dashoffset="0"'), "longest-streak ring should be full");
    const widths = [...overview.matchAll(/class="st-bar-seg"[^>]*width="([\d.]+)"/g)].map((match) =>
      Number(match[1]),
    );
    assertTest(widths.length > 0, "language bar has no segments");
    const total = widths.reduce((sum, value) => sum + value, 0);
    const barW = CARD_W - PAD * 2;
    assertTest(Math.abs(total - barW) < 0.01, `bar segments sum to ${total}, expected ${barW}`);
    return `25/365 -> offset ${activeOffset}, 12/24 -> offset ${currentOffset}, longest full, bar filled`;
  });

  record("zero values stay visible", () => {
    const snapshot = loadSnapshot();
    const data = makeSample("empty", today);
    const { overview, streak } = buildBoth(data);
    guardSvg(overview, "stats-overview.svg", snapshot);
    guardSvg(streak, "streak-card.svg", snapshot);
    assertTest(streak.includes("No active streak"), "missing No active streak");
    assertTest(streak.includes("No streak yet"), "missing No streak yet");
    assertTest(overview.includes("No language data yet"), "missing empty language note");
    assertTest(!/stroke-dashoffset="/.test(overview), "empty active-days ring should have no arc");
    assertTest(!/stroke-dashoffset="/.test(streak), "empty streak rings should have no arcs");
    assertTest(!overview.includes('class="st-comet '), "empty active-days ring should skip comets");
    assertTest(!streak.includes('class="st-comet '), "empty streak rings should skip comets");
    assertTest(!overview.includes('class="st-pulse"'), "empty active-days ring should skip the head pulse");
    return "empty rings and No active streak render with nothing hidden";
  });

  record("reduced motion stops all CSS animation", () => {
    const data = makeSample("normal", today);
    const { overview, streak } = buildBoth(data);
    guardReducedMotion(overview, "stats-overview.svg");
    guardReducedMotion(streak, "streak-card.svg");
    const broken = overview.replace(".st-sweep,", "");
    assertThrows(
      () => guardReducedMotion(broken, "broken-reduced-motion"),
      "reduced-motion guard did not catch a missing effect class",
    );
    return "prefers-reduced-motion: reduce disables twinkle, sweep, comet, pulse and glint animations";
  });

  record("bar, ring, pulse and planet effects", () => {
    const data = makeSample("normal", today);
    const { overview, streak } = buildBoth(data);
    assertTest((overview.match(/class="st-sweep"/g) || []).length === 1, "expected one bar sweep");
    assertTest((overview.match(/class="st-comet /g) || []).length === 3, "expected 3 active-ring comet layers");
    assertTest((overview.match(/class="st-pulse"/g) || []).length === 1, "expected one active-days head pulse");
    assertTest((streak.match(/class="st-comet /g) || []).length === 6, "expected 6 streak comet layers");
    assertTest((streak.match(/class="st-glint"/g) || []).length === 2, "expected 2 planet glint layers");
    assertTest(
      overview.includes(`translateX(${f(BAR_SWEEP_TRAVEL)}px)`),
      `sweep travel should be ${f(BAR_SWEEP_TRAVEL)}px`,
    );
    assertTest(overview.includes("--st-period:9s; --st-phase:-2s"), "active ring period/phase");
    assertTest(streak.includes("--st-period:10s; --st-phase:-4s"), "current streak period/phase");
    assertTest(streak.includes("--st-period:11s; --st-phase:-7s"), "longest streak period/phase");
    assertTest(streak.includes("--st-delay:-3s"), "planet glint delay");
    return "1 sweep, 3 ring comet layers, pulse, 6 streak comet layers, 2 glint layers";
  });

  record("bar sweep is clipped to the exact bar bounds", () => {
    const data = makeSample("one-language", today);
    const { overview } = buildBoth(data);
    assertTest(guardBarClipping(overview, "stats-overview.svg") === 1, "expected one clipped sweep");
    const barW = CARD_W - PAD * 2;
    const segment = overview.match(/class="st-bar-seg"[^>]*width="([\d.]+)"/);
    assertTest(segment && Math.abs(Number(segment[1]) - barW) < 0.01, "one language should fill the bar");
    assertTest(
      overview.includes(`<clipPath id="st-bar-clip"><rect x="${f(CARD_W + CARD_GAP + 24)}" y="82" width="${f(barW)}" height="12" rx="6"/></clipPath>`),
      "bar clip should match the full bar bounds",
    );
    const badClip = overview.replace(
      `<rect x="${f(CARD_W + CARD_GAP + 24)}" y="82" width="${f(barW)}" height="12" rx="6"/>`,
      `<rect x="${f(CARD_W + CARD_GAP + 24)}" y="82" width="300" height="12" rx="6"/>`,
    );
    assertThrows(
      () => guardBarClipping(badClip, "bad-clip"),
      "bar clipping guard did not catch mismatched clip bounds",
    );
    const unclipped = overview.replace('<g clip-path="url(#st-bar-clip)">', "<g>");
    assertThrows(
      () => guardBarClipping(unclipped, "unclipped"),
      "bar clipping guard did not catch an unclipped sweep",
    );
    return "one-language sweep is clipped to the full 324px bar";
  });

  record("comets keep clear of all text", () => {
    const snapshot = loadSnapshot();
    for (const mode of ["normal", "empty", "one-language", "repo-heavy"]) {
      const data = makeSample(mode, today);
      const { overview, streak } = buildBoth(data);
      guardAnnulusClearance(overview, "stats-overview.svg");
      guardAnnulusClearance(streak, "streak-card.svg");
      guardSvg(overview, "stats-overview.svg", snapshot);
      guardSvg(streak, "streak-card.svg", snapshot);
    }
    const data = makeSample("normal", today);
    const overview = buildOverview(data);
    assertTest(guardAnnulusClearance(overview, "stats-overview.svg") === 1, "expected one overview comet ring");
    const overlap = overview.replace(
      'class="st-ring-label" x="292" y="238"',
      'class="st-ring-label" x="292" y="215"',
    );
    assertThrows(
      () => guardAnnulusClearance(overlap, "overlap"),
      "annulus guard did not catch a label inside the comet band",
    );
    return "all text boxes stay inside r-10 or outside the comet clearance band";
  });

  record("empty rings skip comets by default", () => {
    const data = makeSample("empty", today);
    const emptyOverview = buildOverview(data);
    const emptyStreak = buildStreak(data);
    validateSvg(emptyOverview);
    validateSvg(emptyStreak);
    assertTest(!emptyOverview.includes('class="st-comet '), "empty active-days ring should omit comet");
    assertTest(!emptyStreak.includes('class="st-comet '), "empty streak rings should omit comets");
    const forcedOverview = buildOverview(data, { cometOnEmpty: true });
    const forcedStreak = buildStreak(data, { cometOnEmpty: true });
    validateSvg(forcedOverview);
    validateSvg(forcedStreak);
    assertTest(
      (forcedOverview.match(/class="st-comet /g) || []).length === 3,
      "COMET_ON_EMPTY=true should draw the active-days comet",
    );
    assertTest(
      (forcedStreak.match(/class="st-comet /g) || []).length === 6,
      "COMET_ON_EMPTY=true should draw both streak comets",
    );
    return "COMET_ON_EMPTY=false omits empty-ring comets; true draws them intentionally";
  });

  record("text, rows and numbers stay motionless", () => {
    const data = makeSample("normal", today);
    const { overview, streak } = buildBoth(data);
    const forbidden = new Set([
      "st-eyebrow",
      "st-title",
      "st-row-label",
      "st-row-value",
      "st-lang-name",
      "st-lang-pct",
      "st-ring-value",
      "st-ring-label",
      "st-streak-number",
      "st-streak-label",
      "st-streak-range",
      "st-empty",
      "st-row",
      "st-legend-row",
      "st-bar-seg",
    ]);
    for (const svg of [overview, streak]) {
      for (const rule of extractCss(svg).rules) {
        for (const name of selectorClasses(rule.selector)) {
          assertTest(!forbidden.has(name), `CSS animation targets ${name}`);
        }
      }
    }
    guardNoTextAnimation(overview, "stats-overview.svg");
    guardNoTextAnimation(streak, "streak-card.svg");
    return "no CSS or SMIL animation targets text, rows, legends, values or dates";
  });

  record("cards keep their own background in either theme", () => {
    const data = makeSample("normal", today);
    const { overview, streak } = buildBoth(data);
    for (const svg of [overview, streak]) {
      assertTest(!/prefers-color-scheme/.test(svg), "unexpected color-scheme media query");
      assertTest(svg.includes('fill="url(#st-bg)"'), "card background missing");
    }
    return "theme-neutral cards with their own background";
  });

  record("effect allowlist rejects unlisted CSS", () => {
    const snapshot = loadSnapshot();
    const data = makeSample("normal", today);
    const overview = buildOverview(data);
    const rogueRule = overview.replace(
      "@media (prefers-reduced-motion: reduce)",
      ".st-rogue { animation: st-rogue 5s linear infinite; }\n    @media (prefers-reduced-motion: reduce)",
    );
    assertThrows(
      () => guardAnimationAllowlist(rogueRule, "stats-overview.svg", snapshot),
      "allowlist guard did not catch an unlisted animation rule",
    );
    const rogueKeyframe = overview.replace("@keyframes st-run1", "@keyframes st-rogue-run");
    assertThrows(
      () => guardAnimationAllowlist(rogueKeyframe, "stats-overview.svg", snapshot),
      "allowlist guard did not catch an unlisted keyframe",
    );
    return "only ambient animations plus st-sweep, st-comet, st-pulse and st-glint are allowed";
  });

  record("effects strip back to the previous card structure", () => {
    const data = makeSample("normal", today);
    const baselineOverview = buildOverview(data, {
      barFx: false,
      ringFx: false,
      planetFx: false,
      cometOnEmpty: false,
    });
    const baselineStreak = buildStreak(data, {
      barFx: false,
      ringFx: false,
      planetFx: false,
      cometOnEmpty: false,
    });
    const stripEffects = (svg) => {
      let out = svg
        .replace(/\n?\s*<linearGradient id="st-sweep-g">[\s\S]*?<\/linearGradient>/g, "")
        .replace(/\n?\s*<rect class="st-sweep"[^>]*\/>/g, "")
        .replace(/\n?\s*<path class="st-comet [^"]*"[^>]*\/>/g, "")
        .replace(/\n?\s*<g class="st-pulse-wrap"[\s\S]*?<\/g>/g, "")
        .replace(/\n?\s*<path class="st-glint"[^>]*\/>/g, "");
      out = out
        .replace(/\n\s*\.st-(?:sweep|pulse|glint)(?:[^{}]*)\{[^{}]*\}/g, "")
        .replace(/\n\s*\.st-comet\.st-comet-[123]\s*\{[^{}]*\}/g, "")
        .replace(/\n\s*@keyframes\s+(?:st-sweep|st-run[123]|st-pulse|st-glint)\s*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "")
        .replace(/, \.st-sweep/g, "")
        .replace(/, \.st-comet\.st-comet-[123]/g, "")
        .replace(/, \.st-pulse/g, "")
        .replace(/, \.st-glint/g, "");
      return out.replace(/\s+/g, " ").replace(/>\s+</g, "><").trim();
    };
    const cases = [
      ["stats-overview.svg", buildOverview(data), baselineOverview],
      ["streak-card.svg", buildStreak(data), baselineStreak],
    ];
    let added = 0;
    for (const [file, currentSvg, baselineSvg] of cases) {
      assertTest(
        stripEffects(currentSvg) === stripEffects(baselineSvg),
        `${file}: stripping effects does not match the previous structure`,
      );
      const growth = Buffer.byteLength(currentSvg, "utf8") - Buffer.byteLength(baselineSvg, "utf8");
      assertTest(growth > 0 && growth < 10 * 1024, `${file}: effect growth ${growth} bytes`);
      added += growth;
    }
    return `layout, text, colours and ambient animations unchanged; ${added} bytes added`;
  });

  for (const result of results) {
    console.log(
      `${result.pass ? "PASS" : "FAIL"}  ${result.name}${result.detail ? ` \u2014 ${result.detail}` : ""}`,
    );
  }

  if (results.some((result) => !result.pass)) {
    process.exitCode = 1;
  }
}

function writeIfChanged(file, content) {
  if (existsSync(file) && readFileSync(file, "utf8") === content) {
    console.log(`stats cards: ${file} is unchanged`);
    return false;
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
  console.log(`stats cards: wrote ${file} (${Buffer.byteLength(content, "utf8")} bytes)`);
  return true;
}

async function main() {
  if (process.argv.includes("--test")) {
    runTests();
    return;
  }

  if (process.argv.includes("--anims")) {
    runAnims();
    return;
  }

  const sampleArg = process.argv.find((arg) => arg === "--sample" || arg.startsWith("--sample="));
  const sampleMode = sampleArg
    ? sampleArg.includes("=")
      ? sampleArg.split("=")[1]
      : "normal"
    : null;
  const data = sampleMode ? makeSample(sampleMode) : await fetchStats(USERNAME);

  const overview = buildOverview(data);
  const streak = buildStreak(data);
  validateSvg(overview);
  validateSvg(streak);
  if (!LOOP_FX) {
    const snapshot = loadSnapshot();
    guardSvg(overview, "stats-overview.svg", snapshot);
    guardSvg(streak, "streak-card.svg", snapshot);
  }

  writeIfChanged(join(OUT_DIR, "stats-overview.svg"), overview);
  writeIfChanged(join(OUT_DIR, "streak-card.svg"), streak);
  console.log(
    `stats cards: ${nf.format(data.totalContributions)} contributions, ` +
      `${nf.format(data.activeDays)} active days, ${data.languages.length} language` +
      `${data.languages.length === 1 ? "" : "s"}, current streak ${data.currentStreak.length}, ` +
      `longest streak ${data.longestStreak.length}${sampleMode ? ` (sample: ${sampleMode})` : ""}`,
  );
}

main().catch((error) => {
  console.error(`stats cards: ${error.message}`);
  process.exit(1);
});
