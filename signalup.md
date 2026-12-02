All four problems are fixed in a full replacement for scripts/playable-signal.mjs. I ran it on generated test years (a typical year, a fully lit year, a one-day year and an empty year). The SVGs are valid XML and render with no console errors, but I haven't run it on your real GitHub data.

What changed
Problem	Cause	Fix
Not every contribution was shot	The script kept only the 8 busiest days and dropped more to fit 12s	Every lit day is now a target. The ship sweeps left to right and fires bottom to top inside each column. The script throws an error if any lit cell has no shot.
"LOCKED" readout missing on most dates	The readout existed only for the few targeted days	Each target has its own readout, shown from its lock until the next lock, so it never goes blank.
Rocket popped back in at the last second	The ship flew off the right edge and re-entered from the left when the loop restarted	The ship never leaves the card. It starts at a home spot on the left and glides back there after the sweep, so the loop restarts cleanly.
Single vertical green stick	The idle scan line, which swept across the grid. The bolt was also a thin vertical line.	The scan line is removed, and the bolt is now a small glowing dot.

I also made the data layer safer:

Cells are placed by the API's weekday field instead of array position, so a partial first or last week can't land cells in the wrong row.
Future-dated days are ignored.
The calendar must be 52–54 weeks wide, and the script warns if the day counts don't add up to the API total.
It reads GITHUB_LOGIN and falls back to GITHUB_REPOSITORY_OWNER. It no longer falls back to USERNAME or a hard-coded name.
A PS_FIXTURE option lets you test offline from a saved payload.

At the end of the loop the header reads SIGNAL CLEAR · N contributions cleared, and the final score matches the total of the shot days.

The two cells that don't exist

I can't tell from the code alone. The script only draws a cell when the API returns a count above 0 for that date, so it can't invent one. Run it with debug on:

DEBUG=1 GITHUB_LOGIN=Arjun07707 GITHUB_TOKEN=... node scripts/playable-signal.mjs

It prints the last 25 lit days (date, weekday, column, count) and restrictedContributionsCount. Compare the last two weeks against the tooltips on your profile.

The dates are in the output but not on your profile: the data differs (token type, private contributions, or UTC dates, where a commit after midnight IST counts for the previous day).
The dates aren't in the output: you were looking at an old committed SVG.
Trade-off to know about

Every day gets a shot and a readable label, so the loop length grows with your activity. A year with 120 active days gives a loop of about 28s, and the file is about 320 KB. A year with a contribution every single day would run about 80s and reach about 1 MB. If that's too slow, lower maxLoop, or edit TIMING to speed up shots, but the readouts get harder to read.

scripts/playable-signal.mjs (full replacement)
js
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const CARD = { w: 960, h: 200, rx: 12 };
const GRID = { cell: 10, gap: 3, rows: 7, top: 62 };
const PITCH = GRID.cell + GRID.gap;
const GUTTER = 28;
const SHIP_Y = 174;
const FONT = { header: 14, month: 11, hud: 12, read: 11 };

// Every event is written in seconds. Every lit day gets a shot, so the loop
// length is whatever the schedule needs; `k` shrinks the per-shot timings
// (never below minScale) when a busy year would run past maxLoop.
const TIMING = {
  intro: 0.6,
  moveBase: 0.12,
  movePerCol: 0.01,
  moveMax: 0.4,
  lock: 0.1,
  shotFlight: 0.1,
  shotGap: 0.04,
  cellGap: 0.04,
  impact: 0.3,
  settle: 0.3,
  outro: 1.8,
  returnDelay: 0.25,
  returnTime: 1.0,
  minLoop: 8,
  maxLoop: 30,
  minScale: 0.5,
};

const COLORS = {
  bg: "#05070D",
  border: "#202C40",
  empty: "#10151C",
  text: "#8b949e",
  textDim: "#6e7681",
  levels: ["#0e4429", "#006d32", "#26a641", "#39d353"],
  hit: "#d7ffe2",
  mint: "#7de8d5",
  accent: "#39d353",
  ship: "#7ee787",
  cockpit: "#05070D",
  bolt: "#42D9FF",
};

const LEVEL_VALUE = {
  NONE: 0,
  FIRST_QUARTILE: 1,
  SECOND_QUARTILE: 2,
  THIRD_QUARTILE: 3,
  FOURTH_QUARTILE: 4,
};
const LEVELS = [3, 7, 14];

