import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const USERNAME = process.env.USERNAME || "Arjun07707";
const TOKEN = process.env.GITHUB_TOKEN;
const WINDOW_DAYS = Math.max(1, Number.parseInt(process.env.WINDOW_DAYS || "30", 10) || 30);
const OUT_FILE = process.env.OUT_FILE || "assets/activity-graph.svg";
const SAMPLE_ARG = process.argv.find((arg) => arg === "--sample" || arg.startsWith("--sample="));
const SAMPLE_MODE = SAMPLE_ARG?.includes("=") ? SAMPLE_ARG.split("=")[1] : "normal";
const TEST_MODE = process.argv.includes("--test");

// A centred Gaussian kernel: no shelf and no lag, unlike the old trailing mean.
const SIGMA = 1.5;
const EXCLUDE_TODAY_FROM_TREND = true;
// Extra sample days so the smoother has neighbours before the 30-day window.
const SAMPLE_CONTEXT_DAYS = 60;

const WIDTH = 960;
const HEIGHT = 340;
const PLOT = { x0: 56, x1: 936, y0: 76, y1: 292 };
const BASE = PLOT.y1;
const CYCLE = 10;
const DRAW = [0.08, 0.34];
const COLORS = {
  card: "#101827",
  border: "#202C40",
  text: "#F5F7FF",
  muted: "#9BA8BD",
  bar: "#3984FF",
  line: "#42D9FF",
  peak: "#9270FF",
};
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const SAMPLE_PATTERN = [0, 0, 1, 0, 0, 2, 0, 0, 0, 3, 0, 0, 0, 1, 0, 0, 4, 0, 0, 0, 2, 0, 0, 0, 0, 5, 0, 0, 0, 1];

const fmt = (value) => {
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

function sampleDays(count, mode) {
  const today = isoDate(new Date());
  const days = [];
  const windowStart = Math.max(0, count - WINDOW_DAYS);
  const windowMid = windowStart + Math.floor(WINDOW_DAYS / 2);

  for (let index = 0; index < count; index += 1) {
    let value = 0;
    if (mode === "normal") value = SAMPLE_PATTERN[index % SAMPLE_PATTERN.length];
    if (mode === "single") value = index === windowMid ? 1 : 0;
    if (mode === "spike") value = index === windowMid ? 42 : 0;

    days.push({ date: shiftDate(today, index - (count - 1)), count: value });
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
  const sorted = allDays
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date));
  const values = sorted.map((day) => day.count);
  // Smooth the whole series first, then slice, so the window's left edge uses real history.
  const smoothed = gaussSmooth(values);
  const start = Math.max(0, sorted.length - count);
  const days = sorted.slice(start);
  const trend = smoothed.slice(start);

  return { days, trend };
}

function niceScale(maxValue) {
  const target = Math.max(5, maxValue);
  const raw = target / 5;
  const power = 10 ** Math.floor(Math.log10(raw));
  const candidates = [1, 2, 5, 10].map((step) => step * power);
  const step = candidates.find((candidate) => candidate >= raw) ?? 10 * power;
  const intervals = Math.max(4, Math.ceil(target / step));
  return { max: intervals * step, step };
}

