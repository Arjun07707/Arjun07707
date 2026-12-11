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
const COMET = true;

// cgraphu.md: only the best-day marker animates. BEST_FX is the kill switch,
// and BEST_STYLE picks the atom (default) or the eight-ray star.
const BEST_FX = process.env.BEST_FX !== "false";
const BEST_STYLE = process.env.BEST_STYLE === "star" ? "star" : "atom";

const BEST = {
  haloR: 22,
  ringRx: 16,
  ringRy: 6,
  electronR: 1.8,
  orbitR: 15,
  flareHalf: 14,
  nucleusR: 5.5,
  highlightR: 2,
  footprint: 22,
  clearance: 8,
  pulseWidth: 3,
  pulseDash: 0.2,
  pulseGap: 2,
  pulseStart: 0.2,
  pulseEnd: -1,
  pulseClimb: 0.55,
  haloCycle: 7,
  flareCycle: 7,
  pulseCycle: 7,
  ringCycle: 9,
  orbitCycle: 8,
  rayCycle: 30,
};

const BEST_CLASSES = [
  "gr-best-halo",
  "gr-best-flare",
  "gr-best-climb",
  "gr-best-ring",
  "gr-best-orbit",
  "gr-best-rays",
];

// Layout grid from cgraph.md. Every value is a constant so the guards and the
// renderer cannot drift apart.
const CANVAS = { w: 760, h: 560, pad: 24 };
const PLOT = { x0: 72, x1: 736, y0: 200, y1: 336 };
const BASE = PLOT.y1;
const TILE = { x: 24, y: 56, w: 169, h: 88, gap: 12, pad: 14 };
const TILE_X = Array.from({ length: 4 }, (_, index) => TILE.x + index * (TILE.w + TILE.gap));
const HEADER_Y = 36;
const TILE_LABEL_Y = 80;
const TILE_VALUE_Y = 114;
const TILE_SUB_Y = 136;
const PEAK_Y = 192;
const X_LABEL_Y = 364;
const LEGEND_Y = 396;
const DIVIDER_Y = 412;
const INSIGHT_HEADING_Y = 438;
const WEEKDAY_CAPTION_Y = 464;
const WEEKDAY_BASE = 514;
const WEEKDAY_BAR_MAX = 36;
const WEEKDAY_LABEL_Y = 536;
const HIGHLIGHT_ROWS = [472, 504, 536];
const WEEKDAY_PANEL = { x0: 24, x1: 348 };
const HIGHLIGHT_PANEL = { x0: 388, x1: 736 };
const CONTENT_MIN = 24;
const CONTENT_MAX = 736;

