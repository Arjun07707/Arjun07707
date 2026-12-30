import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const USERNAME = process.env.USERNAME || "Arjun07707";
const TOKEN = process.env.GITHUB_TOKEN;
const OUT_ARG = process.argv.find((arg) => arg.startsWith("--out="));
const OUT_FILE =
  process.env.OUT_FILE || (OUT_ARG ? OUT_ARG.split("=")[1] : "assets/activity-graph.svg");
const SAMPLE_ARG = process.argv.find((arg) => arg === "--sample" || arg.startsWith("--sample="));
const SAMPLE_MODE = SAMPLE_ARG?.includes("=") ? SAMPLE_ARG.split("=")[1] : "normal";
const TEST_MODE = process.argv.includes("--test");
const STREAK_FILE = new URL("../assets/streak-card.svg", import.meta.url);

const WINDOW_DAYS = 30;
const CONTEXT_DAYS = 90;
const DAY_MS = 86400000;
const SIZE_LIMIT = 60 * 1024;
const FONT_STACK = "'Segoe UI',-apple-system,BlinkMacSystemFont,'Helvetica Neue',Arial,sans-serif";
const STAR_PERIODS = [4.7, 5.3, 6.1, 6.7, 7.4, 8.2, 8.9, 9.7];
const ANIM_CYCLE = 24;
const WAVE_START = 0.8;
const WAVE_SWEEP = 4;
const WAVE_BIAS = 0.03;
const WAVE_SPAN = 1.23;
const WAVE_FADE_END = WAVE_START + WAVE_SWEEP + 0.4;
const BAR_FADE = 1.4;
const BAR_FADE_HALF = 0.7;
const FLARE_LEAD = 0.48;
const HEADER_RULE_Y = 46;
const SWEEP_WIDTH = 160;
const BASE_GLINT_WIDTH = 44;
const BEST_STAR = {
  haloR: 13,
  ringR: 8,
  flareHalf: 15,
  haloCycle: 7,
  pingCycle: 6,
  starCycle: 9,
};
const MARKER = { footprint: 22, clearance: 8 };

function headTime(fraction) {
  return WAVE_START + (WAVE_SWEEP * (fraction + WAVE_BIAS)) / WAVE_SPAN;
}

function barOverlayDelay(fraction) {
  return Number(f2(headTime(fraction) - BAR_FADE_HALF));
}

function flareDelay(fraction) {
  return Number(f2(headTime(fraction) - FLARE_LEAD));
}

function cyclePercent(seconds) {
  return Number(((seconds / ANIM_CYCLE) * 100).toFixed(3));
}

function thursdayGlowTop(barY) {
  return Number(f2(barY - WEEKDAY_VALUE_GAP + TYPE.weekdayValue * 0.22 + 0.5));
}

const TREND = ["ma7", "ma3", "none"].includes(process.env.TREND) ? process.env.TREND : "ma7";
const VALUE_ROW = process.env.VALUE_ROW !== "false";
const QUIET_SCOPE = Number(process.env.QUIET_SCOPE) === 30 ? 30 : 90;

// Layout: one grid for every element, from cgraph.md.
const CANVAS = { w: 760, h: 620, pad: 24 };
const PLOT = { x0: 76, x1: 736, y0: 200, y1: 350 };
const BASE = PLOT.y1;
const PLOT_HEIGHT = PLOT.y1 - PLOT.y0;
const TILE = { x: 24, y: 56, w: 169, h: 88, gap: 12, pad: 14 };
const TILE_X = Array.from({ length: 4 }, (_, index) => TILE.x + index * (TILE.w + TILE.gap));
const HEADER_Y = 36;
const TILE_LABEL_Y = 80;
const TILE_VALUE_Y = 114;
const TILE_SUB_Y = 136;
const VALUE_Y = 180;
const PEAK_Y = 195;
const DAY_Y = 374;
const MONTH_Y = 394;
const LEGEND_Y = 424;
const DIVIDER_Y = 442;
const INSIGHT_HEADING_Y = 468;
const WEEKDAY_CAPTION_Y = 492;
const WEEKDAY_NOTE_Y = 508;
const WEEKDAY_BASE = 560;
const WEEKDAY_BAR_MAX = 32;
const WEEKDAY_VALUE_GAP = 5;
const WEEKDAY_LABEL_Y = 580;
const HIGHLIGHT_ROWS = [490, 518, 556];
const HIGHLIGHT_DETAIL_Y = [null, 536, 574];
const HIGHLIGHT_SEPARATORS = [500, 541];
const FOOTNOTE_Y = 602;
const WEEKDAY_PANEL = { x0: 24, x1: 348 };
const HIGHLIGHT_PANEL = { x0: 368, x1: 736 };
const WEEKDAY_NOTE_PANEL = { x0: WEEKDAY_PANEL.x0, x1: HIGHLIGHT_PANEL.x0 - 4 };
const CONTENT_MIN = 24;
const CONTENT_MAX = 736;
const CONTENT_WIDTH = CONTENT_MAX - CONTENT_MIN;

const TYPE = {
  eyebrow: 15,
  range: 15,
  tileLabel: 14,
  tileValue: 32,
  tileSub: 14,
  value: 14,
  day: 14,
  month: 14,
  legend: 14,
  footnote: 14,
  peak: 15,
  insightHeading: 14,
  insightLabel: 14,
  insightValue: 15,
  caption: 15,
  weekdayValue: 14,
  weekdayLabel: 14,
  note: 14,
  floor: 14,
};

const THEME = {
  bg1: "#05070D",
  bg2: "#0A0F1C",
  border: "#202C40",
  text: "#F5F7FF",
  sub: "#9BA8BD",
  blue: "#5B9BFF",
  cyan: "#42D9FF",
  violet: "#9270FF",
  peak: "#B8A2FF",
};

const NEBULA_OPACITY = { blue: 0.18, violet: 0.16, cyan: 0.12 };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const WEEKDAY_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const SAMPLE_PATTERN = [0, 0, 1, 0, 0, 2, 0, 0, 0, 3, 0, 0, 0, 1, 0, 0, 4, 0, 0, 0, 2, 0, 0, 0, 0, 5, 0, 0, 0, 1];
const nf = new Intl.NumberFormat("en-US");

function isoDate(date) {
  return date.toISOString().slice(0, 10);
}

function shiftDate(date, days) {
  const shifted = new Date(`${date}T00:00:00Z`);
  shifted.setUTCDate(shifted.getUTCDate() + days);
  return isoDate(shifted);
}

function yesterdayUTC(now = new Date()) {
  return isoDate(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1)));
}

function daysBetween(from, to) {
  return Math.round((new Date(`${to}T00:00:00Z`) - new Date(`${from}T00:00:00Z`)) / DAY_MS);
}

function formatDate(date) {
  const [, month, day] = date.split("-").map(Number);
  return `${MONTHS[month - 1]} ${day}`;
}

function formatRange(days) {
  if (days.length === 0) return "—";
  return `${formatDate(days[0].date)} – ${formatDate(days[days.length - 1].date)}`;
}

function monthLabelPositions(win, xOf) {
  const labels = [
    { index: 0, text: MONTHS[Number(win[0].date.slice(5, 7)) - 1] },
    ...win
      .map((day, index) => ({ day, index }))
      .filter(({ day, index }) => index > 0 && day.date.slice(0, 7) !== win[index - 1].date.slice(0, 7))
      .map(({ day, index }) => ({ index, text: MONTHS[Number(day.date.slice(5, 7)) - 1] })),
  ];
  const specs = labels.map((label) => {
    const width = estimateTextWidth(label.text, TYPE.month);
    const x = Math.min(Math.max(xOf(label.index), CONTENT_MIN + width / 2), CONTENT_MAX - width / 2);
    return { ...label, width, x };
  });
  for (let index = 0; index < specs.length - 1; index += 1) {
    const a = specs[index];
    const b = specs[index + 1];
    const need = (a.width + b.width) / 2 + 2 - (b.x - a.x);
    if (need <= 0) continue;
    const leftRoom = a.x - a.width / 2 - CONTENT_MIN;
    const rightRoom = CONTENT_MAX - (b.x + b.width / 2);
    if (leftRoom >= need) a.x -= need;
    else if (rightRoom >= need) b.x += need;
    else {
      const shiftLeft = Math.min(need, leftRoom);
      a.x -= shiftLeft;
      b.x += Math.max(0, need - shiftLeft);
    }
  }
  return specs;
}

// One rounding rule: half up, percentages whole, averages one decimal.
function roundHalfUp(value, digits = 0) {
  const factor = 10 ** digits;
  return Math.floor(value * factor + 0.5 + 1e-9) / factor;
}

function formatAvg(value) {
  return roundHalfUp(value, 1).toFixed(1);
}

function formatPercent(value) {
  return roundHalfUp(value, 0);
}

function weekdayIndex(date) {
  return (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
}

function mean(values) {
  return values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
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

// Approximate Segoe UI/SF/Sans widths so long notes are not falsely rejected.
function charWidthEm(char) {
  if (char === " ") return 0.28;
  if (/[0-9]/.test(char)) return 0.56;
  if (/[A-Z]/.test(char)) {
    if ("IJ".includes(char)) return 0.32;
    if ("MW".includes(char)) return 0.86;
    return 0.64;
  }
  if (/[a-z]/.test(char)) {
    if ("ilj".includes(char)) return 0.25;
    if ("frt".includes(char)) return 0.35;
    if ("mw".includes(char)) return 0.82;
    return 0.52;
  }
  const punctuation = {
    ".": 0.3,
    ",": 0.3,
    "'": 0.22,
    '"': 0.4,
    "(": 0.35,
    ")": 0.35,
    "%": 0.88,
    "–": 0.58,
    "—": 0.96,
    "·": 0.3,
    "+": 0.62,
    "/": 0.4,
    ":": 0.3,
    ";": 0.3,
    "?": 0.5,
    "!": 0.3,
    "-": 0.38,
    "&": 0.72,
  };
  return punctuation[char] ?? 0.52;
}

function estimateTextWidth(text, size, spacing = 0) {
  const chars = [...String(text)];
  const width = chars.reduce((sum, char) => sum + charWidthEm(char), 0) * size;
  return width + Math.max(0, chars.length - 1) * spacing;
}

function escapeXml(text) {
  return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function channel(value) {
  const scaled = value / 255;
  return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
}

function luminance(hex) {
  const clean = hex.replace("#", "");
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrastRatio(foreground, background) {
  const a = luminance(foreground);
  const b = luminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function validateDays(days) {
  if (!Array.isArray(days) || days.length !== CONTEXT_DAYS) {
    throw new Error(`expected exactly ${CONTEXT_DAYS} days, got ${Array.isArray(days) ? days.length : "none"}`);
  }
  days.forEach((day, index) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day.date)) throw new Error(`invalid date at ${index}: ${day.date}`);
    if (!Number.isInteger(day.count) || day.count < 0) {
      throw new Error(`invalid count on ${day.date}: ${day.count}`);
    }
    if (index > 0 && shiftDate(days[index - 1].date, 1) !== day.date) {
      throw new Error(`gap or duplicate between ${days[index - 1].date} and ${day.date}`);
    }
  });
  return days;
}

function validateDataset(days, { from, to }) {
  validateDays(days);
  if (days[0].date !== from || days[days.length - 1].date !== to) {
    throw new Error(
      `dataset must cover ${from}..${to}, got ${days[0].date}..${days[days.length - 1].date}`,
    );
  }
  return days;
}

async function fetchDays({ from, to }) {
  if (!TOKEN) throw new Error("GITHUB_TOKEN is required");
  const query = `query($login: String!, $from: DateTime!, $to: DateTime!) {
    user(login: $login) {
      contributionsCollection(from: $from, to: $to) {
        contributionCalendar {
          weeks {
            contributionDays {
              date
              contributionCount
            }
          }
        }
      }
    }
  }`;
  const response = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      Authorization: `bearer ${TOKEN}`,
      "Content-Type": "application/json",
      "User-Agent": "Arjun07707-activity-graph",
    },
    body: JSON.stringify({
      query,
      variables: {
        login: USERNAME,
        from: `${from}T00:00:00Z`,
        to: `${to}T23:59:59Z`,
      },
    }),
  });
  if (!response.ok) throw new Error(`GitHub API returned ${response.status} ${response.statusText}`);
  const body = await response.json();
  if (body.errors?.length) throw new Error(body.errors.map((error) => error.message).join("; "));
  const weeks = body.data?.user?.contributionsCollection?.contributionCalendar?.weeks;
  if (!Array.isArray(weeks) || weeks.length === 0) {
    throw new Error("no contribution calendar returned");
  }
  return weeks
    .flatMap((week) => week.contributionDays)
    .filter((day) => day.date >= from && day.date <= to)
    .map((day) => ({ date: day.date, count: Number(day.contributionCount) }));
}

function sampleDays(count, mode, end = yesterdayUTC()) {
  const days = [];
  for (let index = 0; index < count; index += 1) {
    let value = 0;
    if (mode === "normal") value = SAMPLE_PATTERN[index % SAMPLE_PATTERN.length];
    if (mode === "single") value = index === count - 15 ? 1 : 0;
    if (mode === "edge") value = index === count - 1 ? 12 : 0;
    if (mode === "spike") value = index === count - 9 ? 42 : 0;
    if (mode === "full") value = 2;
    if (mode === "ties") value = index === count - 21 || index === count - 7 ? 9 : 0;
    if (mode === "prevzero") value = index >= count - WINDOW_DAYS ? 1 + (index % 3) : 0;
    if (mode === "equalweek") value = 1;
    days.push({ date: shiftDate(end, index - (count - 1)), count: 0 });
    days[index].count = value;
  }
  if (mode === "weekdaytie") {
    days.forEach((day, index) => {
      const weekday = weekdayIndex(day.date);
      days[index].count = (weekday === 0 || weekday === 1) && index >= count - CONTEXT_DAYS ? 2 : 0;
    });
  }
  return days;
}

function seriesEnding(end, counts) {
  return counts.map((count, index) => ({
    date: shiftDate(end, index - (counts.length - 1)),
    count,
  }));
}

function windowStats(days) {
  const total = days.reduce((sum, day) => sum + day.count, 0);
  const active = days.filter((day) => day.count > 0).length;
  let bestIndex = -1;
  let bestValue = 0;
  days.forEach((day, index) => {
    if (day.count > 0 && day.count >= bestValue) {
      bestValue = day.count;
      bestIndex = index;
    }
  });
  let quiet = 0;
  let run = 0;
  for (const day of days) {
    if (day.count === 0) {
      run += 1;
      quiet = Math.max(quiet, run);
    } else run = 0;
  }
  return {
    total,
    active,
    consistency: formatPercent((active / Math.max(1, days.length)) * 100),
    bestValue,
    bestIndex,
    bestDate: bestIndex >= 0 ? days[bestIndex].date : null,
    quiet,
    average: total / Math.max(1, days.length),
    activeAverage: active > 0 ? total / active : 0,
  };
}

function deltaInfo(current, previous) {
  if (previous === 0 && current === 0) return { label: "—", direction: 0 };
  if (previous === 0) return { label: "New activity", direction: 1 };
  const percent = formatPercent(((current - previous) / previous) * 100);
  if (percent === 0) return { label: "0% vs prior 30", direction: 0 };
  return {
    label: `${percent > 0 ? "+" : "−"}${Math.abs(percent)}% vs prior 30`,
    direction: percent > 0 ? 1 : -1,
  };
}

function bestWeek(days) {
  if (days.length < 7) return { sum: 0, startIndex: -1, endIndex: -1 };
  let best = { sum: -1, startIndex: -1, endIndex: -1 };
  for (let index = 0; index <= days.length - 7; index += 1) {
    const sum = days.slice(index, index + 7).reduce((total, day) => total + day.count, 0);
    if (sum >= best.sum) best = { sum, startIndex: index, endIndex: index + 6 };
  }
  return best;
}

// Quiet stretch definition, from cgraph.md: a quiet day has count 0; a stretch
// is a maximal contiguous run; longest wins, ties go to the most recent run.
function longestQuiet(days) {
  let best = null;
  let start = null;
  days.forEach((day, index) => {
    if (day.count === 0 && start === null) start = index;
    const last = index === days.length - 1;
    if (start !== null && (day.count !== 0 || last)) {
      const end = day.count === 0 ? index : index - 1;
      const run = {
        len: end - start + 1,
        from: days[start].date,
        to: days[end].date,
        beganBeforeWindow: start === 0,
        ongoing: end === days.length - 1,
      };
      if (!best || run.len >= best.len) best = run;
      start = null;
    }
  });
  return best;
}

function quietRow(days, scope = QUIET_SCOPE) {
  const scopedDays = days.slice(-scope);
  const run = longestQuiet(scopedDays);
  const label = `Longest quiet stretch · ${scope} days`;
  if (!run) {
    return { label, value: `None in ${scope} days`, detail: null, run: null };
  }
  const plus = run.beganBeforeWindow ? "+" : "";
  const unit = run.len === 1 && !plus ? "day" : "days";
  const value = `${run.len}${plus} ${unit}${run.ongoing ? " so far" : ""}`;
  const range =
    run.from === run.to ? formatDate(run.from) : `${formatDate(run.from)} – ${formatDate(run.to)}`;
  let detail;
  if (run.beganBeforeWindow && !run.ongoing) detail = `up to ${formatDate(run.to)}`;
  else if (run.ongoing) detail = `${range} · ongoing`;
  else detail = range;
  return { label, value, detail, run };
}

function weekdayOutliers(days, totals) {
  const outliers = [];
  for (const day of days) {
    const weekday = weekdayIndex(day.date);
    if (
      day.count >= 5 &&
      totals[weekday] > 0 &&
      day.count / totals[weekday] >= 0.35 - 1e-9
    ) {
      outliers.push({ ...day, weekday, ratio: day.count / totals[weekday] });
    }
  }
  return outliers.sort((a, b) => b.ratio - a.ratio || a.date.localeCompare(b.date));
}

function outlierNote(days, totals) {
  const outliers = weekdayOutliers(days, totals);
  if (outliers.length === 0) return "";
  const day = outliers[0];
  const total = totals[day.weekday];
  const percent = formatPercent(day.count / total * 100);
  return `${formatDate(day.date)} alone is ${day.count} of ${total} (${percent}%) of ${WEEKDAY_NAMES[day.weekday]}'s total.`;
}

function weekdaySummary(days) {
  const totals = Array(7).fill(0);
  const occurrences = Array(7).fill(0);
  for (const day of days) {
    const weekday = weekdayIndex(day.date);
    totals[weekday] += day.count;
    occurrences[weekday] += 1;
  }
  const averages = totals.map((total, index) => (occurrences[index] ? total / occurrences[index] : 0));
  const maxAvg = Math.max(...averages);
  const minAvg = Math.min(...averages);
  const empty = totals.every((total) => total === 0);
  const equal = !empty && averages.every((value) => Math.abs(value - maxAvg) < 1e-9);
  const topIndices =
    empty || equal
      ? []
      : averages.map((value, index) => (Math.abs(value - maxAvg) < 1e-9 ? index : -1)).filter((index) => index >= 0);

  let caption;
  if (empty) caption = "No activity in the last 90 days";
  else if (equal) caption = "Even across the week";
  else if (topIndices.length === 1) {
    caption = `Most active: ${WEEKDAY_NAMES[topIndices[0]]} · avg ${formatAvg(maxAvg)} a day`;
  } else if (topIndices.length <= 3) {
    caption = `Tied: ${topIndices.map((index) => WEEKDAY_SHORT[index]).join(", ")} · avg ${formatAvg(maxAvg)} a day`;
  } else caption = "Tied across the week";

  return {
    totals,
    occurrences,
    averages,
    maxAvg,
    minAvg,
    equal,
    empty,
    topIndices,
    caption,
    outlierNote: outlierNote(days, totals),
    sum: totals.reduce((sum, total) => sum + total, 0),
  };
}

function movingAverage(values, radius) {
  return values.map((_, index) => {
    const lo = Math.max(0, index - radius);
    const hi = Math.min(values.length - 1, index + radius);
    return mean(values.slice(lo, hi + 1));
  });
}

function trendSpec(days, kind) {
  if (kind === "none") return { kind, radius: 0, values: null };
  const radius = kind === "ma3" ? 1 : 3;
  const values = movingAverage(days.map((day) => day.count), radius);
  return {
    kind,
    radius,
    values,
    partialPoint: (index) => index < radius || index > days.length - 1 - radius,
    solidFrom: radius,
    solidTo: days.length - 1 - radius,
    partialRanges: [
      [0, radius],
      [days.length - 1 - radius, days.length - 1],
    ],
  };
}

const TEXT_STYLES = {
  eyebrow: { size: TYPE.eyebrow, weight: 600, fill: THEME.sub, spacing: 1.2, cls: "ag-eyebrow" },
  range: { size: TYPE.range, weight: 600, fill: THEME.sub, cls: "ag-range" },
  tileLabel: { size: TYPE.tileLabel, weight: 600, fill: THEME.sub, spacing: 0.8, cls: "ag-tile-label" },
  tileValue: { size: TYPE.tileValue, weight: 700, fill: THEME.text, cls: "ag-tile-value" },
  tileSub: { size: TYPE.tileSub, weight: 500, fill: THEME.sub, cls: "ag-tile-sub" },
  tick: { size: TYPE.day, weight: 500, fill: THEME.sub, cls: "ag-tick" },
  value: { size: TYPE.value, weight: 600, fill: THEME.sub, cls: "ag-value" },
  day: { size: TYPE.day, weight: 500, fill: THEME.sub, cls: "ag-day" },
  month: { size: TYPE.month, weight: 600, fill: THEME.sub, cls: "ag-month" },
  legend: { size: TYPE.legend, weight: 500, fill: THEME.sub, cls: "ag-legend" },
  footnote: { size: TYPE.footnote, weight: 500, fill: THEME.sub, cls: "ag-footnote" },
  peak: { size: TYPE.peak, weight: 600, fill: THEME.peak, cls: "ag-peak" },
  insightHeading: { size: TYPE.insightHeading, weight: 600, fill: THEME.sub, spacing: 1, cls: "ag-insight-heading" },
  insightLabel: { size: TYPE.insightLabel, weight: 500, fill: THEME.sub, cls: "ag-insight-label" },
  insightValue: { size: TYPE.insightValue, weight: 700, fill: THEME.text, cls: "ag-insight-value" },
  caption: { size: TYPE.caption, weight: 600, fill: THEME.text, cls: "ag-weekday-caption" },
  weekdayValue: { size: TYPE.weekdayValue, weight: 600, fill: THEME.text, cls: "ag-week-val" },
  weekdayValueTop: { size: TYPE.weekdayValue, weight: 700, fill: THEME.peak, cls: "ag-week-val ag-week-val-top" },
  weekdayLabel: { size: TYPE.weekdayLabel, weight: 500, fill: THEME.sub, cls: "ag-weekday-label" },
  weekdayTop: { size: TYPE.weekdayLabel, weight: 600, fill: THEME.peak, cls: "ag-weekday-top" },
  note: { size: TYPE.note, weight: 500, fill: THEME.sub, cls: "ag-note" },
  insightRange: { size: TYPE.note, weight: 500, fill: THEME.sub, cls: "ag-insight-range" },
};

function createTextRegistry() {
  const boxes = [];
  const problems = [];

  function add(role, text, options) {
    const style = TEXT_STYLES[role];
    const size = options.size ?? style.size;
    const spacing = options.spacing ?? style.spacing ?? 0;
    const width = estimateTextWidth(text, size, spacing);
    const anchor = options.anchor || "start";
    const x0 = anchor === "end" ? options.x - width : anchor === "middle" ? options.x - width / 2 : options.x;
    const x1 = x0 + width;
    const box = {
      role,
      text,
      x: options.x,
      y: options.y,
      anchor,
      size,
      width,
      x0,
      x1,
      y0: options.y - size * 0.78,
      y1: options.y + size * 0.22,
      container: options.container || null,
    };
    boxes.push(box);
    if (x0 < 8 || x1 > CANVAS.w - 8) {
      problems.push(`${role} "${text}" leaves the card (${x0.toFixed(1)}..${x1.toFixed(1)})`);
    }
    if (box.container && (x0 < box.container.x0 - 0.5 || x1 > box.container.x1 + 0.5)) {
      problems.push(
        `${role} "${text}" overflows ${box.container.x0}..${box.container.x1} (${x0.toFixed(1)}..${x1.toFixed(1)})`,
      );
    }
    return box;
  }

  function markup(role, text, options) {
    add(role, text, options);
    const style = TEXT_STYLES[role];
    const classes = options.className ? `${style.cls} ${options.className}` : style.cls;
    const attrs = [`x="${f(options.x)}"`, `y="${f(options.y)}"`, `class="${classes}"`];
    if (options.anchor && options.anchor !== "start") attrs.push(`text-anchor="${options.anchor}"`);
    for (const [key, value] of Object.entries(options.attrs || {})) {
      attrs.push(`${key}="${escapeXml(value)}"`);
    }
    return `<text ${attrs.join(" ")}>${escapeXml(text)}</text>`;
  }

  return { boxes, problems, add, markup };
}

function f(value) {
  const rounded = Math.round(value * 10) / 10;
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

function f2(value) {
  const rounded = Math.round(value * 100) / 100;
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

function findTextOverlaps(boxes) {
  const problems = [];
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      const a = boxes[i];
      const b = boxes[j];
      if (a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1) {
        problems.push(`text overlap: ${a.role} "${a.text}" and ${b.role} "${b.text}"`);
      }
    }
  }
  return problems;
}

function boxDistance(x, y, box) {
  const dx = Math.max(box.x0 - x, 0, x - box.x1);
  const dy = Math.max(box.y0 - y, 0, y - box.y1);
  return Math.hypot(dx, dy);
}

function boxesOverlap(a, b) {
  return a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
}

function previewLabelBox(placement, width, size) {
  const x0 =
    placement.anchor === "end"
      ? placement.x - width
      : placement.anchor === "middle"
        ? placement.x - width / 2
        : placement.x;
  return { x0, x1: x0 + width, y0: placement.y - size * 0.78, y1: placement.y + size * 0.22 };
}

/**
 * cgraphu.md: keep the peak label above the marker when it clears the 22-unit
 * footprint, otherwise move it beside the marker. The label must stay inside
 * the plot and clear every text box already registered.
 */
function placePeakLabel(peakX, width, marker, boxes) {
  const size = TYPE.peak;
  const clearance = MARKER.footprint + MARKER.clearance;
  const sideGap = clearance + 0.6;
  const half = width / 2;
  const above = {
    x: Math.min(Math.max(peakX, PLOT.x0 + half), PLOT.x1 - half),
    y: PEAK_Y,
    anchor: "middle",
    side: "above",
  };
  const fits = (placement, gap = clearance + 0.2) => {
    const box = previewLabelBox(placement, width, size);
    if (box.x0 < PLOT.x0 || box.x1 > PLOT.x1) return false;
    if (boxDistance(marker.x, marker.y, box) < gap) return false;
    return !boxes.some((other) => boxesOverlap(box, other));
  };

  if (fits(above)) return above;

  const sideY = marker.y + size * 0.3;
  const right = { x: marker.x + sideGap, y: sideY, anchor: "start", side: "right" };
  if (fits(right)) return right;

  const left = { x: marker.x - sideGap, y: sideY, anchor: "end", side: "left" };
  if (fits(left)) return left;

  const below = {
    x: Math.min(Math.max(peakX, PLOT.x0 + half), PLOT.x1 - half),
    y: Math.min(marker.y + MARKER.footprint + MARKER.clearance + size, BASE - 2),
    anchor: "middle",
    side: "below",
  };
  if (fits(below)) return below;
  return above;
}