const OUTPUT = fileURLToPath(new URL("../assets/playable-signal.svg", import.meta.url));
const LOGIN = process.env.GITHUB_LOGIN || process.env.GITHUB_REPOSITORY_OWNER || "";
const TOKEN = process.env.GITHUB_TOKEN;
const FIXTURE = process.env.PS_FIXTURE; // path to a saved GraphQL payload, for offline tests
const DEBUG = Boolean(process.env.DEBUG);

const QUERY = `query($login: String!) {
  user(login: $login) {
    contributionsCollection {
      restrictedContributionsCount
      contributionCalendar {
        totalContributions
        weeks {
          contributionDays {
            date
            weekday
            contributionCount
            contributionLevel
          }
        }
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

const f = (value) => {
  const rounded = Math.round(value * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
};

function keyTimes(times, loop, label = "keyTimes") {
  const out = [];
  for (const time of times) {
    const value = Math.round(Math.min(1, Math.max(0, time / loop)) * 1e6) / 1e6;
    if (out.length > 0 && value <= out[out.length - 1]) {
      throw new Error(`${label} is not strictly increasing at ${time}s`);
    }
    out.push(value);
  }
  if (out.length < 2 || out[0] !== 0 || out[out.length - 1] !== 1) {
    throw new Error(`${label} must start at 0 and end at 1`);
  }
  return out
    .map((value) => value.toFixed(6).replace(/0+$/, "").replace(/\.$/, ""))
    .join(";");
}

function mergeEvents(events, loop) {
  const sorted = events
    .filter((event) => event.t >= 0 && event.t <= loop)
    .sort((a, b) => a.t - b.t);
  const out = [];
  for (const event of sorted) {
    if (out.length > 0 && event.t - out[out.length - 1].t < 1e-6) {
      out[out.length - 1] = event;
    } else {
      out.push(event);
    }
  }
  if (out.length === 0) out.push({ t: 0, v: 0 });
  if (out[0].t !== 0) out.unshift({ t: 0, v: out[0].v });
  if (out[out.length - 1].t !== loop) out.push({ t: loop, v: out[out.length - 1].v });
  return out;
}

function levelFor(count) {
  if (count <= LEVELS[0]) return 1;
  if (count <= LEVELS[1]) return 2;
  if (count <= LEVELS[2]) return 3;
  return 4;
}

function monthName(date) {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    timeZone: "UTC",
  });
}

function shortDate(date) {
  if (!date) return "";
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

async function loadPayload() {
  if (FIXTURE) return JSON.parse(readFileSync(FIXTURE, "utf8"));

  if (!LOGIN) throw new Error("set GITHUB_LOGIN (or run inside Actions)");
  if (!TOKEN) throw new Error("GITHUB_TOKEN is empty");

  const response = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      Authorization: `bearer ${TOKEN}`,
      "Content-Type": "application/json",
      "User-Agent": "playable-signal",
    },
    body: JSON.stringify({ query: QUERY, variables: { login: LOGIN } }),
  });

  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload || payload.errors) {
    const detail = payload?.errors ? JSON.stringify(payload.errors) : `HTTP ${response.status}`;
    throw new Error(`GitHub GraphQL failed: ${detail}`);
  }
  return payload;
}

async function fetchCalendar() {
  const payload = await loadPayload();
  const collection = payload.data?.user?.contributionsCollection;
  const calendar = collection?.contributionCalendar;
  if (!calendar || !Array.isArray(calendar.weeks) || calendar.weeks.length === 0) {
    throw new Error("GitHub GraphQL returned no contribution calendar");
  }

  const today = new Date().toISOString().slice(0, 10);

  // Rows come from the API's weekday (0 = Sunday), not array position, so a
  // partial first or last week can never shift cells into the wrong row.
  const weeks = calendar.weeks.map((week) => {
    const rows = Array(7).fill(null);
    (week.contributionDays || []).forEach((day, index) => {
      const row = Number.isInteger(day.weekday) ? day.weekday : index;
      if (row < 0 || row > 6 || !day.date || day.date > today) return;
      const count = Math.max(0, Number(day.contributionCount) || 0);
      rows[row] = {
        date: day.date,
        count,
        level: count > 0 ? LEVEL_VALUE[day.contributionLevel] || levelFor(count) : 0,
      };
    });
    return rows;
  });

  const days = weeks.flat().filter(Boolean);
  if (days.length === 0) throw new Error("contribution calendar is empty");
  if (weeks.length < 52 || weeks.length > 54) {
    throw new Error(`unexpected calendar width: ${weeks.length} weeks`);
  }

  const sum = days.reduce((acc, day) => acc + day.count, 0);
  const total = Number(calendar.totalContributions) || sum;
  if (sum !== total) console.warn(`signal: day counts sum to ${sum}, API total is ${total}`);

  const activeDays = days.filter((day) => day.count > 0).length;
  const restricted = Number(collection.restrictedContributionsCount) || 0;

  return {
    weeks,
    total,
    activeDays,
    restricted,
    first: days[0].date,
    last: days[days.length - 1].date,
  };
}

function layout(cols) {
  const gridW = cols * PITCH - GRID.gap;
  const gridH = GRID.rows * PITCH - GRID.gap;
  const x0 = (CARD.w - gridW) / 2;
  const cellX = (col) => x0 + col * PITCH;
  return {
    gridW,
    gridH,
    x0,
    cellX,
    cellY: (row) => GRID.top + row * PITCH,
    noseX: (col) => cellX(col) + GRID.cell / 2,
    homeX: x0 + 24,
  };
}

const cellPath = (x, y, w, h) => `M${f(x)},${f(y)}h${w}v${h}h${-w}z`;

function collectLit(weeks) {
  const lit = [];
  weeks.forEach((days, col) => {
    days.forEach((day, row) => {
      if (day && day.count > 0) lit.push({ col, row, ...day });
    });
  });
  return lit;
}

const shotsFor = (level) => (level >= 3 ? 2 : 1);

// Every lit cell becomes a target. The ship sweeps left to right and, inside
// a column, shoots bottom to top. Firing hands over to the next target as
// soon as the last bolt lands; impact effects play on their own.
function scheduleFor(targets, geo, k) {
  const s = (value) => value * k;
  let cursor = TIMING.intro;
  let previousX = geo.homeX;
  let lastImpactEnd = 0;

  const steps = targets.map((target, index) => {
    const x = geo.noseX(target.col);
    const dist = Math.abs(x - previousX);
    const move =
      dist < 0.01
        ? 0
        : s(Math.min(TIMING.moveMax, TIMING.moveBase + (dist / PITCH) * TIMING.movePerCol));
    const moveStart = cursor;
    const arrive = moveStart + move;
    const lockStart = arrive;
    const lockEnd = arrive + s(TIMING.lock);
    const hits = [];

    for (let shot = 0; shot < shotsFor(target.level); shot += 1) {
      const start = lockEnd + shot * s(TIMING.shotFlight + TIMING.shotGap);
      hits.push({ start, end: start + s(TIMING.shotFlight) });
    }

    const impactStart = hits[hits.length - 1].end;
    const impactEnd = impactStart + s(TIMING.impact);
    cursor = impactStart + s(TIMING.cellGap);
    previousX = x;
    lastImpactEnd = Math.max(lastImpactEnd, impactEnd);

    return { target, index, x, move, moveStart, arrive, lockStart, lockEnd, hits, impactStart, impactEnd };
  });

  let outroStart = Math.max(cursor, lastImpactEnd) + TIMING.settle;
  const raw = outroStart + TIMING.outro;
  if (raw < TIMING.minLoop) outroStart += TIMING.minLoop - raw;
  return { steps, outroStart, total: outroStart + TIMING.outro, k };
}

function planFor(targets, geo) {
  let plan = scheduleFor(targets, geo, 1);
  for (let k = 0.95; plan.total > TIMING.maxLoop && k >= TIMING.minScale - 1e-9; k -= 0.05) {
    plan = scheduleFor(targets, geo, Math.round(k * 100) / 100);
  }
  return plan;
}

function sparkPath() {
  const parts = [];
  for (let index = 0; index < 6; index += 1) {
    const angle = ((-90 + index * 60) * Math.PI) / 180;
    const inner = 7;
    const outer = index % 2 === 0 ? 16 : 20;
    parts.push(
      `M${f(Math.cos(angle) * inner)},${f(Math.sin(angle) * inner)}` +
        `L${f(Math.cos(angle) * outer)},${f(Math.sin(angle) * outer)}`,
    );
  }
  return parts.join("");
}

function buildSvg({ weeks, total, activeDays, first, last }) {
  const cols = weeks.length;
  const geo = layout(cols);
  const { gridW, gridH, x0, cellX, cellY, noseX, homeX } = geo;

  const targets = collectLit(weeks).sort((a, b) => a.col - b.col || b.row - a.row);
  const plan = planFor(targets, geo);
  if (plan.steps.length !== targets.length) throw new Error("a lit cell was left without a shot");
  const { steps, outroStart } = plan;
  const loop = Math.ceil(plan.total * 1000) / 1000;
  const dur = `${loop}s`;
  const clearedTotal = targets.reduce((sum, target) => sum + target.count, 0);

  // ---- Ship path: starts at home, sweeps, then glides back home. It never
  // leaves the card, so the loop restarts without the ship popping back in.
  const stops = [{ t: 0, x: homeX }];
  const goTo = (from, to, x) => {
    const lastStop = stops[stops.length - 1];
    if (from > lastStop.t + 1e-6) stops.push({ t: from, x: lastStop.x });
    if (to > stops[stops.length - 1].t + 1e-6) stops.push({ t: to, x });
  };
  steps.forEach((step) => {
    if (step.move > 0) goTo(step.moveStart, step.arrive, step.x);
  });
  const returnStart = outroStart + TIMING.returnDelay;
  const returnEnd = returnStart + TIMING.returnTime;
  goTo(returnStart, returnEnd, homeX);
  if (loop > stops[stops.length - 1].t + 1e-6) stops.push({ t: loop, x: homeX });

  const shipSplines = stops
    .slice(1)
    .map((stop, index) => (Math.abs(stop.x - stops[index].x) > 0.01 ? ".4 0 .2 1" : "0 0 1 1"))
    .join(";");

  const bankEvents = [{ t: 0, v: 0 }];
  const trailEvents = [{ t: 0, v: 0 }];
  for (let index = 1; index < stops.length; index += 1) {
    const from = stops[index - 1];
    const to = stops[index];
    const dx = to.x - from.x;
    if (to.t - from.t > 0.05 && Math.abs(dx) > 0.5) {
      const mid = (from.t + to.t) / 2;
      bankEvents.push({ t: from.t, v: 0 }, { t: mid, v: dx > 0 ? 8 : -8 }, { t: to.t, v: 0 });
      trailEvents.push({ t: from.t, v: 0 }, { t: mid, v: 0.3 }, { t: to.t, v: 0 });
    }
  }
  bankEvents.push({ t: loop, v: 0 });
  trailEvents.push({ t: loop, v: 0 });
  const bank = mergeEvents(bankEvents, loop);
  const trail = mergeEvents(trailEvents, loop);

  // ---- Month labels
  const months = [];
  let lastMonth = "";
  let lastLabelCol = -99;
  weeks.forEach((days, col) => {
    const date = days.find(Boolean)?.date;
    if (!date) return;
    const month = date.slice(0, 7);
    if (month === lastMonth) return;
    lastMonth = month;
    if (col === 0 && Number(date.slice(8, 10)) > 7) return;
    if (col - lastLabelCol < 3) return;
    lastLabelCol = col;
    months.push(
      `<text class="ps-month" x="${f(cellX(col))}" y="${f(GRID.top - 9)}">${esc(monthName(date))}</text>`,
    );
  });

  // ---- Static cells (targets are drawn separately so they can animate)
  const targetKeys = new Set(targets.map((target) => `${target.col}:${target.row}`));
  const levelCells = [[], [], [], []];
  const empty = [];
  weeks.forEach((days, col) => {
    days.forEach((day, row) => {
      if (!day) return;
      const cell = cellPath(cellX(col), cellY(row), GRID.cell, GRID.cell);
      empty.push(cell);
      if (day.count > 0 && !targetKeys.has(`${col}:${row}`)) levelCells[day.level - 1].push(cell);
    });
  });
  const bundle = (cells, className) =>
    cells.length > 0 ? `<path class="${className}" d="${cells.join("")}"/>` : "";

  let running = 0;
  const cumulative = steps.map((step) => (running += step.target.count));

  const targetsSvg = steps.map((step, index) => {
    const { target } = step;
    const x = cellX(target.col);
    const y = cellY(target.row);
    const cx = noseX(target.col);
    const cy = y + GRID.cell / 2;
    const color = COLORS.levels[target.level - 1];
    const next = steps[index + 1];
    const resetStart = outroStart + 0.1 + (target.col / cols) * 0.8;
    const resetEnd = resetStart + 0.3;

    const cellKeys = keyTimes(
      [0, step.impactStart, step.impactStart + 0.06, step.impactStart + 0.24, resetStart, resetEnd, loop],
      loop,
      "cell",
    );
    const ringKeys = keyTimes([0, step.impactStart, step.impactStart + 0.08, step.impactEnd, loop], loop, "ring");
    const reticleKeys = keyTimes([0, step.lockStart, step.lockStart + 0.04, step.lockEnd, loop], loop, "reticle");
    const sparkKeys = keyTimes([0, step.impactStart, step.impactStart + 0.05, step.impactStart + 0.4, loop], loop, "sparks");

    const bolts = step.hits
      .map((hit) => {
        const margin = Math.min(0.02, (hit.end - hit.start) * 0.25);
        const travelKeys = keyTimes([0, hit.start, hit.end, loop], loop, "bolt travel");
        const fadeKeys = keyTimes(
          [0, hit.start, hit.start + margin, hit.end - margin, hit.end, loop],
          loop,
          "bolt fade",
        );
        return `<g opacity="0">
        <animateTransform attributeName="transform" type="translate" keyTimes="${travelKeys}" values="${f(cx)},${SHIP_Y - 7};${f(cx)},${SHIP_Y - 7};${f(cx)},${f(cy)};${f(cx)},${f(cy)}" dur="${dur}" repeatCount="indefinite"/>
        <animate attributeName="opacity" keyTimes="${fadeKeys}" values="0;0;1;1;0;0" dur="${dur}" repeatCount="indefinite"/>
        <use href="#ps-bolt"/>
      </g>`;
      })
      .join("\n      ");

    // Readout: visible from this lock until the next lock, so every date
    // shows and the text never blanks between targets.
    const readEnd = next ? next.lockStart : outroStart + 0.1;
    const readKeys = keyTimes([0, step.lockStart, readEnd, loop], loop, "readout");
    const scoreKeys = next
      ? keyTimes([0, step.impactStart, next.impactStart, loop], loop, "score")
      : keyTimes([0, step.impactStart, loop], loop, "score");
    const scoreValues = next ? "0;1;0;0" : "0;1;1";
    const score = `SCORE ${String(cumulative[index]).padStart(4, "0")}`;
    const readout =
      `LOCKED \u00b7 ${shortDate(target.date)} \u00b7 ` +
      `${target.count} contribution${target.count === 1 ? "" : "s"}`;

    return `<g>
      <rect x="${f(x)}" y="${f(y)}" width="${GRID.cell}" height="${GRID.cell}" fill="${color}">
        <animate attributeName="fill" keyTimes="${cellKeys}" values="${color};${color};${COLORS.hit};${COLORS.empty};${COLORS.empty};${color};${color}" dur="${dur}" repeatCount="indefinite"/>
      </rect>
      <circle class="ps-reticle" cx="${f(cx)}" cy="${f(cy)}" r="9" opacity="0">
        <animate attributeName="r" keyTimes="${reticleKeys}" values="19.8;19.8;9;9;9" dur="${dur}" repeatCount="indefinite"/>
        <animate attributeName="opacity" keyTimes="${reticleKeys}" values="0;0;0.85;0;0" dur="${dur}" repeatCount="indefinite"/>
      </circle>
      <circle class="ps-ring" cx="${f(cx)}" cy="${f(cy)}" r="4" opacity="0">
        <animate attributeName="r" keyTimes="${ringKeys}" values="4;4;14;14;14" dur="${dur}" repeatCount="indefinite"/>
        <animate attributeName="opacity" keyTimes="${ringKeys}" values="0;0;0.8;0;0" dur="${dur}" repeatCount="indefinite"/>
      </circle>
      <g transform="translate(${f(cx)} ${f(cy)})">
        <g opacity="0">
          <animate attributeName="opacity" keyTimes="${sparkKeys}" values="0;0;0.9;0;0" dur="${dur}" repeatCount="indefinite"/>
          <animateTransform attributeName="transform" type="scale" keyTimes="${sparkKeys}" values="0.2;0.2;1;1;1" dur="${dur}" repeatCount="indefinite"/>
          <use href="#ps-sparks"/>
        </g>
      </g>
      ${bolts}
      <text class="ps-score" x="932" y="30" text-anchor="end" opacity="0">${esc(score)}
        <animate attributeName="opacity" calcMode="discrete" keyTimes="${scoreKeys}" values="${scoreValues}" dur="${dur}" repeatCount="indefinite"/>
      </text>
      <text class="ps-read" x="800" y="30" text-anchor="end" opacity="0">${esc(readout)}
        <animate attributeName="opacity" calcMode="discrete" keyTimes="${readKeys}" values="0;1;0;0" dur="${dur}" repeatCount="indefinite"/>
      </text>
    </g>`;
  });

  // Idle score (before the first hit) and the end-of-loop summary.
  const firstImpact = steps.length > 0 ? steps[0].impactStart : outroStart;
  const baseScore = `<text class="ps-score" x="932" y="30" text-anchor="end">SCORE 0000
      <animate attributeName="opacity" calcMode="discrete" keyTimes="${keyTimes([0, firstImpact, loop], loop, "base score")}" values="1;0;0" dur="${dur}" repeatCount="indefinite"/>
    </text>`;
  const clearLine =
    `<text class="ps-read" x="800" y="30" text-anchor="end" opacity="0">` +
    `SIGNAL CLEAR \u00b7 ${nf.format(clearedTotal)} contribution${clearedTotal === 1 ? "" : "s"} cleared` +
    `<animate attributeName="opacity" calcMode="discrete" keyTimes="${keyTimes([0, outroStart + 0.1, loop], loop, "clear")}" values="0;1;1" dur="${dur}" repeatCount="indefinite"/>` +
    `</text>`;

  const title = `Playable Signal \u2014 ${nf.format(total)} contributions across ${nf.format(activeDays)} active days`;
  const description =
    `Animated contribution grid for @${LOGIN || "profile"}, ${first} to ${last}. ` +
    (steps.length > 0
      ? `A ship sweeps the year and shoots every one of the ${nf.format(steps.length)} active days; each hit brightens, clears and returns. `
      : "A ship waits above an empty grid. ") +
    "Public contributions only.";

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD.w}" height="${CARD.h}" viewBox="0 0 ${CARD.w} ${CARD.h}" role="img" aria-labelledby="ps-title ps-desc">
<title id="ps-title">${esc(title)}</title>
<desc id="ps-desc">${esc(description)}</desc>
<defs>
  <clipPath id="ps-clip"><rect x="0.5" y="0.5" width="${CARD.w - 1}" height="${CARD.h - 1}" rx="${CARD.rx - 0.5}"/></clipPath>
  <radialGradient id="ps-glow">
    <stop offset="0" stop-color="${COLORS.bolt}" stop-opacity="0.6"/>
    <stop offset="1" stop-color="${COLORS.bolt}" stop-opacity="0"/>
  </radialGradient>
  <g id="ps-bolt">
    <circle r="6" fill="url(#ps-glow)"/>
    <circle r="2.4" fill="${COLORS.bolt}"/>
  </g>
  <path id="ps-sparks" d="${sparkPath()}" fill="none" stroke="${COLORS.mint}" stroke-width="1.3" stroke-linecap="round"/>
  <style>
    .ps-card text { font-family: 'Segoe UI', -apple-system, BlinkMacSystemFont, 'Helvetica Neue', Arial, sans-serif; }
    .ps-header { font-family: 'Cascadia Mono', 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace; font-size: ${FONT.header}px; letter-spacing: 2px; font-weight: 600; fill: ${COLORS.text}; }
    .ps-month { font-size: ${FONT.month}px; fill: ${COLORS.textDim}; }
    .ps-score { font-family: 'Cascadia Mono', 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace; font-size: ${FONT.hud}px; letter-spacing: 1px; font-weight: 600; fill: ${COLORS.accent}; }
    .ps-read { font-family: 'Cascadia Mono', 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace; font-size: ${FONT.read}px; letter-spacing: 0.5px; fill: ${COLORS.mint}; }
    .ps-empty { fill: ${COLORS.empty}; }
    .ps-level-1 { fill: ${COLORS.levels[0]}; }
    .ps-level-2 { fill: ${COLORS.levels[1]}; }
    .ps-level-3 { fill: ${COLORS.levels[2]}; }
    .ps-level-4 { fill: ${COLORS.levels[3]}; }
    .ps-reticle { fill: none; stroke: ${COLORS.mint}; stroke-width: 1.2; }
    .ps-ring { fill: none; stroke: ${COLORS.mint}; stroke-width: 1.4; }
    .ps-engine { fill: ${COLORS.accent}; }
  </style>
</defs>
<rect x="0.5" y="0.5" width="${CARD.w - 1}" height="${CARD.h - 1}" rx="${CARD.rx - 0.5}" fill="${COLORS.bg}" stroke="${COLORS.border}" stroke-opacity="0.6"/>
<g class="ps-card" clip-path="url(#ps-clip)">
  <text class="ps-header" x="${GUTTER}" y="30">PLAYABLE SIGNAL \u00b7 @${esc(LOGIN || "profile")}</text>
  ${baseScore}
  ${clearLine}
  ${months.join("\n  ")}
  <line x1="${f(x0 - 8)}" y1="${SHIP_Y}" x2="${f(x0 + gridW + 8)}" y2="${SHIP_Y}" stroke="${COLORS.border}" stroke-opacity="0.55" stroke-dasharray="2 7"/>
  <g class="ps-grid">
    ${bundle(empty, "ps-empty")}
    ${levelCells.map((cells, index) => bundle(cells, `ps-level-${index + 1}`)).filter(Boolean).join("\n    ")}
  </g>
  ${targetsSvg.join("\n  ")}
  <g transform="translate(0 ${SHIP_Y})">
    <g class="ps-ship">
      <animateTransform attributeName="transform" type="translate" calcMode="spline" keySplines="${shipSplines}" keyTimes="${keyTimes(stops.map((stop) => stop.t), loop, "ship")}" values="${stops.map((stop) => `${f(stop.x)},0`).join(";")}" dur="${dur}" repeatCount="indefinite"/>
      <g class="ps-ship-bank">
        <animateTransform attributeName="transform" type="rotate" keyTimes="${keyTimes(bank.map((event) => event.t), loop, "bank")}" values="${bank.map((event) => `${f(event.v)} -16 0`).join(";")}" dur="${dur}" repeatCount="indefinite"/>
        <path d="M-30,-6 L-76,0 L-30,6 Z" fill="${COLORS.ship}" opacity="0">
          <animate attributeName="opacity" keyTimes="${keyTimes(trail.map((event) => event.t), loop, "trail")}" values="${trail.map((event) => f(event.v)).join(";")}" dur="${dur}" repeatCount="indefinite"/>
        </path>
        <path class="ps-engine" d="M -33,0 L -45,-4 L -45,4 Z">
          <animate attributeName="opacity" values="0.3;0.75;0.3" keyTimes="0;0.5;1" dur="0.5s" repeatCount="indefinite"/>
        </path>
        <path d="M 0,0 L -16,-3.5 L -32,-6 L -26,0 L -32,6 L -16,3.5 Z" fill="${COLORS.ship}"/>
        <circle cx="-14" cy="0" r="2.2" fill="${COLORS.cockpit}"/>
      </g>
    </g>
  </g>
</g>
</svg>
`;
}