const TYPE = {
  eyebrow: 15,
  tileLabel: 14,
  tileValue: 32,
  tileSub: 15,
  tick: 15,
  legend: 15,
  peak: 15,
  insightHeading: 14,
  insightLabel: 15,
  insightValue: 16,
  caption: 16,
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

const NEBULA_OPACITY = { blue: 0.18, violet: 0.16, cyan: 0.12 };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const WEEKDAY_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const SAMPLE_PATTERN = [0, 0, 1, 0, 0, 2, 0, 0, 0, 3, 0, 0, 0, 1, 0, 0, 4, 0, 0, 0, 2, 0, 0, 0, 0, 5, 0, 0, 0, 1];

const nf = new Intl.NumberFormat("en-US");
const f = (value) => {
  const rounded = Math.round(value * 10) / 10;
  return String(rounded);
};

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

function formatWeekRange(start, end) {
  const [startYear, startMonth] = start.split("-").map(Number);
  const [endYear, endMonth, endDay] = end.split("-").map(Number);
  if (startYear === endYear && startMonth === endMonth) {
    return `${formatDate(start)}–${endDay}`;
  }
  return `${formatDate(start)} – ${formatDate(end)}`;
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
 * cgraphu.md's deliberate over-estimate: chars * size * 0.55, plus tracking.
 * A few glyphs are wider, but the card's padding absorbs that.
 */
function estimateTextWidth(text, size, spacing = 0) {
  const chars = [...String(text)].length;
  return chars * size * 0.55 + Math.max(0, chars - 1) * spacing;
}

function escapeXml(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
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

/**
 * cgraphu.md animation guard: only the best-day marker may carry CSS
 * animation, every @keyframes name is namespaced gr-best-, and the
 * reduced-motion block stops every moving part. The comet's two SMIL
 * elements are checked separately.
 */
function checkBestFx(svg, options, problems) {
  const { hasMarker, active, style } = options;
  const animated =
    style === "star"
      ? ["gr-best-halo", "gr-best-flare", "gr-best-climb", "gr-best-rays"]
      : ["gr-best-halo", "gr-best-flare", "gr-best-climb", "gr-best-ring", "gr-best-orbit"];
  const keyframes = [...svg.matchAll(/@keyframes\s+([A-Za-z0-9_-]+)\s*\{/g)].map(
    (match) => match[1],
  );
  const animationRules = [
    ...svg.matchAll(/([^{}]+)\{([^{}]*\banimation\s*:[^{}]*)\}/g),
  ].map((match) => ({ selector: match[1].trim(), body: match[2] }));

  if (hasMarker !== svg.includes('id="gr-best"')) {
    problems.push(hasMarker ? "missing #gr-best" : "unexpected #gr-best");
  }
  if (!active) {
    if (keyframes.length > 0) problems.push("static build contains @keyframes");
    if (animationRules.length > 0) problems.push("static build contains CSS animation rules");
    if (svg.includes('class="gr-best-climb"')) {
      problems.push("static build contains the stem pulse");
    }
    return;
  }

  if (keyframes.length === 0) problems.push("animated marker has no @keyframes");
  for (const name of keyframes) {
    if (!name.startsWith("gr-best-")) {
      problems.push(`@keyframes ${name} is not namespaced gr-best-`);
    }
  }

  const allowed = new Set([...animated, "r2", "r3"]);
  for (const rule of animationRules) {
    const classes = [...rule.selector.matchAll(/\.([A-Za-z0-9_-]+)/g)].map(
      (match) => match[1],
    );
    if (classes.length === 0) {
      problems.push(`animation on a non-class selector: ${rule.selector}`);
    }
    for (const name of classes) {
      if (!allowed.has(name)) problems.push(`animation on .${name} is not allowed`);
    }
  }

  const moving = animationRules.filter((rule) => !/animation\s*:\s*none/.test(rule.body));
  for (const name of animated) {
    const present = moving.some((rule) =>
      rule.selector.split(",").some((part) => part.includes(`.${name}`)),
    );
    if (!present) problems.push(`.${name} has no animation`);
  }

  for (const match of svg.matchAll(/animation\s*:\s*(?!none\b)([A-Za-z0-9_-]+)/g)) {
    if (!keyframes.includes(match[1])) {
      problems.push(`animation ${match[1]} has no @keyframes`);
    }
  }

  const reduced = svg.match(
    /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{([\s\S]*?)\}\s*(?=@keyframes|<\/style>)/,
  );
  if (!reduced) {
    problems.push("missing reduced-motion block");
  } else {
    if (!/animation\s*:\s*none/.test(reduced[1])) {
      problems.push("reduced-motion block does not stop animations");
    }
    for (const name of animated) {
      if (!reduced[1].includes(`.${name}`)) {
        problems.push(`reduced-motion block does not disable .${name}`);
      }
    }
  }
}

function sampleDays(count, mode) {
  const today = isoDate(new Date());
  const days = [];

  for (let index = 0; index < count; index += 1) {
    let value = 0;
    if (mode === "normal") value = SAMPLE_PATTERN[index % SAMPLE_PATTERN.length];
    if (mode === "zero") value = 0;
    if (mode === "single") value = index === count - 15 ? 1 : 0;
    if (mode === "edge") value = index === count - 1 ? 12 : 0;
    if (mode === "spike") value = index === count - 9 ? 42 : 0;
    if (mode === "full") value = 2;
    if (mode === "ties") value = index === count - 21 || index === count - 7 ? 9 : 0;
    if (mode === "prevzero") value = index >= count - WINDOW_DAYS ? 1 + (index % 3) : 0;

    days.push({ date: shiftDate(today, index - (count - 1)), count: value });
  }

  if (mode === "equalweek" || mode === "weekdaytie") {
    const start = count - WEEKDAY_DAYS;
    const occurrences = Array(7).fill(0);
    for (let index = start; index < count; index += 1) {
      occurrences[weekdayIndex(days[index].date)] += 1;
    }
    const target = Math.min(...occurrences.filter((total) => total > 0));
    const seen = Array(7).fill(0);
    for (let index = 0; index < count; index += 1) days[index].count = 0;
    for (let index = start; index < count; index += 1) {
      const weekday = weekdayIndex(days[index].date);
      const allowed = mode === "equalweek" ? true : weekday === 0 || weekday === 1;
      if (allowed && seen[weekday] < target) {
        days[index].count = 1;
        seen[weekday] += 1;
      }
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
  if (percent === 0) return { label: "0% vs prev", direction: 0 };
  return {
    label: `${percent > 0 ? "+" : "−"}${Math.abs(percent)}% vs prev`,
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
  const topIndices = equal
    ? []
    : totals.map((total, index) => (total === max ? index : -1)).filter((index) => index >= 0);

  let caption;
  if (empty) caption = "No activity in the last 90 days";
  else if (equal) caption = "Even across the week";
  else if (topIndices.length === 1) caption = `Most active: ${WEEKDAY_NAMES[topIndices[0]]}`;
  else if (topIndices.length === 2) {
    caption = `Most active: ${WEEKDAY_SHORT[topIndices[0]]} · ${WEEKDAY_SHORT[topIndices[1]]}`;
  } else caption = "Tied across the week";

  return { totals, topIndex: topIndices[0] ?? -1, topIndices, equal, empty, caption, max };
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

function previewLabelBox(placement, width, size) {
  const x0 =
    placement.anchor === "end"
      ? placement.x - width
      : placement.anchor === "middle"
        ? placement.x - width / 2
        : placement.x;
  return { x0, x1: x0 + width, y0: placement.y - size * 0.78, y1: placement.y + size * 0.22 };
}

function boxDistance(x, y, box) {
  const dx = Math.max(box.x0 - x, 0, x - box.x1);
  const dy = Math.max(box.y0 - y, 0, y - box.y1);
  return Math.hypot(dx, dy);
}

function boxesOverlap(a, b) {
  return a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
}

/**
 * cgraphu.md: keep the peak label above the marker when it clears the 22-unit
 * footprint, otherwise move it beside the marker. The label must also stay
 * inside the plot and clear every text box already registered.
 */
function placePeakLabel(peakX, width, marker, boxes) {
  const size = TYPE.peak;
  const clearance = BEST.footprint + BEST.clearance;
  const half = width / 2;
  const above = {
    x: Math.min(Math.max(peakX, PLOT.x0 + half), PLOT.x1 - half),
    y: PEAK_Y,
    anchor: "middle",
    side: "above",
  };
  const fits = (placement) => {
    const box = previewLabelBox(placement, width, size);
    if (box.x0 < PLOT.x0 || box.x1 > PLOT.x1) return false;
    if (boxDistance(marker.x, marker.y, box) < clearance - 1e-9) return false;
    return !boxes.some((other) => boxesOverlap(box, other));
  };

  if (fits(above)) return above;

  const sideY = marker.y + size * 0.3;
  const right = {
    x: marker.x + clearance,
    y: sideY,
    anchor: "start",
    side: "right",
  };
  if (fits(right)) return right;

  const left = {
    x: marker.x - clearance,
    y: sideY,
    anchor: "end",
    side: "left",
  };
  if (fits(left)) return left;

  return above;
}

/**
 * The pulse is normalised to the stem (pathLength=1), so the fraction of the
 * 7s cycle at which its leading edge reaches the marker is scale independent.
 * The stem height is still measured here so the same maths works if the plot
 * grid or the dash geometry changes.
 */
function bestPulse(baseY, cy, x, fx = BEST_FX) {
  const stem = baseY - cy;
  const frontTravel = (BEST.pulseDash - BEST.pulseEnd) * stem;
  const peakFraction = BEST.pulseClimb * (stem / frontTravel);
  const markup = fx
    ? `<line class="gr-best-climb" x1="${f(x)}" y1="${f(baseY)}" x2="${f(x)}" y2="${f(cy)}" pathLength="1" stroke="#BFE9FF" stroke-width="${BEST.pulseWidth}" stroke-linecap="butt" stroke-dasharray="${BEST.pulseDash} ${BEST.pulseGap}" stroke-dashoffset="${BEST.pulseStart}"/>`
    : "";
  return { markup, peakFraction, stemHeight: stem };
}

function bestCss(style, peakFraction, fx = BEST_FX) {
  if (!fx) return "";

  const animated =
    style === "star"
      ? ["gr-best-halo", "gr-best-flare", "gr-best-climb", "gr-best-rays"]
      : ["gr-best-halo", "gr-best-flare", "gr-best-climb", "gr-best-ring", "gr-best-orbit"];
  const peak = `${f(peakFraction * 100)}%`;

  const rules =
    `.gr-best-halo,.gr-best-flare${style === "star" ? ",.gr-best-rays" : ",.gr-best-ring,.gr-best-orbit"}{transform-box:fill-box;transform-origin:center}` +
    `.gr-best-halo{animation:gr-best-halo ${BEST.haloCycle}s ease-in-out infinite}` +
    `.gr-best-flare{animation:gr-best-flare ${BEST.flareCycle}s ease-in-out infinite}` +
    `.gr-best-climb{animation:gr-best-climb ${BEST.pulseCycle}s linear infinite}` +
    (style === "star"
      ? `.gr-best-rays{animation:gr-best-rays ${BEST.rayCycle}s linear infinite}`
      : `.gr-best-ring{animation:gr-best-ring ${BEST.ringCycle}s ease-in-out infinite}` +
        `.gr-best-ring.r2{animation-delay:-3s}` +
        `.gr-best-ring.r3{animation-delay:-6s}` +
        `.gr-best-orbit{animation:gr-best-spin ${BEST.orbitCycle}s linear infinite}`);

  const keyframes =
    `@keyframes gr-best-halo{0%,38%,70%,100%{opacity:.45;transform:scale(1)}${peak}{opacity:.9;transform:scale(1.35)}}` +
    `@keyframes gr-best-flare{0%,40%,64%,100%{opacity:.75;transform:scale(1)}${peak}{opacity:1;transform:scale(1.7)}}` +
    `@keyframes gr-best-climb{0%{stroke-dashoffset:${BEST.pulseStart}}${f(BEST.pulseClimb * 100)}%{stroke-dashoffset:${BEST.pulseEnd}}100%{stroke-dashoffset:${BEST.pulseEnd}}}` +
    (style === "star"
      ? `@keyframes gr-best-rays{to{transform:rotate(360deg)}}`
      : `@keyframes gr-best-ring{0%,100%{transform:scaleX(1)}50%{transform:scaleX(.35)}}` +
        `@keyframes gr-best-spin{to{transform:rotate(360deg)}}`);

  const reduced = `@media (prefers-reduced-motion: reduce){${animated
    .map((name) => `.${name}`)
    .join(",")}{animation:none}}`;

  return `${rules}${reduced}${keyframes}`;
}

/**
 * cgraphu.md Step 2: the marker is one translated group. The atom has tilted
 * orbit rings, two electrons, a violet nucleus and a four-point flare. The
 * star alternative swaps the rings and electrons for eight rotating rays.
 */
function drawBestMarker(cx, cy, style = BEST_STYLE, peakFraction = 0, fx = BEST_FX) {
  const halo = `<circle class="gr-best-halo" r="${BEST.haloR}" fill="url(#gr-halo)"/>`;
  const rings =
    style === "star"
      ? `<g class="gr-best-rays">${[0, 45, 90, 135, 180, 225, 270, 315]
          .map((angle) => {
            const long = angle % 90 === 0;
            const length = long ? 20 : 15;
            const radians = (angle * Math.PI) / 180;
            return `<line x1="0" y1="0" x2="${f(Math.cos(radians) * length)}" y2="${f(Math.sin(radians) * length)}" stroke="#EAF8FF" stroke-width="${long ? 1.6 : 1.3}" stroke-linecap="round" opacity="${long ? 0.95 : 0.8}"/>`;
          })
          .join("")}</g>`
      : `<g transform="rotate(0)"><ellipse class="gr-best-ring" rx="${BEST.ringRx}" ry="${BEST.ringRy}" fill="none" stroke="${THEME.peak}" stroke-opacity=".75" stroke-width="1"/></g>` +
        `<g transform="rotate(60)"><ellipse class="gr-best-ring r2" rx="${BEST.ringRx}" ry="${BEST.ringRy}" fill="none" stroke="${THEME.peak}" stroke-opacity=".75" stroke-width="1"/></g>` +
        `<g transform="rotate(120)"><ellipse class="gr-best-ring r3" rx="${BEST.ringRx}" ry="${BEST.ringRy}" fill="none" stroke="${THEME.peak}" stroke-opacity=".75" stroke-width="1"/></g>` +
        `<g class="gr-best-orbit"><circle r="18" fill="none"/><circle cx="${BEST.orbitR}" r="${BEST.electronR}" fill="#EAF8FF"/><circle cx="-${BEST.orbitR}" r="${BEST.electronR}" fill="#EAF8FF"/></g>`;
  const flare = `<path class="gr-best-flare" fill="#FFFFFF" d="M0,-${BEST.flareHalf} Q1,-1 ${BEST.flareHalf},0 Q1,1 0,${BEST.flareHalf} Q-1,1 -${BEST.flareHalf},0 Q-1,-1 0,-${BEST.flareHalf}Z"/>`;
  const nucleus =
    style === "star"
      ? `<circle r="3.6" fill="#EAF8FF"/><circle r="${BEST.highlightR}" fill="#FFFFFF"/>`
      : `<circle r="${BEST.nucleusR}" fill="${THEME.violet}"/><circle r="${BEST.highlightR}" fill="#E6DCFF"/>`;

  const markup = `<g id="gr-best" transform="translate(${f(cx)} ${f(cy)})">${halo}${rings}${flare}${nucleus}</g>`;
  const defs =
    `<radialGradient id="gr-halo" cx="0" cy="0" r="${BEST.haloR}" gradientUnits="userSpaceOnUse">` +
    `<stop offset="0" stop-color="${THEME.violet}" stop-opacity=".55"/>` +
    `<stop offset="1" stop-color="${THEME.violet}" stop-opacity="0"/></radialGradient>`;

  return { markup, defs, css: bestCss(style, peakFraction, fx) };
}

function xLabelIndices(count) {
  const indices = [];
  for (let index = count - 1; index >= 0; index -= 7) indices.unshift(index);
  return indices;
}

const TEXT_STYLES = {
  eyebrow: { size: TYPE.eyebrow, weight: 600, fill: THEME.sub, spacing: 1.2, cls: "ag-eyebrow" },
  range: { size: TYPE.tick, weight: 600, fill: THEME.sub, cls: "ag-range" },
  tileLabel: { size: TYPE.tileLabel, weight: 600, fill: THEME.sub, spacing: 0.8, cls: "ag-tile-label" },
  tileValue: { size: TYPE.tileValue, weight: 700, fill: THEME.text, cls: "ag-tile-value" },
  tileSub: { size: TYPE.tileSub, weight: 500, fill: THEME.sub, cls: "ag-tile-sub" },
  tick: { size: TYPE.tick, weight: 500, fill: THEME.sub, cls: "ag-tick" },
  legend: { size: TYPE.legend, weight: 500, fill: THEME.sub, cls: "ag-legend" },
  peak: { size: TYPE.peak, weight: 600, fill: THEME.peak, cls: "ag-peak" },
  insightHeading: {
    size: TYPE.insightHeading,
    weight: 600,
    fill: THEME.sub,
    spacing: 1,
    cls: "ag-insight-heading",
  },
  insightLabel: { size: TYPE.insightLabel, weight: 500, fill: THEME.sub, cls: "ag-insight-label" },
  insightValue: { size: TYPE.insightValue, weight: 700, fill: THEME.text, cls: "ag-insight-value" },
  caption: { size: TYPE.caption, weight: 600, fill: THEME.text, cls: "ag-weekday-caption" },
  weekdayLabel: { size: TYPE.tick, weight: 500, fill: THEME.sub, cls: "ag-weekday-label" },
  weekdayTop: { size: TYPE.tick, weight: 600, fill: THEME.peak, cls: "ag-weekday-top" },
  note: { size: TYPE.tick, weight: 500, fill: THEME.text, cls: "ag-note" },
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
    const x0 =
      anchor === "end"
        ? options.x - width
        : anchor === "middle"
          ? options.x - width / 2
          : options.x;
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

    if (x0 < CONTENT_MIN - 0.5 || x1 > CONTENT_MAX + 0.5) {
      problems.push(
        `${role} "${text}" leaves the ${CONTENT_MIN}-${CONTENT_MAX} range (${x0.toFixed(1)}..${x1.toFixed(1)})`,
      );
    }
    if (
      box.container &&
      (x0 < box.container.x0 - 0.5 || x1 > box.container.x1 + 0.5)
    ) {
      problems.push(
        `${role} "${text}" overflows ${box.container.x0}..${box.container.x1} (${x0.toFixed(1)}..${x1.toFixed(1)})`,
      );
    }
    return box;
  }

  function markup(role, text, options) {
    add(role, text, options);
    const style = TEXT_STYLES[role];
    const attrs = [
      `x="${f(options.x)}"`,
      `y="${f(options.y)}"`,
      `class="${style.cls}"`,
    ];
    if (options.anchor && options.anchor !== "start") {
      attrs.push(`text-anchor="${options.anchor}"`);
    }
    return `<text ${attrs.join(" ")}>${escapeXml(text)}</text>`;
  }

  return { boxes, problems, add, markup };
}

function findTextOverlaps(boxes) {
  const problems = [];
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      const a = boxes[i];
      const b = boxes[j];
      const overlapX = a.x0 < b.x1 && b.x0 < a.x1;
      const overlapY = a.y0 < b.y1 && b.y0 < a.y1;
      if (overlapX && overlapY) {
        problems.push(`text overlap: ${a.role} "${a.text}" and ${b.role} "${b.text}"`);
      }
    }
  }
  return problems;
}

/**
 * Stars are allowed only in the card margins and the clear bands between
 * sections. Every candidate is tested against the plot and every text box.
 */
function starField(seedText, textBoxes) {
  const random = mulberry32(hash(`${seedText}-stars`));
  const zones = [
    { x0: 6, x1: 20, y0: 6, y1: 554 }, // left margin
    { x0: 740, x1: 754, y0: 6, y1: 554 }, // right margin
    { x0: 20, x1: 740, y0: 6, y1: 18 }, // top margin
    { x0: 20, x1: 740, y0: 542, y1: 554 }, // bottom margin
    { x0: 24, x1: 736, y0: 150, y1: 164 }, // tiles -> chart
    { x0: 24, x1: 736, y0: 370, y1: 382 }, // chart -> legend
  ];

  const inCorner = (x, y) =>
    (x < 44 && y < 44) || (x > 716 && y < 44) || (x < 44 && y > 516) || (x > 716 && y > 516);
  const inPlot = (x, y, pad = 0) =>
    x > PLOT.x0 - pad && x < PLOT.x1 + pad && y > PLOT.y0 - pad && y < PLOT.y1 + pad;
  const inText = (x, y, pad = 0) =>
    textBoxes.some(
      (box) => x > box.x0 - pad && x < box.x1 + pad && y > box.y0 - pad && y < box.y1 + pad,
    );

  const pick = () => {
    for (let attempt = 0; attempt < 500; attempt += 1) {
      const zone = zones[Math.floor(random() * zones.length)];
      const x = zone.x0 + random() * (zone.x1 - zone.x0);
      const y = zone.y0 + random() * (zone.y1 - zone.y0);
      if (inCorner(x, y) || inPlot(x, y, 2) || inText(x, y, 2)) continue;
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
    const radius = 0.6 + random() * 0.9;
    const opacity = 0.18 + random() * 0.3;
    tiny.push(
      `<circle cx="${f(point.x)}" cy="${f(point.y)}" r="${f(radius)}" fill="${THEME.text}" fill-opacity="${f(opacity)}"/>`,
    );
  }

  const bright = [];
  for (let index = 0; index < 3; index += 1) {
    const point = pick();
    if (!point) break;
    positions.push(point);
    const size = 1.5 + random() * 0.5;
    bright.push(
      `<g opacity="0.5"><line x1="${f(point.x - size * 2.2)}" y1="${f(point.y)}" x2="${f(point.x + size * 2.2)}" y2="${f(point.y)}" stroke="${THEME.text}" stroke-width="0.6"/><line x1="${f(point.x)}" y1="${f(point.y - size * 2.2)}" x2="${f(point.x)}" y2="${f(point.y + size * 2.2)}" stroke="${THEME.text}" stroke-width="0.6"/><circle cx="${f(point.x)}" cy="${f(point.y)}" r="${f(size)}" fill="${THEME.cyan}"/></g>`,
    );
  }

  return {
    svg: [...tiny, ...bright].join("\n"),
    count: tiny.length + bright.length * 3,
    positions,
    violations: positions.filter((point) => inPlot(point.x, point.y) || inText(point.x, point.y)),
  };
}

function buildSvg(allDays, count = WINDOW_DAYS, options = {}) {
  const bestStyle = options.bestStyle || BEST_STYLE;
  const bestFx = options.bestFx ?? BEST_FX;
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
  const Y = (value) =>
    PLOT.y1 - (Math.min(value, scale.max) / scale.max) * (PLOT.y1 - PLOT.y0);

  const registry = createTextRegistry();
  const problems = registry.problems;

  const contrastPairs = [
    [THEME.sub, THEME.bg2, "muted text on card"],
    [THEME.text, THEME.bg2, "primary text on card"],
    [THEME.peak, THEME.bg2, "peak label on card"],
    [THEME.violet, THEME.bg2, "accent on card"],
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
    if (size < TYPE.floor) problems.push(`${name} type ${size} is below the ${TYPE.floor}-unit floor`);
  }

  const rangeText = formatRange(days);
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

  const tileData = [
    { label: "TOTAL", value: nf.format(stats.total), sub: delta.label },
    {
      label: "ACTIVE DAYS",
      value: `${stats.active} / ${countDays}`,
      sub: `${stats.consistency}% consistency`,
    },
    {
      label: "BEST DAY",
      value: stats.total === 0 ? "0" : nf.format(stats.bestValue),
      sub: stats.bestDate ? formatDate(stats.bestDate) : "no activity",
    },
    {
      label: "DAILY AVERAGE",
      value: stats.total === 0 ? "0" : f(stats.average),
      sub:
        stats.active > 0
          ? `${f(stats.activeAverage)} / active day`
          : "no active days",
    },
  ];

  const tileShapes = [];
  const tileText = [];
  tileData.forEach((tile, index) => {
    const x = TILE_X[index];
    const container = { x0: x + TILE.pad, x1: x + TILE.w - TILE.pad };
    tileShapes.push(
      `<rect x="${x}" y="${TILE.y}" width="${TILE.w}" height="${TILE.h}" rx="10" fill="${THEME.bg2}" stroke="${THEME.border}"/>`,
    );
    tileText.push(
      registry.markup("tileLabel", tile.label, { x: x + TILE.pad, y: TILE_LABEL_Y, container }),
      registry.markup("tileValue", tile.value, { x: x + TILE.pad, y: TILE_VALUE_Y, container }),
      registry.markup("tileSub", tile.sub, { x: x + TILE.pad, y: TILE_SUB_Y, container }),
    );
  });

  const trendValues =
    EXCLUDE_TODAY_FROM_TREND && trend.length > 1 ? trend.slice(0, -1) : trend;
  const trendPoints = trendValues.map((value, index) => ({ x: X(index), y: Y(value) }));
  const linePath = trendPoints.length > 0 ? monotonePath(trendPoints) : "";
  const areaPath =
    trendPoints.length > 0
      ? `${linePath} L ${f(trendPoints[trendPoints.length - 1].x)} ${f(BASE)} L ${f(trendPoints[0].x)} ${f(BASE)} Z`
      : "";

  const gridShapes = [];
  const chartText = [];
  for (let value = scale.step; value <= scale.max + 1e-9; value += scale.step) {
    const y = Y(value);
    gridShapes.push(
      `<line x1="${PLOT.x0}" x2="${PLOT.x1}" y1="${f(y)}" y2="${f(y)}" stroke="${THEME.border}" stroke-dasharray="3 7"/>`,
    );
    chartText.push(
      registry.markup("tick", String(value), {
        x: 60,
        y: y + 5,
        anchor: "end",
        container: { x0: CONTENT_MIN, x1: 60 },
      }),
    );
  }

  const xLabels = xLabelIndices(countDays).map((index) => {
    const isLast = index === countDays - 1;
    const text = isLast ? "Today" : formatDate(days[index].date);
    const x = isLast ? PLOT.x1 : X(index);
    const anchor = isLast ? "end" : "middle";
    gridShapes.push(
      `<line x1="${f(X(index))}" x2="${f(X(index))}" y1="${BASE}" y2="${BASE + 4}" stroke="${THEME.border}"/>`,
    );
    chartText.push(
      registry.markup("tick", text, {
        x,
        y: X_LABEL_Y,
        anchor,
        container: { x0: CONTENT_MIN, x1: CONTENT_MAX },
      }),
    );
    return { index, date: days[index].date, text, x, anchor };
  });

  const barWidth = 6;
  const barX = (index) =>
    Math.min(Math.max(X(index) - barWidth / 2, PLOT.x0), PLOT.x1 - barWidth);
  const barMarkup = days
    .map((day, index) => {
      if (day.count === 0) return "";
      const height = Math.max(2, (day.count / scale.max) * (PLOT.y1 - PLOT.y0));
      return `<rect x="${f(barX(index))}" y="${f(BASE - height)}" width="${barWidth}" height="${f(height)}" rx="2" fill="url(#ag-bar)" opacity="0.58"/>`;
    })
    .join("");

  const areaMarkup = areaPath ? `<path d="${areaPath}" fill="url(#ag-area)"/>` : "";
  const lineMarkup = linePath
    ? `<path id="gr-line" d="${linePath}" pathLength="1" fill="none" stroke="${THEME.cyan}" stroke-width="2.5" stroke-linecap="round"/>`
    : "";
  const cometMarkup =
    COMET && linePath
      ? `<g id="gr-comet"><path d="${linePath}" pathLength="1" fill="none" stroke="#9FEBFF" stroke-opacity=".55" stroke-width="3.5" stroke-linecap="round" stroke-dasharray="0.16 2"><animate attributeName="stroke-dashoffset" dur="${CYCLE}s" repeatCount="indefinite" values="0.16;-1.02;-1.02" keyTimes="0;.58;1"/></path><path d="${linePath}" pathLength="1" fill="none" stroke="#FFFFFF" stroke-width="4.5" stroke-linecap="round" stroke-dasharray="0.004 2"><animate attributeName="stroke-dashoffset" dur="${CYCLE}s" repeatCount="indefinite" values="0.004;-1.176;-1.176" keyTimes="0;.58;1"/></path></g>`
      : "";

  let peakLabel = null;
  let marker = null;
  let bestDefs = "";
  let bestCssText = "";
  let peakShapes = "";
  let peakText = "";
  if (stats.total > 0) {
    const peakX = X(stats.bestIndex);
    const markerY = Y(stats.bestValue);
    const markerX = Math.min(
      Math.max(peakX, PLOT.x0 + BEST.footprint),
      PLOT.x1 - BEST.footprint,
    );
    const label = `Best · ${formatDate(stats.bestDate)} · ${stats.bestValue}`;
    const width = estimateTextWidth(label, TYPE.peak);
    if (width > PLOT.x1 - PLOT.x0) problems.push("peak label is wider than the plot");
    const placement = placePeakLabel(
      markerX,
      width,
      { x: markerX, y: markerY },
      registry.boxes,
    );
    const box = registry.add("peak", label, {
      x: placement.x,
      y: placement.y,
      anchor: placement.anchor,
      container: { x0: PLOT.x0, x1: PLOT.x1 },
    });
    peakLabel = {
      x0: box.x0,
      x1: box.x1,
      x: placement.x,
      y: placement.y,
      text: label,
      side: placement.side,
    };
    const pulse = bestPulse(
      BASE,
      markerY,
      barX(stats.bestIndex) + barWidth / 2,
      bestFx,
    );
    const drawn = drawBestMarker(
      markerX,
      markerY,
      bestStyle,
      pulse.peakFraction,
      bestFx,
    );
    peakShapes = pulse.markup + drawn.markup;
    peakText = `<text x="${f(placement.x)}" y="${f(placement.y)}" text-anchor="${placement.anchor}" class="ag-peak">${escapeXml(label)}</text>`;
    bestDefs = drawn.defs;
    bestCssText = drawn.css;
    marker = {
      cx: markerX,
      cy: markerY,
      barX: barX(stats.bestIndex) + barWidth / 2,
      style: bestStyle,
      animated: bestFx,
      footprint: BEST.footprint,
      peakFraction: pulse.peakFraction,
      stemHeight: pulse.stemHeight,
      labelSide: placement.side,
    };
  }

  const emptyNote =
    stats.total === 0
      ? registry.markup("note", "No contributions in this window", {
          x: (PLOT.x0 + PLOT.x1) / 2,
          y: 268,
          anchor: "middle",
          container: PLOT,
        })
      : "";

  const legendText = registry.markup(
    "legend",
    "Bars: contributions per day · Comet: smoothed trend.",
    { x: CONTENT_MIN, y: LEGEND_Y, container: { x0: CONTENT_MIN, x1: CONTENT_MAX } },
  );

  const weekdaySlot = (WEEKDAY_PANEL.x1 - WEEKDAY_PANEL.x0) / 7;
  const weekdayHeading = registry.markup("insightHeading", "WEEKDAY PATTERN · 90 DAYS", {
    x: WEEKDAY_PANEL.x0,
    y: INSIGHT_HEADING_Y,
    container: WEEKDAY_PANEL,
  });
  const weekdayCaption = registry.markup("caption", weekdays.caption, {
    x: WEEKDAY_PANEL.x0,
    y: WEEKDAY_CAPTION_Y,
    container: WEEKDAY_PANEL,
  });
  const weekdayBars = weekdays.totals
    .map((total, index) => {
      const center = WEEKDAY_PANEL.x0 + weekdaySlot * (index + 0.5);
      if (weekdays.max <= 0 || total <= 0) return "";
      const height = Math.max(2, (total / weekdays.max) * WEEKDAY_BAR_MAX);
      const isTop = weekdays.topIndices.includes(index);
      return `<rect x="${f(center - 9)}" y="${f(WEEKDAY_BASE - height)}" width="18" height="${f(height)}" rx="3" fill="${isTop ? THEME.violet : THEME.blue}" opacity="${isTop ? 0.9 : 0.35}"/>`;
    })
    .join("");
  const weekdayLabels = WEEKDAY_SHORT.map((label, index) => {
    const center = WEEKDAY_PANEL.x0 + weekdaySlot * (index + 0.5);
    const isTop = weekdays.topIndices.includes(index);
    return registry.markup(isTop ? "weekdayTop" : "weekdayLabel", label, {
      x: center,
      y: WEEKDAY_LABEL_Y,
      anchor: "middle",
      container: WEEKDAY_PANEL,
    });
  }).join("");

  const weekValue =
    week.sum > 0 && week.startIndex >= 0
      ? `${nf.format(week.sum)} · ${formatWeekRange(days[week.startIndex].date, days[week.endIndex].date)}`
      : "—";
  const highlightRows = [
    { label: "Best week", value: weekValue },
    {
      label: "Longest quiet stretch",
      value: `${stats.quiet} day${stats.quiet === 1 ? "" : "s"}`,
    },
    {
      label: `Last ${countDays} vs previous ${countDays}`,
      value: `${nf.format(stats.total)} vs ${nf.format(previousStats.total)}`,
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
      return (
        registry.markup("insightLabel", row.label, {
          x: HIGHLIGHT_PANEL.x0,
          y,
          container: HIGHLIGHT_PANEL,
        }) +
        registry.markup("insightValue", row.value, {
          x: HIGHLIGHT_PANEL.x1,
          y,
          anchor: "end",
          container: HIGHLIGHT_PANEL,
        })
      );
    })
    .join("");
  const highlightRules = HIGHLIGHT_ROWS.slice(0, -1)
    .map((y, index) => {
      const mid = (y + HIGHLIGHT_ROWS[index + 1]) / 2;
      return `<line x1="${HIGHLIGHT_PANEL.x0}" x2="${HIGHLIGHT_PANEL.x1}" y1="${f(mid)}" y2="${f(mid)}" stroke="${THEME.border}" opacity="0.5"/>`;
    })
    .join("");

  const starSvg = starField(
    `${days[0].date}-${days[days.length - 1].date}-${stats.total}`,
    registry.boxes,
  );
  for (const point of starSvg.violations) {
    problems.push(`decor at ${f(point.x)},${f(point.y)} is inside the plot or a text box`);
  }

  // Alignment guard: the grid promises shared baselines across both insights.
  const checkBaseline = (role, y, expected) => {
    const group = registry.boxes.filter((box) => box.role === role);
    if (group.length !== expected || group.some((box) => box.y !== y)) {
      problems.push(`${role} baselines must all be ${y} (found ${group.length}/${expected})`);
    }
  };
  checkBaseline("tileLabel", TILE_LABEL_Y, 4);
  checkBaseline("tileValue", TILE_VALUE_Y, 4);
  checkBaseline("tileSub", TILE_SUB_Y, 4);
  const weekdayLabelBoxes = registry.boxes.filter(
    (box) => box.role === "weekdayLabel" || box.role === "weekdayTop",
  );
  if (
    weekdayLabelBoxes.length !== 7 ||
    weekdayLabelBoxes.some((box) => box.y !== WEEKDAY_LABEL_Y)
  ) {
    problems.push(`weekday labels must share baseline ${WEEKDAY_LABEL_Y}`);
  }
  const highlightValues = registry.boxes.filter((box) => box.role === "insightValue");
  if (
    highlightValues.length !== 3 ||
    highlightValues[2].y !== HIGHLIGHT_ROWS[2]
  ) {
    problems.push(`highlight rows must share baseline ${HIGHLIGHT_ROWS[2]}`);
  }
  if (weekdayLabelBoxes[0]?.y !== highlightValues[2]?.y) {
    problems.push("weekday and highlight last rows do not share a baseline");
  }

  if (marker) {
    const limit = BEST.footprint + BEST.clearance;
    for (const box of registry.boxes) {
      const distance = boxDistance(marker.cx, marker.cy, box);
      if (distance < limit - 1e-9) {
        problems.push(
          `best marker footprint is ${distance.toFixed(1)} units from ${box.role} "${box.text}" (needs ${limit})`,
        );
      }
    }
    for (const x of TILE_X) {
      const tile = { x0: x, x1: x + TILE.w, y0: TILE.y, y1: TILE.y + TILE.h };
      const distance = boxDistance(marker.cx, marker.cy, tile);
      if (distance < limit - 1e-9) {
        problems.push(`best marker footprint is ${distance.toFixed(1)} units from a tile`);
      }
    }
    const edge = BEST.footprint + BEST.clearance;
    if (
      marker.cx - edge < 0 ||
      marker.cx + edge > CANVAS.w ||
      marker.cy - edge < 0 ||
      marker.cy + edge > CANVAS.h
    ) {
      problems.push("best marker footprint leaves the card");
    }
    if (
      marker.cx - BEST.footprint < PLOT.x0 - 0.5 ||
      marker.cx + BEST.footprint > PLOT.x1 + 0.5
    ) {
      problems.push(`best marker ${marker.cx} is outside the plot`);
    }
  }

  problems.push(...findTextOverlaps(registry.boxes));

  const style = `<style>.ag-text{font-family:'Segoe UI',-apple-system,BlinkMacSystemFont,'Helvetica Neue',Arial,sans-serif}.ag-eyebrow{font-size:${TYPE.eyebrow}px;font-weight:600;fill:${THEME.sub};letter-spacing:1.2px}.ag-range{font-size:${TYPE.tick}px;font-weight:600;fill:${THEME.sub}}.ag-tile-label{font-size:${TYPE.tileLabel}px;font-weight:600;fill:${THEME.sub};letter-spacing:.8px}.ag-tile-value{font-size:${TYPE.tileValue}px;font-weight:700;fill:${THEME.text};font-variant-numeric:tabular-nums}.ag-tile-sub{font-size:${TYPE.tileSub}px;font-weight:500;fill:${THEME.sub};font-variant-numeric:tabular-nums}.ag-tick{font-size:${TYPE.tick}px;font-weight:500;fill:${THEME.sub};font-variant-numeric:tabular-nums}.ag-legend{font-size:${TYPE.legend}px;font-weight:500;fill:${THEME.sub}}.ag-peak{font-size:${TYPE.peak}px;font-weight:600;fill:${THEME.peak}}.ag-insight-heading{font-size:${TYPE.insightHeading}px;font-weight:600;fill:${THEME.sub};letter-spacing:1px}.ag-insight-label{font-size:${TYPE.insightLabel}px;font-weight:500;fill:${THEME.sub}}.ag-insight-value{font-size:${TYPE.insightValue}px;font-weight:700;fill:${THEME.text};font-variant-numeric:tabular-nums}.ag-weekday-caption{font-size:${TYPE.caption}px;font-weight:600;fill:${THEME.text}}.ag-weekday-label{font-size:${TYPE.tick}px;font-weight:500;fill:${THEME.sub}}.ag-weekday-top{font-size:${TYPE.tick}px;font-weight:600;fill:${THEME.peak}}.ag-note{font-size:${TYPE.tick}px;font-weight:500;fill:${THEME.text}}${bestCssText}</style>`;

  const defs =
    `<defs><linearGradient id="ag-bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${THEME.bg1}"/><stop offset="1" stop-color="${THEME.bg2}"/></linearGradient>` +
    `<linearGradient id="ag-border" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${THEME.blue}" stop-opacity="0.5"/><stop offset="1" stop-color="${THEME.violet}" stop-opacity="0.5"/></linearGradient>` +
    `<linearGradient id="ag-bar" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="${THEME.blue}"/><stop offset="1" stop-color="${THEME.cyan}"/></linearGradient>` +
    `<linearGradient id="ag-area" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${THEME.blue}" stop-opacity="0.34"/><stop offset="0.55" stop-color="${THEME.violet}" stop-opacity="0.16"/><stop offset="1" stop-color="${THEME.violet}" stop-opacity="0"/></linearGradient>` +
    `<radialGradient id="ag-neb-blue"><stop offset="0" stop-color="#3984FF" stop-opacity="${NEBULA_OPACITY.blue}"/><stop offset="1" stop-color="#3984FF" stop-opacity="0"/></radialGradient>` +
    `<radialGradient id="ag-neb-violet"><stop offset="0" stop-color="${THEME.violet}" stop-opacity="${NEBULA_OPACITY.violet}"/><stop offset="1" stop-color="${THEME.violet}" stop-opacity="0"/></radialGradient>` +
    `<radialGradient id="ag-neb-cyan"><stop offset="0" stop-color="${THEME.cyan}" stop-opacity="${NEBULA_OPACITY.cyan}"/><stop offset="1" stop-color="${THEME.cyan}" stop-opacity="0"/></radialGradient>${bestDefs}</defs>`;

  const description = `Last ${countDays} days of contributions for ${USERNAME}: ${stats.total} total across ${stats.active} active days. Bars show daily contributions and a comet marks the smoothed trend${EXCLUDE_TODAY_FROM_TREND ? ", which ends yesterday" : ""}. The weekday pattern covers the last ${WEEKDAY_DAYS} days.`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${CANVAS.w} ${CANVAS.h}" width="${CANVAS.w}" height="${CANVAS.h}" role="img">
<title>Contribution activity for ${USERNAME}</title>
<desc>${escapeXml(description)}</desc>
${style}
${defs}
<rect x="0.5" y="0.5" width="${CANVAS.w - 1}" height="${CANVAS.h - 1}" rx="18" fill="url(#ag-bg)"/>
<g><ellipse cx="180" cy="300" rx="260" ry="140" fill="url(#ag-neb-blue)"/><ellipse cx="610" cy="112" rx="230" ry="130" fill="url(#ag-neb-violet)"/><ellipse cx="690" cy="330" rx="180" ry="100" fill="url(#ag-neb-cyan)"/></g>
${starSvg.svg}
<rect x="0.5" y="0.5" width="${CANVAS.w - 1}" height="${CANVAS.h - 1}" rx="18" fill="none" stroke="url(#ag-border)" stroke-width="1"/>
${tileShapes.join("")}
${gridShapes.join("")}
<line x1="${PLOT.x0}" x2="${PLOT.x1}" y1="${BASE}" y2="${BASE}" stroke="${THEME.border}"/>
${areaMarkup}
${barMarkup}
${lineMarkup}
${cometMarkup}
${peakShapes}
<line x1="${WEEKDAY_PANEL.x0}" x2="${WEEKDAY_PANEL.x1}" y1="${WEEKDAY_BASE}" y2="${WEEKDAY_BASE}" stroke="${THEME.border}" opacity="0.6"/>
${weekdayBars}
<line x1="${CONTENT_MIN}" x2="${CONTENT_MAX}" y1="${DIVIDER_Y}" y2="${DIVIDER_Y}" stroke="${THEME.border}"/>
${highlightRules}
<g class="ag-text">
${headerText}
${tileText.join("\n")}
${chartText.join("\n")}
${emptyNote}
${legendText}
${weekdayHeading}
${weekdayCaption}
${weekdayLabels}
${highlightHeading}
${highlightMarkup}
${peakText}
</g>
</svg>
`.replace(/[ \t]+$/gm, "");

  const animateTotal = (svg.match(/<animate(?=[\s/>])/g) || []).length;
  const expectedAnimate = COMET ? 2 : 0;
  if (animateTotal !== expectedAnimate) {
    problems.push(`expected ${expectedAnimate} <animate> elements, found ${animateTotal}`);
  }
  checkBestFx(
    svg,
    { hasMarker: Boolean(marker), active: Boolean(marker) && bestFx, style: bestStyle },
    problems,
  );
  if (/<animateTransform\b/.test(svg)) problems.push("animateTransform found");  if (COMET) {
    const comet = svg.match(/<g id="gr-comet">([\s\S]*?)<\/g>/);
    if (!comet) {
      problems.push("missing #gr-comet");
    } else {
      const inside = (comet[1].match(/<animate(?=[\s/>])/g) || []).length;
      if (inside !== 2) problems.push(`#gr-comet has ${inside} <animate> elements, expected 2`);
    }
    const outside = svg.replace(/<g id="gr-comet">[\s\S]*?<\/g>/, "");
    if (/<animate(?=[\s/>])/.test(outside)) problems.push("found <animate> outside #gr-comet");
  } else if (/id="gr-comet"/.test(svg)) {
    problems.push("static build still contains #gr-comet");
  }

  if (/NaN|undefined|Infinity/.test(svg)) problems.push("non-finite value in SVG");
  if (/<script|foreignObject|<filter|mix-blend-mode|<image|@import/i.test(svg)) {
    problems.push("unsafe or unsupported SVG feature");
  }
  if (svg.length > 80 * 1024) problems.push(`SVG is ${svg.length} bytes, over 80 KB`);

  const barCount = values.filter((value) => value > 0).length;
  const decorations = starSvg.count + barCount + 7 + 3;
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
      peakLabel,
      marker,
      xLabels,
      trendYs: trendPoints.map((point) => point.y),
      linePath,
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
    assertTest(stats.peakLabel === null, "peak label should be skipped");
    assertTest(
      stats.trendYs.every((value) => Math.abs(value - BASE) < 1e-9),
      "trend is not flat on the baseline",
    );
    assertTest(svg.includes("No contributions in this window"), "missing empty note");
    assertTest(svg.includes("No activity in the last 90 days"), "missing empty weekday caption");
    assertTest(!svg.includes('class="ag-weekday-top"'), "weekday should not be highlighted");
    assertTest(svg.includes('id="gr-comet"'), "comet missing on the flat line");
    assertTest((svg.match(/<animate(?=[\s/>])/g) || []).length === 2, "expected two animates");
    assertTest(stats.marker === null, "marker should be skipped");
    assertTest(!svg.includes('id="gr-best"'), "no best marker in an empty window");
    assertTest(!/@keyframes/.test(svg), "empty window should have no keyframes");
    return "flat baseline, 0 tiles, comet on the baseline";
  });

  record("one active day", () => {
    const counts = Array(30).fill(0);
    counts[12] = 4;
    const allDays = series([...Array(30).fill(0), ...counts]);
    const { svg, stats } = buildSvg(allDays);
    assertTest(stats.bestValue === 4, `best ${stats.bestValue}`);
    assertTest(stats.bestIndex === 12, `best index ${stats.bestIndex}`);
    assertTest(stats.quiet === 17, `quiet ${stats.quiet}, expected 17`);
    assertTest(stats.peakLabel !== null, "peak label missing");
    assertTest(
      stats.peakLabel.x0 >= PLOT.x0 - 0.5 && stats.peakLabel.x1 <= PLOT.x1 + 0.5,
      `peak label ${stats.peakLabel.x0}..${stats.peakLabel.x1}`,
    );
    assertTest(stats.marker !== null && svg.includes('id="gr-best"'), "best marker missing");
    assertTest(svg.includes('class="gr-best-climb"'), "stem pulse missing");
    assertTest(stats.marker.stemHeight > 20, `stem ${stats.marker.stemHeight}`);
    return "single bar, a clamped peak label and an animated marker";
  });

  record("best day at the right edge", () => {
    const counts = Array(30).fill(0);
    counts[29] = 20;
    const allDays = series([...Array(30).fill(0), ...counts]);
    const { stats } = buildSvg(allDays);
    assertTest(stats.bestIndex === 29, `best index ${stats.bestIndex}`);
    assertTest(stats.peakLabel !== null, "peak label missing");
    assertTest(
      stats.peakLabel.x0 >= PLOT.x0 - 0.5 && stats.peakLabel.x1 <= PLOT.x1 + 0.5,
      `peak label ${stats.peakLabel.x0}..${stats.peakLabel.x1}`,
    );
    assertTest(stats.marker !== null, "best marker missing");
    assertTest(
      stats.marker.cx + BEST.footprint <= PLOT.x1 + 0.5,
      `marker ${stats.marker.cx} leaves the plot`,
    );
    return `label stays at ${stats.peakLabel.x0.toFixed(1)}..${stats.peakLabel.x1.toFixed(1)}, marker clamped to ${stats.marker.cx}`;
  });

  record("best day at the far left", () => {
    const counts = Array(30).fill(0);
    counts[0] = 20;
    const allDays = series([...Array(30).fill(0), ...counts]);
    const { stats } = buildSvg(allDays);
    assertTest(stats.bestIndex === 0, `best index ${stats.bestIndex}`);
    assertTest(stats.marker !== null, "best marker missing");
    assertTest(
      Math.abs(stats.marker.cx - (PLOT.x0 + BEST.footprint)) < 1e-9,
      `marker ${stats.marker.cx}, expected ${PLOT.x0 + BEST.footprint}`,
    );
    assertTest(
      stats.marker.cx - BEST.footprint >= PLOT.x0 - 0.5,
      "marker footprint leaves the plot",
    );
    return `marker clamped to ${stats.marker.cx}, label ${stats.marker.labelSide}`;
  });

  record("best day at the top of the scale", () => {
    const counts = Array(30).fill(0);
    counts[15] = 25;
    const { stats } = buildSvg(series(counts));
    assertTest(stats.marker !== null, "best marker missing");
    assertTest(stats.marker.cy < 225, `marker y ${stats.marker.cy}`);
    assertTest(
      stats.peakLabel.side !== "above",
      `peak label stayed ${stats.peakLabel.side}`,
    );
    return `label moved ${stats.peakLabel.side} at y ${stats.peakLabel.y.toFixed(1)}`;
  });

  record("best day with 1 contribution", () => {
    const counts = Array(30).fill(0);
    counts[14] = 1;
    const { svg, stats } = buildSvg(series(counts));
    assertTest(stats.bestValue === 1, `best ${stats.bestValue}`);
    assertTest(stats.marker !== null, "best marker missing");
    assertTest(stats.marker.cy > 280, `marker y ${stats.marker.cy}`);
    assertTest(stats.marker.stemHeight > 20, `stem ${stats.marker.stemHeight}`);
    assertTest(svg.includes('class="gr-best-climb"'), "short pulse missing");
    assertTest(stats.marker.labelSide === "above", `label ${stats.marker.labelSide}`);
    return `short stem ${stats.marker.stemHeight.toFixed(1)} still draws the pulse`;
  });

  record("tied best days", () => {
    const counts = Array(30).fill(0);
    counts[10] = 9;
    counts[20] = 9;
    const { stats } = buildSvg(series(counts));
    assertTest(stats.bestIndex === 20, `best index ${stats.bestIndex}, expected 20`);
    const expected = PLOT.x0 + (20 / 29) * (PLOT.x1 - PLOT.x0);
    assertTest(
      Math.abs(stats.marker.cx - expected) < 0.5,
      `marker ${stats.marker.cx}, expected ${expected}`,
    );
    return "tie resolved to the most recent day";
  });

  record("eight-ray star style", () => {
    const counts = Array(30).fill(0);
    counts[15] = 9;
    const { svg, stats } = buildSvg(series(counts), undefined, { bestStyle: "star" });
    assertTest(stats.marker.style === "star", `style ${stats.marker.style}`);
    assertTest(svg.includes('class="gr-best-rays"'), "star rays missing");
    assertTest(!svg.includes('class="gr-best-ring"'), "atom rings should be absent");
    assertTest(svg.includes("gr-best-rays 30s"), "star rays should rotate every 30s");
    return "eight rays, no rings, same pulse and flare";
  });

  record("best fx kill switch", () => {
    const counts = Array(30).fill(0);
    counts[15] = 9;
    const { svg, stats } = buildSvg(series(counts), undefined, { bestFx: false });
    assertTest(stats.marker !== null, "static marker should still be drawn");
    assertTest(stats.marker.animated === false, "marker should be static");
    assertTest(svg.includes('id="gr-best"'), "static atom missing");
    assertTest(!/@keyframes/.test(svg), "static build has keyframes");
    assertTest(!/\banimation\s*:/.test(svg), "static build has animation rules");
    assertTest(!svg.includes("gr-best-climb"), "static build has the pulse");
    return "atom present, no keyframes, no pulse";
  });

  record("pulse and flare stay in sync", () => {
    const counts = Array(30).fill(0);
    counts[7] = 3;
    counts[22] = 40;
    const { svg, stats } = buildSvg(series(counts));
    const peak = stats.marker.peakFraction;
    assertTest(Math.abs(peak - 0.4583) < 0.002, `peak fraction ${peak}`);
    const percent = `${f(peak * 100)}%`;
    assertTest(svg.includes(`${percent}{opacity:.9;transform:scale(1.35)`), "halo peak off");
    assertTest(
      svg.includes(`${percent}{opacity:1;transform:scale(1.7)`),
      "flare peak off",
    );
    const tall = stats.marker.stemHeight;
    const shortCounts = Array(30).fill(0);
    shortCounts[29] = 1;
    const short = buildSvg(series(shortCounts)).stats.marker;
    assertTest(
      Math.abs(short.peakFraction - peak) < 1e-9,
      `short stem peaks at ${short.peakFraction}, tall at ${peak}`,
    );
    assertTest(short.stemHeight < tall, "expected the short stem to be shorter");
    return `front reaches the top at ${percent} for every stem height`;
  });

  record("long previous-window text", () => {
    const counts = Array(30).fill(1);
    const allDays = series([...Array(30).fill(0), ...counts]);
    const { svg, stats } = buildSvg(allDays);
    assertTest(stats.delta === "New activity", `delta "${stats.delta}"`);
    assertTest(svg.includes(">New activity<"), "New activity missing from the tile");
    const width = estimateTextWidth("New activity", TYPE.tileSub);
    assertTest(width <= TILE.w - TILE.pad * 2, `${width.toFixed(1)} > ${TILE.w - TILE.pad * 2}`);
    return `New activity fits in ${width.toFixed(1)} units`;
  });

  record("top weekday tie", () => {
    const allDays = sampleDays(WINDOW_DAYS + SAMPLE_CONTEXT_DAYS, "weekdaytie");
    const { svg, stats } = buildSvg(allDays);
    assertTest(stats.weekdays.topIndices.length === 2, `tops ${stats.weekdays.topIndices}`);
    assertTest(!stats.weekdays.equal, "weekday totals should not be equal");
    const highlighted = (svg.match(/class="ag-weekday-top"/g) || []).length;
    assertTest(highlighted === 2, `highlighted ${highlighted} weekday labels`);
    return `both tied days highlighted (${stats.weekdays.caption})`;
  });

  record("dates", () => {
    const { stats } = buildSvg(series(Array(120).fill(1)));
    const labels = stats.xLabels;
    assertTest(labels.length === 5, `got ${labels.length} labels`);
    assertTest(labels[labels.length - 1].text === "Today", "last label is not Today");
    assertTest(
      labels[labels.length - 1].date === isoDate(new Date()),
      "last label is not today's date",
    );
    for (let index = 1; index < labels.length; index += 1) {
      const previous = new Date(`${labels[index - 1].date}T00:00:00Z`);
      const current = new Date(`${labels[index].date}T00:00:00Z`);
      const gap = Math.round((current - previous) / 86400000);
      assertTest(gap === 7, `labels ${index - 1} and ${index} are ${gap} days apart`);
    }
    return labels.map((label) => label.text).join(", ");
  });

  record("baselines", () => {
    const { svg } = buildSvg(series(Array(120).fill(1)));
    const count = (pattern) => (svg.match(pattern) || []).length;
    assertTest(count(/y="80" class="ag-tile-label"/g) === 4, "tile labels differ");
    assertTest(count(/y="114" class="ag-tile-value"/g) === 4, "tile values differ");
    assertTest(count(/y="136" class="ag-tile-sub"/g) === 4, "tile sub-texts differ");
    assertTest(
      count(/y="536" class="ag-weekday-(?:label|top)"/g) === 7,
      "weekday labels differ",
    );
    assertTest(
      count(/y="536" class="ag-insight-(?:label|value)"/g) === 2,
      "last highlight row differs",
    );
    return "tile rows and inset rows share baselines";
  });

  record("equal weekday totals", () => {
    const allDays = sampleDays(WINDOW_DAYS + SAMPLE_CONTEXT_DAYS, "equalweek");
    const weekdays = weekdaySummary(allDays);
    assertTest(weekdays.equal, `expected equal weekday totals: ${weekdays.totals}`);
    assertTest(weekdays.caption === "Even across the week", `caption "${weekdays.caption}"`);
    assertTest(weekdays.topIndices.length === 0, "equal week should not highlight a day");
    return "Even across the week";
  });

  record("samples build and pass checks", () => {
    const modes = [
      "normal",
      "zero",
      "single",
      "edge",
      "spike",
      "full",
      "ties",
      "prevzero",
      "equalweek",
      "weekdaytie",
    ];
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
      assertTest(stats.total <= yearTotal, `window ${stats.total} exceeds year ${yearTotal}`);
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