function monotonePath(points) {
  if (points.length === 0) return "";
  if (points.length === 1) {
    return `M ${fmt(PLOT.x0)} ${fmt(points[0].y)} L ${fmt(PLOT.x1)} ${fmt(points[0].y)}`;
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

  let path = `M ${fmt(points[0].x)} ${fmt(points[0].y)}`;
  for (let index = 0; index < count - 1; index += 1) {
    const x1 = points[index].x + dx[index] / 3;
    const y1 = points[index].y + (tangent[index] * dx[index]) / 3;
    const x2 = points[index + 1].x - dx[index] / 3;
    const y2 = points[index + 1].y - (tangent[index + 1] * dx[index]) / 3;
    path += ` C ${fmt(x1)} ${fmt(y1)} ${fmt(x2)} ${fmt(y2)} ${fmt(points[index + 1].x)} ${fmt(points[index + 1].y)}`;
  }
  return path;
}

function buildSvg(days, trendValues) {
  const count = days.length;
  const values = days.map((day) => day.count);
  const trend = trendValues.map((value) => Math.max(0, value));
  const total = values.reduce((sum, value) => sum + value, 0);
  const active = values.filter((value) => value > 0).length;
  const bestValue = Math.max(...values);
  const bestIndex = values.indexOf(bestValue);
  const best = days[bestIndex];
  const scale = niceScale(bestValue);

  const X = (index) =>
    count === 1 ? (PLOT.x0 + PLOT.x1) / 2 : PLOT.x0 + (index / (count - 1)) * (PLOT.x1 - PLOT.x0);
  const Y = (value) => PLOT.y1 - (value / scale.max) * (PLOT.y1 - PLOT.y0);

  const linePoints = trend.map((value, index) => ({ x: X(index), y: Y(value) }));
  const linePath = linePoints.length > 0 ? monotonePath(linePoints) : "";
  const areaPath =
    linePoints.length > 0
      ? `${linePath} L ${fmt(linePoints[linePoints.length - 1].x)} ${fmt(BASE)} L ${fmt(linePoints[0].x)} ${fmt(BASE)} Z`
      : "";

  const windowLabel = `LAST ${count} DAY${count === 1 ? "" : "S"}`;
  const summary =
    total === 0
      ? `0 contributions · 0 active days · best day —`
      : `${total} contribution${total === 1 ? "" : "s"} · ${active} active day${active === 1 ? "" : "s"} · best day ${bestValue}`;

  const grid = [];
  for (let value = scale.step; value <= scale.max; value += scale.step) {
    const y = Y(value);
    grid.push(
      `<line x1="${PLOT.x0}" x2="${PLOT.x1}" y1="${fmt(y)}" y2="${fmt(y)}" stroke="${COLORS.border}" stroke-dasharray="3 7"/>`,
      `<text x="48" y="${fmt(y + 4)}" text-anchor="end" class="ag-tick">${value}</text>`,
    );
  }

  const tickStep = count > 45 ? 14 : 7;
  const xTicks = [];
  for (let index = 0; index < count; index += tickStep) {
    if (index === count - 1) continue;
    if (count - 1 - index <= 3) continue;
    const x = X(index);
    xTicks.push(
      `<line x1="${fmt(x)}" x2="${fmt(x)}" y1="${BASE}" y2="${BASE + 4}" stroke="${COLORS.border}"/>`,
      `<text x="${fmt(x)}" y="316" text-anchor="middle" class="ag-tick">${formatDate(days[index].date)}</text>`,
    );
  }
  if (count > 0) {
    const x = X(count - 1);
    xTicks.push(
      `<line x1="${fmt(x)}" x2="${fmt(x)}" y1="${BASE}" y2="${BASE + 4}" stroke="${COLORS.border}"/>`,
      `<text x="${fmt(x)}" y="316" text-anchor="middle" class="ag-tick">Today</text>`,
    );
  }

  const bars = days
    .map((day, index) => {
      if (day.count === 0) return "";
      const height = (day.count / scale.max) * (PLOT.y1 - PLOT.y0);
      const start = 0.02 + (index / Math.max(1, count - 1)) * 0.1;
      const end = start + 0.1;
      const isToday = index === count - 1;
      return `<g transform="translate(${fmt(X(index))},${BASE})"><g><animateTransform attributeName="transform" type="scale" dur="${CYCLE}s" repeatCount="indefinite" values="1 0;1 0;1 1;1 1;1 0;1 0" keyTimes="${kt(0, start, end, 0.88, 0.96, 1)}"/><rect x="-3" y="${fmt(-height)}" width="6" height="${fmt(height)}" rx="2" fill="${COLORS.bar}" fill-opacity="${isToday ? 0.2 : 0.35}"/></g></g>`;
    })
    .join("");

  const points = days
    .map((day, index) => {
      if (day.count === 0) return "";
      const reach =
        count === 1 ? DRAW[0] : DRAW[0] + ((DRAW[1] - DRAW[0]) * index) / (count - 1);
      const before = Math.max(0.0001, reach - 0.004);
      const after = reach + 0.01;
      return `<circle cx="${fmt(X(index))}" cy="${fmt(Y(day.count))}" r="2.8" fill="${COLORS.line}"><animate attributeName="opacity" dur="${CYCLE}s" repeatCount="indefinite" values="0;0;1;1;1;0;0" keyTimes="${kt(0, before, reach, after, 0.88, 0.96, 1)}"/><animate attributeName="r" dur="${CYCLE}s" repeatCount="indefinite" values="0;0;3.6;2.8;2.8;0;0" keyTimes="${kt(0, before, reach, after, 0.88, 0.96, 1)}"/></circle>`;
    })
    .join("");

  const peak =
    total === 0
      ? ""
      : (() => {
          const peakX = X(bestIndex);
          const peakY = Y(bestValue);
          const labelX = Math.min(Math.max(peakX, 110), 882);
          const labelY = peakY - 16 < 54 ? peakY + 26 : peakY - 16;
          return `<g><circle cx="${fmt(peakX)}" cy="${fmt(peakY)}" r="5" fill="none" stroke="${COLORS.peak}" stroke-width="2" opacity="0"><animate attributeName="opacity" dur="${CYCLE}s" repeatCount="indefinite" values="0;0;0.75;0;0" keyTimes="${kt(0, 0.36, 0.37, 0.44, 1)}"/><animate attributeName="r" dur="${CYCLE}s" repeatCount="indefinite" values="5;5;18;18" keyTimes="${kt(0, 0.36, 0.44, 1)}"/></circle><circle cx="${fmt(peakX)}" cy="${fmt(peakY)}" r="5" fill="${COLORS.peak}" opacity="0"><animate attributeName="opacity" dur="${CYCLE}s" repeatCount="indefinite" values="0;0;1;1;0;0" keyTimes="${kt(0, 0.36, 0.38, 0.88, 0.96, 1)}"/></circle><text x="${fmt(labelX)}" y="${fmt(labelY)}" text-anchor="middle" class="ag-peak" opacity="0">Best · ${formatDate(best.date)} · ${bestValue}<animate attributeName="opacity" dur="${CYCLE}s" repeatCount="indefinite" values="0;0;1;1;0;0" keyTimes="${kt(0, 0.38, 0.44, 0.88, 0.96, 1)}"/></text></g>`;
        })();

  const emptyNote =
    total === 0
      ? `<text x="496" y="184" text-anchor="middle" class="ag-note">No contributions in this window</text>`
      : "";

  return `<svg viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}" xmlns="http://www.w3.org/2000/svg" role="img"><title>Contribution activity for ${USERNAME}</title><desc>Daily contributions and a Gaussian-smoothed trend over the last ${count} days.${EXCLUDE_TODAY_FROM_TREND ? " The trend ends yesterday." : ""}</desc><style>.ag-text{font-family:'Segoe UI',-apple-system,BlinkMacSystemFont,'Helvetica Neue',Arial,sans-serif}.ag-eyebrow{font-size:14px;fill:${COLORS.muted};letter-spacing:1.8px;font-weight:600}.ag-summary{font-size:16px;fill:${COLORS.text}}.ag-tick{font-size:12px;fill:${COLORS.muted}}.ag-note{font-size:14px;fill:${COLORS.muted}}.ag-peak{font-size:13px;fill:${COLORS.peak}}.ag-legend{font-size:12px;fill:${COLORS.muted}}</style><defs><linearGradient id="ag-area" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${COLORS.bar}" stop-opacity="0.3"/><stop offset="1" stop-color="${COLORS.bar}" stop-opacity="0"/></linearGradient></defs><rect x="0.5" y="0.5" width="${WIDTH - 1}" height="${HEIGHT - 1}" rx="18" fill="${COLORS.card}" stroke="${COLORS.border}"/><g class="ag-text"><g opacity="0"><animate attributeName="opacity" dur="${CYCLE}s" repeatCount="indefinite" values="0;1;1;0;0" keyTimes="${kt(0, 0.06, 0.88, 0.96, 1)}"/><text x="${PLOT.x0}" y="34" class="ag-eyebrow">CONTRIBUTION GRAPH · ${windowLabel}</text><text x="${PLOT.x1}" y="34" text-anchor="end" class="ag-summary">${summary}</text><line x1="${PLOT.x0}" x2="${PLOT.x1}" y1="54" y2="54" stroke="${COLORS.border}" opacity="0.6"/><text x="${PLOT.x0}" y="68" class="ag-legend">Bars: contributions per day · Line: smoothed trend</text>${grid.join("")}<line x1="${PLOT.x0}" x2="${PLOT.x1}" y1="${BASE}" y2="${BASE}" stroke="${COLORS.border}"/>${xTicks.join("")}<path d="${areaPath}" fill="url(#ag-area)" opacity="0"><animate attributeName="opacity" dur="${CYCLE}s" repeatCount="indefinite" values="0;0;1;1;0;0" keyTimes="${kt(0, 0.2, 0.38, 0.88, 0.96, 1)}"/></path>${bars}<path d="${linePath}" pathLength="1" fill="none" stroke="${COLORS.line}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="1" stroke-dashoffset="1"><animate attributeName="stroke-dashoffset" dur="${CYCLE}s" repeatCount="indefinite" values="1;1;0;0;1;1" keyTimes="${kt(0, 0.08, 0.34, 0.88, 0.96, 1)}"/></path>${points}${peak}${emptyNote}<circle r="9" fill="${COLORS.line}" opacity="0"><animateMotion dur="${CYCLE}s" repeatCount="indefinite" calcMode="linear" path="${linePath}" keyPoints="0;0;1;1;0;0" keyTimes="${kt(0, 0.08, 0.34, 0.88, 0.96, 1)}"/><animate attributeName="opacity" dur="${CYCLE}s" repeatCount="indefinite" values="0;0;0.16;0.16;0;0" keyTimes="${kt(0, 0.08, 0.1, 0.34, 0.36, 1)}"/></circle><circle r="4" fill="${COLORS.line}" opacity="0"><animateMotion dur="${CYCLE}s" repeatCount="indefinite" calcMode="linear" path="${linePath}" keyPoints="0;0;1;1;0;0" keyTimes="${kt(0, 0.08, 0.34, 0.88, 0.96, 1)}"/><animate attributeName="opacity" dur="${CYCLE}s" repeatCount="indefinite" values="0;0;1;1;0;0" keyTimes="${kt(0, 0.08, 0.1, 0.34, 0.36, 1)}"/></circle></g></g></svg>`;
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
    values[10] = 4; // Nov 13: the isolated bar that used to create a shelf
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
      `Nov 13 is still a shelf (${smoothed[10].toFixed(2)} vs ${smoothed[16].toFixed(2)})`,
    );
    return `peak on the spike day; Nov 13 ${smoothed[10].toFixed(2)} vs Nov 19 ${smoothed[16].toFixed(2)}`;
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
      const nov13 = days.findIndex((day) => day.date.endsWith("-11-13"));
      if (nov13 >= 0 && nov13 + 6 < trend.length) {
        assertTest(
          trend[nov13] > trend[nov13 + 6] * 1.5,
          `Nov 13 is still a shelf (${trend[nov13].toFixed(2)} vs ${trend[nov13 + 6].toFixed(2)})`,
        );
      }
      results.push({
        name: "real data",
        pass: true,
        detail: `peak ${days[trendPeakIndex].date} (${trendPeak.toFixed(2)})`,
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

  const { days, trend } = prepareWindow(allDays, WINDOW_DAYS);
  if (days.length === 0) throw new Error("no days in the selected window");

  const trendForChart = EXCLUDE_TODAY_FROM_TREND ? trend.slice(0, -1) : trend;
  const svg = buildSvg(days, trendForChart);
  writeIfChanged(OUT_FILE, svg);
}

main().catch((error) => {
  console.error(`activity graph: ${error.message}`);
  process.exit(1);
});
