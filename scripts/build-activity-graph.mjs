import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const USERNAME = process.env.USERNAME || "Arjun07707";
const TOKEN = process.env.GITHUB_TOKEN;
const WINDOW_DAYS = Math.max(1, Number.parseInt(process.env.WINDOW_DAYS || "30", 10) || 30);
const OUT_ARG = process.argv.find((arg) => arg.startsWith("--out="));
const OUT_FILE =
  process.env.OUT_FILE || (OUT_ARG ? OUT_ARG.split("=")[1] : "assets/activity-graph.svg");
const SAMPLE_ARG = process.argv.find((arg) => arg === "--sample" || arg.startsWith("--sample="));
const SAMPLE_MODE = SAMPLE_ARG?.includes("=") ? SAMPLE_ARG.split("=")[1] : "normal";
const TEST_MODE = process.argv.includes("--test");

// A centred Gaussian kernel: no shelf and no lag, unlike a trailing mean.
const SIGMA = 1.5;
const EXCLUDE_TODAY_FROM_TREND = true;
const WEEKDAY_DAYS = 90;
const SAMPLE_CONTEXT_DAYS = 90;
const CYCLE = 12;

const CANVAS = { w: 760, h: 500, pad: 24 };
const PLOT = { x0: 64, x1: 736, y0: 180, y1: 332 };
const BASE = PLOT.y1;
const TILE = { x: 30, y: 60, w: 166, h: 80, gap: 12 };
const TILE_X = Array.from({ length: 4 }, (_, index) => TILE.x + index * (TILE.w + TILE.gap));