function starField(seedText, textBoxes) {
  const random = mulberry32(hash(`${seedText}-stars`));
  const zones = [
    { x0: 6, x1: 20, y0: 6, y1: 614 },
    { x0: 740, x1: 754, y0: 6, y1: 614 },
    { x0: 20, x1: 740, y0: 6, y1: 18 },
    { x0: 20, x1: 740, y0: 607, y1: 614 },
    { x0: 24, x1: 736, y0: 150, y1: 164 },
    { x0: 24, x1: 736, y0: 401, y1: 408 },
  ];
  const inPlot = (x, y, pad = 0) =>
    x > PLOT.x0 - pad && x < PLOT.x1 + pad && y > PLOT.y0 - pad && y < PLOT.y1 + pad;
  const inText = (x, y, pad = 0) =>
    textBoxes.some((box) => x > box.x0 - pad && x < box.x1 + pad && y > box.y0 - pad && y < box.y1 + pad);
  const pick = () => {
    for (let attempt = 0; attempt < 500; attempt += 1) {
      const zone = zones[Math.floor(random() * zones.length)];
      const x = zone.x0 + random() * (zone.x1 - zone.x0);
      const y = zone.y0 + random() * (zone.y1 - zone.y0);
      if (inPlot(x, y, 2) || inText(x, y, 2)) continue;
      return { x, y };
    }
    return null;
  };
  const positions = [];
  const tiny = [];
  for (let index = 0; index < 24; index += 1) {
    const point = pick();
    if (!point) break;
    positions.push(point);
    const radius = f(0.6 + random() * 0.9);
    const opacity = f(0.18 + random() * 0.3);
    const duration = STAR_PERIODS[index % STAR_PERIODS.length];
    const delay = -(0.4 + ((index * 1.73) % (duration - 0.4)));
    tiny.push(
      `<circle class="gr-a-tw" cx="${f(point.x)}" cy="${f(point.y)}" r="${radius}" fill="${THEME.text}" fill-opacity="${opacity}" style="animation-duration:${duration}s;animation-delay:${delay.toFixed(2)}s"/>`,
    );
  }
  const bright = [];
  for (let index = 0; index < 3; index += 1) {
    const point = pick();
    if (!point) break;
    positions.push(point);
    const size = 1.5 + random() * 0.5;
    const delay = -(0.5 + index * 1.7);
    bright.push(
      `<g class="gr-a-twg" opacity="0.5" style="animation-delay:${delay.toFixed(1)}s"><line x1="${f(point.x - size * 2.2)}" y1="${f(point.y)}" x2="${f(point.x + size * 2.2)}" y2="${f(point.y)}" stroke="${THEME.text}" stroke-width="0.6"/><line x1="${f(point.x)}" y1="${f(point.y - size * 2.2)}" x2="${f(point.x)}" y2="${f(point.y + size * 2.2)}" stroke="${THEME.text}" stroke-width="0.6"/><circle cx="${f(point.x)}" cy="${f(point.y)}" r="${f(size)}" fill="${THEME.cyan}"/></g>`,
    );
  }
  return {
    svg: [...tiny, ...bright].join("\n"),
    count: tiny.length + bright.length * 3,
    violations: positions.filter((point) => inPlot(point.x, point.y) || inText(point.x, point.y)),
  };
}

function animationCss({ hasBest, hasTrend, timeline }) {
  const rules = [];
  const keyframes = [];
  rules.push(".gr-a-cloud-blue{animation:gr-neb-blue 38s ease-in-out infinite}");
  rules.push(".gr-a-cloud-violet{animation:gr-neb-violet 46s ease-in-out infinite}");
  rules.push(".gr-a-cloud-cyan{animation:gr-neb-cyan 52s ease-in-out infinite}");
  keyframes.push(
    "@keyframes gr-neb-blue{0%,100%{transform:translate(0,0);opacity:1}50%{transform:translate(12px,-7px);opacity:.72}}",
  );
  keyframes.push(
    "@keyframes gr-neb-violet{0%,100%{transform:translate(0,0);opacity:1}50%{transform:translate(-10px,6px);opacity:.72}}",
  );
  keyframes.push(
    "@keyframes gr-neb-cyan{0%,100%{transform:translate(0,0);opacity:1}50%{transform:translate(9px,8px);opacity:.72}}",
  );
  rules.push(".gr-a-tw{animation:gr-tw 7s ease-in-out infinite}");
  keyframes.push("@keyframes gr-tw{0%,100%{opacity:1}50%{opacity:.35}}");
  rules.push(".gr-a-twg{animation:gr-twg 6s ease-in-out infinite}");
  keyframes.push("@keyframes gr-twg{0%,100%{opacity:.5}50%{opacity:1}}");
  rules.push(
    ".gr-a-ring,.gr-a-ring-glow{fill:none;stroke-linecap:round;stroke-dasharray:.18 1.2;stroke-dashoffset:.2;animation:gr-ring 24s linear infinite}",
  );
  rules.push(".gr-a-ring-glow{stroke-width:5;opacity:.22}");
  rules.push(".gr-a-ring{stroke-width:1.5;opacity:.85}");
  keyframes.push("@keyframes gr-ring{0%{stroke-dashoffset:.2}12.5%{stroke-dashoffset:-1.1}100%{stroke-dashoffset:-1.1}}");
  rules.push(".gr-a-twash{opacity:0;animation:gr-twash 6s ease-in-out infinite}");
  keyframes.push("@keyframes gr-twash{0%,100%{opacity:0}50%{opacity:.05}}");
  rules.push(
    ".gr-a-spark{opacity:0;transform-box:fill-box;transform-origin:50% 50%;animation:gr-spark 6s ease-in-out infinite}",
  );
  keyframes.push("@keyframes gr-spark{0%,100%{transform:scale(.7);opacity:0}50%{transform:scale(1.05);opacity:.9}}");
  rules.push(".gr-a-wk{animation:gr-wk 16s ease-in-out infinite}");
  keyframes.push("@keyframes gr-wk{0%,100%{opacity:.06}50%{opacity:.12}}");
  rules.push(".gr-a-band{opacity:0;animation:gr-band 24s ease-in-out infinite}");
  keyframes.push("@keyframes gr-band{0%{opacity:0}4%{opacity:.2}12%{opacity:.2}16.667%{opacity:0}100%{opacity:0}}");
  rules.push(".gr-a-grid{animation:gr-grid 14s linear infinite}");
  keyframes.push("@keyframes gr-grid{0%{stroke-dashoffset:0}100%{stroke-dashoffset:-20}}");
  rules.push(
    ".gr-a-hglint{fill:none;stroke:#CFF6FF;stroke-width:1.5;stroke-linecap:round;opacity:.9;stroke-dasharray:.12 1.2;stroke-dashoffset:.14;animation:gr-hglint 24s linear infinite}",
  );
  keyframes.push("@keyframes gr-hglint{0%{stroke-dashoffset:.14}4%{stroke-dashoffset:-1.1}100%{stroke-dashoffset:-1.1}}");
  rules.push(
    ".gr-a-glint{fill:none;stroke:#5B9BFF;stroke-width:1.5;stroke-linecap:round;opacity:.8;stroke-dasharray:.12 1.2;stroke-dashoffset:.14;animation:gr-glint 24s linear infinite}",
  );
  keyframes.push("@keyframes gr-glint{0%{stroke-dashoffset:.14}8%{stroke-dashoffset:-1.1}100%{stroke-dashoffset:-1.1}}");
  rules.push(
    ".gr-a-mglint{fill:none;stroke:#CFF6FF;stroke-width:1.5;stroke-linecap:round;opacity:.85;stroke-dasharray:.12 1.2;stroke-dashoffset:.14;animation:gr-mglint 24s linear infinite}",
  );
  keyframes.push("@keyframes gr-mglint{0%{stroke-dashoffset:.14}4%{stroke-dashoffset:-1.1}100%{stroke-dashoffset:-1.1}}");
  rules.push(".gr-a-wbar{opacity:0;animation:gr-wbar 24s linear infinite}");
  keyframes.push("@keyframes gr-wbar{0%{opacity:0}1.6%{opacity:.55}5%{opacity:0}100%{opacity:0}}");
  rules.push(".gr-a-dash{animation:gr-dash 3.5s linear infinite}");
  keyframes.push("@keyframes gr-dash{0%{stroke-dashoffset:0}100%{stroke-dashoffset:-10}}");
  rules.push(".gr-a-thu{opacity:0;animation:gr-thu 7s ease-in-out infinite}");
  keyframes.push("@keyframes gr-thu{0%,100%{opacity:.2}50%{opacity:.5}}");
  if (hasBest) {
    rules.push(
      ".gr-best-halo,.gr-best-ping,.gr-best-star{transform-box:fill-box;transform-origin:50% 50%}",
    );
    rules.push(`.gr-best-halo{animation:gr-best-halo ${BEST_STAR.haloCycle}s ease-in-out infinite}`);
    rules.push(`.gr-best-ping{animation:gr-best-ping ${BEST_STAR.pingCycle}s ease-out infinite}`);
    rules.push(`.gr-best-star{animation:gr-best-star ${BEST_STAR.starCycle}s ease-in-out infinite}`);
    keyframes.push(
      "@keyframes gr-best-halo{0%,100%{transform:scale(1);opacity:.45}50%{transform:scale(1.12);opacity:.7}}",
    );
    keyframes.push(
      "@keyframes gr-best-ping{0%{transform:scale(.8);opacity:.7}40%,100%{transform:scale(2.4);opacity:0}}",
    );
    keyframes.push(
      "@keyframes gr-best-star{0%{transform:rotate(0deg) scale(1)}50%{transform:rotate(45deg) scale(1.1)}100%{transform:rotate(90deg) scale(1)}}",
    );
    if (hasTrend && timeline) {
      rules.push(
        ".gr-a-flare{opacity:0;transform-box:fill-box;transform-origin:50% 50%;animation:gr-flare 24s ease-out infinite}",
      );
      keyframes.push(
        "@keyframes gr-flare{0%{opacity:0;transform:scale(.2) rotate(0deg)}2%{opacity:.9;transform:scale(1.08) rotate(45deg)}6%{opacity:0;transform:scale(1.6) rotate(90deg)}100%{opacity:0;transform:scale(1.6) rotate(90deg)}}",
      );
    }
  }
  if (hasTrend && timeline) {
    rules.push(
      ".gr-a-comet,.gr-a-comet-echo,.gr-a-comet-echo-2,.gr-a-comet-glow{fill:none;stroke-linecap:round;stroke-dasharray:.1 1.2;stroke-dashoffset:.13;animation:gr-comet 24s linear infinite}",
    );
    rules.push(".gr-a-comet{stroke:#EAFBFF;stroke-width:3.2}");
    rules.push(".gr-a-comet-glow{stroke:#42D9FF;stroke-width:10;opacity:.35}");
    rules.push(".gr-a-comet-echo{stroke:#7FE4FF;stroke-width:2.4;opacity:.55;animation-delay:.12s}");
    rules.push(".gr-a-comet-echo-2{stroke:#42D9FF;stroke-width:1.6;opacity:.3;animation-delay:.24s}");
    keyframes.push(cometKeyframes(timeline));
    rules.push(".gr-a-bar{opacity:0;animation:gr-barlight 24s linear infinite}");
    keyframes.push(
      `@keyframes gr-barlight{0%{opacity:0}${cyclePercent(BAR_FADE_HALF)}%{opacity:.45}${cyclePercent(BAR_FADE)}%{opacity:0}100%{opacity:0}}`,
    );
    rules.push(
      ".gr-a-sweep,.gr-a-baseglint{opacity:0;animation:gr-wave 24s linear infinite,gr-wave-fade 24s linear infinite}",
    );
    keyframes.push(waveKeyframes(timeline));
    keyframes.push(waveFadeKeyframes(timeline));
  }
  const reduced =
    '@media (prefers-reduced-motion: reduce){.gr-best,.gr-best-halo,.gr-best-ping,.gr-best-star,[class*="gr-a-"]{animation:none !important}}';
  return `${rules.join("")}${keyframes.join("")}${reduced}`;
}

function drawBestMarker(cx, cy, flareDelayValue = 0, withFlare = false) {
  const halo = `<circle class="gr-best-halo" r="${BEST_STAR.haloR}" fill="url(#gr-halo)"/>`;
  const ping = `<circle class="gr-best-ping" r="${BEST_STAR.ringR}" fill="none" stroke="${THEME.peak}" stroke-width="1.5"/>`;
  const star = `<path class="gr-best-star" d="M0,-9 L2,-2 L9,0 L2,2 L0,9 L-2,2 L-9,0 L-2,-2Z" fill="${THEME.peak}"/>`;
  const flare = withFlare
    ? `<g class="gr-a-flare" style="animation-delay:${f2(flareDelayValue)}s"><line x1="-${BEST_STAR.flareHalf}" y1="0" x2="${BEST_STAR.flareHalf}" y2="0" stroke="#CFF6FF" stroke-width="1.5"/><line x1="0" y1="-${BEST_STAR.flareHalf}" x2="0" y2="${BEST_STAR.flareHalf}" stroke="#CFF6FF" stroke-width="1.5"/></g>`
    : "";
  return {
    markup: `<g id="gr-best" class="gr-best" transform="translate(${f2(cx)},${f2(cy)})">${halo}${ping}${star}${flare}</g>`,
    defs:
      `<radialGradient id="gr-halo" cx="0" cy="0" r="${BEST_STAR.haloR}" gradientUnits="userSpaceOnUse">` +
      `<stop offset="0" stop-color="${THEME.peak}" stop-opacity=".45"/>` +
      `<stop offset="1" stop-color="${THEME.peak}" stop-opacity="0"/></radialGradient>`,
  };
}

function buildTrendTimeline(solidFrom, solidTo, renderedPoints) {
  const start = solidFrom;
  const end = solidTo;
  const cumulative = new Map();
  let total = 0;
  renderedPoints.forEach((point, offset) => {
    const index = start + offset;
    if (offset > 0) {
      const previous = renderedPoints[offset - 1];
      total += Math.hypot(point.x - previous.x, point.y - previous.y);
    }
    cumulative.set(index, total);
  });
  const fractionFor = (index) => {
    if (index <= start) return 0;
    if (index >= end) return 1;
    const distance = cumulative.get(index);
    return total > 0 && distance !== undefined ? distance / total : 0;
  };
  const fractionAtX = (x) => {
    if (renderedPoints.length < 2 || total <= 0) return 0;
    const first = renderedPoints[0];
    const last = renderedPoints[renderedPoints.length - 1];
    if (x < first.x) {
      const next = renderedPoints[1];
      if (next.x === first.x) return 0;
      const segment = Math.hypot(next.x - first.x, next.y - first.y);
      return ((x - first.x) / (next.x - first.x)) * (segment / total);
    }
    if (x > last.x) {
      const prev = renderedPoints[renderedPoints.length - 2];
      if (last.x === prev.x) return 1;
      const segment = Math.hypot(last.x - prev.x, last.y - prev.y);
      return 1 + (((x - prev.x) / (last.x - prev.x)) - 1) * (segment / total);
    }
    for (let offset = 1; offset < renderedPoints.length; offset += 1) {
      const a = renderedPoints[offset - 1];
      const b = renderedPoints[offset];
      if (x <= b.x) {
        const segment = Math.hypot(b.x - a.x, b.y - a.y);
        const t = b.x === a.x ? 0 : (x - a.x) / (b.x - a.x);
        const distance = cumulative.get(start + offset - 1) + t * segment;
        return distance / total;
      }
    }
    return 1;
  };
  const fractionForBar = (index, x) =>
    index >= start && index <= end ? fractionFor(index) : fractionAtX(x);
  const barDelayFor = (index, x) => barOverlayDelay(fractionForBar(index, x));
  return {
    start,
    end,
    total,
    cumulative,
    fractionFor,
    fractionAtX,
    fractionForBar,
    barDelayFor,
    points: renderedPoints,
  };
}

function waveKeyframes(timeline) {
  const stops = timeline.points.map((point, offset) => {
    const index = timeline.start + offset;
    const pct = cyclePercent(headTime(timeline.fractionFor(index)));
    return `${pct}%{transform:translateX(${f2(point.x)}px)}`;
  });
  return `@keyframes gr-wave{0%{transform:translateX(${f2(PLOT.x0)}px)}${stops.join("")}100%{transform:translateX(${f2(PLOT.x1)}px)}}`;
}

function cometKeyframes() {
  return `@keyframes gr-comet{0%{stroke-dashoffset:.13}${cyclePercent(WAVE_START)}%{stroke-dashoffset:.13}${cyclePercent(WAVE_START + WAVE_SWEEP)}%{stroke-dashoffset:-1.1}100%{stroke-dashoffset:-1.1}}`;
}

function waveFadeKeyframes(timeline) {
  const first = cyclePercent(headTime(0));
  const last = cyclePercent(headTime(1));
  const fade = Math.max(last, cyclePercent(WAVE_FADE_END));
  return `@keyframes gr-wave-fade{0%{opacity:0}${first}%{opacity:.9}${last}%{opacity:.9}${fade}%{opacity:0}100%{opacity:0}}`;
}

function polylinePoints(points) {
  return points.map((point) => `${f(point.x)},${f(point.y)}`).join(" ");
}

function pathPoints(points) {
  return points.map((point, index) => `${index === 0 ? "M" : "L"}${f(point.x)} ${f(point.y)}`).join(" ");
}

function roundedRectPath(x, y, width, height, radius) {
  const r = f2(radius);
  const x0 = f2(x);
  const y0 = f2(y);
  const x1 = f2(x + width);
  const y1 = f2(y + height);
  const xa = f2(x + radius);
  const xb = f2(x + width - radius);
  const ya = f2(y + radius);
  const yb = f2(y + height - radius);
  return `M${xa} ${y0}H${xb}A${r} ${r} 0 0 1 ${x1} ${ya}V${yb}A${r} ${r} 0 0 1 ${xb} ${y1}H${xa}A${r} ${r} 0 0 1 ${x0} ${yb}V${ya}A${r} ${r} 0 0 1 ${xa} ${y0}Z`;
}

function parseAttrs(tag) {
  const attrs = {};
  for (const match of tag.matchAll(/([A-Za-z0-9:_-]+)="([^"]*)"/g)) attrs[match[1]] = match[2];
  return attrs;
}

function tagsWithClass(svg, tag, className) {
  const result = [];
  for (const match of svg.matchAll(new RegExp(`<${tag}\\b[^>]*>`, "g"))) {
    const attrs = parseAttrs(match[0]);
    if ((attrs.class || "").split(/\s+/).includes(className)) result.push(attrs);
  }
  return result;
}

function niceScale(maxValue) {
  const target = Math.max(5, maxValue);
  const power = 10 ** Math.floor(Math.log10(target / 5));
  const candidates = [1, 2, 5, 10].map((step) => step * power);
  const step = candidates.find((candidate) => target / candidate <= 6) ?? 10 * power;
  return { max: Math.ceil(target / step) * step, step };
}

function formatRangeShort(start, end) {
  return `${formatDate(start)}–${formatDate(end)}`;
}