try {
  const calendar = await fetchCalendar();

  if (DEBUG) {
    const rows = [];
    calendar.weeks.forEach((days, col) =>
      days.forEach((day, row) => {
        if (day && day.count > 0) rows.push({ date: day.date, weekday: row, col, count: day.count, level: day.level });
      }),
    );
    console.table(rows.slice(-25));
    console.log(`signal: restrictedContributionsCount=${calendar.restricted}`);
  }

  const svg = buildSvg(calendar);
  mkdirSync(fileURLToPath(new URL("../assets/", import.meta.url)), { recursive: true });
  writeFileSync(OUTPUT, svg);
  console.log(
    `signal: wrote assets/playable-signal.svg ` +
      `(${nf.format(calendar.total)} contributions, ${nf.format(calendar.activeDays)} active days, ` +
      `${calendar.weeks.length} weeks; ${(svg.length / 1024).toFixed(1)} KB)`,
  );
} catch (error) {
  console.error(`signal: ${error.message}`);
  process.exitCode = 1;
}
Rollout
Replace the script with the code above.
In your workflow, add GITHUB_LOGIN: ${{ github.repository_owner }} to the step's env, next to GITHUB_TOKEN.
Run it once locally with DEBUG=1 and compare the last two weeks against your profile.
Run the workflow manually (workflow_dispatch), then hard refresh your profile. GitHub caches the image for a few minutes.
Check that the ship returns left before the loop restarts, that every lit cell clears, and that the final score matches your year total.