const TYPE = {
  eyebrow: 14,
  tileLabel: 14,
  tileValue: 30,
  tileSub: 14,
  tick: 14,
  legend: 14,
  insight: 15,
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
  amber: "#F5A623",
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const WEEKDAY_INITIALS = ["M", "T", "W", "T", "F", "S", "S"];
const SAMPLE_PATTERN = [0, 0, 1, 0, 0, 2, 0, 0, 0, 3, 0, 0, 0, 1, 0, 0, 4, 0, 0, 0, 2, 0, 0, 0, 0, 5, 0, 0, 0, 1];

const nf = new Intl.NumberFormat("en-US");
const f = (value) => {
  const rounded = Math.round(value * 10) / 10;
  return String(rounded);
};
const kt = (...values) =>
  values
    .map((value) => {
      const rounded = Math.round(value * 10000) / 10000;
      return String(rounded);
    })
    .join(";");

function isoDate(date) {
  return date.toISOString().slice(0, 10);
}

function shiftDate(date, days) {
  const shifted = new Date(`${date}T00:00:00Z`);
  shifted.setUTCDate(shifted.getUTCDate() + days);
  return isoDate(shifted);
}

function formatDate(date) {
  const [, month, day] = date.split("-").map(Number);
  return `${MONTHS[month - 1]} ${day}`;
}

function formatRange(days) {
  if (days.length === 0) return "—";
  return `${formatDate(days[0].date)} – ${formatDate(days[days.length - 1].date)}`;
}

function weekdayIndex(date) {
  return (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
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

/**
 * Conservative width estimate for the system font stack. It intentionally
 * over-estimates so the fit check fails before a real browser clips text.
 */
function textWidth(text, size, weight = 500, spacing = 0) {
  let units = 0;
  const value = String(text);
  for (const char of value) {
    if (char === " ") units += 0.28;
    else if ("iljI!|.,:;'".includes(char)) units += 0.28;
    else if (/[0-9]/.test(char)) units += 0.6;
    else if (/[A-Z]/.test(char)) units += 0.68;
    else if ("·".includes(char)) units += 0.38;
    else if ("–—−".includes(char)) units += 0.62;
    else if (char === "%") units += 0.78;
    else if (char === "/") units += 0.34;
    else if ("mwMW".includes(char)) units += 0.85;
    else units += 0.55;
  }
  const weightFactor = weight >= 600 ? 1.03 : 1;
  const gaps = Math.max(0, value.length - 1) * spacing;
  return units * size * weightFactor + gaps;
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
  const light = Math.max(a, b);
  const dark = Math.min(a, b);
  return (light + 0.05) / (dark + 0.05);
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

function sampleDays(count, mode) {
  const today = isoDate(new Date());
  const days = [];

  for (let index = 0; index < count; index += 1) {
    let value = 0;
    if (mode === "normal") value = SAMPLE_PATTERN[index % SAMPLE_PATTERN.length];
    if (mode === "zero") value = 0;
    if (mode === "single") value = index === count - 15 ? 1 : 0;
    if (mode === "spike") value = index === count - 9 ? 42 : 0;
    if (mode === "full") value = 2;
    if (mode === "ties") value = index === count - 21 || index === count - 7 ? 9 : 0;
    if (mode === "prevzero") value = index >= count - WINDOW_DAYS ? 1 + (index % 3) : 0;

    days.push({ date: shiftDate(today, index - (count - 1)), count: value });
  }

  if (mode === "equalweek") {
    const start = count - WEEKDAY_DAYS;
    const occurrences = Array(7).fill(0);
    for (let index = start; index < count; index += 1) {
      occurrences[weekdayIndex(days[index].date)] += 1;
    }
    const values = occurrences.map((total) => (total > 0 ? 156 / total : 0));
    for (let index = start; index < count; index += 1) {
      days[index].count = values[weekdayIndex(days[index].date)];
    }
  }

  return days;
}

async function fetchCalendar() {
  if (!TOKEN) throw new Error("GITHUB_TOKEN is required");

  const query = `query($login: String!) {
    user(login: $login) {
      contributionsCollection {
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
    body: JSON.stringify({ query, variables: { login: USERNAME } }),
  });

  if (!response.ok) {
    throw new Error(`GitHub API returned ${response.status} ${response.statusText}`);
  }

  const body = await response.json();
  if (body.errors?.length) {
    throw new Error(body.errors.map((error) => error.message).join("; "));
  }

  const weeks = body.data?.user?.contributionsCollection?.contributionCalendar?.weeks;
  if (!Array.isArray(weeks) || weeks.length === 0) {
    throw new Error("no contribution calendar returned");
  }

  return weeks.flatMap((week) =>
    week.contributionDays.map((day) => ({ date: day.date, count: day.contributionCount })),
  );
}

function gaussSmooth(series, sigma = SIGMA) {
  const radius = Math.ceil(3 * sigma);
  const weights = Array.from({ length: 2 * radius + 1 }, (_, k) =>
    Math.exp(-0.5 * ((k - radius) / sigma) ** 2),
  );

  return series.map((_, index) => {
    let numerator = 0;
    let denominator = 0;
    for (let k = -radius; k <= radius; k += 1) {
      const neighbour = index + k;
      if (neighbour < 0 || neighbour >= series.length) continue; // renormalise at the edges
      numerator += weights[k + radius] * series[neighbour];
      denominator += weights[k + radius];
    }
    return Math.max(0, numerator / denominator); // keep the trend non-negative
  });
}

function prepareWindow(allDays, count) {
  const sorted = allDays.slice().sort((a, b) => a.date.localeCompare(b.date));
  const values = sorted.map((day) => day.count);
  // Smooth the whole series first, then slice, so the window's left edge uses real history.
  const smoothed = gaussSmooth(values);
  const start = Math.max(0, sorted.length - count);
  const days = sorted.slice(start);
  const trend = smoothed.slice(start);

  return { days, trend, sorted, start };
}

function niceScale(maxValue) {
  const target = Math.max(5, maxValue);
  const power = 10 ** Math.floor(Math.log10(target / 5));
  const candidates = [1, 2, 5, 10].map((step) => step * power);
  const step = candidates.find((candidate) => target / candidate <= 6) ?? 10 * power;
  return { max: Math.ceil(target / step) * step, step };
}

function windowStats(days) {
  const total = days.reduce((sum, day) => sum + day.count, 0);
  const active = days.filter((day) => day.count > 0).length;
  let bestIndex = -1;
  let bestValue = 0;
  days.forEach((day, index) => {
    // Ties go to the most recent day.
    if (day.count > 0 && day.count >= bestValue) {
      bestValue = day.count;
      bestIndex = index;
    }
  });

  const best = bestIndex >= 0 ? days[bestIndex] : null;
  return {
    total,
    active,
    consistency: Math.round((active / Math.max(1, days.length)) * 100),
    bestValue,
    bestIndex,
    bestDate: best ? best.date : null,
    quiet: quietStretch(days),
    average: total / Math.max(1, days.length),
    activeAverage: active > 0 ? total / active : 0,
  };
}

function previousWindow(sorted, start, count) {
  return sorted.slice(Math.max(0, start - count), start);
}

function deltaInfo(current, previous) {
  if (previous === 0 && current === 0) return { label: "—", direction: 0 };
  if (previous === 0) return { label: "New activity", direction: 1 };
  const percent = Math.round(((current - previous) / previous) * 100);
  if (percent === 0) return { label: "0% vs prev 30", direction: 0 };
  return {
    label: `${percent > 0 ? "+" : "−"}${Math.abs(percent)}% vs prev 30`,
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

function quietStretch(days) {
  let longest = 0;
  let current = 0;
  for (const day of days) {
    if (day.count === 0) {
      current += 1;
      longest = Math.max(longest, current);
    } else {
      current = 0;
    }
  }
  return longest;
}

function weekdayTotals(days) {
  const totals = Array(7).fill(0);
  for (const day of days) totals[weekdayIndex(day.date)] += day.count;
  return totals;
}

function weekdaySummary(days) {
  const totals = weekdayTotals(days.slice(-WEEKDAY_DAYS));
  const max = Math.max(...totals);
  const min = Math.min(...totals);
  const equal = max === min;
  const empty = max === 0;
  const topIndex = equal ? -1 : totals.indexOf(max);
  const caption = empty
    ? "No activity in the last 90 days"
    : equal
      ? "Even across the week"
      : `Most active: ${WEEKDAY_NAMES[topIndex]}`;
  return { totals, topIndex, equal, empty, caption, max };
}

function monotonePath(points) {
  if (points.length === 0) return "";
  if (points.length === 1) {
    return `M ${f(PLOT.x0)} ${f(points[0].y)} L ${f(PLOT.x1)} ${f(points[0].y)}`;
  }

  const count = points.length;
  const dx = [];
  const slope = [];

  for (let index = 0; index < count - 1; index += 1) {
    dx[index] = points[index + 1].x - points[index].x;
    slope[index] = (points[index + 1].y - points[index].y) / dx[index];
  }

  const tangent = new Array(count);
  tangent[0] = slope[0];
  tangent[count - 1] = slope[count - 2];

  for (let index = 1; index < count - 1; index += 1) {
    if (slope[index - 1] * slope[index] <= 0) {
      tangent[index] = 0;
    } else {
      const w1 = 2 * dx[index] + dx[index - 1];
      const w2 = dx[index] + 2 * dx[index - 1];
      tangent[index] = (w1 + w2) / (w1 / slope[index - 1] + w2 / slope[index]);
    }
  }

  // Fritsch-Carlson limiter: keep every cubic segment monotone, so the
  // smoothed trend never overshoots below zero or above a neighbouring value.
  for (let index = 0; index < count - 1; index += 1) {
    if (slope[index] === 0) {
      tangent[index] = 0;
      tangent[index + 1] = 0;
    } else {
      const a = tangent[index] / slope[index];
      const b = tangent[index + 1] / slope[index];
      const length = Math.hypot(a, b);
      if (length > 3) {
        tangent[index] = (3 * slope[index] * a) / length;
        tangent[index + 1] = (3 * slope[index] * b) / length;
      }
    }
  }

  let path = `M ${f(points[0].x)} ${f(points[0].y)}`;
  for (let index = 0; index < count - 1; index += 1) {
    const x1 = points[index].x + dx[index] / 3;
    const y1 = points[index].y + (tangent[index] * dx[index]) / 3;
    const x2 = points[index + 1].x - dx[index] / 3;
    const y2 = points[index + 1].y - (tangent[index + 1] * dx[index]) / 3;
    path += ` C ${f(x1)} ${f(y1)} ${f(x2)} ${f(y2)} ${f(points[index + 1].x)} ${f(points[index + 1].y)}`;
  }
  return path;
}

function glintPath(size) {
  const inner = size * 0.13;
  return [
    `M 0 ${-size}`,
    `Q ${inner} ${-inner} ${size} 0`,
    `Q ${inner} ${inner} 0 ${size}`,
    `Q ${-inner} ${inner} ${-size} 0`,
    `Q ${-inner} ${-inner} 0 ${-size}`,
    "Z",
  ].join(" ");
}

function placePeakLabel(peakX, peakY, width, plot = PLOT) {
  const aboveY = peakY - 26;
  if (aboveY - 12 >= plot.y0) {
    const half = width / 2;
    return {
      x: Math.min(Math.max(peakX, plot.x0 + half), plot.x1 - half),
      y: aboveY,
      anchor: "middle",
      mode: "above",
    };
  }
  if (peakX + 20 + width <= plot.x1) {
    return { x: peakX + 20, y: peakY + 5, anchor: "start", mode: "side" };
  }
  return { x: peakX - 20, y: peakY + 5, anchor: "end", mode: "side-left" };
}

function starsSvg(seedText) {
  const random = mulberry32(hash(`${seedText}-stars`));
  const exclusions = [
    { x: 14, y: 8, w: 430, h: 38 },
    { x: 600, y: 8, w: 146, h: 38 },
    { x: 20, y: 54, w: 720, h: 92 },
    { x: 18, y: 338, w: 724, h: 28 },
    { x: 18, y: 364, w: 724, h: 22 },
    { x: 16, y: 390, w: 728, h: 106 },
  ];

  const blocked = (x, y, margin = 3) =>
    exclusions.some(
      (box) =>
        x >= box.x - margin &&
        x <= box.x + box.w + margin &&
        y >= box.y - margin &&
        y <= box.y + box.h + margin,
    );

  const tiny = [];
  let attempts = 0;
  while (tiny.length < 45 && attempts < 4000) {
    attempts += 1;
    const x = 4 + random() * (CANVAS.w - 8);
    const y = 4 + random() * (CANVAS.h - 8);
    if (blocked(x, y)) continue;
    const radius = 0.7 + random() * 1.2;
    const opacity = 0.2 + random() * 0.52;
    const group = tiny.length % 3;
    tiny.push(
      `<circle class="ag-star ag-tw-${group}" cx="${f(x)}" cy="${f(y)}" r="${f(radius)}" fill="${THEME.text}" fill-opacity="${f(opacity)}"/>`,
    );
  }

  const bright = [];
  attempts = 0;
  while (bright.length < 4 && attempts < 1000) {
    attempts += 1;
    const x = 10 + random() * (CANVAS.w - 20);
    const y = 10 + random() * (CANVAS.h - 20);
    if (blocked(x, y, 6)) continue;
    const size = 1.9 + random() * 0.7;
    bright.push(
      `<g opacity="0.6"><line x1="${f(x - size * 2.4)}" y1="${f(y)}" x2="${f(x + size * 2.4)}" y2="${f(y)}" stroke="${THEME.text}" stroke-width="0.6"/><line x1="${f(x)}" y1="${f(y - size * 2.4)}" x2="${f(x)}" y2="${f(y + size * 2.4)}" stroke="${THEME.text}" stroke-width="0.6"/><circle cx="${f(x)}" cy="${f(y)}" r="${f(size)}" fill="${THEME.cyan}"/></g>`,
    );
  }

  const constellations = [
    "M 10 150 L 5 205 L 16 250",
    "M 748 160 L 754 215 L 743 258",
    "M 12 430 L 6 462 L 18 486",
    "M 748 414 L 754 444 L 744 474",
  ];

  return {
    svg: [
      `<g fill="none" stroke="${THEME.blue}" stroke-opacity="0.12" stroke-width="0.8">${constellations.map((d) => `<path d="${d}"/>`).join("")}</g>`,
      ...tiny,
      ...bright,
    ].join("\n"),
    count: tiny.length + bright.length * 3 + constellations.length,
  };
}

function buildSvg(allDays, count = WINDOW_DAYS) {
  const { days, trend, sorted, start } = prepareWindow(allDays, count);
  if (days.length === 0) throw new Error("no days in the selected window");

  const stats = windowStats(days);
  const previous = previousWindow(sorted, start, count);
  const previousStats = windowStats(previous);
  const delta = deltaInfo(stats.total, previousStats.total);
  const week = bestWeek(days);
  const weekdays = weekdaySummary(sorted);
  const scale = niceScale(Math.max(stats.bestValue * 1.2, 5));

  const values = days.map((day) => day.count);
  const countDays = days.length;
  const X = (index) =>
    countDays === 1
      ? (PLOT.x0 + PLOT.x1) / 2
      : PLOT.x0 + (index / (countDays - 1)) * (PLOT.x1 - PLOT.x0);
  const Y = (value) => PLOT.y1 - (Math.min(value, scale.max) / scale.max) * (PLOT.y1 - PLOT.y0);

  const fitProblems = [];
  const fit = (text, size, weight, box, where, spacing = 0) => {
    const width = textWidth(text, size, weight, spacing);
    if (width > box + 0.5) fitProblems.push(`${where}: "${text}" is ${width.toFixed(0)} > ${box}`);
    return width;
  };

  const contrastPairs = [
    [THEME.sub, THEME.bg2, "muted on card"],
    [THEME.text, THEME.bg2, "primary on card"],
    [THEME.peak, THEME.bg1, "peak label on plot"],
  ];
  const contrastProblems = [];
  let minContrast = Infinity;
  for (const [foreground, background, label] of contrastPairs) {
    const ratio = contrastRatio(foreground, background);
    minContrast = Math.min(minContrast, ratio);
    if (ratio < 4.5) contrastProblems.push(`${label} ${ratio.toFixed(2)}:1 < 4.5:1`);
  }

  const headerWidth = fit(
    `CONTRIBUTION GRAPH · LAST ${countDays} DAYS`,
    TYPE.eyebrow,
    600,
    560,
    "eyebrow",
    1.8,
  );
  const rangeText = formatRange(days);
  const rangeWidth = fit(rangeText, TYPE.tick, 500, 150, "date range");
  if (24 + headerWidth + 24 > PLOT.x1 - rangeWidth) {
    fitProblems.push("eyebrow and date range overlap");
  }

  const weekdayCaptionWidth = fit(
    weekdays.caption,
    TYPE.insight,
    500,
    330,
    "weekday caption",
  );
  if (weekdayCaptionWidth > 330) {
    fitProblems.push("weekday caption exceeds its panel");
  }

  const tileData = [
    {
      label: "CONTRIBUTIONS",
      value: nf.format(stats.total),
      sub: delta.label,
      direction: delta.direction,
    },
    {
      label: "ACTIVE DAYS",
      value: `${stats.active} / ${countDays}`,
      sub: `${stats.consistency}% consistency`,
      direction: 0,
    },
    {
      label: "BEST DAY",
      value: nf.format(stats.bestValue),
      sub: stats.bestDate ? formatDate(stats.bestDate) : "no activity",
      direction: 0,
    },
    {
      label: "DAILY AVERAGE",
      value: stats.total === 0 ? "0" : String(Math.round(stats.average * 10) / 10),
      sub:
        stats.active > 0
          ? `${Math.round(stats.activeAverage * 10) / 10} per active day`
          : "no active days",
      direction: 0,
    },
  ];

  for (const [index, tile] of tileData.entries()) {
    fit(tile.label, TYPE.tileLabel, 600, 138, `tile ${index + 1} label`, 0.8);
    fit(tile.value, TYPE.tileValue, 700, 138, `tile ${index + 1} value`);
    fit(tile.sub, TYPE.tileSub, 500, tile.direction === 0 ? 138 : 126, `tile ${index + 1} sub`);
  }

  const legendText = "Stars: contributions per day · Comet trail: smoothed trend.";
  fit(legendText, TYPE.legend, 500, 712, "legend");

  const highlightLines = [
    week.startIndex >= 0 && week.sum > 0
      ? `Best week|${formatDate(days[week.startIndex].date)} – ${formatDate(days[week.endIndex].date)} · ${nf.format(week.sum)}`
      : "Best week|—",
    `Longest quiet stretch|${stats.quiet} day${stats.quiet === 1 ? "" : "s"}`,
    `Last 30 vs previous 30|${nf.format(stats.total)} vs ${nf.format(previousStats.total)}`,
  ];
  for (const line of highlightLines) {
    const [label, rest] = line.split("|");
    fit(`${label} · ${rest}`, TYPE.insight, 500, 354, "highlight line");
  }
  if (previousStats.total > 0 && previousStats.total < 10) {
    fit(
      `Small sample: previous 30 days had ${previousStats.total} contribution${previousStats.total === 1 ? "" : "s"}.`,
      TYPE.tick,
      500,
      354,
      "footnote",
    );
  }

  // Weekend bands sit behind everything else in the plot.
  const weekendBands = days
    .map((day, index) => {
      if (weekdayIndex(day.date) < 5) return "";
      const width = countDays > 1 ? ((PLOT.x1 - PLOT.x0) / (countDays - 1)) * 0.62 : 12;
      const x = Math.max(PLOT.x0, Math.min(PLOT.x1 - width, X(index) - width / 2));
      return `<rect x="${f(x)}" y="${PLOT.y0}" width="${f(width)}" height="${PLOT.y1 - PLOT.y0}" fill="${THEME.blue}" opacity="0.035"/>`;
    })
    .join("");

  const grid = [];
  for (let value = scale.step; value <= scale.max + 1e-9; value += scale.step) {
    const y = Y(value);
    grid.push(
      `<line x1="${PLOT.x0}" x2="${PLOT.x1}" y1="${f(y)}" y2="${f(y)}" stroke="${THEME.border}" stroke-dasharray="3 7"/>`,
      `<text x="${PLOT.x0 - 8}" y="${f(y + 4)}" text-anchor="end" class="ag-tick">${value}</text>`,
    );
    fit(String(value), TYPE.tick, 500, 34, "y tick");
  }

  const xTickIndices =
    countDays === 1
      ? [0]
      : [...new Set([0, Math.round((countDays - 1) / 4), Math.round((countDays - 1) / 2), Math.round((countDays - 1) * 0.75), countDays - 1])];
  const xTicks = xTickIndices
    .map((index) => {
      const label = index === countDays - 1 ? "Today" : formatDate(days[index].date);
      fit(label, TYPE.tick, 500, 90, "x tick");
      return `<line x1="${f(X(index))}" x2="${f(X(index))}" y1="${BASE}" y2="${BASE + 4}" stroke="${THEME.border}"/><text x="${f(X(index))}" y="358" text-anchor="middle" class="ag-tick">${label}</text>`;
    })
    .join("");

  const zeroDots = days
    .map((day, index) =>
      day.count === 0
        ? `<circle cx="${f(X(index))}" cy="${BASE - 2}" r="1.4" fill="${THEME.blue}" opacity="0.45"/>`
        : "",
    )
    .join("");

  const barMarkup = [];
  let tipCount = 0;
  days.forEach((day, index) => {
    if (day.count === 0) return;
    const height = Math.max(2, (day.count / scale.max) * (PLOT.y1 - PLOT.y0));
    const barStart = 0.06 + (index / Math.max(1, countDays - 1)) * 0.16;
    const barEnd = Math.min(0.28, barStart + 0.045);
    const isBest = index === stats.bestIndex;
    const tipStart = Math.min(0.985, barStart + 0.02);
    const tipEnd = Math.min(0.99, barEnd + 0.02);

    if (!isBest) {
      barMarkup.push(
        `<circle cx="0" cy="${f(-height)}" r="4.4" fill="url(#ag-tip)" opacity="1"><animate attributeName="opacity" dur="${CYCLE}s" repeatCount="indefinite" values="0;0;1;1;0;0" keyTimes="${kt(0, tipStart, tipEnd, 0.9, 0.96, 1)}"/></circle>`,
      );
      tipCount += 1;
    } else {
      barMarkup.push(
        `<path d="${glintPath(6.5)}" transform="translate(0,${f(-height)})" fill="${THEME.peak}" class="ag-glint" opacity="1"><animate attributeName="opacity" dur="${CYCLE}s" repeatCount="indefinite" values="0;0;1;1;0;0" keyTimes="${kt(0, tipStart, tipEnd, 0.9, 0.96, 1)}"/></path>`,
      );
      tipCount += 1;
    }

    barMarkup.unshift(
      `<g transform="translate(${f(X(index))},${BASE})"><g><animateTransform attributeName="transform" type="scale" dur="${CYCLE}s" repeatCount="indefinite" values="1 0;1 0;1 1;1 1;1 0;1 0" keyTimes="${kt(0, barStart, barEnd, 0.9, 0.96, 1)}"/><rect x="-3" y="${f(-height)}" width="6" height="${f(height)}" rx="2" fill="url(#ag-bar)" opacity="0.58"/></g></g>`,
    );
  });

  const chartStats = chartLayers();

  function chartLayers() {
    const trendValues = EXCLUDE_TODAY_FROM_TREND && trend.length > 1 ? trend.slice(0, -1) : trend;
    const linePoints = trendValues.map((value, index) => ({ x: X(index), y: Y(value) }));
    const linePath = linePoints.length > 0 ? monotonePath(linePoints) : "";
    const areaPath =
      linePoints.length > 0
        ? `${linePath} L ${f(linePoints[linePoints.length - 1].x)} ${f(BASE)} L ${f(linePoints[0].x)} ${f(BASE)} Z`
        : "";

    const lineDashTimes = kt(0, 0.12, 0.38, 0.9, 0.96, 1);
    const lineDashValues = "1;1;0;0;1;1";
    const fadeTimes = kt(0, 0.12, 0.14, 0.9, 0.96, 1);
    const fadeValues = "0;0;1;1;0;0";

    const area =
      areaPath === ""
        ? ""
        : `<path d="${areaPath}" fill="url(#ag-area)" opacity="1"><animate attributeName="opacity" dur="${CYCLE}s" repeatCount="indefinite" values="0;0;1;1;0;0" keyTimes="${kt(0, 0.12, 0.38, 0.9, 0.96, 1)}"/></path>`;

    const line =
      linePath === ""
        ? ""
        : `<g><animate attributeName="opacity" dur="${CYCLE}s" repeatCount="indefinite" values="${fadeValues}" keyTimes="${fadeTimes}"/><path d="${linePath}" fill="none" stroke="${THEME.cyan}" stroke-width="7" stroke-opacity="0.12" pathLength="1" stroke-dasharray="1" stroke-dashoffset="0"><animate attributeName="stroke-dashoffset" dur="${CYCLE}s" repeatCount="indefinite" values="${lineDashValues}" keyTimes="${lineDashTimes}"/></path><path id="ag-comet-line" d="${linePath}" fill="none" stroke="${THEME.cyan}" stroke-width="2.2" stroke-linecap="round" pathLength="1" stroke-dasharray="1" stroke-dashoffset="0"><animate attributeName="stroke-dashoffset" dur="${CYCLE}s" repeatCount="indefinite" values="${lineDashValues}" keyTimes="${lineDashTimes}"/></path></g>`;

    let head = "";
    if (linePoints.length > 0) {
      const last = linePoints[linePoints.length - 1];
      const times = [0, 0.12];
      const positions = [linePoints[0], linePoints[0]];
      for (let index = 1; index < linePoints.length; index += 1) {
        times.push(0.12 + (index / Math.max(1, linePoints.length - 1)) * 0.26);
        positions.push(linePoints[index]);
      }
      times.push(0.9, 0.96, 1);
      positions.push(last, last, last);
      const transformValues = positions.map((point) => `${f(point.x)} ${f(point.y)}`).join(";");
      head = `<g opacity="1"><animate attributeName="opacity" dur="${CYCLE}s" repeatCount="indefinite" values="${fadeValues}" keyTimes="${fadeTimes}"/><g transform="translate(${f(last.x)},${f(last.y)})"><animateTransform attributeName="transform" type="translate" dur="${CYCLE}s" repeatCount="indefinite" values="${transformValues}" keyTimes="${kt(...times)}"/><circle r="6.5" fill="${THEME.cyan}" opacity="0.2"/><circle r="3" fill="${THEME.cyan}"/></g></g>`;
    }

    return { area, line, head, linePath };
  }

  const peak =
    stats.total === 0
      ? ""
      : (() => {
          const peakX = X(stats.bestIndex);
          const peakY = Y(stats.bestValue);
          const label = `Best · ${formatDate(stats.bestDate)} · ${stats.bestValue}`;
          const labelWidth = textWidth(label, TYPE.tick, 600);
          const placement = placePeakLabel(peakX, peakY, labelWidth);
          if (placement.y < PLOT.y0 || placement.y > PLOT.y1 + 16) {
            fitProblems.push("peak label escapes the plot");
          }
          return `<g opacity="1"><animate attributeName="opacity" dur="${CYCLE}s" repeatCount="indefinite" values="0;0;1;1;0;0" keyTimes="${kt(0, 0.38, 0.46, 0.9, 0.96, 1)}"/><g transform="translate(${f(peakX)},${f(peakY)})"><ellipse cx="0" cy="0" rx="15" ry="5.5" transform="rotate(-28)" fill="none" stroke="${THEME.violet}" stroke-opacity="0.38" stroke-width="0.9"/><ellipse cx="0" cy="0" rx="15" ry="5.5" transform="rotate(32)" fill="none" stroke="${THEME.violet}" stroke-opacity="0.2" stroke-width="0.9"/><circle cx="0" cy="0" r="9" fill="${THEME.violet}" opacity="0.14"/><circle cx="0" cy="0" r="4.2" fill="${THEME.violet}"/><circle cx="0" cy="0" r="5" fill="none" stroke="${THEME.violet}" stroke-width="1.2" opacity="0.7"><animate attributeName="r" values="5;26" dur="4s" repeatCount="indefinite"/><animate attributeName="opacity" values="0.7;0" dur="4s" repeatCount="indefinite"/></circle></g><text x="${f(placement.x)}" y="${f(placement.y)}" text-anchor="${placement.anchor}" class="ag-peak">${label}</text></g>`;
        })();

  const emptyNote =
    stats.total === 0
      ? `<text x="${(PLOT.x0 + PLOT.x1) / 2}" y="252" text-anchor="middle" class="ag-note" opacity="1">No contributions in this window<animate attributeName="opacity" dur="${CYCLE}s" repeatCount="indefinite" values="0;0;1;1;0;0" keyTimes="${kt(0, 0.12, 0.2, 0.9, 0.96, 1)}"/></text>`
      : "";

  const starField = starsSvg(`${days[0].date}-${days[countDays - 1].date}-${stats.total}`);

  const tileMarkup = tileData
    .map((tile, index) => {
      const x = TILE_X[index];
      const start = 0.03 + index * 0.018;
      const end = start + 0.06;
      const triangle =
        tile.direction === 0
          ? ""
          : `<path d="${tile.direction > 0 ? "M0 6 L4.5 0 L9 6 Z" : "M0 0 L4.5 6 L9 0 Z"}" transform="translate(${x + 14},${TILE.y + 64})" fill="${tile.direction > 0 ? THEME.cyan : THEME.amber}" opacity="0.9"/>`;
      const subX = x + 14 + (tile.direction === 0 ? 0 : 12);
      return `<g opacity="1"><animate attributeName="opacity" dur="${CYCLE}s" repeatCount="indefinite" values="0;0;1;1;0;0" keyTimes="${kt(0, start, end, 0.9, 0.96, 1)}"/><rect x="${x}" y="${TILE.y}" width="${TILE.w}" height="${TILE.h}" rx="10" fill="${THEME.bg2}" stroke="${THEME.border}"/><text x="${x + 14}" y="${TILE.y + 24}" class="ag-tile-label">${tile.label}</text><text x="${x + 14}" y="${TILE.y + 52}" class="ag-tile-value">${tile.value}</text>${triangle}<text x="${subX}" y="${TILE.y + 70}" class="ag-tile-sub">${tile.sub}</text></g>`;
    })
    .join("");

  const weekdaySlot = (358 - 24) / 7;
  const weekdayBars = weekdays.totals
    .map((total, index) => {
      const center = 24 + weekdaySlot * (index + 0.5);
      const height = weekdays.max > 0 ? Math.max(2, (total / weekdays.max) * 26) : 2;
      const start = 0.3 + index * 0.01;
      const end = start + 0.04;
      const isTop = weekdays.topIndex === index;
      const fill = isTop ? THEME.violet : THEME.blue;
      const opacity = isTop ? 0.9 : 0.35;
      const cls = isTop ? ' class="ag-weekday-top"' : "";
      return `<g transform="translate(${f(center)},452)"><g><animateTransform attributeName="transform" type="scale" dur="${CYCLE}s" repeatCount="indefinite" values="1 0;1 0;1 1;1 1;1 0;1 0" keyTimes="${kt(0, start, end, 0.9, 0.96, 1)}"/><rect${cls} x="-9" y="${f(-height)}" width="18" height="${f(height)}" rx="3" fill="${fill}" opacity="${opacity}"/></g><circle cx="0" cy="${f(-height)}" r="1.8" fill="${isTop ? THEME.violet : THEME.cyan}" opacity="1"><animate attributeName="opacity" dur="${CYCLE}s" repeatCount="indefinite" values="0;0;1;1;0;0" keyTimes="${kt(0, Math.min(0.985, start + 0.02), Math.min(0.99, end + 0.02), 0.9, 0.96, 1)}"/></circle></g>`;
    })
    .join("");

  const weekdayLabels = WEEKDAY_INITIALS.map(
    (letter, index) =>
      `<text x="${f(24 + weekdaySlot * (index + 0.5))}" y="468" text-anchor="middle" class="ag-tick">${letter}</text>`,
  ).join("");

  const highlightMarkup = highlightLines
    .map((line, index) => {
      const [label, rest] = line.split("|");
      return `<text x="382" y="${422 + index * 22}" class="ag-insight"><tspan fill="${THEME.sub}">${label}</tspan> · ${rest}</text>`;
    })
    .join("");

  const footnote =
    previousStats.total > 0 && previousStats.total < 10
      ? `<text x="382" y="486" class="ag-tick">Small sample: previous 30 days had ${previousStats.total} contribution${previousStats.total === 1 ? "" : "s"}.</text>`
      : "";

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${CANVAS.w} ${CANVAS.h}" width="${CANVAS.w}" height="${CANVAS.h}" role="img"><title>Contribution activity for ${USERNAME}</title><desc>Last ${countDays} days of contributions with four statistics, a comet-trail trend, a 90-day weekday pattern and highlights.${EXCLUDE_TODAY_FROM_TREND ? " The trend ends yesterday." : ""}</desc>
<style>.ag-text{font-family:'Segoe UI',-apple-system,BlinkMacSystemFont,'Helvetica Neue',Arial,sans-serif}.ag-eyebrow{font-size:${TYPE.eyebrow}px;font-weight:600;fill:${THEME.sub};letter-spacing:1.8px}.ag-range{font-size:${TYPE.tick}px;font-weight:500;fill:${THEME.sub}}.ag-tile-label{font-size:${TYPE.tileLabel}px;font-weight:600;fill:${THEME.sub};letter-spacing:.8px}.ag-tile-value{font-size:${TYPE.tileValue}px;font-weight:700;fill:${THEME.text};font-variant-numeric:tabular-nums}.ag-tile-sub{font-size:${TYPE.tileSub}px;font-weight:500;fill:${THEME.sub};font-variant-numeric:tabular-nums}.ag-tick{font-size:${TYPE.tick}px;font-weight:500;fill:${THEME.sub};font-variant-numeric:tabular-nums}.ag-legend{font-size:${TYPE.legend}px;font-weight:500;fill:${THEME.sub}}.ag-insight{font-size:${TYPE.insight}px;font-weight:500;fill:${THEME.text}}.ag-insight-label{font-size:${TYPE.tileLabel}px;font-weight:600;fill:${THEME.sub};letter-spacing:1.2px}.ag-peak{font-size:${TYPE.tick}px;font-weight:600;fill:${THEME.peak}}.ag-note{font-size:15px;font-weight:500;fill:${THEME.text}}.ag-star{animation:ag-tw-a 4.2s ease-in-out infinite alternate}.ag-tw-0{animation-name:ag-tw-a;animation-duration:3.8s}.ag-tw-1{animation-name:ag-tw-b;animation-duration:4.6s}.ag-tw-2{animation-name:ag-tw-c;animation-duration:5.4s}.ag-glint{animation:ag-shimmer 2.8s ease-in-out infinite alternate}@keyframes ag-tw-a{from{fill-opacity:.12}to{fill-opacity:.72}}@keyframes ag-tw-b{from{fill-opacity:.5}to{fill-opacity:.14}}@keyframes ag-tw-c{from{fill-opacity:.2}to{fill-opacity:.62}}@keyframes ag-shimmer{from{fill-opacity:.55}to{fill-opacity:1}}</style>
<defs><linearGradient id="ag-bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${THEME.bg1}"/><stop offset="1" stop-color="${THEME.bg2}"/></linearGradient><linearGradient id="ag-border" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${THEME.blue}" stop-opacity="0.5"/><stop offset="1" stop-color="${THEME.violet}" stop-opacity="0.5"/></linearGradient><linearGradient id="ag-bar" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="${THEME.blue}"/><stop offset="1" stop-color="${THEME.cyan}"/></linearGradient><linearGradient id="ag-area" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${THEME.blue}" stop-opacity="0.34"/><stop offset="0.55" stop-color="${THEME.violet}" stop-opacity="0.16"/><stop offset="1" stop-color="${THEME.violet}" stop-opacity="0"/></linearGradient><radialGradient id="ag-tip"><stop offset="0" stop-color="${THEME.cyan}" stop-opacity="1"/><stop offset="0.45" stop-color="${THEME.cyan}" stop-opacity="0.55"/><stop offset="1" stop-color="${THEME.cyan}" stop-opacity="0"/></radialGradient><radialGradient id="ag-neb-blue"><stop offset="0" stop-color="#3984FF" stop-opacity="0.22"/><stop offset="1" stop-color="#3984FF" stop-opacity="0"/></radialGradient><radialGradient id="ag-neb-violet"><stop offset="0" stop-color="${THEME.violet}" stop-opacity="0.18"/><stop offset="1" stop-color="${THEME.violet}" stop-opacity="0"/></radialGradient><radialGradient id="ag-neb-cyan"><stop offset="0" stop-color="${THEME.cyan}" stop-opacity="0.14"/><stop offset="1" stop-color="${THEME.cyan}" stop-opacity="0"/></radialGradient></defs>
<rect x="0.5" y="0.5" width="${CANVAS.w - 1}" height="${CANVAS.h - 1}" rx="18" fill="url(#ag-bg)"/>
<g><ellipse cx="180" cy="300" rx="260" ry="140" fill="url(#ag-neb-blue)"/><ellipse cx="610" cy="112" rx="230" ry="130" fill="url(#ag-neb-violet)"/><ellipse cx="690" cy="330" rx="180" ry="100" fill="url(#ag-neb-cyan)"/></g>
${starField.svg}
<rect x="0.5" y="0.5" width="${CANVAS.w - 1}" height="${CANVAS.h - 1}" rx="18" fill="none" stroke="url(#ag-border)" stroke-width="1"/>
<g class="ag-text">
<g opacity="1"><animate attributeName="opacity" dur="${CYCLE}s" repeatCount="indefinite" values="0;0;1;1;0;0" keyTimes="${kt(0, 0, 0.05, 0.9, 0.96, 1)}"/><text x="24" y="32" class="ag-eyebrow">CONTRIBUTION GRAPH · LAST ${countDays} DAYS</text><text x="${PLOT.x1}" y="32" text-anchor="end" class="ag-range">${rangeText}</text></g>
${tileMarkup}
<g opacity="1"><animate attributeName="opacity" dur="${CYCLE}s" repeatCount="indefinite" values="0;0;1;1;0;0" keyTimes="${kt(0, 0.02, 0.08, 0.9, 0.96, 1)}"/>${weekendBands}${grid.join("")}<line x1="${PLOT.x0}" x2="${PLOT.x1}" y1="${BASE}" y2="${BASE}" stroke="${THEME.border}"/>${xTicks}${zeroDots}</g>
${chartStats.area}${barMarkup.join("")}${chartStats.line}${chartStats.head}${peak}${emptyNote}
<text x="24" y="380" class="ag-legend" opacity="1">${legendText}<animate attributeName="opacity" dur="${CYCLE}s" repeatCount="indefinite" values="0;0;1;1;0;0" keyTimes="${kt(0, 0.26, 0.34, 0.9, 0.96, 1)}"/></text>
<g opacity="1"><animate attributeName="opacity" dur="${CYCLE}s" repeatCount="indefinite" values="0;0;1;1;0;0" keyTimes="${kt(0, 0.3, 0.36, 0.9, 0.96, 1)}"/><text x="24" y="402" class="ag-insight-label">WEEKDAY PATTERN · 90 DAYS</text><text x="382" y="402" class="ag-insight-label">HIGHLIGHTS</text><line x1="24" x2="358" y1="452" y2="452" stroke="${THEME.border}" opacity="0.6"/>${weekdayBars}${weekdayLabels}<text x="24" y="486" class="ag-insight">${weekdays.caption}</text></g>
<g opacity="1"><animate attributeName="opacity" dur="${CYCLE}s" repeatCount="indefinite" values="0;0;1;1;0;0" keyTimes="${kt(0, 0.36, 0.48, 0.9, 0.96, 1)}"/>${highlightMarkup}${footnote}</g>
</g>
</svg>
`.replace(/[ \t]+$/gm, "");

  const problems = [...fitProblems, ...contrastProblems];
  if (peak.includes("NaN")) problems.push("peak contains NaN");
  if (/NaN|undefined|Infinity/.test(svg)) problems.push("non-finite value in SVG");
  if (/<script|foreignObject|<filter|mix-blend-mode|<image|@import/i.test(svg)) {
    problems.push("unsafe or unsupported SVG feature");
  }
  if (svg.length > 80 * 1024) problems.push(`SVG is ${svg.length} bytes, over 80 KB`);
  const barCount = values.filter((value) => value > 0).length;
  const decorations = starField.count + barCount * 2 + weekdays.totals.length + 4;
  if (decorations > 150) problems.push(`${decorations} decorative elements, over 150`);

  try {
    checkXmlStructure(svg);
  } catch (error) {
    problems.push(error.message);
  }

  if (problems.length > 0) {
    throw new Error(`checks failed: ${problems.join("; ")}`);
  }

  return {
    svg,
    stats: {
      ...stats,
      previousTotal: previousStats.total,
      delta: delta.label,
      week,
      weekdays,
      yMax: scale.max,
      minContrast,
      decorations,
      size: svg.length,
      range: rangeText,
    },
  };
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

function series(counts) {
  const today = isoDate(new Date());
  return counts.map((count, index) => ({
    date: shiftDate(today, index - (counts.length - 1)),
    count,
  }));
}

async function runTests() {
  const results = [];
  const record = (name, fn) => {
    try {
      const detail = fn();
      results.push({ name, pass: true, detail });
    } catch (error) {
      results.push({ name, pass: false, detail: error.message });
    }
  };

  record("all zeros", () => {
    const allDays = series(Array(60).fill(0));
    const { svg, stats } = buildSvg(allDays);
    assertTest(stats.total === 0, "expected total 0");
    assertTest(stats.quiet === 30, `quiet ${stats.quiet}, expected 30`);
    assertTest(stats.consistency === 0, "expected consistency 0");
    assertTest(svg.includes("No contributions in this window"), "missing empty note");
    assertTest(svg.includes("No activity in the last 90 days"), "missing empty weekday caption");
    assertTest(!svg.includes("ag-weekday-top"), "weekday should not be highlighted");
    return "0 tiles, empty note, no weekday highlight";
  });

  record("one active day", () => {
    const counts = Array(30).fill(0);
    counts[12] = 4;
    const allDays = series([...Array(30).fill(0), ...counts]);
    const { stats } = buildSvg(allDays);
    assertTest(stats.bestValue === 4, `best ${stats.bestValue}`);
    assertTest(stats.bestIndex === 12, `best index ${stats.bestIndex}`);
    assertTest(stats.quiet === 17, `quiet ${stats.quiet}, expected 17`);
    return "best day and 17-day quiet stretch";
  });

  record("tie for best day", () => {
    const counts = Array(30).fill(0);
    counts[5] = 4;
    counts[20] = 4;
    const allDays = series([...Array(30).fill(0), ...counts]);
    const { stats } = buildSvg(allDays);
    assertTest(stats.bestIndex === 20, `best index ${stats.bestIndex}, expected 20`);
    return "most recent day wins";
  });

  record("previous window is 0", () => {
    const counts = Array(30).fill(1);
    const allDays = series([...Array(30).fill(0), ...counts]);
    const { svg, stats } = buildSvg(allDays);
    assertTest(stats.delta === "New activity", `delta "${stats.delta}"`);
    assertTest(!/NaN|Infinity/.test(svg), "division by zero leaked into the SVG");
    return "New activity, no division by zero";
  });

  record("every day active", () => {
    const allDays = series(Array(60).fill(1));
    const { stats } = buildSvg(allDays);
    assertTest(stats.quiet === 0, `quiet ${stats.quiet}, expected 0`);
    assertTest(stats.consistency === 100, `consistency ${stats.consistency}%`);
    assertTest(stats.activeAverage === 1, `active average ${stats.activeAverage}`);
    return "quiet 0, consistency 100%";
  });

  record("peak label at the plot top", () => {
    const placement = placePeakLabel(400, PLOT.y0 + 2, 150);
    assertTest(placement.mode.startsWith("side"), `mode ${placement.mode}`);
    assertTest(placement.y > PLOT.y0, "label did not move beside the marker");
    return "moved beside the marker";
  });

  record("equal weekday totals", () => {
    const allDays = series(Array(84).fill(1));
    const weekdays = weekdaySummary(allDays);
    assertTest(weekdays.equal, "expected equal weekday totals");
    assertTest(weekdays.caption === "Even across the week", `caption "${weekdays.caption}"`);
    assertTest(weekdays.topIndex === -1, "equal week should not highlight a day");
    return "Even across the week";
  });

  record("window total fits the year", () => {
    const allDays = series([...Array(90).fill(0), ...Array(30).fill(2)]);
    allDays[10].count = 1;
    const yearTotal = allDays.reduce((sum, day) => sum + day.count, 0);
    const { stats } = buildSvg(allDays);
    assertTest(stats.total <= yearTotal, `${stats.total} > ${yearTotal}`);
    return `${stats.total} ≤ ${yearTotal}`;
  });

  record("samples build and pass checks", () => {
    const modes = ["normal", "zero", "single", "spike", "full", "ties", "prevzero", "equalweek"];
    let largest = 0;
    for (const mode of modes) {
      const { stats } = buildSvg(sampleDays(WINDOW_DAYS + SAMPLE_CONTEXT_DAYS, mode));
      largest = Math.max(largest, stats.size);
    }
    assertTest(largest < 80 * 1024, `largest sample ${largest} bytes`);
    return `${modes.length} samples, max ${(largest / 1024).toFixed(1)} KB`;
  });

  record("fits, contrast, xml and size", () => {
    const { stats } = buildSvg(sampleDays(WINDOW_DAYS + SAMPLE_CONTEXT_DAYS, "normal"));
    assertTest(stats.minContrast >= 4.5, `contrast ${stats.minContrast.toFixed(2)}:1`);
    assertTest(stats.size < 80 * 1024, `size ${stats.size}`);
    assertTest(stats.decorations <= 150, `decorations ${stats.decorations}`);
    return `minimum ${stats.minContrast.toFixed(2)}:1, ${(stats.size / 1024).toFixed(1)} KB, ${stats.decorations} decorations`;
  });

  record("all zeros smoothing", () => {
    const smoothed = gaussSmooth(Array(30).fill(0));
    assertTest(smoothed.every((value) => value === 0), "expected every value to be 0");
    return "all 0";
  });

  record("constant 3", () => {
    const smoothed = gaussSmooth(Array(30).fill(3));
    assertTest(
      smoothed.every((value) => Math.abs(value - 3) < 1e-9),
      "expected every value to be 3, including the edges",
    );
    return "3 everywhere";
  });

  record("single spike 29", () => {
    const values = Array(30).fill(0);
    const spike = 15;
    values[spike] = 29;
    const smoothed = gaussSmooth(values);
    const peak = Math.max(...smoothed);
    const peakIndex = smoothed.indexOf(peak);
    assertTest(peakIndex === spike, `peak at ${peakIndex}, expected ${spike}`);
    assertTest(Math.abs(peak - 7.7) < 0.1, `peak ${peak.toFixed(3)}, expected ~7.7`);
    for (let k = 1; k <= 5; k += 1) {
      assertTest(
        Math.abs(smoothed[spike - k] - smoothed[spike + k]) < 1e-9,
        `not symmetric at ±${k}`,
      );
    }
    return `peak ${peak.toFixed(2)} on the spike day`;
  });

  record("mass in the interior", () => {
    const values = Array(120)
      .fill(0)
      .map((_, index) => (index * 7) % 5);
    const smoothed = gaussSmooth(values);
    const rawMass = values.slice(20, -20).reduce((sum, value) => sum + value, 0);
    const smoothMass = smoothed.slice(20, -20).reduce((sum, value) => sum + value, 0);
    assertTest(
      Math.abs(smoothMass - rawMass) <= rawMass * 0.01,
      `smoothed mass ${smoothMass.toFixed(2)} vs raw ${rawMass}`,
    );
    return `${smoothMass.toFixed(2)} ≈ ${rawMass}`;
  });

  record("real-data fixture", () => {
    const values = Array(30).fill(0);
    values[10] = 4; // the isolated bar that used to create a shelf
    values[21] = 13;
    values[22] = 3;
    values[23] = 29; // the spike
    values[24] = 6;
    values[25] = 8;
    values[26] = 4;
    values[27] = 3;
    values[28] = 5;
    const smoothed = gaussSmooth(values);
    const peak = Math.max(...smoothed);
    const peakIndex = smoothed.indexOf(peak);
    assertTest(peakIndex === 23, `peak at ${peakIndex}, expected 23`);
    assertTest(
      smoothed[10] > smoothed[16] * 2,
      `the isolated day is still a shelf (${smoothed[10].toFixed(2)} vs ${smoothed[16].toFixed(2)})`,
    );
    return `peak on the spike day; isolated day ${smoothed[10].toFixed(2)} vs ${smoothed[16].toFixed(2)}`;
  });

  if (!TOKEN) {
    results.push({ name: "real data", pass: true, detail: "skipped (no GITHUB_TOKEN)" });
  } else {
    try {
      const allDays = await fetchCalendar();
      const { days, trend } = prepareWindow(allDays, WINDOW_DAYS);
      const values = days.map((day) => day.count);
      const rawPeak = Math.max(...values);
      const rawPeakIndex = values.indexOf(rawPeak);
      const trendPeak = Math.max(...trend);
      const trendPeakIndex = trend.indexOf(trendPeak);
      assertTest(
        trendPeakIndex === rawPeakIndex,
        `trend peak ${days[trendPeakIndex].date} != raw peak ${days[rawPeakIndex].date}`,
      );
      const { stats } = buildSvg(allDays);
      const yearTotal = allDays.reduce((sum, day) => sum + day.count, 0);
      assertTest(
        stats.total <= yearTotal,
        `window ${stats.total} exceeds year ${yearTotal}`,
      );
      results.push({
        name: "real data",
        pass: true,
        detail: `peak ${days[trendPeakIndex].date} (${trendPeak.toFixed(2)}); window ${stats.total} ≤ year ${yearTotal}`,
      });
    } catch (error) {
      results.push({ name: "real data", pass: false, detail: error.message });
    }
  }

  for (const result of results) {
    console.log(
      `${result.pass ? "PASS" : "FAIL"}  ${result.name}${result.detail ? ` — ${result.detail}` : ""}`,
    );
  }

  if (results.some((result) => !result.pass)) {
    process.exitCode = 1;
  }
}

async function main() {
  if (TEST_MODE) {
    await runTests();
    return;
  }

  const allDays = SAMPLE_ARG
    ? sampleDays(WINDOW_DAYS + SAMPLE_CONTEXT_DAYS, SAMPLE_MODE)
    : await fetchCalendar();

  if (allDays.length === 0) throw new Error("no days in the calendar");

  const { svg, stats } = buildSvg(allDays, WINDOW_DAYS);
  writeIfChanged(OUT_FILE, svg);

  console.log(
    `activity graph: ${stats.total} contributions, ${stats.active} active days, ` +
      `best ${stats.bestValue}${stats.bestDate ? ` on ${formatDate(stats.bestDate)}` : ""}, ` +
      `${stats.decorations} decorative elements, ${stats.minContrast.toFixed(2)}:1 minimum contrast`,
  );
}

main().catch((error) => {
  console.error(`activity graph: ${error.message}`);
  process.exit(1);
});
