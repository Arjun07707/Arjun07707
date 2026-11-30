import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const USERNAME = process.env.USERNAME || "Arjun07707";
const TOKEN = process.env.GITHUB_TOKEN;
const WINDOW_DAYS = Math.max(1, Number.parseInt(process.env.WINDOW_DAYS || "30", 10) || 30);
const OUT_FILE = process.env.OUT_FILE || "assets/activity-graph.svg";
const SAMPLE_ARG = process.argv.find((arg) => arg === "--sample" || arg.startsWith("--sample="));
const SAMPLE_MODE = SAMPLE_ARG?.includes("=") ? SAMPLE_ARG.split("=")[1] : "normal";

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

  for (let index = 0; index < count; index += 1) {
    let value = 0;
    if (mode === "normal") value = SAMPLE_PATTERN[index % SAMPLE_PATTERN.length];
    if (mode === "single") value = index === Math.floor(count / 2) ? 1 : 0;
    if (mode === "spike") value = index === Math.floor(count / 2) ? 42 : 0;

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

function windowDays(days, count) {
  return days
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-count);
}

function rolling7(values) {
  return values.map((_, index) => {
    const window = values.slice(Math.max(0, index - 6), index + 1);
    return window.reduce((sum, value) => sum + value, 0) / window.length;
  });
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

function buildSvg(days) {
  const count = days.length;
  const values = days.map((day) => day.count);
  const trend = rolling7(values);
  const total = values.reduce((sum, value) => sum + value, 0);
  const active = values.filter((value) => value > 0).length;
  const bestValue = Math.max(...values);
  const bestIndex = values.indexOf(bestValue);
  const best = days[bestIndex];
  const scale = niceScale(bestValue);

  const X = (index) =>
    count === 1 ? (PLOT.x0 + PLOT.x1) / 2 : PLOT.x0 + (index / (count - 1)) * (PLOT.x1 - PLOT.x0);
  const Y = (value) => PLOT.y1 - (value / scale.max) * (PLOT.y1 - PLOT.y0);

  const linePoints = days.map((day, index) => ({ x: X(index), y: Y(trend[index]) }));
  const linePath = monotonePath(linePoints);
  const areaPath =
    count === 1
      ? `${linePath} L ${fmt(PLOT.x1)} ${fmt(BASE)} L ${fmt(PLOT.x0)} ${fmt(BASE)} Z`
      : `${linePath} L ${fmt(X(count - 1))} ${fmt(BASE)} L ${fmt(X(0))} ${fmt(BASE)} Z`;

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
      return `<g transform="translate(${fmt(X(index))},${BASE})"><g><animateTransform attributeName="transform" type="scale" dur="${CYCLE}s" repeatCount="indefinite" values="1 0;1 0;1 1;1 1;1 0;1 0" keyTimes="${kt(0, start, end, 0.88, 0.96, 1)}"/><rect x="-3" y="${fmt(-height)}" width="6" height="${fmt(height)}" rx="2" fill="${COLORS.bar}" fill-opacity="0.35"/></g></g>`;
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

  return `<svg viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}" xmlns="http://www.w3.org/2000/svg" role="img"><title>Contribution activity for ${USERNAME}</title><desc>Daily contributions and a 7-day trend over the last ${count} days.</desc><style>.ag-text{font-family:'Segoe UI',-apple-system,BlinkMacSystemFont,'Helvetica Neue',Arial,sans-serif}.ag-eyebrow{font-size:14px;fill:${COLORS.muted};letter-spacing:1.8px;font-weight:600}.ag-summary{font-size:16px;fill:${COLORS.text}}.ag-tick{font-size:12px;fill:${COLORS.muted}}.ag-note{font-size:14px;fill:${COLORS.muted}}.ag-peak{font-size:13px;fill:${COLORS.peak}}</style><defs><linearGradient id="ag-area" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${COLORS.bar}" stop-opacity="0.3"/><stop offset="1" stop-color="${COLORS.bar}" stop-opacity="0"/></linearGradient></defs><rect x="0.5" y="0.5" width="${WIDTH - 1}" height="${HEIGHT - 1}" rx="18" fill="${COLORS.card}" stroke="${COLORS.border}"/><g class="ag-text"><g opacity="0"><animate attributeName="opacity" dur="${CYCLE}s" repeatCount="indefinite" values="0;1;1;0;0" keyTimes="${kt(0, 0.06, 0.88, 0.96, 1)}"/><text x="${PLOT.x0}" y="34" class="ag-eyebrow">CONTRIBUTION GRAPH · ${windowLabel}</text><text x="${PLOT.x1}" y="34" text-anchor="end" class="ag-summary">${summary}</text><line x1="${PLOT.x0}" x2="${PLOT.x1}" y1="54" y2="54" stroke="${COLORS.border}" opacity="0.6"/>${grid.join("")}<line x1="${PLOT.x0}" x2="${PLOT.x1}" y1="${BASE}" y2="${BASE}" stroke="${COLORS.border}"/>${xTicks.join("")}<path d="${areaPath}" fill="url(#ag-area)" opacity="0"><animate attributeName="opacity" dur="${CYCLE}s" repeatCount="indefinite" values="0;0;1;1;0;0" keyTimes="${kt(0, 0.2, 0.38, 0.88, 0.96, 1)}"/></path>${bars}<path d="${linePath}" pathLength="1" fill="none" stroke="${COLORS.line}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="1" stroke-dashoffset="1"><animate attributeName="stroke-dashoffset" dur="${CYCLE}s" repeatCount="indefinite" values="1;1;0;0;1;1" keyTimes="${kt(0, 0.08, 0.34, 0.88, 0.96, 1)}"/></path>${points}${peak}${emptyNote}<circle r="9" fill="${COLORS.line}" opacity="0"><animateMotion dur="${CYCLE}s" repeatCount="indefinite" calcMode="linear" path="${linePath}" keyPoints="0;0;1;1;0;0" keyTimes="${kt(0, 0.08, 0.34, 0.88, 0.96, 1)}"/><animate attributeName="opacity" dur="${CYCLE}s" repeatCount="indefinite" values="0;0;0.16;0.16;0;0" keyTimes="${kt(0, 0.08, 0.1, 0.34, 0.36, 1)}"/></circle><circle r="4" fill="${COLORS.line}" opacity="0"><animateMotion dur="${CYCLE}s" repeatCount="indefinite" calcMode="linear" path="${linePath}" keyPoints="0;0;1;1;0;0" keyTimes="${kt(0, 0.08, 0.34, 0.88, 0.96, 1)}"/><animate attributeName="opacity" dur="${CYCLE}s" repeatCount="indefinite" values="0;0;1;1;0;0" keyTimes="${kt(0, 0.08, 0.1, 0.34, 0.36, 1)}"/></circle></g></g></svg>`;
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

async function main() {
  const days = SAMPLE_ARG
    ? windowDays(sampleDays(WINDOW_DAYS, SAMPLE_MODE), WINDOW_DAYS)
    : windowDays(await fetchCalendar(), WINDOW_DAYS);

  if (days.length === 0) throw new Error("no days in the selected window");

  const svg = buildSvg(days);
  writeIfChanged(OUT_FILE, svg);
}

main().catch((error) => {
  console.error(`activity graph: ${error.message}`);
  process.exit(1);
});