function buildSvg(rawDays, options = {}) {
  const days = validateDays(rawDays);
  const trendKind = ["ma7", "ma3", "none"].includes(options.trend) ? options.trend : TREND;
  const valueRowFlag = options.valueRow ?? VALUE_ROW;
  const quietScope = [30, 90].includes(Number(options.quietScope))
    ? Number(options.quietScope)
    : QUIET_SCOPE;
  const win = days.slice(-WINDOW_DAYS);
  const prev = days.slice(-60, -WINDOW_DAYS);
  const countDays = win.length;
  const stats = windowStats(win);
  const previousStats = windowStats(prev);
  const delta = deltaInfo(stats.total, previousStats.total);
  const week = bestWeek(win);
  const weekdays = weekdaySummary(days);
  const quietStretch = quietRow(days, quietScope);
  const scale = niceScale(Math.max(stats.bestValue * 1.2, 5));
  const unit = PLOT_HEIGHT / scale.max;
  const X = (index) =>
    countDays === 1 ? (PLOT.x0 + PLOT.x1) / 2 : PLOT.x0 + (index / (countDays - 1)) * (PLOT.x1 - PLOT.x0);
  const Y = (value) => BASE - value * unit;
  const barWidth = 8;
  const maxCount = Math.max(...win.map((day) => day.count));
  const valuesVisible = valueRowFlag && maxCount < 100;
  const hasBest = stats.total > 0;

  const registry = createTextRegistry();
  const problems = registry.problems;

  const contrastPairs = [
    [THEME.sub, THEME.bg2, "muted text on card"],
    [THEME.text, THEME.bg2, "primary text on card"],
    [THEME.violet, THEME.bg2, "best-day violet on card"],
    [THEME.peak, THEME.bg2, "peak accent on card"],
  ];
  let minContrast = Infinity;
  for (const [foreground, background, label] of contrastPairs) {
    const ratio = contrastRatio(foreground, background);
    minContrast = Math.min(minContrast, ratio);
    if (ratio < 4.5) problems.push(`${label} ${ratio.toFixed(2)}:1 < 4.5:1`);
  }
  if (Math.max(...Object.values(NEBULA_OPACITY)) > 0.2) {
    problems.push("nebula opacity exceeds the 20% ceiling behind text");
  }
  for (const [name, size] of Object.entries(TYPE)) {
    if (name !== "floor" && size < TYPE.floor) problems.push(`${name} type ${size} is below the ${TYPE.floor}-unit floor`);
  }

  const rangeText = formatRange(win);
  const headerText =
    registry.markup("eyebrow", `CONTRIBUTION GRAPH · LAST ${countDays} DAYS`, {
      x: CONTENT_MIN,
      y: HEADER_Y,
      container: { x0: CONTENT_MIN, x1: 600 },
    }) +
    registry.markup("range", rangeText, {
      x: CONTENT_MAX,
      y: HEADER_Y,
      anchor: "end",
      container: { x0: 300, x1: CONTENT_MAX },
    });

  const tileInnerWidth = TILE.w - TILE.pad * 2;
  let activeSub =
    stats.active === 0
      ? "no active days"
      : stats.active === countDays
        ? "every day active"
        : `${formatAvg(stats.activeAverage)} / active day`;
  if (estimateTextWidth(activeSub, TYPE.tileSub) > tileInnerWidth) {
    activeSub = `${formatAvg(stats.activeAverage)}/day`;
  }
  const tileData = [
    { key: "total", label: "TOTAL", value: nf.format(stats.total), sub: delta.label },
    {
      key: "active",
      label: "ACTIVE DAYS",
      value: `${stats.active} / ${countDays}`,
      sub: `${stats.consistency}% consistency`,
    },
    {
      key: "best",
      label: "BEST DAY",
      value: stats.total === 0 ? "0" : nf.format(stats.bestValue),
      sub: stats.bestDate ? formatDate(stats.bestDate) : "no activity",
    },
    {
      key: "average",
      label: "DAILY AVERAGE",
      value: formatAvg(stats.average),
      sub: activeSub,
    },
  ];
  const tileShapes = [];
  const tileWashShapes = [];
  const tileRingShapes = [];
  const tileText = [];
  tileData.forEach((tile, index) => {
    const x = TILE_X[index];
    const container = { x0: x + TILE.pad, x1: x + TILE.w - TILE.pad };
    const ringColor = index === 2 ? THEME.peak : THEME.blue;
    tileShapes.push(
      `<rect x="${x}" y="${TILE.y}" width="${TILE.w}" height="${TILE.h}" rx="10" fill="${THEME.bg2}" stroke="${THEME.border}"/>`,
    );
    const washDelay = index === 0 ? "0s" : `-${(index * 1.5).toFixed(1)}s`;
    tileWashShapes.push(
      `<rect class="gr-a-twash" data-tile="${tile.key}" x="${x}" y="${TILE.y}" width="${TILE.w}" height="${TILE.h}" rx="10" fill="${ringColor}" style="animation-delay:${washDelay}"/>`,
    );
    const ringPath = roundedRectPath(x, TILE.y, TILE.w, TILE.h, 10);
    const ringDelay = 2 + index * 3;
    tileRingShapes.push(
      `<path class="gr-a-ring-glow" data-tile="${tile.key}" d="${ringPath}" pathLength="1" stroke="${ringColor}" style="animation-delay:${ringDelay}s"/>`,
      `<path class="gr-a-ring" data-tile="${tile.key}" d="${ringPath}" pathLength="1" stroke="${ringColor}" style="animation-delay:${ringDelay}s"/>`,
    );
    tileText.push(
      registry.markup("tileLabel", tile.label, { x: x + TILE.pad, y: TILE_LABEL_Y, container }),
      registry.markup("tileValue", tile.value, {
        x: x + TILE.pad,
        y: TILE_VALUE_Y,
        container,
        attrs: { "data-tile": tile.key },
      }),
      registry.markup("tileSub", tile.sub, {
        x: x + TILE.pad,
        y: TILE_SUB_Y,
        container,
        attrs: { "data-tile": tile.key },
      }),
    );
  });

  const sparkX = TILE_X[2] + TILE.w - 23;
  const sparkY = TILE.y + 24;
  const sparkMarkup = `<g transform="translate(${f2(sparkX)} ${f2(sparkY)})"><path class="gr-a-spark" d="M0,-10 Q1.2,-1.2 10,0 Q1.2,1.2 0,10 Q-1.2,1.2 -10,0 Q-1.2,-1.2 0,-10Z" fill="${THEME.peak}" style="animation-delay:8s"/></g>`;

  const gridShapes = [];
  const chartText = [];
  for (let value = scale.step; value <= scale.max + 1e-9; value += scale.step) {
    const y = Y(value);
    gridShapes.push(
      `<line class="gr-a-grid" x1="${PLOT.x0}" x2="${PLOT.x1}" y1="${f(y)}" y2="${f(y)}" stroke="${THEME.border}" stroke-dasharray="3 7"/>`,
    );
    chartText.push(
      registry.markup("tick", String(value), {
        x: 62,
        y: y + 5,
        anchor: "end",
        container: { x0: CONTENT_MIN, x1: 62 },
      }),
    );
  }

  const slot = countDays > 1 ? (PLOT.x1 - PLOT.x0) / (countDays - 1) : PLOT.x1 - PLOT.x0;
  const weekendShapes = [];
  let weekendBand = -1;
  let inWeekendBand = false;
  win.forEach((day, index) => {
    const weekday = weekdayIndex(day.date);
    if (weekday < 5) {
      inWeekendBand = false;
      return;
    }
    if (!inWeekendBand) {
      weekendBand += 1;
      inWeekendBand = true;
    }
    const x0 = Math.max(PLOT.x0, X(index) - slot / 2);
    const x1 = Math.min(PLOT.x1, X(index) + slot / 2);
    if (x1 <= x0) return;
    const alternate = weekendBand % 2 === 1 ? ' style="animation-delay:-8s"' : "";
    weekendShapes.push(
      `<rect class="ag-weekend gr-a-wk" data-date="${day.date}" x="${f(x0)}" y="${PLOT.y0}" width="${f(x1 - x0)}" height="${PLOT_HEIGHT}" fill="${THEME.sub}" opacity="0.06"${alternate}/>`,
    );
  });

  let weekBandMarkup = "";
  if (week.sum > 0 && week.startIndex >= 0) {
    const bandX0 = Math.max(PLOT.x0, X(week.startIndex) - slot / 2);
    const bandX1 = Math.min(PLOT.x1, X(week.endIndex) + slot / 2);
    if (bandX1 > bandX0) {
      weekBandMarkup =
        `<rect class="gr-a-band" data-from="${win[week.startIndex].date}" data-to="${win[week.endIndex].date}" x="${f(bandX0)}" y="${PLOT.y0}" width="${f(bandX1 - bandX0)}" height="${PLOT_HEIGHT}" fill="${THEME.violet}" style="animation-delay:6s"/>`;
    }
  }

  const barShapes = [];
  let drawnBestBar = null;
  win.forEach((day, index) => {
    const isBest = hasBest && index === stats.bestIndex;
    const height = day.count * unit;
    const top = BASE - height;
    const cx = X(index);
    if (isBest) {
      drawnBestBar = { cx, top };
    }
    barShapes.push(
      `<rect class="ag-bar${isBest ? " ag-best-bar" : ""}"${isBest ? ' data-best="true"' : ""} data-index="${index}" data-date="${day.date}" data-count="${day.count}" data-x="${f(cx)}" x="${f2(cx - barWidth / 2)}" y="${f2(top)}" width="${barWidth}" height="${f(height)}" rx="2" fill="${isBest ? THEME.violet : "url(#ag-bar)"}" fill-opacity="${isBest ? "0.95" : "0.72"}"/>`,
    );
  });

  const valuesText = [];
  if (valuesVisible) {
    win.forEach((day, index) => {
      const isBest = hasBest && index === stats.bestIndex;
      valuesText.push(
        registry.markup("value", String(day.count), {
          x: X(index),
          y: VALUE_Y,
          anchor: "middle",
          className: isBest ? "ag-best" : undefined,
          attrs: { "data-index": index, "data-date": day.date },
        }),
      );
    });
  }

  const dayText = [];
  win.forEach((day, index) => {
    const isBest = hasBest && index === stats.bestIndex;
    dayText.push(
      registry.markup("day", String(Number(day.date.slice(8, 10))), {
        x: X(index),
        y: DAY_Y,
        anchor: "middle",
        className: isBest ? "ag-best" : undefined,
        attrs: { "data-index": index, "data-date": day.date },
      }),
    );
  });

  const monthLabels = monthLabelPositions(win, X);
  const monthDividers = monthLabels.slice(1).map((label) => ({
    index: label.index,
    x: (X(label.index - 1) + X(label.index)) / 2,
    date: win[label.index].date,
  }));
  const monthText = monthLabels.map((label) =>
    registry.markup("month", label.text, {
      x: label.x,
      y: MONTH_Y,
      anchor: "middle",
      attrs: { "data-index": label.index },
    }),
  );

  const trend = trendSpec(win, trendKind);
  let areaPath = "";
  let areaMarkup = "";
  let trendMarkup = "";
  let barOverlayMarkup = "";
  let streakMarkup = "";
  let sweepMarkup = "";
  let baseGlintMarkup = "";
  let trendTimeline = null;
  if (trend.kind !== "none") {
    const points = trend.values.map((value, index) => ({ x: X(index), y: Y(value) }));
    areaPath = `M ${f(points[0].x)} ${f(BASE)} ${points
      .map((point) => `L ${f(point.x)} ${f(point.y)}`)
      .join(" ")} L ${f(points[points.length - 1].x)} ${f(BASE)} Z`;
    areaMarkup = `<path class="ag-area" d="${areaPath}" fill="url(#ag-area)"/>`;
    const solid = points.slice(trend.solidFrom, trend.solidTo + 1);
    const solidPoints = solid.map((point) => ({ x: Number(f(point.x)), y: Number(f(point.y)) }));
    const solidPointsString = polylinePoints(solidPoints);
    const solidPath = pathPoints(solidPoints);
    trendTimeline = buildTrendTimeline(trend.solidFrom, trend.solidTo, solidPoints);
    trendMarkup += `<polyline id="gr-trend" class="ag-trend" data-from="${trend.solidFrom}" data-to="${trend.solidTo}" points="${solidPointsString}" fill="none" stroke="${THEME.cyan}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`;
    for (const [from, to] of trend.partialRanges) {
      const part = points.slice(from, to + 1);
      trendMarkup += `<polyline class="ag-trend ag-trend-partial gr-a-dash" data-from="${from}" data-to="${to}" points="${polylinePoints(part)}" fill="none" stroke="${THEME.cyan}" stroke-width="2.5" stroke-dasharray="5 5" stroke-linejoin="round" stroke-linecap="round"/>`;
    }
    streakMarkup += `<path class="gr-a-comet-glow" d="${solidPath}" pathLength="1" stroke-linejoin="round"/>`;
    streakMarkup += `<path class="gr-a-comet-echo-2" d="${solidPath}" pathLength="1" stroke-linejoin="round"/>`;
    streakMarkup += `<path class="gr-a-comet-echo" d="${solidPath}" pathLength="1" stroke-linejoin="round"/>`;
    streakMarkup += `<path class="gr-a-comet" d="${solidPath}" pathLength="1" stroke-linejoin="round"/>`;
    win.forEach((day, index) => {
      if (day.count <= 0) return;
      const height = day.count * unit;
      const top = BASE - height;
      const cx = X(index);
      const isBest = hasBest && index === stats.bestIndex;
      const delay = trendTimeline.barDelayFor(index, cx);
      barOverlayMarkup += `<rect class="gr-a-bar" data-index="${index}" x="${f2(cx - barWidth / 2)}" y="${f2(top)}" width="${barWidth}" height="${f(height)}" rx="2" fill="${isBest ? THEME.peak : "#CFF6FF"}" style="animation-delay:${f2(delay)}s"/>`;
    });
    sweepMarkup = `<rect class="gr-a-sweep" x="${f2(-SWEEP_WIDTH / 2)}" y="${PLOT.y0}" width="${SWEEP_WIDTH}" height="${PLOT_HEIGHT}" fill="url(#ag-sweep)" clip-path="url(#ag-area-clip)"/>`;
    baseGlintMarkup = `<rect class="gr-a-baseglint" x="${f2(-BASE_GLINT_WIDTH / 2)}" y="${BASE - 2}" width="${BASE_GLINT_WIDTH}" height="4" rx="2" fill="url(#ag-baseglint)"/>`;
  }

  let bestDefs = "";
  let bestMarkup = "";
  let peakMarkup = "";
  let peakLabel = null;
  let marker = null;

  const legendTrend =
    trend.kind === "ma3" ? " · Line: 3-day average." : trend.kind === "ma7" ? " · Line: 7-day average." : "";
  const legendText = registry.markup(
    "legend",
    `Bars: contributions per day (add up to ${nf.format(stats.total)})${legendTrend}`,
    { x: CONTENT_MIN, y: LEGEND_Y, container: { x0: CONTENT_MIN, x1: CONTENT_MAX } },
  );
  const footnoteText = registry.markup(
    "footnote",
    `Data through ${formatDate(win[countDays - 1].date)} · days follow GitHub's calendar (UTC).`,
    { x: CONTENT_MIN, y: FOOTNOTE_Y, container: { x0: CONTENT_MIN, x1: CONTENT_MAX } },
  );
  const emptyNote = !hasBest
    ? registry.markup("note", "No contributions in this window", {
        x: (PLOT.x0 + PLOT.x1) / 2,
        y: (PLOT.y0 + PLOT.y1) / 2,
        anchor: "middle",
        container: PLOT,
        attrs: { "data-note": "empty" },
      })
    : "";

  const weekdaySlot = (WEEKDAY_PANEL.x1 - WEEKDAY_PANEL.x0) / 7;
  const weekdayHeading = registry.markup("insightHeading", `WEEKDAY PATTERN · ${formatRange(days)}`, {
    x: WEEKDAY_PANEL.x0,
    y: INSIGHT_HEADING_Y,
    container: WEEKDAY_PANEL,
  });
  const weekdayCaption = registry.markup("caption", weekdays.caption, {
    x: WEEKDAY_PANEL.x0,
    y: WEEKDAY_CAPTION_Y,
    container: WEEKDAY_PANEL,
  });
  const weekdayNote = weekdays.outlierNote
    ? registry.markup("note", weekdays.outlierNote, {
        x: WEEKDAY_PANEL.x0,
        y: WEEKDAY_NOTE_Y,
        container: WEEKDAY_NOTE_PANEL,
        attrs: { "data-note": "outlier" },
      })
    : "";
  const weekdayBarShapes = [];
  const weekdayOverlayShapes = [];
  let thursdayGlowMarkup = "";
  const weekdayValueText = [];
  const weekdayLabelText = [];
  weekdays.averages.forEach((avg, index) => {
    const center = WEEKDAY_PANEL.x0 + weekdaySlot * (index + 0.5);
    const isTop = weekdays.topIndices.includes(index);
    const height = weekdays.maxAvg > 0 && avg > 0 ? (avg / weekdays.maxAvg) * WEEKDAY_BAR_MAX : 0;
    const barX = f(center - 9);
    const barY = f(WEEKDAY_BASE - height);
    weekdayBarShapes.push(
      `<rect class="ag-week-bar${isTop ? " ag-week-bar-top" : ""}" data-weekday="${index}" data-occ="${weekdays.occurrences[index]}" data-total="${weekdays.totals[index]}" data-avg="${weekdays.averages[index]}" x="${barX}" y="${barY}" width="18" height="${f(height)}" rx="3" fill="${isTop ? THEME.violet : THEME.blue}" opacity="${isTop ? "0.9" : "0.35"}"/>`,
    );
    if (height > 0) {
      weekdayOverlayShapes.push(
        `<rect class="gr-a-wbar" data-weekday="${index}" x="${barX}" y="${barY}" width="18" height="${f(height)}" rx="3" fill="#CFF6FF" style="animation-delay:${f2(12 + index * 0.45)}s"/>`,
      );
      if (index === 3) {
        const glowTop = thursdayGlowTop(Number(barY));
        thursdayGlowMarkup = `<rect class="gr-a-thu" data-weekday="3" x="${f2(center - 13)}" y="${f2(glowTop)}" width="26" height="${f2(WEEKDAY_BASE - glowTop)}" rx="6" fill="${THEME.peak}"/>`;
      }
    }
    weekdayValueText.push(
      registry.markup(isTop ? "weekdayValueTop" : "weekdayValue", formatAvg(avg), {
        x: center,
        y: WEEKDAY_BASE - height - WEEKDAY_VALUE_GAP,
        anchor: "middle",
        container: WEEKDAY_PANEL,
        attrs: { "data-weekday": index },
      }),
    );
    weekdayLabelText.push(
      registry.markup(isTop ? "weekdayTop" : "weekdayLabel", WEEKDAY_SHORT[index], {
        x: center,
        y: WEEKDAY_LABEL_Y,
        anchor: "middle",
        container: WEEKDAY_PANEL,
        attrs: { "data-weekday": index },
      }),
    );
  });

  const weekValue =
    week.sum > 0 && week.startIndex >= 0
      ? `${nf.format(week.sum)} · ${formatRangeShort(win[week.startIndex].date, win[week.endIndex].date)}`
      : "—";
  const highlightRows = [
    { key: "best-week", label: "Best 7 days", value: weekValue, detail: null },
    {
      key: "quiet",
      label: quietStretch.label,
      value: quietStretch.value,
      detail: quietStretch.detail,
    },
    {
      key: "comparison",
      label: `Last ${countDays} vs previous ${countDays}`,
      value: `${nf.format(stats.total)} vs ${nf.format(previousStats.total)}`,
      detail: `${formatRangeShort(win[0].date, win[countDays - 1].date)} vs ${formatRangeShort(prev[0].date, prev[prev.length - 1].date)}`,
    },
  ];
  const highlightHeading = registry.markup("insightHeading", "HIGHLIGHTS", {
    x: HIGHLIGHT_PANEL.x0,
    y: INSIGHT_HEADING_Y,
    container: HIGHLIGHT_PANEL,
  });
  const highlightMarkup = highlightRows
    .map((row, index) => {
      const y = HIGHLIGHT_ROWS[index];
      const detailY = HIGHLIGHT_DETAIL_Y[index];
      return (
        registry.markup("insightLabel", row.label, {
          x: HIGHLIGHT_PANEL.x0,
          y,
          container: HIGHLIGHT_PANEL,
          attrs: { "data-row": row.key },
        }) +
        registry.markup("insightValue", row.value, {
          x: HIGHLIGHT_PANEL.x1,
          y,
          anchor: "end",
          container: HIGHLIGHT_PANEL,
          attrs: { "data-row": row.key },
        }) +
        (row.detail && detailY !== null
          ? registry.markup("insightRange", row.detail, {
              x: HIGHLIGHT_PANEL.x1,
              y: detailY,
              anchor: "end",
              container: HIGHLIGHT_PANEL,
              attrs: { "data-row": row.key },
            })
          : "")
      );
    })
    .join("");
  const highlightRules = HIGHLIGHT_SEPARATORS.map(
    (y) =>
      `<line x1="${HIGHLIGHT_PANEL.x0}" x2="${HIGHLIGHT_PANEL.x1}" y1="${f(y)}" y2="${f(y)}" stroke="${THEME.border}" opacity="0.5"/>`,
  ).join("");
  const headerRuleMarkup = `<line class="ag-header-rule" x1="${CONTENT_MIN}" x2="${CONTENT_MAX}" y1="${HEADER_RULE_Y}" y2="${HEADER_RULE_Y}" stroke="${THEME.border}" opacity="0.5"/>`;
  const headerGlintMarkup = `<path class="gr-a-hglint" data-line="header" d="M${CONTENT_MIN} ${HEADER_RULE_Y}H${CONTENT_MAX}" pathLength="1" style="animation-delay:19s"/>`;
  const monthGlintMarkup = trendTimeline
    ? monthDividers
        .map((divider) => {
          const delay = f2(headTime(trendTimeline.fractionAtX(divider.x)));
          return `<path class="gr-a-mglint" data-date="${divider.date}" d="M${f(divider.x)} ${PLOT.y0}V${BASE}" pathLength="1" style="animation-delay:${delay}s"/>`;
        })
        .join("")
    : "";
  const dividerGlintShapes = [
    { x0: WEEKDAY_PANEL.x0, x1: WEEKDAY_PANEL.x1, y: WEEKDAY_BASE, delay: 13, role: "weekday-baseline" },
    { x0: CONTENT_MIN, x1: CONTENT_MAX, y: DIVIDER_Y, delay: 15, role: "divider" },
    ...HIGHLIGHT_SEPARATORS.map((y, index) => ({
      x0: HIGHLIGHT_PANEL.x0,
      x1: HIGHLIGHT_PANEL.x1,
      y,
      delay: 16 + index,
      role: `row-${index + 1}`,
    })),
  ]
    .map(
      (divider) =>
        `<path class="gr-a-glint" data-line="${divider.role}" d="M${f(divider.x0)} ${f(divider.y)}H${f(divider.x1)}" pathLength="1" style="animation-delay:${divider.delay}s"/>`,
    )
    .join("");

  if (hasBest) {
    // Same bar geometry that drew the best bar anchors the star group.
    const barCx = drawnBestBar ? drawnBestBar.cx : X(stats.bestIndex);
    const cy = drawnBestBar ? drawnBestBar.top : Y(stats.bestValue);
    const label = `Best · ${formatDate(stats.bestDate)} · ${stats.bestValue}`;
    const labelWidth = estimateTextWidth(label, TYPE.peak);
    if (labelWidth > PLOT.x1 - PLOT.x0) problems.push("peak label is wider than the plot");
    const placement = placePeakLabel(barCx, labelWidth, { x: barCx, y: cy }, registry.boxes);
    const labelBox = registry.add("peak", label, {
      x: placement.x,
      y: placement.y,
      anchor: placement.anchor,
      container: { x0: PLOT.x0, x1: PLOT.x1 },
    });
    peakLabel = {
      text: label,
      x: placement.x,
      y: placement.y,
      anchor: placement.anchor,
      side: placement.side,
      x0: labelBox.x0,
      x1: labelBox.x1,
      y0: labelBox.y0,
      y1: labelBox.y1,
    };
    peakMarkup = `<text x="${f(placement.x)}" y="${f(placement.y)}" class="ag-peak"${placement.anchor === "start" ? "" : ` text-anchor="${placement.anchor}"`}>${escapeXml(label)}</text>`;
    const hasWave = trend.kind !== "none" && trendTimeline;
    const bestFraction = hasWave ? trendTimeline.fractionForBar(stats.bestIndex, barCx) : 0;
    const flareDelayValue = hasWave ? flareDelay(bestFraction) : 0;
    const drawn = drawBestMarker(barCx, cy, flareDelayValue, Boolean(hasWave));
    bestDefs = drawn.defs;
    bestMarkup = drawn.markup;
    marker = {
      cx: barCx,
      cy,
      barCx,
      index: stats.bestIndex,
      date: stats.bestDate,
      count: stats.bestValue,
      fraction: bestFraction,
      flareDelay: flareDelayValue,
      footprint: MARKER.footprint,
      labelSide: placement.side,
    };
  }

  const starSvg = starField(`${days[0].date}-${days[days.length - 1].date}-${stats.total}`, registry.boxes);
  for (const point of starSvg.violations) {
    problems.push(`decor at ${f(point.x)},${f(point.y)} is inside the plot or a text box`);
  }
  problems.push(...findTextOverlaps(registry.boxes));

  const animations = animationCss({
    hasBest,
    hasTrend: trend.kind !== "none",
    timeline: trendTimeline,
  });
  const historyMarkup = days
    .map(
      (day) =>
        `<rect class="ag-history-day" data-date="${day.date}" data-count="${day.count}"/>`,
    )
    .join("");
  const style =
    `<style>` +
    `.ag-eyebrow{font-size:${TYPE.eyebrow}px;font-weight:600;fill:${THEME.sub};letter-spacing:1.2px}` +
    `.ag-range{font-size:${TYPE.range}px;font-weight:600;fill:${THEME.sub}}` +
    `.ag-tile-label{font-size:${TYPE.tileLabel}px;font-weight:600;fill:${THEME.sub};letter-spacing:.8px}` +
    `.ag-tile-value{font-size:${TYPE.tileValue}px;font-weight:700;fill:${THEME.text};font-variant-numeric:tabular-nums}` +
    `.ag-tile-sub{font-size:${TYPE.tileSub}px;font-weight:500;fill:${THEME.sub};font-variant-numeric:tabular-nums}` +
    `.ag-tick{font-size:${TYPE.day}px;font-weight:500;fill:${THEME.sub};font-variant-numeric:tabular-nums}` +
    `.ag-value{font-size:${TYPE.value}px;font-weight:600;fill:${THEME.sub};font-variant-numeric:tabular-nums}` +
    `.ag-day{font-size:${TYPE.day}px;font-weight:500;fill:${THEME.sub};font-variant-numeric:tabular-nums}` +
    `.ag-month{font-size:${TYPE.month}px;font-weight:600;fill:${THEME.sub}}` +
    `.ag-legend{font-size:${TYPE.legend}px;font-weight:500;fill:${THEME.sub}}` +
    `.ag-footnote{font-size:${TYPE.footnote}px;font-weight:500;fill:${THEME.sub}}` +
    `.ag-peak{font-size:${TYPE.peak}px;font-weight:600;fill:${THEME.peak}}` +
    `.ag-insight-heading{font-size:${TYPE.insightHeading}px;font-weight:600;fill:${THEME.sub};letter-spacing:1px}` +
    `.ag-insight-label{font-size:${TYPE.insightLabel}px;font-weight:500;fill:${THEME.sub}}` +
    `.ag-insight-value{font-size:${TYPE.insightValue}px;font-weight:700;fill:${THEME.text};font-variant-numeric:tabular-nums}` +
    `.ag-insight-range{font-size:${TYPE.note}px;font-weight:500;fill:${THEME.sub};font-variant-numeric:tabular-nums}` +
    `.ag-weekday-caption{font-size:${TYPE.caption}px;font-weight:600;fill:${THEME.text}}` +
    `.ag-week-val{font-size:${TYPE.weekdayValue}px;font-weight:600;fill:${THEME.text};font-variant-numeric:tabular-nums}` +
    `.ag-weekday-label{font-size:${TYPE.weekdayLabel}px;font-weight:500;fill:${THEME.sub}}` +
    `.ag-weekday-top{font-size:${TYPE.weekdayLabel}px;font-weight:600;fill:${THEME.peak}}` +
    `.ag-note{font-size:${TYPE.note}px;font-weight:500;fill:${THEME.sub}}` +
    `.ag-best{fill:${THEME.violet};font-weight:700}` +
    `.ag-week-val-top{fill:${THEME.peak};font-weight:700}` +
    animations +
    `</style>`;

  const areaClip = areaPath
    ? `<clipPath id="ag-area-clip"><path d="${areaPath}"/></clipPath>`
    : "";
  const defs =
    `<defs><linearGradient id="ag-bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${THEME.bg1}"/><stop offset="1" stop-color="${THEME.bg2}"/></linearGradient>` +
    `<linearGradient id="ag-border" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${THEME.blue}" stop-opacity="0.5"/><stop offset="1" stop-color="${THEME.violet}" stop-opacity="0.5"/></linearGradient>` +
    `<linearGradient id="ag-bar" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="${THEME.blue}"/><stop offset="1" stop-color="${THEME.cyan}"/></linearGradient>` +
    `<linearGradient id="ag-area" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${THEME.blue}" stop-opacity="0.28"/><stop offset="0.55" stop-color="${THEME.violet}" stop-opacity="0.12"/><stop offset="1" stop-color="${THEME.violet}" stop-opacity="0"/></linearGradient>` +
    `<linearGradient id="ag-sweep" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${THEME.cyan}" stop-opacity="0"/><stop offset="0.5" stop-color="${THEME.cyan}" stop-opacity="0.45"/><stop offset="1" stop-color="${THEME.cyan}" stop-opacity="0"/></linearGradient>` +
    `<linearGradient id="ag-baseglint" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#CFF6FF" stop-opacity="0"/><stop offset="0.5" stop-color="#CFF6FF" stop-opacity="0.9"/><stop offset="1" stop-color="#CFF6FF" stop-opacity="0"/></linearGradient>` +
    `<radialGradient id="ag-neb-blue"><stop offset="0" stop-color="#3984FF" stop-opacity="${NEBULA_OPACITY.blue}"/><stop offset="1" stop-color="#3984FF" stop-opacity="0"/></radialGradient>` +
    `<radialGradient id="ag-neb-violet"><stop offset="0" stop-color="${THEME.violet}" stop-opacity="${NEBULA_OPACITY.violet}"/><stop offset="1" stop-color="${THEME.violet}" stop-opacity="0"/></radialGradient>` +
    `<radialGradient id="ag-neb-cyan"><stop offset="0" stop-color="${THEME.cyan}" stop-opacity="${NEBULA_OPACITY.cyan}"/><stop offset="1" stop-color="${THEME.cyan}" stop-opacity="0"/></radialGradient>${areaClip}${bestDefs}</defs>`;

  const trendWord = trend.kind === "ma3" ? "3-day" : "7-day";
  const trendSentence = trend.kind === "none" ? "" : ` The line is the ${trendWord} centred moving average.`;
  const description = `Last ${countDays} complete days of contributions for ${USERNAME} (${rangeText}): ${stats.total} total across ${stats.active} active days. Bars show daily contributions.${trendSentence} The best day is marked with a glowing violet star. Weekday averages cover ${formatRange(days)}.`;

  const dividerShapes = monthDividers
    .map(
      (divider) =>
        `<line class="ag-month-divider" data-date="${divider.date}" x1="${f(divider.x)}" x2="${f(divider.x)}" y1="${PLOT.y0}" y2="${BASE}" stroke="${THEME.border}" stroke-dasharray="2 6" opacity="0.8"/>`,
    )
    .join("");

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${CANVAS.w} ${CANVAS.h}" width="${CANVAS.w}" height="${CANVAS.h}" role="img" font-family="${FONT_STACK}">
<title>Contribution activity for ${USERNAME}</title>
<desc>${escapeXml(description)}</desc>
${style}
${defs}
<rect x="0.5" y="0.5" width="${CANVAS.w - 1}" height="${CANVAS.h - 1}" rx="18" fill="url(#ag-bg)"/>
<g class="gr-a-neb"><ellipse class="gr-a-cloud-blue" cx="180" cy="320" rx="260" ry="150" fill="url(#ag-neb-blue)"/><ellipse class="gr-a-cloud-violet" cx="610" cy="112" rx="230" ry="130" fill="url(#ag-neb-violet)"/><ellipse class="gr-a-cloud-cyan" cx="690" cy="350" rx="180" ry="100" fill="url(#ag-neb-cyan)"/></g>
${starSvg.svg}
<rect x="0.5" y="0.5" width="${CANVAS.w - 1}" height="${CANVAS.h - 1}" rx="18" fill="none" stroke="url(#ag-border)" stroke-width="1"/>
${tileShapes.join("")}
${tileWashShapes.join("")}
${tileRingShapes.join("")}
${sparkMarkup}
${weekendShapes.join("")}
${weekBandMarkup}
${gridShapes.join("")}
<line x1="${PLOT.x0}" x2="${PLOT.x1}" y1="${BASE}" y2="${BASE}" stroke="${THEME.border}"/>
${areaMarkup}
${sweepMarkup}
${thursdayGlowMarkup}
${barShapes.join("")}
${barOverlayMarkup}
${baseGlintMarkup}
${trendMarkup}
${streakMarkup}
${bestMarkup}
${weekdayBarShapes.join("")}
${weekdayOverlayShapes.join("")}
<line x1="${WEEKDAY_PANEL.x0}" x2="${WEEKDAY_PANEL.x1}" y1="${WEEKDAY_BASE}" y2="${WEEKDAY_BASE}" stroke="${THEME.border}" opacity="0.6"/>
<line x1="${CONTENT_MIN}" x2="${CONTENT_MAX}" y1="${DIVIDER_Y}" y2="${DIVIDER_Y}" stroke="${THEME.border}"/>
${highlightRules}
${headerRuleMarkup}
${dividerShapes}
${headerGlintMarkup}
${monthGlintMarkup}
${dividerGlintShapes}
<g class="ag-text">
${weekdayNote}
${headerText}
${tileText.join("\n")}
${chartText.join("\n")}
${peakMarkup}
${valuesText.join("\n")}
${dayText.join("\n")}
${monthText.join("\n")}
${emptyNote}
${legendText}
${footnoteText}
${weekdayHeading}
${weekdayCaption}
${weekdayValueText.join("\n")}
${weekdayLabelText.join("\n")}
${highlightHeading}
${highlightMarkup}
</g>
<g class="ag-history" display="none" aria-hidden="true">
${historyMarkup}
</g>
</svg>
`.replace(/[ \t]+$/gm, "");

  // __AUDIT__
  const context = {
    days,
    win,
    prev,
    stats,
    previousStats,
    delta,
    week,
    weekdays,
    scale,
    unit,
    trend,
    trendTimeline,
    valuesVisible,
    hasBest,
    marker,
    peakLabel,
    monthLabels,
    monthDividers,
    rangeText,
    quietScope,
    quietStretch,
    textBoxes: registry.boxes,
  };
  auditSvg(svg, context, problems, options);
  if (problems.length > 0) throw new Error(`checks failed: ${problems.join("; ")}`);
  return {
    svg,
    stats: {
      ...stats,
      previousTotal: previousStats.total,
      delta: delta.label,
      week,
      weekdays,
      quietStretch,
      quietScope,
      yMax: scale.max,
      unit,
      minContrast,
      size: svg.length,
      range: rangeText,
      marker,
      peakLabel,
      trend,
      valuesVisible,
      monthLabels,
      monthDividers,
      weekdayNote: weekdays.outlierNote,
      weekdayHeading: `WEEKDAY PATTERN · ${formatRange(days)}`,
    },
  };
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
    } else if (!raw.endsWith("/>")) stack.push(name);
  }
  if (stack.length > 0) throw new Error(`invalid XML: unclosed <${stack[stack.length - 1]}>`);
}

function textNodes(svg, className) {
  const nodes = [];
  for (const match of svg.matchAll(/<text\b([^>]*)>([^<]*)<\/text>/g)) {
    const attrs = parseAttrs(match[1]);
    if ((attrs.class || "").split(/\s+/).includes(className)) {
      nodes.push({ attrs, text: match[2] });
    }
  }
  return nodes;
}

function extractGroup(svg, startNeedle) {
  const needle = svg.indexOf(startNeedle);
  if (needle < 0) return null;
  const start = svg.lastIndexOf("<g", needle);
  if (start < 0) return null;
  let depth = 0;
  let index = start;
  while (index < svg.length) {
    const nextOpen = svg.indexOf("<g", index);
    const nextClose = svg.indexOf("</g>", index);
    if (nextClose < 0) break;
    if (nextOpen >= 0 && nextOpen < nextClose) {
      const after = svg[nextOpen + 2];
      if (after === " " || after === ">" || after === "\n" || after === "\t") depth += 1;
      index = nextOpen + 2;
    } else {
      depth -= 1;
      index = nextClose + 4;
      if (depth === 0) return { start, end: index, text: svg.slice(start, index) };
    }
  }
  return null;
}

function attrNumber(attrs, key) {
  return Number(attrs[key]);
}

function keyframeBody(styleText, name) {
  const start = styleText.indexOf(`@keyframes ${name}`);
  if (start < 0) return null;
  const brace = styleText.indexOf("{", start);
  if (brace < 0) return null;
  let depth = 0;
  for (let index = brace; index < styleText.length; index += 1) {
    if (styleText[index] === "{") depth += 1;
    else if (styleText[index] === "}") {
      depth -= 1;
      if (depth === 0) return styleText.slice(brace + 1, index);
    }
  }
  return null;
}

function readStreakTotal() {
  try {
    const text = readFileSync(STREAK_FILE, "utf8");
    const match = text.match(/<text[^>]*class="st-streak-number"[^>]*>([\d,]+)<\/text>/);
    return match ? Number(match[1].replace(/,/g, "")) : null;
  } catch {
    return null;
  }
}

function auditSvg(svg, ctx, problems, options) {
  const tol = 0.07;
  const near = (a, b, label) => {
    if (!Number.isFinite(a) || Math.abs(a - b) > tol) {
      problems.push(`${label}: got ${a}, expected ${f(b)}`);
    }
  };
  const xOf = (index) => PLOT.x0 + (index / (WINDOW_DAYS - 1)) * (PLOT.x1 - PLOT.x0);
  const barAttrs = tagsWithClass(svg, "rect", "ag-bar");
  const counts = barAttrs.map((attrs) => attrNumber(attrs, "data-count"));

  // Sum and legend.
  if (barAttrs.length !== WINDOW_DAYS) {
    problems.push(`expected ${WINDOW_DAYS} bars, found ${barAttrs.length}`);
  }
  const parsedSum = counts.reduce((sum, count) => sum + count, 0);
  if (parsedSum !== ctx.stats.total) problems.push(`bar sum ${parsedSum} != stats total ${ctx.stats.total}`);
  const legend = textNodes(svg, "ag-legend")[0];
  const legendMatch = legend?.text.match(/\(add up to ([\d,]+)\)/);
  if (!legendMatch) problems.push("legend is missing the add-up-to total");
  else if (Number(legendMatch[1].replace(/,/g, "")) !== parsedSum) {
    problems.push(`legend total ${legendMatch[1]} != bar sum ${parsedSum}`);
  }

  // Dates, positions, heights, best bar.
  let bestIndex = -1;
  let bestCount = 0;
  let bestLatest = -1;
  barAttrs.forEach((attrs, index) => {
    if (attrNumber(attrs, "data-index") !== index) problems.push(`bar ${index} has data-index ${attrs["data-index"]}`);
    if (attrs["data-date"] !== ctx.win[index].date) {
      problems.push(`bar ${index} date ${attrs["data-date"]} != ${ctx.win[index].date}`);
    }
    if (attrNumber(attrs, "data-count") !== ctx.win[index].count) {
      problems.push(`bar ${index} count ${attrs["data-count"]} != ${ctx.win[index].count}`);
    }
    const center = attrNumber(attrs, "x") + attrNumber(attrs, "width") / 2;
    near(center, xOf(index), `bar ${index} center`);
    near(attrNumber(attrs, "data-x"), xOf(index), `bar ${index} data-x`);
    const height = attrNumber(attrs, "height");
    near(height, counts[index] * ctx.unit, `bar ${index} height`);
    near(attrNumber(attrs, "y"), BASE - counts[index] * ctx.unit, `bar ${index} y`);
    if (counts[index] > 0) {
      if (index === 0 || counts[index] > bestCount) {
        bestCount = counts[index];
        bestLatest = index;
      } else if (counts[index] === bestCount && index > bestLatest) bestLatest = index;
    }
  });
  for (let index = 1; index < barAttrs.length; index += 1) {
    if (shiftDate(barAttrs[index - 1]["data-date"], 1) !== barAttrs[index]["data-date"]) {
      problems.push(`bars ${index - 1} and ${index} are not consecutive`);
    }
  }
  if (barAttrs.length > 0) {
    const rangeNode = textNodes(svg, "ag-range")[0];
    if (rangeNode?.text !== ctx.rangeText) problems.push(`header range "${rangeNode?.text}" != "${ctx.rangeText}"`);
    if (!ctx.rangeText.includes(formatDate(barAttrs[0]["data-date"]))) problems.push("header start misses first bar");
    if (!ctx.rangeText.includes(formatDate(barAttrs[barAttrs.length - 1]["data-date"]))) {
      problems.push("header end misses last bar");
    }
  }
  const bestBars = barAttrs.filter((attrs) => (attrs.class || "").split(/\s+/).includes("ag-best-bar"));
  if (ctx.hasBest) {
    bestIndex = bestLatest;
    if (bestBars.length !== 1) problems.push(`expected one violet best bar, found ${bestBars.length}`);
    const bestBar = bestBars[0];
    if (bestBar) {
      if (attrNumber(bestBar, "data-index") !== bestIndex) {
        problems.push(`best bar ${bestBar["data-index"]} is not latest max ${bestIndex}`);
      }
      if (bestBar.fill !== THEME.violet) problems.push(`best bar fill ${bestBar.fill} is not violet`);
      if (bestBar["data-best"] !== "true") problems.push("best bar is missing data-best");
      const markerGroup = extractGroup(svg, 'id="gr-best"');
      if (!markerGroup) problems.push("missing best-day marker");
      else {
        const openTag = markerGroup.text.match(/^<g\b([^>]*)>/);
        const markerAttrs = parseAttrs(openTag?.[1] || "");
        const translateMatch = (markerAttrs.transform || "").match(/^translate\(\s*([-\d.]+)(?:[,\s]+)([-\d.]+)\s*\)$/);
        const [markerX, markerY] = translateMatch
          ? [Number(translateMatch[1]), Number(translateMatch[2])]
          : [NaN, NaN];
        const barCenter = attrNumber(bestBar, "x") + attrNumber(bestBar, "width") / 2;
        const barTop = attrNumber(bestBar, "y");
        if (!Number.isFinite(markerX) || Math.abs(markerX - barCenter) > 0.01) {
          problems.push(`best marker x ${markerX} != best bar center ${barCenter}`);
        }
        if (!Number.isFinite(markerY) || Math.abs(markerY - barTop) > 0.01) {
          problems.push(`best marker y ${markerY} != best bar top ${barTop}`);
        }
        if (
          markerX - BEST_STAR.haloR < 0 ||
          markerX + BEST_STAR.haloR > CANVAS.w ||
          markerY - BEST_STAR.haloR < 0 ||
          markerY + BEST_STAR.haloR > CANVAS.h
        ) {
          problems.push("best marker leaves the card");
        }
        const inner = markerGroup.text;
        const required = ["gr-best-halo", "gr-best-ping", "gr-best-star"];
        for (const className of required) {
          if (!new RegExp(`class="[^"]*\\b${className}\\b`).test(inner)) {
            problems.push(`best marker misses ${className}`);
          }
        }
        if (!inner.includes(`class="gr-best-halo" r="${BEST_STAR.haloR}" fill="url(#gr-halo)"`)) {
          problems.push("best halo geometry is wrong");
        }
        if (
          !inner.includes(
            `class="gr-best-ping" r="${BEST_STAR.ringR}" fill="none" stroke="${THEME.peak}" stroke-width="1.5"`,
          )
        ) {
          problems.push("best ring geometry is wrong");
        }
        if (
          !inner.includes(
            `class="gr-best-star" d="M0,-9 L2,-2 L9,0 L2,2 L0,9 L-2,2 L-9,0 L-2,-2Z" fill="${THEME.peak}"`,
          )
        ) {
          problems.push("best star geometry is wrong");
        }
        if (
          !svg.includes(
            `<radialGradient id="gr-halo" cx="0" cy="0" r="${BEST_STAR.haloR}" gradientUnits="userSpaceOnUse">` +
              `<stop offset="0" stop-color="${THEME.peak}" stop-opacity=".45"/>` +
              `<stop offset="1" stop-color="${THEME.peak}" stop-opacity="0"/>` +
              `</radialGradient>`,
          )
        ) {
          problems.push("best halo gradient is wrong");
        }
        if (/gr-best-(?:flare|climb|ring|orbit|rays)\b/.test(inner)) {
          problems.push("old atom or alternate marker classes remain");
        }
        const markerIndex = ctx.marker?.index;
        const sectionHasTrend = ctx.trend.kind !== "none" && ctx.trendTimeline;
        const flareMatches = [...svg.matchAll(/<g class="gr-a-flare"/g)];
        if (sectionHasTrend) {
          if (flareMatches.length !== 1) {
            problems.push(`expected 1 best flare, found ${flareMatches.length}`);
          } else {
            const flareInMarker = /<g class="gr-a-flare" style="animation-delay:([-\d.]+)s">([\s\S]*?)<\/g>/.exec(
              inner,
            );
            if (!flareInMarker) problems.push("best flare is not inside the marker group");
            else {
              const expectedDelay = flareDelay(
                ctx.trendTimeline.fractionForBar(bestIndex, barCenter),
              );
              const actualDelay = Number(flareInMarker[1]);
              if (Math.abs(actualDelay - expectedDelay) > 0.011) {
                problems.push(`best flare delay ${actualDelay} != ${expectedDelay}`);
              }
              if (markerIndex !== undefined && bestIndex !== markerIndex) {
                problems.push("best flare is not tied to the best bar");
              }
              const crossLines = flareInMarker[2].match(/<line\b[^>]*>/g) || [];
              if (crossLines.length !== 2) problems.push(`best flare has ${crossLines.length} lines`);
              const expectedCross = [
                `<line x1="-${BEST_STAR.flareHalf}" y1="0" x2="${BEST_STAR.flareHalf}" y2="0" stroke="#CFF6FF" stroke-width="1.5"/>`,
                `<line x1="0" y1="-${BEST_STAR.flareHalf}" x2="0" y2="${BEST_STAR.flareHalf}" stroke="#CFF6FF" stroke-width="1.5"/>`,
              ];
              for (const line of expectedCross) {
                if (!flareInMarker[2].includes(line)) problems.push("best flare cross geometry is wrong");
              }
            }
          }
        } else if (flareMatches.length > 0) {
          problems.push("best flare drawn without a trend line");
        }
      }
    }
    for (const tag of svg.matchAll(/<([A-Za-z][\w:-]*)\b([^>]*)>/g)) {
      const attrs = parseAttrs(tag[2]);
      const classTokens = (attrs.class || "").split(/\s+/).filter(Boolean);
      if (classTokens.some((token) => token.startsWith("gr-best-")) && attrs.transform !== undefined) {
        problems.push(`animated marker element has a transform attribute: ${tag[0]}`);
      }
    }
    const markerGroupForCenters = extractGroup(svg, 'id="gr-best"');
    const markerInner = markerGroupForCenters ? markerGroupForCenters.text : "";
    for (const tag of markerInner.matchAll(/<([A-Za-z][\w:-]*)\b([^>]*)\/?>/g)) {
      const name = tag[1];
      const attrs = parseAttrs(tag[2]);
      const classTokens = (attrs.class || "").split(/\s+/).filter(Boolean);
      if (!classTokens.some((token) => token.startsWith("gr-best-"))) continue;
      if (name === "circle" || name === "ellipse") {
        const cx = attrs.cx === undefined ? 0 : Number(attrs.cx);
        const cy = attrs.cy === undefined ? 0 : Number(attrs.cy);
        if (Math.abs(cx) > 1e-9 || Math.abs(cy) > 1e-9) {
          problems.push(`${classTokens[0]} ${name} is not centred on (0,0): (${cx},${cy})`);
        }
      } else if (name === "path") {
        const numbers = (attrs.d || "").match(/-?\d+(?:\.\d+)?/g)?.map(Number) || [];
        if (numbers.length < 4 || numbers.length % 2 !== 0) {
          problems.push(`${classTokens[0]} path coordinates cannot be measured`);
        } else {
          const xs = numbers.filter((_, index) => index % 2 === 0);
          const ys = numbers.filter((_, index) => index % 2 === 1);
          const centerX = (Math.min(...xs) + Math.max(...xs)) / 2;
          const centerY = (Math.min(...ys) + Math.max(...ys)) / 2;
          if (Math.abs(centerX) > 1e-9 || Math.abs(centerY) > 1e-9) {
            problems.push(`${classTokens[0]} path is not centred on (0,0): (${centerX},${centerY})`);
          }
        }
      }
    }
  } else {
    if (bestBars.length > 0) problems.push("zero window still has a violet best bar");
    if (svg.includes('id="gr-best"') || /class="gr-best(?:-|")/.test(svg)) {
      problems.push("zero window still has a best marker");
    }
    if (svg.includes('class="gr-a-flare"')) {
      problems.push("zero window still has a best flare");
    }
  }
  const peakNodes = textNodes(svg, "ag-peak");
  if (ctx.hasBest) {
    if (peakNodes.length !== 1) problems.push(`expected 1 peak label, found ${peakNodes.length}`);
    else if (ctx.peakLabel) {
      const node = peakNodes[0];
      if (node.text !== ctx.peakLabel.text) {
        problems.push(`peak label "${node.text}" != "${ctx.peakLabel.text}"`);
      }
      const labelX0 =
        ctx.peakLabel.anchor === "end"
          ? ctx.peakLabel.x - estimateTextWidth(ctx.peakLabel.text, TYPE.peak)
          : ctx.peakLabel.anchor === "middle"
            ? ctx.peakLabel.x - estimateTextWidth(ctx.peakLabel.text, TYPE.peak) / 2
            : ctx.peakLabel.x;
      const labelX1 = labelX0 + estimateTextWidth(ctx.peakLabel.text, TYPE.peak);
      if (labelX0 < PLOT.x0 - 0.5 || labelX1 > PLOT.x1 + 0.5) {
        problems.push(`peak label leaves the plot (${labelX0.toFixed(1)}..${labelX1.toFixed(1)})`);
      }
      if (ctx.marker) {
        const gap = boxDistance(ctx.marker.cx, ctx.marker.cy, ctx.peakLabel);
        if (gap < MARKER.footprint + MARKER.clearance - 1e-9) {
          problems.push(`peak label sits ${gap.toFixed(1)} from the marker (needs ${MARKER.footprint + MARKER.clearance})`);
        }
      }
    }
  } else if (peakNodes.length > 0) {
    problems.push("zero window still has a peak label");
  }

  // Values and numerals.
  const valueNodes = textNodes(svg, "ag-value");
  const dayNodes = textNodes(svg, "ag-day");
  if (ctx.valuesVisible && valueNodes.length !== WINDOW_DAYS) {
    problems.push(`expected ${WINDOW_DAYS} values, found ${valueNodes.length}`);
  }
  if (!ctx.valuesVisible && valueNodes.length > 0) {
    problems.push(`values row should be hidden, found ${valueNodes.length} values`);
  }
  if (ctx.valuesVisible) {
    valueNodes.forEach((node, index) => {
      if (node.text !== String(ctx.win[index].count)) {
        problems.push(`value ${index} "${node.text}" != "${ctx.win[index].count}"`);
      }
      near(attrNumber(node.attrs, "x"), xOf(index), `value ${index} x`);
      if (attrNumber(node.attrs, "data-index") !== index) problems.push(`value ${index} data-index mismatch`);
      const isBest = ctx.hasBest && index === bestIndex;
      if (isBest !== (node.attrs.class || "").split(/\s+/).includes("ag-best")) {
        problems.push(`value ${index} best class mismatch`);
      }
    });
  }
  if (dayNodes.length !== WINDOW_DAYS) problems.push(`expected ${WINDOW_DAYS} date numerals, found ${dayNodes.length}`);
  dayNodes.forEach((node, index) => {
    const expectedDay = String(Number(ctx.win[index].date.slice(8, 10)));
    if (node.text !== expectedDay) problems.push(`date numeral ${index} "${node.text}" != "${expectedDay}"`);
    near(attrNumber(node.attrs, "x"), xOf(index), `date numeral ${index} x`);
    const isBest = ctx.hasBest && index === bestIndex;
    if (isBest !== (node.attrs.class || "").split(/\s+/).includes("ag-best")) {
      problems.push(`date numeral ${index} best class mismatch`);
    }
  });

  // Month labels and dividers.
  const expectedMonths = monthLabelPositions(ctx.win, xOf);
  const expectedDividers = expectedMonths.slice(1).map((label) => ({
    x: (xOf(label.index - 1) + xOf(label.index)) / 2,
    date: ctx.win[label.index].date,
  }));
  const dividerTags = tagsWithClass(svg, "line", "ag-month-divider");
  if (dividerTags.length !== expectedDividers.length) {
    problems.push(`expected ${expectedDividers.length} month dividers, found ${dividerTags.length}`);
  }
  expectedDividers.forEach((divider, index) => {
    const tag = dividerTags[index];
    if (!tag) return;
    near(attrNumber(tag, "x1"), divider.x, `month divider ${index} x1`);
    near(attrNumber(tag, "x2"), divider.x, `month divider ${index} x2`);
    if (tag["data-date"] !== divider.date) problems.push(`month divider ${index} date mismatch`);
  });
  const monthNodes = textNodes(svg, "ag-month");
  if (monthNodes.length !== expectedMonths.length) {
    problems.push(`expected ${expectedMonths.length} month labels, found ${monthNodes.length}`);
  }
  expectedMonths.forEach((label, index) => {
    const node = monthNodes[index];
    if (!node) return;
    if (node.text !== label.text) problems.push(`month label ${index} "${node.text}" != "${label.text}"`);
    near(attrNumber(node.attrs, "x"), label.x, `month label ${index} x`);
  });

  // Trend and dashes.
  const trendPolys = tagsWithClass(svg, "polyline", "ag-trend");
  const comets = tagsWithClass(svg, "path", "gr-a-comet");
  const cometEchoes = tagsWithClass(svg, "path", "gr-a-comet-echo");
  const cometEchoes2 = tagsWithClass(svg, "path", "gr-a-comet-echo-2");
  const cometGlows = tagsWithClass(svg, "path", "gr-a-comet-glow");
  if (ctx.trend.kind === "none") {
    if (trendPolys.length > 0) problems.push("TREND=none still draws a trend line");
    if (
      comets.length > 0 ||
      cometEchoes.length > 0 ||
      cometEchoes2.length > 0 ||
      cometGlows.length > 0
    ) {
      problems.push("TREND=none still draws a comet");
    }
  } else {
    const { radius, solidFrom, solidTo, partialRanges } = ctx.trend;
    const recomputed = movingAverage(counts, radius);
    const solids = trendPolys.filter((attrs) => !(attrs.class || "").split(/\s+/).includes("ag-trend-partial"));
    const partials = trendPolys.filter((attrs) => (attrs.class || "").split(/\s+/).includes("ag-trend-partial"));
    if (solids.length !== 1) problems.push(`expected 1 solid trend path, found ${solids.length}`);
    if (partials.length !== 2) problems.push(`expected 2 dashed partial paths, found ${partials.length}`);
    let partialSegments = 0;
    let solidSegments = 0;
    const seen = new Set();
    const checkPoly = (attrs, isPartial, expectedFrom, expectedTo) => {
      const from = attrNumber(attrs, "data-from");
      const to = attrNumber(attrs, "data-to");
      if (from !== expectedFrom || to !== expectedTo) {
        problems.push(`trend range ${from}..${to} != ${expectedFrom}..${expectedTo}`);
      }
      const hasDash = Boolean(attrs["stroke-dasharray"]);
      if (hasDash !== isPartial) problems.push(`trend ${from}..${to} dash mismatch`);
      const points = (attrs.points || "").trim().split(/\s+/).map((pair) => pair.split(",").map(Number));
      if (points.length !== expectedTo - expectedFrom + 1) {
        problems.push(`trend ${from}..${to} has ${points.length} points`);
      }
      points.forEach(([x, y], offset) => {
        const index = expectedFrom + offset;
        seen.add(index);
        near(x, xOf(index), `trend point ${index} x`);
        near(y, BASE - recomputed[index] * ctx.unit, `trend point ${index} y`);
      });
      if (isPartial) partialSegments += Math.max(0, points.length - 1);
      else solidSegments += Math.max(0, points.length - 1);
    };
    if (solids[0]) checkPoly(solids[0], false, solidFrom, solidTo);
    partialRanges.forEach(([from, to], index) => {
      if (partials[index]) checkPoly(partials[index], true, from, to);
    });
    if (seen.size !== WINDOW_DAYS) problems.push(`trend covers ${seen.size} of ${WINDOW_DAYS} points`);
    if (partialSegments !== 2 * radius) problems.push(`expected ${2 * radius} dashed segments, found ${partialSegments}`);
    if (solidSegments !== WINDOW_DAYS - 1 - 2 * radius) {
      problems.push(`solid trend has ${solidSegments} segments, expected ${WINDOW_DAYS - 1 - 2 * radius}`);
    }
    for (const partial of partials) {
      if (!(partial.class || "").split(/\s+/).includes("gr-a-dash")) {
        problems.push("dashed trend end is missing the marching-dash animation class");
      }
    }
    if (comets.length !== 1) problems.push(`expected 1 comet path, found ${comets.length}`);
    if (cometEchoes.length !== 1) problems.push(`expected 1 inner comet echo, found ${cometEchoes.length}`);
    if (cometEchoes2.length !== 1) problems.push(`expected 1 outer comet echo, found ${cometEchoes2.length}`);
    if (cometGlows.length !== 1) problems.push(`expected 1 comet glow path, found ${cometGlows.length}`);
    if (solids[0]) {
      const solidPoints = (solids[0].points || "")
        .trim()
        .split(/\s+/)
        .map((pair) => {
          const [x, y] = pair.split(",").map(Number);
          return { x, y };
        });
      const expectedD = pathPoints(solidPoints);
      for (const [label, comet] of [
        ["comet", comets[0]],
        ["comet echo", cometEchoes[0]],
        ["comet echo 2", cometEchoes2[0]],
        ["comet glow", cometGlows[0]],
      ]) {
        if (!comet) continue;
        if (comet.d !== expectedD) problems.push(`${label} path does not duplicate the solid trend subpath`);
        if (comet.pathLength !== "1") problems.push(`${label} is missing pathLength="1"`);
      }
    }
  }

  // Tiles.
  const tileValues = textNodes(svg, "ag-tile-value");
  const tileSubs = textNodes(svg, "ag-tile-sub");
  const active = counts.filter((count) => count > 0).length;
  const average = parsedSum / WINDOW_DAYS;
  const expectedValues = [
    nf.format(parsedSum),
    `${active} / ${WINDOW_DAYS}`,
    parsedSum === 0 ? "0" : nf.format(bestCount),
    formatAvg(average),
  ];
  const prevTotal = ctx.prev.reduce((sum, day) => sum + day.count, 0);
  const expectedSubs = [
    deltaInfo(parsedSum, prevTotal).label,
    `${formatPercent((active / WINDOW_DAYS) * 100)}% consistency`,
    bestIndex >= 0 ? formatDate(ctx.win[bestIndex].date) : "no activity",
    active === 0
      ? "no active days"
      : active === WINDOW_DAYS
        ? "every day active"
        : `${formatAvg(parsedSum / active)} / active day`,
  ];
  expectedValues.forEach((value, index) => {
    if (tileValues[index]?.text !== value) {
      problems.push(`tile value ${index} "${tileValues[index]?.text}" != "${value}"`);
    }
  });
  expectedSubs.forEach((value, index) => {
    if (tileSubs[index]?.text !== value) {
      problems.push(`tile sub ${index} "${tileSubs[index]?.text}" != "${value}"`);
    }
  });
  const crossTotal =
    options.crossCardTotal !== undefined ? options.crossCardTotal : readStreakTotal();
  if (crossTotal === null) problems.push("could not read the all-time total from streak-card.svg");
  else if (parsedSum > crossTotal) {
    problems.push(`30-day total ${parsedSum} exceeds all-time card total ${crossTotal}`);
  }

  // Weekday panel.
  const weekdayBars = tagsWithClass(svg, "rect", "ag-week-bar");
  const dayTotals = Array(7).fill(0);
  const dayOcc = Array(7).fill(0);
  for (const day of ctx.days) {
    const weekday = weekdayIndex(day.date);
    dayTotals[weekday] += day.count;
    dayOcc[weekday] += 1;
  }
  if (weekdayBars.length !== 7) problems.push(`expected 7 weekday bars, found ${weekdayBars.length}`);
  let weekdaySum = 0;
  weekdayBars.forEach((attrs, index) => {
    const weekday = attrNumber(attrs, "data-weekday");
    if (weekday !== index) problems.push(`weekday bar ${index} has data-weekday ${weekday}`);
    const total = attrNumber(attrs, "data-total");
    const occ = attrNumber(attrs, "data-occ");
    const avg = attrNumber(attrs, "data-avg");
    weekdaySum += total;
    if (total !== dayTotals[index]) problems.push(`weekday ${index} total ${total} != ${dayTotals[index]}`);
    if (occ !== dayOcc[index]) problems.push(`weekday ${index} occ ${occ} != ${dayOcc[index]}`);
    const expectedAvg = total / Math.max(1, occ);
    if (Math.abs(avg - expectedAvg) > 1e-9) problems.push(`weekday ${index} avg ${avg} != ${expectedAvg}`);
    const maxAvg = Math.max(...dayTotals.map((t, i) => t / Math.max(1, dayOcc[i])));
    const height = maxAvg > 0 && avg > 0 ? (avg / maxAvg) * WEEKDAY_BAR_MAX : 0;
    near(attrNumber(attrs, "height"), height, `weekday ${index} height`);
  });
  const ninetySum = ctx.days.reduce((sum, day) => sum + day.count, 0);
  if (weekdaySum !== ninetySum) problems.push(`weekday totals ${weekdaySum} != 90-day sum ${ninetySum}`);
  const weekdayValues = textNodes(svg, "ag-week-val");
  if (weekdayValues.length !== 7) problems.push(`expected 7 weekday numbers, found ${weekdayValues.length}`);
  weekdayValues.forEach((node, index) => {
    const expected = formatAvg(dayTotals[index] / Math.max(1, dayOcc[index]));
    if (node.text !== expected) problems.push(`weekday value ${index} "${node.text}" != "${expected}"`);
  });
  const topLabels = textNodes(svg, "ag-weekday-top");
  if (topLabels.length !== ctx.weekdays.topIndices.length) {
    problems.push(`expected ${ctx.weekdays.topIndices.length} highlighted weekdays, found ${topLabels.length}`);
  }
  for (const node of topLabels) {
    if (!ctx.weekdays.topIndices.includes(attrNumber(node.attrs, "data-weekday"))) {
      problems.push(`unexpected highlighted weekday ${node.attrs["data-weekday"]}`);
    }
  }
  const caption = textNodes(svg, "ag-weekday-caption")[0];
  if (caption?.text !== ctx.weekdays.caption) {
    problems.push(`weekday caption "${caption?.text}" != "${ctx.weekdays.caption}"`);
  }
  const heading = textNodes(svg, "ag-insight-heading").find((node) =>
    node.text.startsWith("WEEKDAY PATTERN"),
  );
  if (heading?.text !== `WEEKDAY PATTERN · ${formatRange(ctx.days)}`) {
    problems.push(`weekday heading "${heading?.text}" is wrong`);
  }
  // Quiet stretch, recomputed from the SVG's own hidden data-count attributes.
  const historyNodes = tagsWithClass(svg, "rect", "ag-history-day");
  if (historyNodes.length !== CONTEXT_DAYS) {
    problems.push(`expected ${CONTEXT_DAYS} history data-count rows, found ${historyNodes.length}`);
  }
  const history = historyNodes.map((attrs, index) => ({
    date: attrs["data-date"],
    count: attrNumber(attrs, "data-count"),
    index,
  }));
  history.forEach((day, index) => {
    if (index > 0 && shiftDate(history[index - 1].date, 1) !== day.date) {
      problems.push(`history rows ${index - 1} and ${index} are not consecutive`);
    }
    if (ctx.days[index] && (day.date !== ctx.days[index].date || day.count !== ctx.days[index].count)) {
      problems.push(`history row ${index} does not match the dataset`);
    }
  });
  const quietHistory = history.slice(-ctx.quietScope);
  const quietRuns = [];
  let quietStart = null;
  quietHistory.forEach((day, index) => {
    if (day.count === 0 && quietStart === null) quietStart = index;
    const last = index === quietHistory.length - 1;
    if (quietStart !== null && (day.count !== 0 || last)) {
      const end = day.count === 0 ? index : index - 1;
      quietRuns.push({
        start: quietStart,
        end,
        len: end - quietStart + 1,
        from: quietHistory[quietStart].date,
        to: quietHistory[end].date,
        beganBeforeWindow: quietStart === 0,
        ongoing: end === quietHistory.length - 1,
      });
      quietStart = null;
    }
  });
  let auditQuiet = null;
  for (const run of quietRuns) {
    if (!auditQuiet || run.len >= auditQuiet.len) auditQuiet = run;
  }
  if (auditQuiet) {
    if (auditQuiet.len !== daysBetween(auditQuiet.from, auditQuiet.to) + 1) {
      problems.push("quiet stretch length does not equal to - from + 1");
    }
    for (let index = auditQuiet.start; index <= auditQuiet.end; index += 1) {
      if (quietHistory[index].count !== 0) {
        problems.push(`quiet stretch includes active day ${quietHistory[index].date}`);
      }
    }
    if (auditQuiet.start > 0 && quietHistory[auditQuiet.start - 1].count === 0) {
      problems.push("quiet stretch is not maximal on the left");
    }
    if (auditQuiet.end < quietHistory.length - 1 && quietHistory[auditQuiet.end + 1].count === 0) {
      problems.push("quiet stretch is not maximal on the right");
    }
    if (quietRuns.some((run) => run.len > auditQuiet.len)) {
      problems.push("quiet stretch is not the longest run");
    }
  }
  const expectedQuietLabel = `Longest quiet stretch · ${ctx.quietScope} days`;
  let expectedQuietValue = `None in ${ctx.quietScope} days`;
  let expectedQuietDetail = null;
  if (auditQuiet) {
    const plus = auditQuiet.beganBeforeWindow ? "+" : "";
    const unit = auditQuiet.len === 1 && !plus ? "day" : "days";
    expectedQuietValue = `${auditQuiet.len}${plus} ${unit}${auditQuiet.ongoing ? " so far" : ""}`;
    const range =
      auditQuiet.from === auditQuiet.to
        ? formatDate(auditQuiet.from)
        : `${formatDate(auditQuiet.from)} – ${formatDate(auditQuiet.to)}`;
    if (auditQuiet.beganBeforeWindow && !auditQuiet.ongoing) {
      expectedQuietDetail = `up to ${formatDate(auditQuiet.to)}`;
    } else if (auditQuiet.ongoing) {
      expectedQuietDetail = `${range} · ongoing`;
    } else expectedQuietDetail = range;
  }
  const quietLabel = textNodes(svg, "ag-insight-label").find((node) => node.attrs["data-row"] === "quiet");
  const quietValue = textNodes(svg, "ag-insight-value").find((node) => node.attrs["data-row"] === "quiet");
  const quietDetail = textNodes(svg, "ag-insight-range").find((node) => node.attrs["data-row"] === "quiet");
  if (quietLabel?.text !== expectedQuietLabel) {
    problems.push(`quiet label "${quietLabel?.text}" != "${expectedQuietLabel}"`);
  }
  if (quietValue?.text !== expectedQuietValue) {
    problems.push(`quiet value "${quietValue?.text}" != "${expectedQuietValue}"`);
  }
  if (expectedQuietDetail === null) {
    if (quietDetail) problems.push(`unexpected quiet detail "${quietDetail.text}"`);
  } else if (quietDetail?.text !== expectedQuietDetail) {
    problems.push(`quiet detail "${quietDetail?.text}" != "${expectedQuietDetail}"`);
  }

  const outlier = textNodes(svg, "ag-note").find((node) => node.attrs["data-note"] === "outlier");
  const expectedOutlier = outlierNote(
    history.map((day) => ({ date: day.date, count: day.count })),
    dayTotals,
  );
  if (!outlier) {
    if (expectedOutlier) problems.push(`missing outlier note "${expectedOutlier}"`);
  } else if (!expectedOutlier) {
    problems.push(`unexpected outlier note "${outlier.text}"`);
  } else {
    const outlierMatch = outlier.text.match(
      /^([A-Z][a-z]{2}) (\d{1,2}) alone is (\d+) of (\d+) \((\d+)%\) of (Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)'s total\.$/,
    );
    if (!outlierMatch) {
      problems.push(`outlier note has unexpected wording: "${outlier.text}"`);
    } else {
      const [, month, dayOfMonth, countText, totalText, percentText, weekdayName] = outlierMatch;
      const dateLabel = `${month} ${Number(dayOfMonth)}`;
      const outlierDay = history.find((day) => formatDate(day.date) === dateLabel);
      if (!outlierDay) {
        problems.push(`outlier note names a date outside the data: ${dateLabel}`);
      } else {
        const weekday = weekdayIndex(outlierDay.date);
        const total = dayTotals[weekday];
        if (Number(countText) !== outlierDay.count) {
          problems.push(`outlier note count ${countText} != history count ${outlierDay.count}`);
        }
        if (Number(totalText) !== total) {
          problems.push(`outlier note weekday total ${totalText} != weekday total ${total}`);
        }
        if (Number(percentText) !== formatPercent((outlierDay.count / total) * 100)) {
          problems.push(`outlier note percent ${percentText}% is wrong`);
        }
        if (weekdayName !== WEEKDAY_NAMES[weekday]) {
          problems.push(`outlier note weekday ${weekdayName} != ${WEEKDAY_NAMES[weekday]}`);
        }
        if (outlierDay.count < 5 || outlierDay.count / total < 0.35 - 1e-9) {
          problems.push("outlier note is shown for a day below the 5 / 35% threshold");
        }
      }
      if (outlier.text !== expectedOutlier) {
        problems.push(`outlier note "${outlier.text}" != "${expectedOutlier}"`);
      }
    }
  }
  const empty = textNodes(svg, "ag-note").find((node) => node.attrs["data-note"] === "empty");
  if (!ctx.hasBest && empty?.text !== "No contributions in this window") {
    problems.push("missing no-contributions note");
  }
  if (ctx.hasBest && empty) problems.push("empty note present despite contributions");

  // Fonts: one root family, every text inherits it and is at least 14 units.
  const styleText = svg.match(/<style>([\s\S]*?)<\/style>/)?.[1] || "";
  const rootTag = svg.match(/<svg\b[^>]*>/)?.[0] || "";
  const rootAttrs = parseAttrs(rootTag);
  if (rootAttrs["font-family"] !== FONT_STACK) {
    problems.push(`root svg font-family "${rootAttrs["font-family"]}" is not the expected stack`);
  }
  if ((svg.match(/font-family/g) || []).length !== 1) {
    problems.push("font-family must be set once on the root svg");
  }
  const classFontSizes = new Map();
  for (const rule of styleText.matchAll(/\.([A-Za-z][\w-]*)[^{}]*\{([^{}]*)\}/g)) {
    const sizeMatch = rule[2].match(/font-size\s*:\s*([\d.]+)px/);
    if (sizeMatch) classFontSizes.set(rule[1], Number(sizeMatch[1]));
  }
  for (const textTag of svg.matchAll(/<text\b([^>]*)>/g)) {
    const attrs = parseAttrs(textTag[1]);
    if (attrs["font-family"] || /font-family/i.test(attrs.style || "")) {
      problems.push("a <text> sets its own font-family");
    }
    const classes = (attrs.class || "").split(/\s+/).filter(Boolean);
    let size = null;
    for (const cls of classes) {
      if (classFontSizes.has(cls)) size = classFontSizes.get(cls);
    }
    if (size === null && attrs["font-size"]) size = Number.parseFloat(attrs["font-size"]);
    const inlineSize = (attrs.style || "").match(/font-size\s*:\s*([\d.]+)/);
    if (inlineSize) size = Number(inlineSize[1]);
    if (!Number.isFinite(size) || size < TYPE.floor) {
      problems.push(`a <text> has effective font-size ${size}, below ${TYPE.floor}`);
    }
  }

  // Animation allowlist, timing, text/card guards and reduced motion.
  if (/<animate(?=[\s/>])|<animateTransform\b/.test(svg)) problems.push("SMIL animation is not allowed");
  const hasTrend = ctx.trend.kind !== "none";
  const allowedAnimated = [
    "gr-a-cloud-blue",
    "gr-a-cloud-violet",
    "gr-a-cloud-cyan",
    "gr-a-tw",
    "gr-a-twg",
    "gr-a-ring",
    "gr-a-ring-glow",
    "gr-a-twash",
    "gr-a-spark",
    "gr-a-wk",
    "gr-a-band",
    "gr-a-grid",
    "gr-a-hglint",
    "gr-a-glint",
    "gr-a-mglint",
    "gr-a-wbar",
    "gr-a-dash",
    "gr-a-thu",
  ];
  const expectedKeyframes = [
    "gr-neb-blue",
    "gr-neb-violet",
    "gr-neb-cyan",
    "gr-tw",
    "gr-twg",
    "gr-ring",
    "gr-twash",
    "gr-spark",
    "gr-wk",
    "gr-band",
    "gr-grid",
    "gr-hglint",
    "gr-glint",
    "gr-mglint",
    "gr-wbar",
    "gr-dash",
    "gr-thu",
  ];
  if (ctx.hasBest) {
    allowedAnimated.push("gr-best-halo", "gr-best-ping", "gr-best-star");
    expectedKeyframes.push("gr-best-halo", "gr-best-ping", "gr-best-star");
    if (hasTrend) {
      allowedAnimated.push("gr-a-flare");
      expectedKeyframes.push("gr-flare");
    }
  }
  if (hasTrend) {
    allowedAnimated.push(
      "gr-a-comet",
      "gr-a-comet-echo",
      "gr-a-comet-echo-2",
      "gr-a-comet-glow",
      "gr-a-bar",
      "gr-a-sweep",
      "gr-a-baseglint",
    );
    expectedKeyframes.push("gr-comet", "gr-barlight", "gr-wave", "gr-wave-fade");
  }
  const keyframeNames = [...styleText.matchAll(/@keyframes\s+([A-Za-z0-9_-]+)\s*\{/g)].map((m) => m[1]);
  if (keyframeNames.length !== expectedKeyframes.length) {
    problems.push(`expected ${expectedKeyframes.length} keyframes, found ${keyframeNames.length}`);
  }
  for (const name of expectedKeyframes) {
    if (!keyframeNames.includes(name)) problems.push(`missing @keyframes ${name}`);
  }
  for (const name of keyframeNames) {
    if (!expectedKeyframes.includes(name)) problems.push(`unexpected @keyframes ${name}`);
  }
  const transformToken = /^(?:scale\(\s*-?[\d.]+\s*\)|scaleX\(\s*-?[\d.]+\s*\)|rotate\(\s*-?[\d.]+deg\s*\)|translateX\(\s*-?[\d.]+px\s*\)|translate\(\s*-?[\d.]+(?:px)?\s*,\s*-?[\d.]+(?:px)?\s*\))$/;
  for (const name of keyframeNames) {
    if (!name.startsWith("gr-")) continue;
    const body = keyframeBody(styleText, name);
    const stops = [...(body || "").matchAll(/([^{}]+)\{([^{}]*)\}/g)];
    if (!body || stops.length === 0) {
      problems.push(`@keyframes ${name} has no stops`);
      continue;
    }
    for (const stop of stops) {
      for (const declaration of stop[2].split(";").map((part) => part.trim()).filter(Boolean)) {
        const match = declaration.match(/^([A-Za-z-]+)\s*:\s*(.+)$/);
        if (!match) {
          problems.push(`@keyframes ${name} has unreadable declaration "${declaration}"`);
          continue;
        }
        const property = match[1].trim();
        const value = match[2].trim();
        if (property === "opacity") {
          const number = Number(value);
          if (!Number.isFinite(number) || number < 0 || number > 1) {
            problems.push(`@keyframes ${name} has invalid opacity "${value}"`);
          }
        } else if (property === "transform") {
          const tokens = value.match(/(?:scaleX?|rotate|translateX?|translate)\([^)]*\)/g) || [];
          const leftover = value.replace(/(?:scaleX?|rotate|translateX?|translate)\([^)]*\)/g, "").trim();
          if (!tokens.length || leftover || !tokens.every((token) => transformToken.test(token))) {
            problems.push(`@keyframes ${name} has disallowed transform "${value}"`);
          }
        } else if (property === "stroke-dashoffset" && /^-?[\d.]+$/.test(value)) {
          // dash travel, allowed
        } else {
          problems.push(`@keyframes ${name} has disallowed declaration "${declaration}"`);
        }
      }
    }
  }
  const animationRules = [...styleText.matchAll(/([^{}]+)\{([^{}]*\banimation\s*:[^{}]*)\}/g)].map(
    (match) => ({ selector: match[1].trim(), body: match[2] }),
  );
  const movingClasses = [];
  for (const rule of animationRules) {
    if (/animation\s*:\s*none/.test(rule.body)) continue;
    const classes = [...rule.selector.matchAll(/\.([A-Za-z0-9_-]+)/g)].map((m) => m[1]);
    const leftover = rule.selector.replace(/\.([A-Za-z0-9_-]+)/g, "").replace(/[\s,]/g, "");
    if (classes.length === 0 || leftover.length > 0) {
      problems.push(`animation on a non-class selector: ${rule.selector}`);
    }
    for (const name of classes) {
      movingClasses.push(name);
      if (!allowedAnimated.includes(name)) problems.push(`animation on .${name} is not allowed`);
    }
    for (const match of rule.body.matchAll(/animation\s*:\s*([A-Za-z0-9_-]+)\s+([\d.]+)s/g)) {
      if (!keyframeNames.includes(match[1])) problems.push(`animation ${match[1]} has no @keyframes`);
      const minCycle = match[1] === "gr-dash" ? 3.5 : 3;
      if (Number(match[2]) < minCycle) {
        problems.push(`animation ${match[1]} cycle ${match[2]}s is shorter than ${minCycle}s`);
      }
    }
  }
  for (const name of allowedAnimated) {
    if (!movingClasses.includes(name)) problems.push(`.${name} has no animation rule`);
  }
  const requiredCss = [
    ".gr-a-cloud-blue{animation:gr-neb-blue 38s ease-in-out infinite}",
    ".gr-a-cloud-violet{animation:gr-neb-violet 46s ease-in-out infinite}",
    ".gr-a-cloud-cyan{animation:gr-neb-cyan 52s ease-in-out infinite}",
    ".gr-a-tw{animation:gr-tw 7s ease-in-out infinite}",
    ".gr-a-twg{animation:gr-twg 6s ease-in-out infinite}",
    "@keyframes gr-twg{0%,100%{opacity:.5}50%{opacity:1}}",
    ".gr-a-ring,.gr-a-ring-glow{fill:none;stroke-linecap:round;stroke-dasharray:.18 1.2;stroke-dashoffset:.2;animation:gr-ring 24s linear infinite}",
    "@keyframes gr-ring{0%{stroke-dashoffset:.2}12.5%{stroke-dashoffset:-1.1}100%{stroke-dashoffset:-1.1}}",
    ".gr-a-twash{opacity:0;animation:gr-twash 6s ease-in-out infinite}",
    "@keyframes gr-twash{0%,100%{opacity:0}50%{opacity:.05}}",
    ".gr-a-spark{opacity:0;transform-box:fill-box;transform-origin:50% 50%;animation:gr-spark 6s ease-in-out infinite}",
    ".gr-a-wk{animation:gr-wk 16s ease-in-out infinite}",
    "@keyframes gr-wk{0%,100%{opacity:.06}50%{opacity:.12}}",
    ".gr-a-band{opacity:0;animation:gr-band 24s ease-in-out infinite}",
    "@keyframes gr-band{0%{opacity:0}4%{opacity:.2}12%{opacity:.2}16.667%{opacity:0}100%{opacity:0}}",
    ".gr-a-grid{animation:gr-grid 14s linear infinite}",
    "@keyframes gr-grid{0%{stroke-dashoffset:0}100%{stroke-dashoffset:-20}}",
    ".gr-a-hglint{fill:none;stroke:#CFF6FF;stroke-width:1.5;stroke-linecap:round;opacity:.9;stroke-dasharray:.12 1.2;stroke-dashoffset:.14;animation:gr-hglint 24s linear infinite}",
    ".gr-a-glint{fill:none;stroke:#5B9BFF;stroke-width:1.5;stroke-linecap:round;opacity:.8;stroke-dasharray:.12 1.2;stroke-dashoffset:.14;animation:gr-glint 24s linear infinite}",
    ".gr-a-mglint{fill:none;stroke:#CFF6FF;stroke-width:1.5;stroke-linecap:round;opacity:.85;stroke-dasharray:.12 1.2;stroke-dashoffset:.14;animation:gr-mglint 24s linear infinite}",
    ".gr-a-wbar{opacity:0;animation:gr-wbar 24s linear infinite}",
    "@keyframes gr-wbar{0%{opacity:0}1.6%{opacity:.55}5%{opacity:0}100%{opacity:0}}",
    ".gr-a-dash{animation:gr-dash 3.5s linear infinite}",
    "@keyframes gr-dash{0%{stroke-dashoffset:0}100%{stroke-dashoffset:-10}}",
    ".gr-a-thu{opacity:0;animation:gr-thu 7s ease-in-out infinite}",
    "@keyframes gr-thu{0%,100%{opacity:.2}50%{opacity:.5}}",
  ];
  if (ctx.hasBest) {
    requiredCss.push(
      ".gr-best-halo,.gr-best-ping,.gr-best-star{transform-box:fill-box;transform-origin:50% 50%}",
      ".gr-best-halo{animation:gr-best-halo 7s ease-in-out infinite}",
      ".gr-best-ping{animation:gr-best-ping 6s ease-out infinite}",
      ".gr-best-star{animation:gr-best-star 9s ease-in-out infinite}",
      "@keyframes gr-best-halo{0%,100%{transform:scale(1);opacity:.45}50%{transform:scale(1.12);opacity:.7}}",
      "@keyframes gr-best-ping{0%{transform:scale(.8);opacity:.7}40%,100%{transform:scale(2.4);opacity:0}}",
      "@keyframes gr-best-star{0%{transform:rotate(0deg) scale(1)}50%{transform:rotate(45deg) scale(1.1)}100%{transform:rotate(90deg) scale(1)}}",
    );
    if (hasTrend) {
      requiredCss.push(
        ".gr-a-flare{opacity:0;transform-box:fill-box;transform-origin:50% 50%;animation:gr-flare 24s ease-out infinite}",
        "@keyframes gr-flare{0%{opacity:0;transform:scale(.2) rotate(0deg)}2%{opacity:.9;transform:scale(1.08) rotate(45deg)}6%{opacity:0;transform:scale(1.6) rotate(90deg)}100%{opacity:0;transform:scale(1.6) rotate(90deg)}}",
      );
    }
  }
  if (hasTrend) {
    requiredCss.push(
      ".gr-a-comet,.gr-a-comet-echo,.gr-a-comet-echo-2,.gr-a-comet-glow{fill:none;stroke-linecap:round;stroke-dasharray:.1 1.2;stroke-dashoffset:.13;animation:gr-comet 24s linear infinite}",
      ".gr-a-comet{stroke:#EAFBFF;stroke-width:3.2}",
      ".gr-a-comet-glow{stroke:#42D9FF;stroke-width:10;opacity:.35}",
      ".gr-a-comet-echo{stroke:#7FE4FF;stroke-width:2.4;opacity:.55;animation-delay:.12s}",
      ".gr-a-comet-echo-2{stroke:#42D9FF;stroke-width:1.6;opacity:.3;animation-delay:.24s}",
      ".gr-a-bar{opacity:0;animation:gr-barlight 24s linear infinite}",
      "@keyframes gr-barlight{0%{opacity:0}2.917%{opacity:.45}5.833%{opacity:0}100%{opacity:0}}",
      ".gr-a-sweep,.gr-a-baseglint{opacity:0;animation:gr-wave 24s linear infinite,gr-wave-fade 24s linear infinite}",
      cometKeyframes(),
      waveFadeKeyframes(ctx.trendTimeline),
    );
  }
  for (const css of requiredCss) {
    if (!styleText.includes(css)) problems.push(`missing animation CSS: ${css}`);
  }
  // Every transient dash element must hide its dash at the base offset (animation off).
  const dashHiddenAtRest = (dash, gap, offset) => {
    const period = dash + gap;
    for (let k = -2; k <= 2; k += 1) {
      const start = k * period - offset;
      const end = start + dash;
      if (end > 1e-9 && start < 1 - 1e-9) return false;
    }
    return true;
  };
  for (const [label, dash, gap, offset] of [
    ["tile ring", 0.18, 1.2, 0.2],
    ["glint", 0.12, 1.2, 0.14],
    ["comet", 0.1, 1.2, 0.13],
  ]) {
    if (!dashHiddenAtRest(dash, gap, offset)) {
      problems.push(`${label} is visible at rest with animation off`);
    }
  }

  // Walk the element tree: no animated text, no animated ancestors of text and no card animation.
  const animatedElements = [];
  const animatedClassSet = new Set(allowedAnimated);
  const movingSet = new Set(movingClasses);
  const stack = [];
  const tagRegex = /<(\/?)([A-Za-z][A-Za-z0-9:_-]*)((?:\s[^<>]*?)?)(\/?)>/g;
  for (const match of svg.matchAll(tagRegex)) {
    const closing = match[1] === "/";
    const name = match[2];
    const attrText = (match[3] || "").replace(/\/\s*$/, "");
    const selfClosing = match[4] === "/" || match[0].endsWith("/>");
    if (closing) {
      stack.pop();
      continue;
    }
    const attrs = parseAttrs(attrText);
    const classes = (attrs.class || "").split(/\s+/).filter(Boolean);
    const animatedClasses = classes.filter((token) => movingSet.has(token));
    const inlineAnimation = /(?:^|;)\s*animation(?:-name)?\s*:/.test(attrs.style || "");
    const hasAnimation = animatedClasses.length > 0 || inlineAnimation;
    const parentAnimated = stack.some((entry) => entry.animated);
    if (name.toLowerCase() === "text" && (hasAnimation || parentAnimated)) {
      problems.push("a <text> element is animated");
    }
    if (name.toLowerCase() === "svg" && hasAnimation) problems.push("root <svg> is animated");
    if (
      name.toLowerCase() === "rect" &&
      (attrs.fill === "url(#ag-bg)" || attrs.stroke === "url(#ag-border)") &&
      hasAnimation
    ) {
      problems.push("card background or border rect is animated");
    }
    if (hasAnimation) {
      for (const token of animatedClasses) {
        if (!animatedClassSet.has(token)) problems.push(`animated class .${token} is not allowed`);
      }
      animatedElements.push({
        name,
        attrs,
        classes: animatedClasses,
        insideTranslatedGroup: stack.some(
          (entry) => entry.name.toLowerCase() === "g" && /^translate\(/.test(entry.attrs.transform || ""),
        ),
      });
    }
    if (!selfClosing) stack.push({ name, attrs, animated: hasAnimation });
  }
  const byClass = (className) => animatedElements.filter((element) => element.classes.includes(className));

  for (const element of animatedElements) {
    if (element.attrs.transform !== undefined) {
      problems.push(`animated element has a transform attribute: <${element.name}>`);
    }
    for (const declaration of (element.attrs.style || "").split(";").map((part) => part.trim()).filter(Boolean)) {
      const match = declaration.match(/^([A-Za-z-]+)\s*:\s*(.+)$/);
      if (!match) {
        problems.push(`animated element has unreadable inline style "${declaration}"`);
        continue;
      }
      const property = match[1].toLowerCase();
      const value = match[2].trim();
      if (!["animation-duration", "animation-delay"].includes(property)) {
        problems.push(`animated element has unexpected inline style ${property}`);
      } else if (!/^-?[\d.]+s$/.test(value)) {
        problems.push(`animated element has invalid inline ${property} "${value}"`);
      }
    }
  }

  const inlineDelay = (element) => {
    const match = (element.attrs.style || "").match(/animation-delay:(-?[\d.]+)s/);
    return match ? Number(match[1]) : null;
  };

  // Tile rings and breathing washes: matching borders, staggered 2/5/8/11s.
  const rings = byClass("gr-a-ring");
  const ringGlows = byClass("gr-a-ring-glow");
  const tileWashes = byClass("gr-a-twash");
  if (rings.length !== 4) problems.push(`expected 4 tile rings, found ${rings.length}`);
  if (ringGlows.length !== 4) problems.push(`expected 4 tile ring glows, found ${ringGlows.length}`);
  if (tileWashes.length !== 4) problems.push(`expected 4 tile washes, found ${tileWashes.length}`);
  const washDelays = new Set();
  for (let index = 0; index < 4; index += 1) {
    const expectedPath = roundedRectPath(TILE_X[index], TILE.y, TILE.w, TILE.h, 10);
    const expectedColor = index === 2 ? THEME.peak : THEME.blue;
    const expectedDelay = 2 + index * 3;
    for (const [label, elements] of [["ring", rings], ["ring glow", ringGlows]]) {
      const element = elements[index];
      if (!element) continue;
      if (element.name.toLowerCase() !== "path") problems.push(`tile ${index} ${label} is not a path`);
      if (element.attrs.d !== expectedPath) problems.push(`tile ${index} ${label} path does not match its border`);
      if (element.attrs.pathLength !== "1") problems.push(`tile ${index} ${label} misses pathLength="1"`);
      if (element.attrs.stroke !== expectedColor) problems.push(`tile ${index} ${label} has color ${element.attrs.stroke}`);
      if (inlineDelay(element) !== expectedDelay) problems.push(`tile ${index} ${label} delay is wrong`);
    }
    const expectedKey = ["total", "active", "best", "average"][index];
    const wash = tileWashes.find((element) => element.attrs["data-tile"] === expectedKey);
    if (!wash) {
      problems.push(`missing tile wash for ${expectedKey}`);
      continue;
    }
    near(attrNumber(wash.attrs, "x"), TILE_X[index], `tile wash ${index} x`);
    near(attrNumber(wash.attrs, "y"), TILE.y, `tile wash ${index} y`);
    near(attrNumber(wash.attrs, "width"), TILE.w, `tile wash ${index} width`);
    near(attrNumber(wash.attrs, "height"), TILE.h, `tile wash ${index} height`);
    if (wash.attrs.fill !== expectedColor) problems.push(`tile wash ${index} fill is wrong`);
    const delay = inlineDelay(wash);
    if (delay === null || delay > 0 || delay < -6) problems.push(`tile wash ${index} delay ${delay} is not staggered`);
    else washDelays.add(delay);
  }
  if (washDelays.size < 2) problems.push("tile washes are not staggered");

  // Best Day sparkle: 4-point star centred at the tile inlay point, invisible at rest.
  const sparkles = byClass("gr-a-spark");
  if (sparkles.length !== 1) problems.push(`expected 1 Best Day sparkle, found ${sparkles.length}`);
  else {
    const sparkX = TILE_X[2] + TILE.w - 23;
    const sparkY = TILE.y + 24;
    const spark = sparkles[0];
    if (spark.name.toLowerCase() !== "path") problems.push("Best Day sparkle is not a path");
    if (spark.attrs.fill !== THEME.peak) problems.push(`Best Day sparkle fill ${spark.attrs.fill} is not violet`);
    if (inlineDelay(spark) !== 8) problems.push("Best Day sparkle delay is not 8s");
    const sparkGroup = `<g transform="translate(${f2(sparkX)} ${f2(sparkY)})"><path class="gr-a-spark"`;
    if (!svg.includes(sparkGroup)) problems.push("Best Day sparkle is not anchored at the tile inlay point");
    const fourthTile = `<rect x="${TILE_X[3]}" y="${TILE.y}" width="${TILE.w}" height="${TILE.h}" rx="10" fill="${THEME.bg2}" stroke="${THEME.border}"/>`;
    const tile4 = svg.indexOf(fourthTile);
    const sparkAt = svg.indexOf(sparkGroup);
    if (tile4 < 0 || sparkAt < 0 || sparkAt < tile4) problems.push("Best Day sparkle is not after the fourth tile rect");
  }

  // Best-7 band: dates and geometry come from the printed row and bars.
  const bandElements = byClass("gr-a-band");
  const bestWeekRow = textNodes(svg, "ag-insight-value").find((node) => node.attrs["data-row"] === "best-week");
  const expectedWeekValue =
    ctx.week.sum > 0 && ctx.week.startIndex >= 0
      ? `${nf.format(ctx.week.sum)} · ${formatRangeShort(ctx.win[ctx.week.startIndex].date, ctx.win[ctx.week.endIndex].date)}`
      : "—";
  if (bestWeekRow?.text !== expectedWeekValue) {
    problems.push(`Best 7 days row "${bestWeekRow?.text}" != "${expectedWeekValue}"`);
  }
  if (ctx.week.sum > 0 && ctx.week.startIndex >= 0) {
    if (bandElements.length !== 1) problems.push(`expected 1 Best-7 band, found ${bandElements.length}`);
    else {
      const band = bandElements[0];
      const startDate = ctx.win[ctx.week.startIndex].date;
      const endDate = ctx.win[ctx.week.endIndex].date;
      if (band.attrs["data-from"] !== startDate || band.attrs["data-to"] !== endDate) {
        problems.push("Best-7 band dates do not match the best week");
      }
      if (
        !bestWeekRow?.text.includes(formatDate(startDate)) ||
        !bestWeekRow?.text.includes(formatDate(endDate))
      ) {
        problems.push("Best-7 band dates do not match the printed Best 7 days row");
      }
      const slot = (PLOT.x1 - PLOT.x0) / (WINDOW_DAYS - 1);
      const expectedX0 = Math.max(PLOT.x0, xOf(ctx.week.startIndex) - slot / 2);
      const expectedX1 = Math.min(PLOT.x1, xOf(ctx.week.endIndex) + slot / 2);
      near(attrNumber(band.attrs, "x"), expectedX0, "Best-7 band x");
      near(attrNumber(band.attrs, "width"), expectedX1 - expectedX0, "Best-7 band width");
      near(attrNumber(band.attrs, "y"), PLOT.y0, "Best-7 band y");
      near(attrNumber(band.attrs, "height"), PLOT_HEIGHT, "Best-7 band height");
      if (band.attrs.fill !== THEME.violet) problems.push(`Best-7 band fill ${band.attrs.fill} is not violet`);
      if (inlineDelay(band) !== 6) problems.push("Best-7 band delay is not 6s");
    }
  } else if (bandElements.length > 0) {
    problems.push("Best-7 band shown without a best week");
  }

  // Weekday full-bar wave overlays and Thursday's violet glow.
  const weekdayOverlays = byClass("gr-a-wbar");
  const expectedOverlayIndices = [];
  weekdayBars.forEach((bar, index) => {
    if (attrNumber(bar, "height") > 0) expectedOverlayIndices.push(index);
  });
  if (weekdayOverlays.length !== expectedOverlayIndices.length) {
    problems.push(`expected ${expectedOverlayIndices.length} weekday overlays, found ${weekdayOverlays.length}`);
  }
  for (const index of expectedOverlayIndices) {
    const overlay = weekdayOverlays.find((element) => attrNumber(element.attrs, "data-weekday") === index);
    if (!overlay) {
      problems.push(`missing weekday overlay for ${index}`);
      continue;
    }
    const bar = weekdayBars[index];
    near(attrNumber(overlay.attrs, "x"), attrNumber(bar, "x"), `weekday overlay ${index} x`);
    near(attrNumber(overlay.attrs, "y"), attrNumber(bar, "y"), `weekday overlay ${index} y`);
    near(attrNumber(overlay.attrs, "width"), attrNumber(bar, "width"), `weekday overlay ${index} width`);
    near(attrNumber(overlay.attrs, "height"), attrNumber(bar, "height"), `weekday overlay ${index} height`);
    const delay = inlineDelay(overlay);
    if (delay === null || Math.abs(delay - Number(f2(12 + index * 0.45))) > 1e-9) {
      problems.push(`weekday overlay ${index} delay ${delay} is wrong`);
    }
  }
  const thursdayGlows = byClass("gr-a-thu");
  const thursdayBar = weekdayBars[3];
  const thursdayValue = textNodes(svg, "ag-week-val").find((node) => Number(node.attrs["data-weekday"]) === 3);
  if (thursdayBar && attrNumber(thursdayBar, "height") > 0) {
    if (thursdayGlows.length !== 1) {
      problems.push(`expected 1 Thursday glow, found ${thursdayGlows.length}`);
    } else {
      const glow = thursdayGlows[0];
      if (glow.name.toLowerCase() !== "rect") problems.push("Thursday glow is not a rect");
      const expectedGlowTop = thursdayGlowTop(attrNumber(thursdayBar, "y"));
      const weekdaySlot = (WEEKDAY_PANEL.x1 - WEEKDAY_PANEL.x0) / 7;
      const thursdayCenter = WEEKDAY_PANEL.x0 + weekdaySlot * 3.5;
      near(attrNumber(glow.attrs, "y"), expectedGlowTop, "Thursday glow y");
      near(attrNumber(glow.attrs, "height"), WEEKDAY_BASE - expectedGlowTop, "Thursday glow height");
      near(attrNumber(glow.attrs, "x"), thursdayCenter - 13, "Thursday glow x");
      near(attrNumber(glow.attrs, "width"), 26, "Thursday glow width");
      if (glow.attrs.fill !== THEME.peak) problems.push(`Thursday glow fill ${glow.attrs.fill} is wrong`);
      if (thursdayValue) {
        const labelBottom = attrNumber(thursdayValue.attrs, "y") + TYPE.weekdayValue * 0.22;
        if (attrNumber(glow.attrs, "y") < labelBottom - 1e-9) {
          problems.push(`Thursday glow overlaps the "${thursdayValue.text}" label`);
        }
      }
    }
  } else if (thursdayGlows.length > 0) {
    problems.push("Thursday glow shown without a Thursday bar");
  }

  // Header hairline, month-divider, weekday-baseline, divider and row glints.
  const headerGlints = byClass("gr-a-hglint");
  if (headerGlints.length !== 1) problems.push(`expected 1 header glint, found ${headerGlints.length}`);
  else {
    const glint = headerGlints[0];
    if (glint.attrs.d !== `M${CONTENT_MIN} ${HEADER_RULE_Y}H${CONTENT_MAX}`) {
      problems.push("header glint path is wrong");
    }
    if (glint.attrs.pathLength !== "1") problems.push("header glint misses pathLength");
    if (inlineDelay(glint) !== 19) problems.push("header glint delay is not 19s");
  }
  if (!svg.includes(`class="ag-header-rule" x1="${CONTENT_MIN}" x2="${CONTENT_MAX}" y1="${HEADER_RULE_Y}" y2="${HEADER_RULE_Y}"`)) {
    problems.push("missing header hairline");
  }
  const monthGlints = byClass("gr-a-mglint");
  const expectedMonthGlints = hasTrend ? ctx.monthDividers : [];
  if (monthGlints.length !== expectedMonthGlints.length) {
    problems.push(`expected ${expectedMonthGlints.length} month-divider glints, found ${monthGlints.length}`);
  }
  expectedMonthGlints.forEach((divider, index) => {
    const glint = monthGlints[index];
    if (!glint) return;
    if (glint.attrs.d !== `M${f(divider.x)} ${PLOT.y0}V${BASE}`) problems.push(`month glint ${index} path is wrong`);
    if (glint.attrs.pathLength !== "1") problems.push(`month glint ${index} misses pathLength`);
    const expectedDelay = Number(f2(headTime(ctx.trendTimeline.fractionAtX(divider.x))));
    if (glint.attrs["data-date"] !== divider.date) problems.push(`month glint ${index} date mismatch`);
    if (Math.abs((inlineDelay(glint) ?? NaN) - expectedDelay) > 0.011) {
      problems.push(`month glint ${index} delay is not tied to the wave`);
    }
  });
  const dividerGlints = byClass("gr-a-glint");
  const expectedDividerGlints = [
    { d: `M${WEEKDAY_PANEL.x0} ${WEEKDAY_BASE}H${WEEKDAY_PANEL.x1}`, delay: 13, role: "weekday-baseline" },
    { d: `M${CONTENT_MIN} ${DIVIDER_Y}H${CONTENT_MAX}`, delay: 15, role: "divider" },
    ...HIGHLIGHT_SEPARATORS.map((y, index) => ({
      d: `M${HIGHLIGHT_PANEL.x0} ${f(y)}H${HIGHLIGHT_PANEL.x1}`,
      delay: 16 + index,
      role: `row-${index + 1}`,
    })),
  ];
  if (dividerGlints.length !== expectedDividerGlints.length) {
    problems.push(`expected ${expectedDividerGlints.length} divider glints, found ${dividerGlints.length}`);
  }
  expectedDividerGlints.forEach((expected, index) => {
    const glint = dividerGlints.find((element) => element.attrs["data-line"] === expected.role) || dividerGlints[index];
    if (!glint) return;
    if (glint.name.toLowerCase() !== "path") problems.push(`divider glint ${index} is not a path`);
    if (glint.attrs.d !== expected.d) problems.push(`divider glint ${index} path ${glint.attrs.d} != ${expected.d}`);
    if (glint.attrs.pathLength !== "1") problems.push(`divider glint ${index} misses pathLength="1"`);
    if (inlineDelay(glint) !== expected.delay) problems.push(`divider glint ${index} delay is wrong`);
  });

  // Every background dot twinkles; the three cross-sparkles pulse with staggered delays.
  const twinkles = byClass("gr-a-tw");
  if (twinkles.length !== 24) problems.push(`expected 24 twinkling dots, found ${twinkles.length}`);
  const starPeriods = new Set();
  const starDelays = new Set();
  for (const element of twinkles) {
    if (element.name.toLowerCase() !== "circle") problems.push("twinkling background dot is not a circle");
    const style = element.attrs.style || "";
    const durationMatch = style.match(/animation-duration:([\d.]+)s/);
    const delayMatch = style.match(/animation-delay:(-?[\d.]+)s/);
    if (!durationMatch || !delayMatch) {
      problems.push("background dot misses inline duration or delay");
      continue;
    }
    const duration = Number(durationMatch[1]);
    const delay = Number(delayMatch[1]);
    if (!STAR_PERIODS.includes(duration)) problems.push(`background dot period ${duration}s is not allowed`);
    if (!(delay < 0 && delay >= -duration - 1e-9)) {
      problems.push(`background dot delay ${delay}s is not negative within its period`);
    }
    starPeriods.add(duration);
    starDelays.add(delay);
  }
  if (starPeriods.size !== STAR_PERIODS.length) problems.push("background dots do not use every allowed period");
  if (starDelays.size < 2) problems.push("background dots share one delay");

  const crossTwinkles = byClass("gr-a-twg");
  if (crossTwinkles.length !== 3) problems.push(`expected 3 cross-sparkles, found ${crossTwinkles.length}`);
  const crossDelays = new Set();
  for (const element of crossTwinkles) {
    if (element.name.toLowerCase() !== "g") problems.push("cross-sparkle pulse is not on its group");
    if (element.attrs.opacity !== "0.5") problems.push("cross-sparkle base opacity is not 0.5");
    const delay = inlineDelay(element);
    if (delay === null || !(delay < 0 && delay >= -6)) problems.push(`cross-sparkle delay ${delay} is not negative within 6s`);
    else crossDelays.add(delay);
  }
  if (crossDelays.size !== crossTwinkles.length) problems.push("cross-sparkles share a delay");

  const weekendBands = byClass("gr-a-wk");
  const weekendRects = tagsWithClass(svg, "rect", "ag-weekend");
  if (weekendBands.length !== weekendRects.length) problems.push("not every weekend band has the breathing class");
  let weekendBandIndex = -1;
  let previousWeekendDate = null;
  weekendBands.forEach((element) => {
    const date = element.attrs["data-date"];
    if (!previousWeekendDate || daysBetween(previousWeekendDate, date) !== 1) weekendBandIndex += 1;
    previousWeekendDate = date;
    const expectedDelay = weekendBandIndex % 2 === 1 ? -8 : null;
    const delay = inlineDelay(element);
    if (delay !== expectedDelay) {
      problems.push(`weekend band ${weekendBandIndex} (${date}) delay ${delay} is not alternating`);
    }
  });

  const nebula = svg.match(/<g class="gr-a-neb">([\s\S]*?)<\/g>/);
  if (!nebula) problems.push("missing nebula group");
  else {
    if (/<(?!\/?ellipse\b)[A-Za-z]/.test(nebula[1])) {
      problems.push("nebula group must contain only gradient ellipses");
    }
    for (const cloud of ["blue", "violet", "cyan"]) {
      const count = (nebula[1].match(new RegExp(`class="gr-a-cloud-${cloud}"`, "g")) || []).length;
      if (count !== 1) problems.push(`expected 1 ${cloud} nebula cloud, found ${count}`);
    }
  }
  if (/gr-a-(?:halo|ping|star|best-glow|week-glow|nebula|bg-star|weekend|tile-light)/.test(svg)) {
    problems.push("old galaxy animation classes remain");
  }

  // Data-driven streak timing: recompute cumulative length from the rendered solid polyline.
  const solidTrendTag = tagsWithClass(svg, "polyline", "ag-trend").find(
    (attrs) => !(attrs.class || "").split(/\s+/).includes("ag-trend-partial"),
  );
  const solidTrendPoints = solidTrendTag
    ? (solidTrendTag.points || "")
        .trim()
        .split(/\s+/)
        .map((pair) => pair.split(",").map(Number))
    : [];
  const solidFrom = solidTrendTag ? attrNumber(solidTrendTag, "data-from") : 0;
  const solidTo = solidTrendTag ? attrNumber(solidTrendTag, "data-to") : 0;
  const solidLengths = new Map();
  let solidTotal = 0;
  solidTrendPoints.forEach(([x, y], offset) => {
    const index = solidFrom + offset;
    if (offset > 0) {
      const [prevX, prevY] = solidTrendPoints[offset - 1];
      solidTotal += Math.hypot(x - prevX, y - prevY);
    }
    solidLengths.set(index, solidTotal);
  });
  const expectedBarDelay = (index) => {
    if (!hasTrend || !solidTrendTag || !ctx.trendTimeline) return 0;
    const x = xOf(index);
    return Number(
      f2(headTime(ctx.trendTimeline.fractionForBar(index, x)) - BAR_FADE_HALF),
    );
  };
  const barOverlays = byClass("gr-a-bar");
  const expectedBarOverlayIndices = [];
  if (hasTrend) {
    for (let index = 0; index < WINDOW_DAYS; index += 1) {
      if (counts[index] > 0) expectedBarOverlayIndices.push(index);
    }
  }
  if (barOverlays.length !== expectedBarOverlayIndices.length) {
    problems.push(`expected ${expectedBarOverlayIndices.length} bar overlays, found ${barOverlays.length}`);
  }
  const overlayDelays = [];
  for (const index of expectedBarOverlayIndices) {
    const overlay = barOverlays.find((element) => attrNumber(element.attrs, "data-index") === index);
    if (!overlay) {
      problems.push(`missing bar overlay for index ${index}`);
      continue;
    }
    const bar = barAttrs[index];
    if (!bar) continue;
    near(attrNumber(overlay.attrs, "x"), attrNumber(bar, "x"), `bar overlay ${index} x`);
    near(attrNumber(overlay.attrs, "y"), attrNumber(bar, "y"), `bar overlay ${index} y`);
    near(attrNumber(overlay.attrs, "width"), attrNumber(bar, "width"), `bar overlay ${index} width`);
    near(attrNumber(overlay.attrs, "height"), attrNumber(bar, "height"), `bar overlay ${index} height`);
    if (overlay.attrs.rx !== bar.rx) problems.push(`bar overlay ${index} corner radius differs`);
    const expectedFill = ctx.hasBest && index === bestIndex ? THEME.peak : "#CFF6FF";
    if (overlay.attrs.fill !== expectedFill) {
      problems.push(`bar overlay ${index} fill ${overlay.attrs.fill} is not ${expectedFill}`);
    }
    const delay = inlineDelay(overlay);
    if (delay === null) {
      problems.push(`bar overlay ${index} misses inline animation-delay`);
      continue;
    }
    const expected = expectedBarDelay(index);
    if (Math.abs(delay - expected) > 0.011) {
      problems.push(`bar overlay ${index} delay ${delay} != ${expected}`);
    }
    if (delay < -1 || delay > 4.5) {
      problems.push(`bar overlay ${index} delay ${delay} sits outside the extrapolated travel window`);
    }
    overlayDelays.push({ index, delay });
  }
  for (let offset = 1; offset < overlayDelays.length; offset += 1) {
    if (overlayDelays[offset].delay < overlayDelays[offset - 1].delay - 1e-9) {
      problems.push("bar overlay delays are not monotonic");
    }
  }

  // Sweep and baseline glint share the trend wave timeline.
  const sweeps = byClass("gr-a-sweep");
  const baseGlints = byClass("gr-a-baseglint");
  if (hasTrend) {
    if (sweeps.length !== 1) problems.push(`expected 1 area sweep, found ${sweeps.length}`);
    if (baseGlints.length !== 1) problems.push(`expected 1 baseline glint, found ${baseGlints.length}`);
    if (sweeps[0]) {
      if (sweeps[0].attrs["clip-path"] !== "url(#ag-area-clip)") {
        problems.push("area sweep is not clipped to the area");
      }
      near(attrNumber(sweeps[0].attrs, "width"), SWEEP_WIDTH, "area sweep width");
      if (!svg.includes('<clipPath id="ag-area-clip">')) {
        problems.push("missing area clip path");
      }
    }
    if (baseGlints[0]) {
      near(attrNumber(baseGlints[0].attrs, "width"), BASE_GLINT_WIDTH, "baseline glint width");
    }
    for (const [label, elements] of [["sweep", sweeps], ["baseline glint", baseGlints]]) {
      const element = elements[0];
      if (!element) continue;
      if (inlineDelay(element) !== null && inlineDelay(element) !== 0) {
        problems.push(`${label} has its own delay instead of the shared wave clock`);
      }
    }
    const waveBody = keyframeBody(styleText, "gr-wave");
    const waveStops = [...(waveBody || "").matchAll(/([\d.]+)%\{transform:translateX\((-?[\d.]+)px\)\}/g)].map(
      (match) => ({ pct: Number(match[1]), x: Number(match[2]) }),
    );
    const expectedStops = solidTrendTag ? solidTo - solidFrom + 3 : WINDOW_DAYS;
    if (waveStops.length !== expectedStops) {
      problems.push(`gr-wave has ${waveStops.length} stops, expected ${expectedStops}`);
    }
    for (let index = 1; index < waveStops.length; index += 1) {
      if (!(waveStops[index].pct > waveStops[index - 1].pct)) {
        problems.push("gr-wave keyframe percentages do not strictly increase");
        break;
      }
      if (!(waveStops[index].x > waveStops[index - 1].x)) {
        problems.push("gr-wave keyframe x positions do not strictly increase");
        break;
      }
    }
  } else if (sweeps.length || baseGlints.length) {
    problems.push("TREND=none still draws wave overlays");
  }
  if (/gr-a-scan\b|@keyframes\s+gr-scan\b/.test(svg)) {
    problems.push("retired scan animation remains");
  }

  const reducedMatch = styleText.match(/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}/);
  if (!reducedMatch) problems.push("missing reduced-motion block");
  else {
    if (!/animation\s*:\s*none/.test(reducedMatch[1])) problems.push("reduced-motion block is not static");
    if (!reducedMatch[1].includes('[class*="gr-a-"]')) {
      problems.push("reduced-motion block misses the gr-a animation classes");
    }
    for (const selector of [".gr-best", ".gr-best-halo", ".gr-best-ping", ".gr-best-star"]) {
      if (!reducedMatch[1].includes(selector)) {
        problems.push(`reduced-motion block misses ${selector}`);
      }
    }
    if (!reducedMatch[1].includes("animation:none !important")) {
      problems.push("reduced-motion animation:none is not important");
    }
  }

  if (/NaN|undefined|Infinity/.test(svg)) problems.push("non-finite value in SVG");
  if (/<script|foreignObject|<filter|mix-blend-mode|<image|@import/i.test(svg)) {
    problems.push("unsafe or unsupported SVG feature");
  }
  if (svg.length >= SIZE_LIMIT) problems.push(`SVG is ${svg.length} bytes, over ${SIZE_LIMIT / 1024} KB`);
  try {
    checkXmlStructure(svg);
  } catch (error) {
    problems.push(error.message);
  }
}

function writeIfChanged(file, content) {
  if (existsSync(file) && readFileSync(file, "utf8") === content) {
    console.log(`activity graph: ${file} is unchanged`);
    return false;
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
  console.log(`activity graph: wrote ${file} (${content.length} bytes)`);
  return true;
}

function assertTest(condition, message) {
  if (!condition) throw new Error(message);
}

async function assertThrowsTest(fn, label, pattern) {
  let failed = false;
  try {
    await fn();
  } catch (error) {
    failed = true;
    if (pattern && !pattern.test(error.message)) throw new Error(`${label}: wrong error "${error.message}"`);
  }
  if (!failed) throw new Error(`${label}: expected failure`);
}

async function generate({
  fetcher = fetchDays,
  outFile = OUT_FILE,
  now = new Date(),
  options = {},
  writeFn = writeIfChanged,
} = {}) {
  const end = yesterdayUTC(now);
  const from = shiftDate(end, -(CONTEXT_DAYS - 1));
  const days = await fetcher({ from, to: end });
  validateDataset(days, { from, to: end });
  const { svg, stats } = buildSvg(days, options);
  writeFn(outFile, svg);
  return { svg, stats, from, to: end };
}

const REAL_COUNTS = [8, 4, 3, 5, 1, 4, 2, 2, 1, 2, 7, 2, 2, 1, 2, 1, 3, 1, 1, 4, 3, 5, 2, 4, 2, 2, 2, 1, 1, 1];

function realFixture() {
  const full = Array(CONTEXT_DAYS).fill(0);
  REAL_COUNTS.forEach((count, index) => {
    full[60 + index] = count; // Nov 28 – Dec 27
  });
  for (let index = 30; index < 56; index += 1) full[index] = 1; // 26 in the prior 30 days
  full[58] = 29; // Nov 26, the Thursday outlier
  return seriesEnding("2026-12-27", full);
}

function withWindow(counts, end = "2026-12-27", options = {}) {
  const full = Array(CONTEXT_DAYS - WINDOW_DAYS)
    .fill(0)
    .concat(counts);
  return buildSvg(seriesEnding(end, full), options);
}

async function runTests() {
  const results = [];
  const record = async (name, fn) => {
    try {
      results.push({ name, pass: true, detail: await fn() });
    } catch (error) {
      results.push({ name, pass: false, detail: error.message });
    }
  };

  await record("real data fixture", () => {
    const { svg, stats } = buildSvg(realFixture());
    assertTest(stats.total === 79, `total ${stats.total}`);
    assertTest(stats.active === 30 && stats.consistency === 100, `active ${stats.active}, consistency ${stats.consistency}`);
    assertTest(stats.delta === "+44% vs prior 30", `delta "${stats.delta}"`);
    assertTest(stats.bestIndex === 0 && stats.bestDate === "2026-11-28" && stats.bestValue === 8, "best day");
    assertTest(stats.peakLabel !== null && stats.peakLabel.side === "above", `peak label ${stats.peakLabel?.side}`);
    assertTest(
      boxDistance(stats.marker.cx, stats.marker.cy, stats.peakLabel) >= MARKER.footprint + MARKER.clearance - 1e-9,
      "peak label too close to marker",
    );
    assertTest(
      Math.abs(stats.marker.cx - PLOT.x0) < 1e-9 &&
        Math.abs(stats.marker.cy - (BASE - 8 * stats.unit)) < 1e-9,
      "best star anchor",
    );
    assertTest(Math.abs(stats.trend.values[0] - 5) < 1e-9, `line starts ${stats.trend.values[0]}`);
    assertTest(svg.includes("Bars: contributions per day (add up to 79) · Line: 7-day average."), "legend");
    assertTest(svg.includes("Nov 28 – Dec 27") && svg.includes("Data through Dec 27"), "range/footnote");
    assertTest(svg.includes("every day active"), "all active copy");
    assertTest(svg.includes("Longest quiet stretch · 90 days"), "quiet scope label");
    assertTest(svg.includes(">30+ days<") && svg.includes(">up to Oct 28<"), "quiet row");
    assertTest(svg.includes("79 vs 55") && svg.includes("Nov 28–Dec 27 vs Oct 29–Nov 27"), "last vs prior");
    assertTest(svg.includes("Nov 26 alone is 29 of 45 (64%) of Thursday's total."), "outlier note");
    assertTest(svg.includes("Most active: Thursday · avg 3.5 a day"), "weekday caption");
    assertTest((svg.match(/class="ag-value/g) || []).length === 30, "30 values");
    assertTest((svg.match(/class="ag-day/g) || []).length === 30, "30 numerals");
    assertTest(
      !/Today|ag-sheen|<animate|gr-a-scan\b|gr-best-(?:flare|climb|ring|orbit|rays)\b/i.test(svg),
      "old wording/motion remains",
    );
    assertTest(
      svg.includes('id="gr-best"') &&
        svg.includes('class="gr-best-halo" r="13"') &&
        svg.includes('class="gr-best-ping" r="8"') &&
        svg.includes('class="gr-best-star" d="M0,-9 L2,-2 L9,0 L2,2 L0,9 L-2,2 L-9,0 L-2,-2Z"') &&
        svg.includes('class="gr-a-flare"'),
      "best star marker missing",
    );
    assertTest(/<desc>[^<]*glowing violet star/.test(svg), "description wording");
    assertTest(svg.includes('class="ag-peak"') && svg.includes(">Best · Nov 28 · 8<"), "peak label missing");
    assertTest(
      svg.includes('class="gr-a-comet"') &&
        svg.includes('class="gr-a-comet-echo"') &&
        svg.includes('class="gr-a-comet-echo-2"') &&
        svg.includes('class="gr-a-comet-glow"'),
      "streak missing",
    );
    assertTest((svg.match(/class="gr-a-bar"/g) || []).length === 30, "full-bar light overlays");
    assertTest(
      /<rect class="gr-a-bar" data-index="0"[^>]*fill="#B8A2FF"/.test(svg) &&
        /<rect class="gr-a-bar" data-index="1"[^>]*fill="#CFF6FF"/.test(svg),
      "bar overlay colours",
    );
    assertTest(svg.includes('class="gr-a-neb"') && svg.includes('class="gr-a-ring"'), "clock motion missing");
    assertTest(stats.monthDividers.length === 1 && stats.monthDividers[0].date === "2026-12-01", "Dec divider");
    assertTest(stats.monthLabels.map((m) => m.text).join(",") === "Nov,Dec", "month row");
    return "79 total, 31 text rows incl. peak label, best star Nov 28, line at 5.0, full motion set on";
  });

  await record("plan bar reading", () => {
    assertTest(REAL_COUNTS.reduce((a, b) => a + b, 0) === 79, "fixture sum");
    const { stats } = buildSvg(realFixture());
    assertTest(stats.total === 79 && stats.trend.values[0] === 5, `total ${stats.total}, start ${stats.trend.values[0]}`);
    return "rough bar reading sums to 79 and starts at 5.0";
  });

  await record("best day on first and last bars", () => {
    for (const index of [0, 29]) {
      const counts = Array(WINDOW_DAYS).fill(0);
      counts[index] = 20;
      const { stats, svg } = withWindow(counts);
      assertTest(stats.marker !== null, "marker missing");
      const rawX = PLOT.x0 + (index / 29) * (PLOT.x1 - PLOT.x0);
      assertTest(Math.abs(stats.marker.cx - rawX) < 1e-9, `x ${stats.marker.cx} != ${rawX}`);
      assertTest(
        Math.abs(stats.marker.cy - (BASE - 20 * stats.unit)) < 1e-9,
        `star y ${stats.marker.cy}`,
      );
      assertTest(stats.marker.barCx === rawX || Math.abs(stats.marker.barCx - rawX) < 1e-9, "star stays on bar centre");
      assertTest(
        svg.includes(`<g id="gr-best" class="gr-best" transform="translate(${f2(rawX)},${f2(stats.marker.cy)})">`),
        "star group transform",
      );
      assertTest(stats.peakLabel !== null, "peak label missing");
      assertTest(
        stats.peakLabel.x0 >= PLOT.x0 - 0.5 && stats.peakLabel.x1 <= PLOT.x1 + 0.5,
        `peak label ${stats.peakLabel.x0}..${stats.peakLabel.x1}`,
      );
      assertTest((svg.match(/ag-best-bar/g) || []).length === 1, "violet bar");
      assertTest(!svg.includes('class="gr-a-cap"'), "caps on dashed end bars");
    }
    return "star groups sit exactly on the first and last bar centres/tops; peak labels stay inside plot";
  });

  await record("best day at top of scale moves label beside", () => {
    const counts = Array(WINDOW_DAYS).fill(0);
    counts[15] = 25;
    const { stats, svg } = withWindow(counts);
    assertTest(stats.marker !== null, "marker missing");
    assertTest(Math.abs(stats.marker.cy - (BASE - 25 * stats.unit)) < 1e-9, `marker y ${stats.marker.cy}`);
    assertTest(stats.marker.cy <= 226, `marker y ${stats.marker.cy}`);
    assertTest(stats.peakLabel !== null, "peak label missing");
    assertTest(stats.peakLabel.side !== "above", `label stayed ${stats.peakLabel.side}`);
    const gap = boxDistance(stats.marker.cx, stats.marker.cy, stats.peakLabel);
    assertTest(gap >= MARKER.footprint + MARKER.clearance - 1e-9, `label gap ${gap}`);
    assertTest(
      stats.peakLabel.x0 >= PLOT.x0 - 0.5 && stats.peakLabel.x1 <= PLOT.x1 + 0.5,
      "label leaves plot",
    );
    const labelNode = textNodes(svg, "ag-peak")[0];
    assertTest(labelNode && labelNode.text === stats.peakLabel.text, "peak label text missing");
    return `label moved ${stats.peakLabel.side} with ${gap.toFixed(1)} clearance`;
  });

  await record("best day with 1 contribution", () => {
    const counts = Array(WINDOW_DAYS).fill(0);
    counts[14] = 1;
    const { stats, svg } = withWindow(counts);
    assertTest(stats.bestValue === 1 && stats.bestIndex === 14, "best day");
    assertTest(stats.marker !== null, "marker missing");
    assertTest(Math.abs(stats.marker.cy - (BASE - stats.unit)) < 1e-9, `marker y ${stats.marker.cy}`);
    assertTest(stats.marker.cy > 280, `marker y ${stats.marker.cy}`);
    const group = extractGroup(svg, 'id="gr-best"');
    assertTest(group && group.text.includes('class="gr-best-star"'), "short-bar star missing");
    const flare = group?.text.match(/<g class="gr-a-flare" style="animation-delay:([-\d.]+)s">/);
    assertTest(flare && Math.abs(Number(flare[1]) - stats.marker.flareDelay) < 1e-9, "short-bar flare missing");
    assertTest(
      !/gr-best-(?:climb|ring|orbit|rays|flare)\b/.test(svg),
      "old atom marker elements remain",
    );
    return `low star y ${stats.marker.cy.toFixed(1)} anchored on bar top with flare delay ${flare?.[1]}s`;
  });

  await record("tied best days", () => {
    const counts = Array(WINDOW_DAYS).fill(0);
    counts[10] = 9;
    counts[20] = 9;
    const { stats, svg } = withWindow(counts);
    assertTest(stats.bestIndex === 20, `best index ${stats.bestIndex}`);
    assertTest(/class="ag-bar ag-best-bar" data-best="true" data-index="20"/.test(svg), "latest bar not violet");
    assertTest(Math.abs(stats.marker.cx - (PLOT.x0 + (20 / 29) * (PLOT.x1 - PLOT.x0))) < 1e-9, "marker x");
    assertTest(
      /<rect class="gr-a-bar" data-index="20"[^>]*fill="#B8A2FF"/.test(svg) &&
        /<rect class="gr-a-bar" data-index="10"[^>]*fill="#CFF6FF"/.test(svg),
      "tied bar overlay colours",
    );
    return "latest tied day wins and gets the lavender overlay";
  });

  await record("all zeros", () => {
    const { svg, stats } = buildSvg(seriesEnding("2026-12-27", Array(CONTEXT_DAYS).fill(0)));
    assertTest(stats.total === 0, "total");
    assertTest(stats.trend.values.every((value) => value === 0), "trend not flat");
    assertTest(!svg.includes('class="gr-best') && !svg.includes("ag-best-bar"), "star on empty graph");
    assertTest(
      !svg.includes('class="gr-a-bar"') &&
        !svg.includes('class="gr-a-band"') &&
        !svg.includes('class="gr-a-wbar"') &&
        !svg.includes('class="gr-a-thu"'),
      "bar/day animation on empty graph",
    );
    assertTest(
      svg.includes("@keyframes gr-neb-blue") &&
        svg.includes("@keyframes gr-neb-violet") &&
        svg.includes("@keyframes gr-neb-cyan") &&
        svg.includes("@keyframes gr-comet"),
      "ambient/trend animation missing",
    );
    assertTest(svg.includes('[class*="gr-a-"]{animation:none !important}'), "reduced motion missing");
    assertTest(svg.includes("No contributions in this window"), "empty note");
    assertTest(svg.includes("No activity in the last 90 days"), "weekday empty");
    assertTest(svg.includes("0.0") && svg.includes("no active days"), "zero tiles");
    assertTest(!svg.includes("NaN"), "NaN");
    return "flat line, no star/caps, ambient motion, empty note";
  });

  await record("API lag fails and keeps old SVG", async () => {
    const end = "2026-12-27";
    const from = shiftDate(end, -89);
    const full = seriesEnding(end, Array(CONTEXT_DAYS).fill(1));
    await assertThrowsTest(() => validateDataset(full.slice(1), { from: shiftDate(from, 1), to: end }), "missing first day", /exactly 90/);
    await assertThrowsTest(() => validateDataset(full.slice(0, 89), { from, to: end }), "missing last day", /exactly 90/);
    const gap = full.slice(0, 40).concat(full.slice(41));
    await assertThrowsTest(() => validateDataset(gap, { from, to: end }), "gap", /gap or duplicate|exactly 90/);
    let writes = 0;
    await assertThrowsTest(
      () =>
        generate({
          now: new Date("2026-12-28T00:30:00Z"),
          fetcher: async () => full.slice(0, 89),
          writeFn: () => {
            writes += 1;
          },
        }),
      "lagging API",
      /exactly 90/,
    );
    assertTest(writes === 0, "write happened on failure");
    return "missing newest day throws before writing";
  });

  await record("month, year and leap-day boundaries", () => {
    const year = withWindow(Array(30).fill(1), "2027-01-05");
    assertTest(year.stats.range === "Dec 7 – Jan 5", `range ${year.stats.range}`);
    assertTest(year.stats.monthLabels.map((m) => m.text).join(",") === "Dec,Jan", "year months");
    assertTest(year.stats.monthDividers.length === 1 && year.stats.monthDividers[0].date === "2027-01-01", "year divider");
    const leap = withWindow(Array(30).fill(1), "2028-03-05");
    assertTest(leap.svg.includes('data-date="2028-02-29"'), "Feb 29 missing");
    assertTest(leap.stats.monthDividers.some((d) => d.date === "2028-03-01"), "Mar divider");
    const leapEnd = withWindow(Array(30).fill(1), "2028-02-29");
    assertTest(leapEnd.svg.includes('data-date="2028-02-29"'), "Feb 29 end missing");
    assertTest(leapEnd.stats.range === "Jan 31 – Feb 29", `leap range ${leapEnd.stats.range}`);
    return "Dec→Jan and Feb 29 windows align";
  });

  await record("value row hidden at 100 and by flag", () => {
    const counts = Array(WINDOW_DAYS).fill(0);
    counts[15] = 100;
    const big = withWindow(counts);
    assertTest(big.stats.valuesVisible === false, "flag should hide values");
    assertTest(!/class="ag-value/.test(big.svg), "values still rendered");
    assertTest((big.svg.match(/class="ag-day/g) || []).length === 30, "numerals disappeared");
    const off = withWindow(Array(30).fill(1), "2026-12-27", { valueRow: false });
    assertTest(!/class="ag-value/.test(off.svg), "VALUE_ROW=false ignored");
    const edge = withWindow(Array(30).fill(1).map((v, i) => (i === 0 ? 99 : v)));
    assertTest(edge.stats.valuesVisible === true && /class="ag-value/.test(edge.svg), "99 should show");
    return "100+ or VALUE_ROW=false hides the row";
  });

  await record("weekday outlier note", () => {
    const counts = Array(CONTEXT_DAYS).fill(0);
    counts[85] = 10;
    const date = shiftDate("2026-12-27", 85 - 89);
    const { stats, svg } = buildSvg(seriesEnding("2026-12-27", counts));
    const expected = `${formatDate(date)} alone is 10 of 10 (100%) of Wednesday's total.`;
    assertTest(stats.weekdays.outlierNote === expected, `note "${stats.weekdays.outlierNote}"`);
    assertTest(svg.includes(`>${expected}<`), "note missing from SVG");
    assertTest(
      outlierNote(
        [{ date: "2026-11-26", count: 29 }],
        [0, 0, 0, 42, 0, 0, 0],
      ) === "Nov 26 alone is 29 of 42 (69%) of Thursday's total.",
      "plan wording",
    );
    assertTest(outlierNote([{ date: "2026-11-26", count: 4 }], [0, 0, 0, 4, 0, 0, 0]) === "", "below 5 shown");
    assertTest(outlierNote([{ date: "2026-11-26", count: 6 }], [0, 0, 0, 20, 0, 0, 0]) === "", "below 35% shown");
    assertTest(
      outlierNote([{ date: "2026-11-26", count: 7 }], [0, 0, 0, 20, 0, 0, 0]) ===
        "Nov 26 alone is 7 of 20 (35%) of Thursday's total.",
      "35% boundary",
    );
    const quiet = withWindow(Array(30).fill(1));
    assertTest(quiet.stats.weekdays.outlierNote === "", "unexpected outlier on even data");
    return "day, count, weekday total and percent all come from data";
  });

  await record("quiet stretch cases", () => {
    const allActive = buildSvg(seriesEnding("2026-12-27", Array(CONTEXT_DAYS).fill(1)));
    assertTest(allActive.stats.quietStretch.run === null, "all active run");
    assertTest(allActive.stats.quietStretch.value === "None in 90 days", allActive.stats.quietStretch.value);
    assertTest(allActive.svg.includes(">Longest quiet stretch · 90 days<"), "scope label");
    assertTest(allActive.svg.includes(">None in 90 days<"), "none copy");

    const allZero = buildSvg(seriesEnding("2026-12-27", Array(CONTEXT_DAYS).fill(0)));
    assertTest(allZero.stats.quietStretch.run.beganBeforeWindow && allZero.stats.quietStretch.run.ongoing, "zero flags");
    assertTest(allZero.stats.quietStretch.value === "90+ days so far", allZero.stats.quietStretch.value);
    assertTest(allZero.stats.quietStretch.detail.endsWith("· ongoing"), allZero.stats.quietStretch.detail);

    const one = Array(CONTEXT_DAYS).fill(1);
    one[45] = 0;
    const oneDay = buildSvg(seriesEnding("2026-12-27", one));
    const oneDate = formatDate(shiftDate("2026-12-27", 45 - 89));
    assertTest(oneDay.stats.quietStretch.value === "1 day", oneDay.stats.quietStretch.value);
    assertTest(oneDay.stats.quietStretch.detail === oneDate, oneDay.stats.quietStretch.detail);

    const ties = Array(CONTEXT_DAYS).fill(1);
    for (let i = 20; i <= 24; i += 1) ties[i] = 0;
    for (let i = 60; i <= 64; i += 1) ties[i] = 0;
    const tied = buildSvg(seriesEnding("2026-12-27", ties));
    const laterFrom = formatDate(shiftDate("2026-12-27", 60 - 89));
    const laterTo = formatDate(shiftDate("2026-12-27", 64 - 89));
    assertTest(tied.stats.quietStretch.value === "5 days", tied.stats.quietStretch.value);
    assertTest(tied.stats.quietStretch.detail === `${laterFrom} – ${laterTo}`, tied.stats.quietStretch.detail);

    const first = Array(CONTEXT_DAYS).fill(1);
    for (let i = 0; i <= 6; i += 1) first[i] = 0;
    const firstRun = buildSvg(seriesEnding("2026-12-27", first));
    assertTest(firstRun.stats.quietStretch.value === "7+ days", firstRun.stats.quietStretch.value);
    assertTest(
      firstRun.stats.quietStretch.detail === `up to ${formatDate(shiftDate("2026-12-27", 6 - 89))}`,
      firstRun.stats.quietStretch.detail,
    );

    const last = Array(CONTEXT_DAYS).fill(1);
    for (let i = 85; i <= 89; i += 1) last[i] = 0;
    const lastRun = buildSvg(seriesEnding("2026-12-27", last));
    assertTest(lastRun.stats.quietStretch.value === "5 days so far", lastRun.stats.quietStretch.value);
    assertTest(lastRun.stats.quietStretch.detail.endsWith("· ongoing"), lastRun.stats.quietStretch.detail);

    const scoped = buildSvg(realFixture(), { quietScope: 30 });
    assertTest(scoped.stats.quietStretch.run === null, "30-day scope should be all active");
    assertTest(scoped.stats.quietStretch.value === "None in 30 days", scoped.stats.quietStretch.value);
    assertTest(scoped.svg.includes("Longest quiet stretch · 30 days"), "30-day label");
    const history = allZero.svg.match(/class="ag-history-day"/g) || [];
    assertTest(history.length === 90, `history rows ${history.length}`);
    return "all-active, all-zero, single, tie, start/end flags and 30-day scope";
  });

  await record("best star marker structure, flare and guards", () => {
    const { svg, stats } = withWindow(Array.from({ length: 30 }, (_, i) => (i === 7 ? 12 : 1)));
    const group = extractGroup(svg, 'id="gr-best"');
    assertTest(group, "star group missing");
    const openTag = parseAttrs(group.text.match(/^<g\b([^>]*)>/)?.[1] || "");
    const translate = (openTag.transform || "").match(/^translate\(\s*([-\d.]+)[,\s]+([-\d.]+)\s*\)$/);
    assertTest(translate, `star transform "${openTag.transform}"`);
    const bar = parseAttrs(svg.match(/<rect class="ag-bar ag-best-bar"[^>]*>/)?.[0] || "");
    assertTest(bar["data-best"] === "true", "best bar misses data-best");
    const barX = Number(bar.x);
    const barY = Number(bar.y);
    const barW = Number(bar.width);
    assertTest(Math.abs(Number(translate[1]) - (barX + barW / 2)) <= 0.01, `anchor x ${translate[1]}`);
    assertTest(Math.abs(Number(translate[2]) - barY) <= 0.01, `anchor y ${translate[2]}`);
    assertTest(Math.abs(stats.marker.cx - (barX + barW / 2)) <= 0.01, "marker cx");
    assertTest(Math.abs(stats.marker.cy - barY) <= 0.01, "marker cy");
    const inner = group.text;
    assertTest(inner.includes('class="gr-best-halo" r="13" fill="url(#gr-halo)"'), "halo geometry");
    assertTest(
      svg.includes(
        `<radialGradient id="gr-halo" cx="0" cy="0" r="13" gradientUnits="userSpaceOnUse">` +
          `<stop offset="0" stop-color="${THEME.peak}" stop-opacity=".45"/>` +
          `<stop offset="1" stop-color="${THEME.peak}" stop-opacity="0"/>` +
          `</radialGradient>`,
      ),
      "halo gradient missing",
    );
    assertTest(
      inner.includes(
        `class="gr-best-ping" r="8" fill="none" stroke="${THEME.peak}" stroke-width="1.5"`,
      ),
      "ring geometry",
    );
    assertTest(
      inner.includes(
        `class="gr-best-star" d="M0,-9 L2,-2 L9,0 L2,2 L0,9 L-2,2 L-9,0 L-2,-2Z" fill="${THEME.peak}"`,
      ),
      "star geometry",
    );
    const flareInMarker = /<g class="gr-a-flare" style="animation-delay:([-\d.]+)s">([\s\S]*?)<\/g>/.exec(
      inner,
    );
    assertTest(flareInMarker, "flare missing from marker group");
    if (flareInMarker) {
      const expectedDelay = Number(f2(headTime(stats.marker.fraction) - FLARE_LEAD));
      assertTest(Math.abs(Number(flareInMarker[1]) - expectedDelay) <= 0.011, `flare delay ${flareInMarker[1]}`);
      assertTest(Math.abs(stats.marker.flareDelay - expectedDelay) <= 0.011, "marker flare delay");
      assertTest(
        flareInMarker[2] ===
          '<line x1="-15" y1="0" x2="15" y2="0" stroke="#CFF6FF" stroke-width="1.5"/>' +
            '<line x1="0" y1="-15" x2="0" y2="15" stroke="#CFF6FF" stroke-width="1.5"/>',
        "flare cross geometry",
      );
    }
    assertTest(!/gr-best-(?:flare|climb|ring|orbit|rays)\b/.test(inner), "old atom marker classes remain");
    assertTest(!/gr-a-scan\b/.test(svg) && !/@keyframes gr-scan\b/.test(svg), "retired scan remains");
    assertTest(
      svg.includes(".gr-best-halo,.gr-best-ping,.gr-best-star{transform-box:fill-box;transform-origin:50% 50%}"),
      "marker transform origin",
    );
    assertTest(svg.includes(".gr-best-halo{animation:gr-best-halo 7s ease-in-out infinite}"), "halo timing");
    assertTest(svg.includes(".gr-best-ping{animation:gr-best-ping 6s ease-out infinite}"), "ping timing");
    assertTest(svg.includes(".gr-best-star{animation:gr-best-star 9s ease-in-out infinite}"), "star timing");
    assertTest(
      svg.includes(
        "@keyframes gr-best-star{0%{transform:rotate(0deg) scale(1)}50%{transform:rotate(45deg) scale(1.1)}100%{transform:rotate(90deg) scale(1)}}",
      ),
      "star keyframes",
    );
    assertTest(
      svg.includes("@keyframes gr-best-halo{0%,100%{transform:scale(1);opacity:.45}50%{transform:scale(1.12);opacity:.7}}"),
      "halo keyframes",
    );
    assertTest(
      svg.includes("@keyframes gr-best-ping{0%{transform:scale(.8);opacity:.7}40%,100%{transform:scale(2.4);opacity:0}}"),
      "ping keyframes",
    );
    assertTest(
      svg.includes(
        ".gr-a-flare{opacity:0;transform-box:fill-box;transform-origin:50% 50%;animation:gr-flare 24s ease-out infinite}",
      ) &&
        svg.includes(
          "@keyframes gr-flare{0%{opacity:0;transform:scale(.2) rotate(0deg)}2%{opacity:.9;transform:scale(1.08) rotate(45deg)}6%{opacity:0;transform:scale(1.6) rotate(90deg)}100%{opacity:0;transform:scale(1.6) rotate(90deg)}}",
        ),
      "flare CSS",
    );
    assertTest(
      !/@keyframes gr-(?:breathe|ping|star-spin)\b/.test(svg) &&
        !svg.includes("gr-a-best-glow") &&
        !svg.includes("gr-a-week-glow"),
      "old marker extras remain",
    );
    const bestOverlay = parseAttrs(svg.match(/<rect class="gr-a-bar" data-index="7"[^>]*\/>/)?.[0] || "");
    assertTest(
      bestOverlay.x === bar.x &&
        bestOverlay.y === bar.y &&
        bestOverlay.width === bar.width &&
        bestOverlay.height === bar.height &&
        bestOverlay.rx === bar.rx &&
        bestOverlay.fill === THEME.peak,
      "best bar overlay geometry/colour",
    );
    const normalOverlay = parseAttrs(svg.match(/<rect class="gr-a-bar" data-index="0"[^>]*\/>/)?.[0] || "");
    assertTest(normalOverlay.fill === "#CFF6FF", "normal bar overlay colour");
    assertTest(
      !/class="gr-best-(?:halo|ping|star|flare)[^"]*"[^>]*transform=/.test(svg),
      "animated marker transform attr",
    );
    return "star anchored at bar centre/top with halo, ring, rotation, synced flare and lavender best overlay";
  });

  await record("best star rotation and reduced-motion coverage", () => {
    const counts = Array.from({ length: 30 }, (_, i) => (i === 7 ? 12 : 1));
    const { svg } = withWindow(counts, "2026-12-27");
    const starGroup = extractGroup(svg, 'id="gr-best"');
    assertTest(starGroup, "star group missing");
    assertTest(
      starGroup.text.includes('d="M0,-9 L2,-2 L9,0 L2,2 L0,9 L-2,2 L-9,0 L-2,-2Z"'),
      "star path around origin missing",
    );
    assertTest(
      !/class="gr-best-(?:halo|ping|star|flare)[^"]*"[^>]*transform=/.test(starGroup.text),
      "marker element transform attribute",
    );
    assertTest(
      svg.includes(
        "@media (prefers-reduced-motion: reduce){.gr-best,.gr-best-halo,.gr-best-ping,.gr-best-star,[class*=\"gr-a-\"]{animation:none !important}}",
      ),
      "reduced-motion selector",
    );
    const noTrend = withWindow(counts, "2026-12-27", { trend: "none" });
    assertTest(
      noTrend.svg.includes(".gr-best-star{animation:gr-best-star 9s ease-in-out infinite}") &&
        noTrend.svg.includes('class="gr-best-star"') &&
        !noTrend.svg.includes('class="gr-a-flare"') &&
        !noTrend.svg.includes("@keyframes gr-flare"),
      "star without trend should animate without a flare",
    );
    assertTest(!/NaN|undefined|Infinity/.test(svg), "invalid value in star marker");
    return "star rotates 0-90deg around (0,0); reduced motion stops all gr-a and best classes; no flare without trend";
  });

  await record("clock animation set and timing", () => {
    const counts = Array(WINDOW_DAYS).fill(1);
    counts[0] = 0;
    counts[9] = 7;
    counts[10] = 0;
    counts[29] = 0;
    const { svg, stats } = withWindow(counts);
    assertTest(stats.bestIndex === 9, `best ${stats.bestIndex}`);

    // Solid trend length and bar-glint delay formula from the rendered points.
    const solid = parseAttrs(svg.match(/<polyline id="gr-trend"[^>]*>/)?.[0] || "");
    assertTest(solid["data-from"] === "3" && solid["data-to"] === "26", "ma7 solid range");
    const solidFrom = Number(solid["data-from"]);
    const solidTo = Number(solid["data-to"]);
    const solidPoints = (solid.points || "").trim().split(/\s+/).map((pair) => pair.split(",").map(Number));
    const lengths = [];
    let total = 0;
    solidPoints.forEach(([x, y], offset) => {
      if (offset > 0) {
        const [px, py] = solidPoints[offset - 1];
        total += Math.hypot(x - px, y - py);
      }
      lengths.push(total);
    });
    const fractionFor = (index) => {
      if (index <= solidFrom) return 0;
      if (index >= solidTo) return 1;
      return lengths[index - solidFrom] / total;
    };
    const fractionAtX = (x) => {
      const first = solidPoints[0];
      const last = solidPoints[solidPoints.length - 1];
      if (x < first[0]) {
        const next = solidPoints[1];
        const segment = Math.hypot(next[0] - first[0], next[1] - first[1]);
        return ((x - first[0]) / (next[0] - first[0])) * (segment / total);
      }
      if (x > last[0]) {
        const prev = solidPoints[solidPoints.length - 2];
        const segment = Math.hypot(last[0] - prev[0], last[1] - prev[1]);
        return 1 + (((x - prev[0]) / (last[0] - prev[0])) - 1) * (segment / total);
      }
      for (let offset = 1; offset < solidPoints.length; offset += 1) {
        const a = solidPoints[offset - 1];
        const b = solidPoints[offset];
        if (x <= b[0]) {
          const segment = Math.hypot(b[0] - a[0], b[1] - a[1]);
          const t = b[0] === a[0] ? 0 : (x - a[0]) / (b[0] - a[0]);
          return (lengths[offset - 1] + t * segment) / total;
        }
      }
      return 1;
    };
    const fractionForBar = (index, x) =>
      index >= solidFrom && index <= solidTo ? fractionFor(index) : fractionAtX(x);
    const expectedDelay = (index) => {
      const x = PLOT.x0 + (index / (WINDOW_DAYS - 1)) * (PLOT.x1 - PLOT.x0);
      const fraction = fractionForBar(index, x);
      return Number(
        (WAVE_START + (WAVE_SWEEP * (fraction + WAVE_BIAS)) / WAVE_SPAN - BAR_FADE_HALF).toFixed(2),
      );
    };
    const bars = tagsWithClass(svg, "rect", "ag-bar");
    const overlays = tagsWithClass(svg, "rect", "gr-a-bar");
    const expectedBarIndices = bars
      .filter((bar) => Number(bar.height) > 0)
      .map((bar) => Number(bar["data-index"]));
    assertTest(overlays.length === expectedBarIndices.length, `bar overlays ${overlays.length}`);
    assertTest(
      overlays.map((overlay) => Number(overlay["data-index"])).join(",") === expectedBarIndices.join(","),
      "bar overlay indices do not match the drawn bars",
    );
    for (const overlay of overlays) {
      const index = Number(overlay["data-index"]);
      const bar = bars.find((candidate) => Number(candidate["data-index"]) === index);
      assertTest(
        bar && overlay.x === bar.x && overlay.y === bar.y && overlay.width === bar.width && overlay.height === bar.height,
        `bar overlay ${index} geometry`,
      );
      const expectedFill = index === stats.bestIndex ? THEME.peak : "#CFF6FF";
      assertTest(overlay.rx === bar.rx && overlay.fill === expectedFill, `bar overlay ${index} style`);
      const delay = Number(overlay.style.match(/animation-delay:([-\d.]+)s/)?.[1]);
      assertTest(Math.abs(delay - expectedDelay(index)) < 0.011, `bar overlay ${index} delay ${delay}`);
      assertTest(delay >= -1 && delay <= 4.5, `bar overlay ${index} delay range`);
    }
    const delays = overlays.map((overlay) => Number(overlay.style.match(/animation-delay:([-\d.]+)s/)?.[1]));
    assertTest(delays.every((delay, index) => index === 0 || delay >= delays[index - 1] - 1e-9), "bar overlay delay order");
    assertTest(
      overlays.some((overlay) => Number(overlay.style.match(/animation-delay:([-\d.]+)s/)?.[1]) < 0),
      "extrapolated leading bar overlay should start before the loop origin",
    );
    assertTest(
      svg.includes(
        "@keyframes gr-barlight{0%{opacity:0}2.917%{opacity:.45}5.833%{opacity:0}100%{opacity:0}}",
      ),
      "bar overlay fade keyframes",
    );
    assertTest(
      svg.includes(
        "@keyframes gr-comet{0%{stroke-dashoffset:.13}3.333%{stroke-dashoffset:.13}20%{stroke-dashoffset:-1.1}100%{stroke-dashoffset:-1.1}}",
      ),
      "streak keyframes",
    );
    assertTest(
      svg.includes(
        ".gr-a-comet,.gr-a-comet-echo,.gr-a-comet-echo-2,.gr-a-comet-glow{fill:none;stroke-linecap:round;stroke-dasharray:.1 1.2;stroke-dashoffset:.13;animation:gr-comet 24s linear infinite}",
      ) &&
        svg.includes(".gr-a-comet{stroke:#EAFBFF;stroke-width:3.2}") &&
        svg.includes(".gr-a-comet-glow{stroke:#42D9FF;stroke-width:10;opacity:.35}") &&
        svg.includes(".gr-a-comet-echo{stroke:#7FE4FF;stroke-width:2.4;opacity:.55;animation-delay:.12s}") &&
        svg.includes(".gr-a-comet-echo-2{stroke:#42D9FF;stroke-width:1.6;opacity:.3;animation-delay:.24s}"),
      "streak styles",
    );

    for (const keyframe of [
      "gr-neb-blue",
      "gr-neb-violet",
      "gr-neb-cyan",
      "gr-tw",
      "gr-twg",
      "gr-ring",
      "gr-twash",
      "gr-spark",
      "gr-wk",
      "gr-band",
      "gr-grid",
      "gr-hglint",
      "gr-glint",
      "gr-mglint",
      "gr-wbar",
      "gr-dash",
      "gr-thu",
      "gr-best-halo",
      "gr-best-ping",
      "gr-best-star",
      "gr-flare",
      "gr-comet",
      "gr-barlight",
      "gr-wave",
      "gr-wave-fade",
    ]) {
      assertTest(svg.includes(`@keyframes ${keyframe}{`), `missing ${keyframe}`);
    }
    assertTest(
      svg.includes(".gr-a-grid{animation:gr-grid 14s linear infinite}") &&
        svg.includes(".gr-a-dash{animation:gr-dash 3.5s linear infinite}"),
      "grid/dash timing",
    );
    assertTest(
      svg.includes(".gr-a-ring,.gr-a-ring-glow{fill:none;stroke-linecap:round;stroke-dasharray:.18 1.2;stroke-dashoffset:.2;animation:gr-ring 24s linear infinite}") &&
        svg.includes("@keyframes gr-ring{0%{stroke-dashoffset:.2}12.5%{stroke-dashoffset:-1.1}100%{stroke-dashoffset:-1.1}}"),
      "tile ring dash/timing",
    );
    assertTest(
      svg.includes(".gr-a-band{opacity:0;animation:gr-band 24s ease-in-out infinite}") &&
        svg.includes("@keyframes gr-band{0%{opacity:0}4%{opacity:.2}12%{opacity:.2}16.667%{opacity:0}100%{opacity:0}}"),
      "Best-7 band timing",
    );

    // Tile rings and breathing washes: matching borders, stagger 2/5/8/11, Best Day violet.
    const washes = tagsWithClass(svg, "rect", "gr-a-twash");
    assertTest(washes.length === 4, `tile washes ${washes.length}`);
    const washDelays = new Set();
    for (const [index, delay] of [2, 5, 8, 11].entries()) {
      const ring = tagsWithClass(svg, "path", "gr-a-ring")[index];
      const glow = tagsWithClass(svg, "path", "gr-a-ring-glow")[index];
      const expectedD = roundedRectPath(TILE_X[index], TILE.y, TILE.w, TILE.h, 10);
      const expectedColor = index === 2 ? THEME.peak : THEME.blue;
      for (const [label, tag] of [["ring", ring], ["ring glow", glow]]) {
        assertTest(tag && tag.d === expectedD, `tile ${index} ${label} geometry`);
        assertTest(tag && tag.pathLength === "1", `tile ${index} ${label} pathLength`);
        assertTest(tag && tag.stroke === expectedColor, `tile ${index} ${label} colour`);
        assertTest(tag && tag.style === `animation-delay:${delay}s`, `tile ${index} ${label} delay`);
      }
      const wash = washes.find((tag) => tag["data-tile"] === ["total", "active", "best", "average"][index]);
      assertTest(wash && wash.x === String(TILE_X[index]) && wash.y === String(TILE.y), `tile wash ${index} geometry`);
      assertTest(wash && wash.fill === expectedColor, `tile wash ${index} colour`);
      const washDelay = Number(wash?.style.match(/animation-delay:(-?[\d.]+)s/)?.[1]);
      assertTest(washDelay <= 0 && washDelay >= -6, `tile wash ${index} delay ${washDelay}`);
      washDelays.add(washDelay);
    }
    assertTest(washDelays.size >= 2, "tile washes not staggered");
    const sparks = tagsWithClass(svg, "path", "gr-a-spark");
    assertTest(sparks.length === 1, `sparkles ${sparks.length}`);
    assertTest(
      svg.includes('<g transform="translate(532 80)"><path class="gr-a-spark"') &&
        sparks[0].fill === THEME.peak &&
        sparks[0].style === "animation-delay:8s",
      "Best Day sparkle",
    );

    // Best-7 band: geometry and dates agree with the printed row.
    const bestWeekRow = textNodes(svg, "ag-insight-value").find((node) => node.attrs["data-row"] === "best-week");
    const band = tagsWithClass(svg, "rect", "gr-a-band")[0];
    assertTest(band, "Best-7 band missing");
    if (band) {
      assertTest(band.fill === THEME.violet && band.style === "animation-delay:6s", "Best-7 band style");
      assertTest(band["data-from"] && band["data-to"], "Best-7 band dates missing");
      assertTest(bestWeekRow.text.includes(formatDate(band["data-from"])), "band start vs printed row");
      assertTest(bestWeekRow.text.includes(formatDate(band["data-to"])), "band end vs printed row");
      assertTest(
        band["data-from"] <= band["data-to"] && band.width > 0 && band.height > 0,
        "Best-7 band geometry",
      );
    }

    // Weekday full-bar overlays match each bar; Thursday also gets a violet glow.
    const weekdayBars = tagsWithClass(svg, "rect", "ag-week-bar");
    const weekdayOverlays = tagsWithClass(svg, "rect", "gr-a-wbar");
    const positiveWeekdays = weekdayBars
      .map((bar, index) => ({ bar, index }))
      .filter(({ bar }) => Number(bar.height) > 0);
    assertTest(weekdayOverlays.length === positiveWeekdays.length, `weekday overlays ${weekdayOverlays.length}`);
    for (const { bar, index } of positiveWeekdays) {
      const overlay = weekdayOverlays.find((tag) => Number(tag["data-weekday"]) === index);
      assertTest(
        overlay &&
          overlay.x === bar.x &&
          overlay.y === bar.y &&
          overlay.width === bar.width &&
          overlay.height === bar.height &&
          overlay.rx === bar.rx,
        `weekday overlay ${index} geometry`,
      );
      assertTest(
        overlay &&
          overlay.fill === "#CFF6FF" &&
          overlay.style === `animation-delay:${f2(12 + index * 0.45)}s`,
        `weekday overlay ${index} colour/delay`,
      );
    }
    const thursdayGlows = tagsWithClass(svg, "rect", "gr-a-thu");
    assertTest(thursdayGlows.length === 1, `Thursday glow ${thursdayGlows.length}`);
    const thursdayBar = weekdayBars.find((bar) => Number(bar["data-weekday"]) === 3);
    const thursdayLabel = textNodes(svg, "ag-week-val").find((node) => Number(node.attrs["data-weekday"]) === 3);
    const expectedThursdayTop = thursdayGlowTop(Number(thursdayBar?.y));
    assertTest(
      thursdayGlows[0] &&
        Math.abs(Number(thursdayGlows[0].y) - expectedThursdayTop) < 0.011 &&
        Math.abs(Number(thursdayGlows[0].y) + Number(thursdayGlows[0].height) - WEEKDAY_BASE) < 0.011 &&
        thursdayGlows[0].fill === THEME.peak,
      "Thursday glow geometry/colour",
    );
    assertTest(
      thursdayLabel &&
        Number(thursdayGlows[0].y) >= Number(thursdayLabel.attrs.y) + TYPE.weekdayValue * 0.22 - 1e-9 &&
        Number(thursdayGlows[0].y) > Number(thursdayLabel.attrs.y),
      "Thursday glow touches its value label",
    );

    // Weekday baseline (13), main divider (15), row glints (16/17), plus month glints on the wave.
    const dividerGlints = tagsWithClass(svg, "path", "gr-a-glint");
    const glintByRole = (role) => dividerGlints.find((tag) => tag["data-line"] === role);
    assertTest(dividerGlints.length === 4, `divider glints ${dividerGlints.length}`);
    assertTest(
      glintByRole("weekday-baseline")?.d === `M${WEEKDAY_PANEL.x0} ${WEEKDAY_BASE}H${WEEKDAY_PANEL.x1}` &&
        glintByRole("weekday-baseline")?.style === "animation-delay:13s",
      "weekday baseline glint",
    );
    assertTest(
      glintByRole("divider")?.d === `M${CONTENT_MIN} ${DIVIDER_Y}H${CONTENT_MAX}` &&
        glintByRole("divider")?.style === "animation-delay:15s",
      "main divider glint",
    );
    assertTest(
      glintByRole("row-1")?.d === `M${HIGHLIGHT_PANEL.x0} ${HIGHLIGHT_SEPARATORS[0]}H${HIGHLIGHT_PANEL.x1}` &&
        glintByRole("row-1")?.style === "animation-delay:16s" &&
        glintByRole("row-2")?.d === `M${HIGHLIGHT_PANEL.x0} ${HIGHLIGHT_SEPARATORS[1]}H${HIGHLIGHT_PANEL.x1}` &&
        glintByRole("row-2")?.style === "animation-delay:17s",
      "highlight divider glints",
    );
    const monthGlints = tagsWithClass(svg, "path", "gr-a-mglint");
    assertTest(monthGlints.length === stats.monthDividers.length, `month glints ${monthGlints.length}`);
    assertTest(
      tagsWithClass(svg, "path", "gr-a-hglint")[0]?.style === "animation-delay:19s",
      "header hairline glint delay",
    );
    const sweeps = tagsWithClass(svg, "rect", "gr-a-sweep");
    const scans = tagsWithClass(svg, "rect", "gr-a-scan");
    const baseGlints = tagsWithClass(svg, "rect", "gr-a-baseglint");
    assertTest(
      sweeps.length === 1 &&
        sweeps[0]["clip-path"] === "url(#ag-area-clip)" &&
        sweeps[0].width === String(SWEEP_WIDTH),
      "area sweep clipping/size",
    );
    assertTest(scans.length === 0 && !svg.includes("@keyframes gr-scan"), "retired scan overlay remains");
    assertTest(baseGlints.length === 1 && baseGlints[0].width === String(BASE_GLINT_WIDTH), "baseline glint missing");
    assertTest(
      svg.includes(".gr-a-sweep,.gr-a-baseglint{opacity:0;animation:gr-wave 24s linear infinite,gr-wave-fade 24s linear infinite}"),
      "sweep/baseline glint share keyframes",
    );
    const styleText = svg.match(/<style>([\s\S]*?)<\/style>/)?.[1] || "";
    const waveKeyframes = keyframeBody(styleText, "gr-wave") || "";
    const waveStops = [...waveKeyframes.matchAll(/([\d.]+)%\{transform:translateX\(([-\d.]+)px\)\}/g)].map((m) => ({
      pct: Number(m[1]),
      x: Number(m[2]),
    }));
    assertTest(waveStops.length === solidPoints.length + 2, `wave stops ${waveStops.length}`);
    assertTest(
      waveStops.every((stop, index) => index === 0 || (stop.pct > waveStops[index - 1].pct && stop.x > waveStops[index - 1].x)),
      "wave stops must strictly increase",
    );

    // Background dots: all 24 twinkle with the eight allowed periods.
    const twinkles = tagsWithClass(svg, "circle", "gr-a-tw");
    assertTest(twinkles.length === 24, `twinkling dots ${twinkles.length}`);
    const starPeriods = new Set();
    const starDelays = new Set();
    for (const element of twinkles) {
      const style = element.style || "";
      const duration = Number(style.match(/animation-duration:([\d.]+)s/)?.[1]);
      const delay = Number(style.match(/animation-delay:(-?[\d.]+)s/)?.[1]);
      assertTest(STAR_PERIODS.includes(duration), `dot period ${duration}`);
      assertTest(delay < 0 && delay >= -duration, `dot delay ${delay}`);
      starPeriods.add(duration);
      starDelays.add(delay);
    }
    assertTest(starPeriods.size === STAR_PERIODS.length, "dot periods not all used");
    assertTest(starDelays.size >= 2, "dots share one delay");

    const crosses = [...svg.matchAll(/<g class="gr-a-twg" opacity="0\.5" style="animation-delay:(-?[\d.]+)s">/g)];
    assertTest(crosses.length === 3, `cross-sparkles ${crosses.length}`);
    const crossDelays = new Set(crosses.map((match) => Number(match[1])));
    assertTest(
      [...crossDelays].every((delay) => delay < 0 && delay >= -6) && crossDelays.size === crosses.length,
      "cross-sparkle delays",
    );

    assertTest(svg.includes('<g class="gr-a-neb"><ellipse'), "nebula group missing");
    for (const cloud of ["blue", "violet", "cyan"]) {
      assertTest((svg.match(new RegExp(`class="gr-a-cloud-${cloud}"`, "g")) || []).length === 1, `${cloud} cloud`);
    }
    assertTest((svg.match(/class="ag-weekend gr-a-wk"/g) || []).length > 1, "weekend bands missing");
    assertTest(
      !/gr-a-(?:halo|ping|star|best-glow|week-glow|nebula|bg-star|weekend|tile-light)\b/.test(svg),
      "old galaxy classes remain",
    );
    assertTest(!/<text[^>]*class="[^"]*gr-a-/.test(svg), "animated text class");
    const bgRect = parseAttrs(svg.match(/<rect[^>]*fill="url\(#ag-bg\)"[^>]*>/)?.[0] || "");
    const borderRect = parseAttrs(svg.match(/<rect[^>]*stroke="url\(#ag-border\)"[^>]*>/)?.[0] || "");
    for (const rect of [bgRect, borderRect]) {
      assertTest(!rect.class && !rect.style, "card rect animation");
    }
    return "24s clock: streak/glints, rings, spark, band, weekday/divider glints, ambient motion";
  });

  await record("font root, text floor and footnote", () => {
    const { svg } = buildSvg(realFixture());
    assertTest(svg.match(new RegExp(`font-family="${FONT_STACK.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`)), "root font missing");
    assertTest((svg.match(/font-family/g) || []).length === 1, "font-family copied");
    assertTest(!/\.ag-text\{font-family/.test(svg), "old per-group font remains");
    const textTags = [...svg.matchAll(/<text\b([^>]*)>/g)];
    assertTest(textTags.length > 0, "no text tags");
    for (const tag of textTags) {
      assertTest(!/font-family/i.test(tag[1]), "text overrides root font");
    }
    const style = svg.match(/<style>([\s\S]*?)<\/style>/)?.[1] || "";
    const sizes = [...style.matchAll(/font-size:([\d.]+)px/g)].map((m) => Number(m[1]));
    assertTest(sizes.length > 0 && sizes.every((size) => size >= 14), "text below 14 units");
    const note = svg.match(/<text[^>]*data-note="outlier"[^>]*>([^<]*)<\/text>/);
    assertTest(note && note[1] === "Nov 26 alone is 29 of 45 (64%) of Thursday's total.", "note text");
    return "one root stack inherited by every text, minimum size 14, clear footnote";
  });

  await record("reduced motion", () => {
    const { svg } = buildSvg(realFixture());
    assertTest(!/<animate(?=[\s/>])|<animateTransform/.test(svg), "SMIL still present");
    const reduced = svg.match(/@media \(prefers-reduced-motion: reduce\)\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}/);
    assertTest(reduced && /animation:none/.test(reduced[1]), "missing reduced-motion block");
    assertTest(reduced[1].includes('[class*="gr-a-"]'), "gr-a classes not stopped");
    assertTest(
      reduced[1].includes(".gr-best,.gr-best-halo,.gr-best-ping,.gr-best-star"),
      "best marker not stopped",
    );
    assertTest(
      svg.includes(".gr-best,.gr-best-halo,.gr-best-ping,.gr-best-star,[class*=\"gr-a-\"]{animation:none !important}"),
      "reduced motion selector",
    );
    assertTest(svg.includes(".gr-best-halo{animation:gr-best-halo 7s ease-in-out infinite}"), "halo timing");
    assertTest(svg.includes(".gr-best-ping{animation:gr-best-ping 6s ease-out infinite}"), "ping timing");
    assertTest(svg.includes(".gr-best-star{animation:gr-best-star 9s ease-in-out infinite}"), "star timing");
    assertTest(
      svg.includes(".gr-a-flare{opacity:0;transform-box:fill-box;transform-origin:50% 50%;animation:gr-flare 24s ease-out infinite}"),
      "flare base/timing",
    );
    assertTest(svg.includes(".gr-a-band{opacity:0;animation:gr-band 24s ease-in-out infinite}"), "band base/timing");
    assertTest(svg.includes(".gr-a-spark{opacity:0;transform-box:fill-box;transform-origin:50% 50%;animation:gr-spark 6s ease-in-out infinite}"), "spark base/timing");
    assertTest(svg.includes(".gr-a-twash{opacity:0;animation:gr-twash 6s ease-in-out infinite}"), "tile wash base");
    assertTest(svg.includes(".gr-a-bar{opacity:0;animation:gr-barlight 24s linear infinite}"), "bar overlay base/timing");
    assertTest(svg.includes(".gr-a-wbar{opacity:0;animation:gr-wbar 24s linear infinite}"), "weekday overlay base");
    assertTest(svg.includes(".gr-a-thu{opacity:0;animation:gr-thu 7s ease-in-out infinite}"), "Thursday glow base");
    assertTest(svg.includes(".gr-a-sweep,.gr-a-baseglint{opacity:0;animation:gr-wave 24s linear infinite,gr-wave-fade 24s linear infinite}"), "wave base");
    assertTest(
      !svg.includes("gr-a-scan") && !svg.includes("@keyframes gr-scan"),
      "retired scan styling remains",
    );
    return "all gr-a and best classes stop under reduced motion; transient elements stay invisible at rest";
  });

  await record("trend modes", () => {
    const ma7 = buildSvg(realFixture());
    assertTest(ma7.stats.trend.kind === "ma7" && ma7.stats.trend.values.length === 30, "ma7");
    assertTest(ma7.svg.includes('class="gr-a-comet"') && ma7.svg.includes('class="gr-a-comet-glow"'), "ma7 comet");
    assertTest((ma7.svg.match(/class="gr-a-bar"/g) || []).length === 30, "ma7 bar light overlays");
    assertTest((ma7.svg.match(/class="gr-a-mglint"/g) || []).length === 1, "ma7 month glint");
    const ma3 = buildSvg(realFixture(), { trend: "ma3" });
    assertTest(ma3.stats.trend.kind === "ma3" && ma3.stats.trend.radius === 1, "ma3");
    assertTest(ma3.svg.includes('data-from="1" data-to="28"'), "ma3 solid range");
    assertTest((ma3.svg.match(/class="gr-a-bar"/g) || []).length === 30, "ma3 bar light overlays");
    const ma3Style = ma3.svg.match(/<style>([\s\S]*?)<\/style>/)?.[1] || "";
    const ma3Wave = keyframeBody(ma3Style, "gr-wave") || "";
    assertTest((ma3Wave.match(/%\{transform:/g) || []).length === 30, "ma3 wave stops");
    const none = buildSvg(realFixture(), { trend: "none" });
    assertTest(!/class="ag-trend/.test(none.svg) && !none.svg.includes("Line:"), "none still draws");
    assertTest(
      !none.svg.includes('class="gr-a-comet"') &&
        !none.svg.includes('class="gr-a-bar"') &&
        !none.svg.includes('class="gr-a-sweep"') &&
        !none.svg.includes('class="gr-a-baseglint"') &&
        !none.svg.includes('class="gr-a-mglint"') &&
        !none.svg.includes('class="gr-a-scan"') &&
        !none.svg.includes('class="gr-a-flare"'),
      "trend elements rendered without line",
    );
    assertTest(
      none.svg.includes('class="gr-best-star"') &&
        !none.svg.includes("@keyframes gr-flare") &&
        !none.svg.includes("@keyframes gr-wave"),
      "star/flare behaviour without trend",
    );
    assertTest(none.svg.includes("@keyframes gr-neb-blue"), "ambient motion lost");
    assertTest(!ma7.svg.includes("gr-a-tile-light") && !ma7.svg.includes("@keyframes gr-tile-light"), "tile light remains");
    assertTest(ma7.stats.trend.partialRanges.length === 2, "two partial runs");
    return "ma7 (6 dashed segs), ma3 (2), none; trend-only elements follow the line";
  });

  await record("weekday tie and equal", () => {
    const tieDays = sampleDays(CONTEXT_DAYS, "weekdaytie");
    const tie = buildSvg(tieDays);
    assertTest(tie.stats.weekdays.topIndices.length === 2, `tops ${tie.stats.weekdays.topIndices}`);
    assertTest((tie.svg.match(/class="ag-weekday-top"/g) || []).length === 2, "tie labels");
    assertTest((tie.svg.match(/ag-week-bar-top/g) || []).length === 2, "tie bars");
    const equal = buildSvg(sampleDays(CONTEXT_DAYS, "equalweek"));
    assertTest(equal.stats.weekdays.equal, "expected equal averages");
    assertTest(equal.stats.weekdays.caption === "Even across the week", equal.stats.weekdays.caption);
    assertTest(!/class="ag-weekday-top"|ag-week-bar-top/.test(equal.svg), "highlight on equal week");
    return "ties highlight both; equal week has none";
  });

  await record("rounding rule", () => {
    assertTest(formatAvg(3) === "3.0" && formatAvg(2.65) === "2.7", `avg ${formatAvg(3)}, ${formatAvg(2.65)}`);
    assertTest(formatPercent(43.5) === 44 && formatPercent(43.49) === 43, "percent");
    assertTest(deltaInfo(79, 55).label === "+44% vs prior 30", deltaInfo(79, 55).label);
    assertTest(deltaInfo(45, 40).label === "+13% vs prior 30", deltaInfo(45, 40).label);
    assertTest(deltaInfo(0, 0).label === "—" && deltaInfo(5, 0).label === "New activity", "edge deltas");
    return "half up: averages 1dp, percentages whole";
  });

  await record("weekend shading and positions", () => {
    const { svg, stats } = buildSvg(realFixture());
    const weekend = [...svg.matchAll(/class="ag-weekend gr-a-wk" data-date="([^"]+)"/g)].map((m) => m[1]);
    assertTest(weekend[0] === "2026-11-28" && weekend[1] === "2026-11-29", `first shaded ${weekend.slice(0, 2)}`);
    assertTest(weekend.every((date) => [5, 6].includes(weekdayIndex(date))), "non-weekend shaded");
    assertTest(stats.total === 79 && weekend.length > 0, "weekend count");
    const bands = [...svg.matchAll(/<rect class="ag-weekend gr-a-wk"[^>]*\/>/g)].map((m) => m[0]);
    const bandDelays = bands.map((tag) => tag.match(/animation-delay:(-?[\d.]+)s/)?.[1] ?? null);
    assertTest(bandDelays[0] === null && bandDelays[1] === null, "first weekend band not one phase");
    assertTest(bandDelays[2] === "-8" && bandDelays[3] === "-8", "second weekend band not one phase");
    const alternateBands = (svg.match(/<rect class="ag-weekend gr-a-wk"[^>]*animation-delay:-8s/g) || []).length;
    assertTest(alternateBands > 0 && alternateBands < weekend.length, "weekend bands not alternating");
    return `${weekend.length} weekend days shaded in alternating bands, first two are Nov 28–29`;
  });

  await record("samples build and pass checks", () => {
    const modes = ["normal", "zero", "single", "edge", "spike", "full", "ties", "prevzero", "equalweek", "weekdaytie"];
    let largest = 0;
    for (const mode of modes) {
      const { stats } = buildSvg(sampleDays(CONTEXT_DAYS, mode));
      largest = Math.max(largest, stats.size);
    }
    assertTest(largest < SIZE_LIMIT, `largest ${largest} bytes`);
    return `${modes.length} samples, max ${(largest / 1024).toFixed(1)} KB`;
  });

  await record("contrast, XML and size", () => {
    const { svg, stats } = buildSvg(realFixture());
    assertTest(stats.minContrast >= 4.5, `contrast ${stats.minContrast.toFixed(2)}:1`);
    assertTest(stats.size < SIZE_LIMIT, `size ${stats.size}`);
    checkXmlStructure(svg);
    return `${stats.minContrast.toFixed(2)}:1, ${(stats.size / 1024).toFixed(1)} KB, XML balanced`;
  });

  await record("generate uses yesterday UTC", async () => {
    let range = null;
    let wrote = false;
    const result = await generate({
      now: new Date("2026-12-28T00:30:00Z"),
      fetcher: async ({ from, to }) => {
        range = { from, to };
        return realFixture();
      },
      writeFn: () => {
        wrote = true;
      },
    });
    assertTest(range.from === "2026-09-29" && range.to === "2026-12-27", `range ${JSON.stringify(range)}`);
    assertTest(result.stats.total === 79 && wrote, "generate result");
    return "fetches 90 days ending yesterday and writes once";
  });

  for (const result of results) {
    console.log(`${result.pass ? "PASS" : "FAIL"}  ${result.name}${result.detail ? ` — ${result.detail}` : ""}`);
  }
  if (results.some((result) => !result.pass)) process.exitCode = 1;
}

async function main() {
  if (TEST_MODE) {
    await runTests();
    return;
  }
  let stats;
  if (SAMPLE_ARG) {
    const { svg, stats: sampleStats } = buildSvg(sampleDays(CONTEXT_DAYS, SAMPLE_MODE));
    writeIfChanged(OUT_FILE, svg);
    stats = sampleStats;
  } else {
    ({ stats } = await generate({ outFile: OUT_FILE }));
  }
  console.log(
    `activity graph: ${stats.total} contributions, ${stats.active} active days, ` +
      `best ${stats.bestValue}${stats.bestDate ? ` on ${formatDate(stats.bestDate)}` : ""}, ` +
      `${(stats.size / 1024).toFixed(1)} KB, ${stats.minContrast.toFixed(2)}:1 minimum contrast`,
  );
}

main().catch((error) => {
  console.error(`activity graph: ${error.message}`);
  process.exit(1);
});
