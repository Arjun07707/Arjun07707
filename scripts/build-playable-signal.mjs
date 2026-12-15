import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const CARD = { w: 960, h: 200, rx: 12 };
const GRID = { cell: 10, gap: 3, rows: 7, top: 62 };
const PITCH = GRID.cell + GRID.gap;
const GUTTER = 28;
const SHIP_Y = 174;
const SHIP_OFF = 100; // nose x when fully off-screen (body trails ~76px behind)
const FONT = { header: 14, month: 11, hud: 12, read: 11 };
const SIZE_BUDGET = 500 * 1024;

const ARGS = process.argv.slice(2).filter((arg) => arg !== "--");
const COLORS_ARG = ARGS.find((arg) => arg.startsWith("--colors="));
const COLORS_MODE = ARGS.includes("--colors") || Boolean(COLORS_ARG);
const TEST_MODE = ARGS.includes("--test");

// Usage:
//   node scripts/build-playable-signal.mjs             build the card
//   node scripts/build-playable-signal.mjs --colors    inventory the asset's colours
//   node scripts/build-playable-signal.mjs --test      palette, structure and readability checks
// Set PS_FIXTURE to a saved GraphQL payload for offline runs, and PS_BEFORE to
// a pre-recolour SVG to include the true structure diff.

// Every feature in the gaming layer has a toggle here. Tier 1 and Tier 2 are
// on; the optional extras stay off unless they are deliberately enabled.
const FX = {
  scanlines: true,
  stars: true,
  hud: true,
  muzzle: true,
  combo: true,
  popups: true,
  crit: true,
  shake: true,
  boss: false,
  rank: false,
  nebula: false,
};

const RANK_THRESHOLDS = { S: 0.75, A: 0.5, B: 0.25 };

// Every event is written in seconds. Every lit day gets one shot, so the loop
// length is whatever the schedule needs; `k` shrinks the per-shot timings
// (never below minScale) when a busy year would run past maxLoop.
const TIMING = {
  intro: 1.2, // glide-in from off-screen to the first target
  moveBase: 0.12,
  movePerCol: 0.01,
  moveMax: 0.4,
  lock: 0.1,
  shotFlight: 0.1,
  shotGap: 0.04,
  cellGap: 0.04,
  impact: 0.3,
  finaleGap: 0.15, // beat after the final cell clears
  finaleHold: 0.5, // hold the finale panel before the ship leaves
  finalePop: 0.18, // panel scale/fade in
  finaleFade: 0.25, // panel fade-out before the loop restarts
  exitTime: 1.4, // fly to the right edge and off the card
  tail: 0.5, // empty beat before the loop restarts
  minLoop: 8,
  maxLoop: 30,
  minScale: 0.5,
};

// Galaxy palette. Every colour in the output is one of these tokens: --test
// fails on any hex that is not, and on anything that still reads green.
const PALETTE = {
  bg: "#05070D", // card and finale panel
  bg2: "#0A0F1C", // reserved for a background gradient (the card is flat today)
  border: "#202C40", // frame, panel edge, progress track
  empty: "#16213A", // empty cells; #111A2E measures 1.16:1 against the card
  levels: ["#3984FF", "#42D9FF", "#9270FF", "#E6DCFF"], // L1 blue to L4 lavender
  text: "#F5F7FF", // COMBO, sparks, bright text
  sub: "#9BA8BD", // header, stage, months, READY, finale stats
  accent: "#42D9FF", // LOCKED, reticle, laser glow, progress, finale, GO!
  score: "#B8A2FF", // SCORE
  ship: "#42D9FF", // hull
  shipHi: "#BFE9FF", // laser core and ship highlight
  shipLo: "#3984FF", // trail and shaded side
  thruster: "#9270FF", // engine exhaust
  impact: "#9270FF", // impact and crit rings
  sparks: "#F5F7FF", // hit flash, sparks, muzzle
  star: "#EAF1FF", // stars
  scanline: "#FFFFFF", // scanline pattern
  shade: "#000000", // vignette
};

// The pre-recolour colours. --test builds the same card twice, once with this
// palette and once with PALETTE, to prove that only colour strings changed.
// It is never written to the asset.
const LEGACY = {
  bg: "#05070D",
  bg2: "#05070D",
  border: "#202C40",
  empty: "#10151C",
  levels: ["#0e4429", "#006d32", "#26a641", "#39d353"],
  text: "#42D9FF",
  sub: "#8b949e",
  accent: "#39d353",
  score: "#39d353",
  ship: "#7ee787",
  shipHi: "#42D9FF",
  shipLo: "#7ee787",
  thruster: "#39d353",
  impact: "#7de8d5",
  sparks: "#d7ffe2",
  star: "#8b949e",
  scanline: "#FFFFFF",
  shade: "#000000",
};

const TOKEN_ROLES = [
  ["bg", PALETTE.bg, "card, finale panel"],
  ["bg2", PALETTE.bg2, "background gradient (reserved)"],
  ["border", PALETTE.border, "frame, panel edge, progress track"],
  ["empty", PALETTE.empty, "empty cells"],
  ["l1", PALETTE.levels[0], "level 1 cell"],
  ["l2", PALETTE.levels[1], "level 2 cell"],
  ["l3", PALETTE.levels[2], "level 3 cell"],
  ["l4", PALETTE.levels[3], "level 4 cell"],
  ["text", PALETTE.text, "COMBO, sparks, bright text"],
  ["sub", PALETTE.sub, "header, stage, months, READY, stats"],
  ["accent", PALETTE.accent, "LOCKED, reticle, laser glow, progress, finale"],
  ["score", PALETTE.score, "SCORE"],
  ["ship", PALETTE.ship, "ship hull"],
  ["shipHi", PALETTE.shipHi, "laser core, ship highlight"],
  ["shipLo", PALETTE.shipLo, "trail, shaded side"],
  ["thruster", PALETTE.thruster, "engine exhaust"],
  ["impact", PALETTE.impact, "impact and crit rings"],
  ["sparks", PALETTE.sparks, "hit flash, sparks, muzzle"],
  ["star", PALETTE.star, "stars"],
  ["scanline", PALETTE.scanline, "scanlines"],
  ["shade", PALETTE.shade, "vignette"],
];

const TEXT_PAIRS = [
  ["header", PALETTE.sub],
  ["stage", PALETTE.sub],
  ["month", PALETTE.sub],
  ["score", PALETTE.score],
  ["LOCKED", PALETTE.accent],
  ["READY", PALETTE.sub],
  ["GO!", PALETTE.accent],
  ["COMBO", PALETTE.text],
  ["popup", PALETTE.accent],
  ["crit popup", PALETTE.sparks],
  ["finale title", PALETTE.accent],
  ["finale stats", PALETTE.sub],
  ["boss tag", PALETTE.sparks],
];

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

// Deterministic PRNG so the starfield is stable across builds.
function mulberry32(seed) {
  return function next() {
    let value = (seed += 0x6d2b79f5);
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

const dayDiff = (a, b) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

function rankFor(active, days) {
  const share = days > 0 ? active / days : 0;
  if (share >= RANK_THRESHOLDS.S) return "S";
  if (share >= RANK_THRESHOLDS.A) return "A";
  if (share >= RANK_THRESHOLDS.B) return "B";
  return "C";
}

function starfield(palette) {
  const rand = mulberry32(0x5eed);
  const stars = [];
  let guard = 0;
  while (stars.length < 24 && guard < 600) {
    guard += 1;
    const x = 8 + rand() * (CARD.w - 16);
    const y = 8 + rand() * (CARD.h - 16);
    const inGrid = x > 128 && x < 832 && y > 58 && y < 154;
    const inHeader = y < 56 && x < 360;
    if (inGrid || inHeader) continue;
    const r = 0.45 + rand() * 0.75;
    const dur = (2.4 + rand() * 2.8).toFixed(1);
    const begin = (rand() * 4).toFixed(1);
    // The old build spent this draw picking one of two star tones. Consume it
    // anyway so every star keeps exactly the position it had before the
    // recolour; both tones are the same cool white now.
    rand();
    stars.push({
      x,
      y,
      r,
      twinkle: stars.length % 3 === 0,
      dur,
      begin,
      fill: palette.star,
    });
  }
  return stars
    .map((star) => {
      const twinkle = star.twinkle
        ? `<animate attributeName="opacity" keyTimes="0;0.5;1" values="0.15;0.9;0.15" dur="${star.dur}s" begin="${star.begin}s" repeatCount="indefinite"/>`
        : "";
      return `<circle class="ps-star" cx="${f(star.x)}" cy="${f(star.y)}" r="${f(star.r)}" fill="${star.fill}" opacity="${star.twinkle ? "0.35" : "0.5"}">${twinkle}</circle>`;
    })
    .join("\n    ");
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
  return calendarFromPayload(payload);
}

function calendarFromPayload(payload) {
  const collection = payload.data?.user?.contributionsCollection;
  const calendar = collection?.contributionCalendar;
  if (!calendar || !Array.isArray(calendar.weeks) || calendar.weeks.length === 0) {
    throw new Error("GitHub GraphQL returned no contribution calendar");
  }

  // The API window ends on "today" in the viewer's timezone, which can be up to
  // a day ahead of the runner's UTC clock. Allow that day so its contributions
  // are not dropped (and the day counts still add up to the API total); only
  // dates beyond it are treated as future-dated.
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  // Rows come from the API's weekday (0 = Sunday), not array position, so a
  // partial first or last week can never shift cells into the wrong row.
  const weeks = calendar.weeks.map((week) => {
    const rows = Array(7).fill(null);
    (week.contributionDays || []).forEach((day, index) => {
      const row = Number.isInteger(day.weekday) ? day.weekday : index;
      if (row < 0 || row > 6 || !day.date || day.date > tomorrow) return;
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

const shotsFor = (target) => (target.boss ? 3 : 1);

// Every lit cell becomes a target, in strict date order. The ship enters from
// off-screen left, moves only when the next day starts a new week column,
// shoots down each column top-to-bottom, then exits to the right. Firing hands
// over to the next target as soon as the bolt lands; impact effects play on
// their own.
function scheduleFor(targets, geo, k) {
  const s = (value) => value * k;
  let cursor = 0;
  let previousX = -SHIP_OFF;
  let lastImpactEnd = 0;

  const steps = targets.map((target, index) => {
    const x = geo.noseX(target.col);
    const dist = Math.abs(x - previousX);
    const move =
      index === 0
        ? TIMING.intro
        : dist < 0.01
          ? 0
          : s(Math.min(TIMING.moveMax, TIMING.moveBase + (dist / PITCH) * TIMING.movePerCol));
    const moveStart = cursor;
    const arrive = moveStart + move;
    const lockStart = arrive;
    const lockEnd = arrive + s(TIMING.lock);
    const hits = [];
    const shots = shotsFor(target);

    for (let shot = 0; shot < shots; shot += 1) {
      const spacing = s(TIMING.shotFlight + TIMING.shotGap + (target.boss ? 0.12 : 0));
      const start = lockEnd + shot * spacing;
      hits.push({ start, end: start + s(TIMING.shotFlight) });
    }

    const impactStart = hits[hits.length - 1].end;
    const impactEnd = impactStart + s(TIMING.impact);
    cursor = impactStart + s(TIMING.cellGap);
    previousX = x;
    lastImpactEnd = Math.max(lastImpactEnd, impactEnd);

    return { target, index, x, move, moveStart, arrive, lockStart, lockEnd, hits, impactStart, impactEnd };
  });

  // The finale waits for the last cell to finish clearing, then the ship exits.
  // If that short tail would make the loop shorter than minLoop, hold the panel
  // a little longer rather than speeding the shots up.
  const last = steps[steps.length - 1] || null;
  let finaleStart;
  if (last) {
    const lastClear = last.impactStart + 0.24;
    finaleStart = Math.max(last.impactEnd, lastClear) + TIMING.finaleGap;
    if (finaleStart <= lastClear) throw new Error("finale would show before the last cell clears");
  } else {
    finaleStart = TIMING.intro + 0.6;
  }
  let exitStart = finaleStart + TIMING.finaleHold;
  let exitEnd = exitStart + TIMING.exitTime;
  let total = exitEnd + TIMING.tail;
  if (total < TIMING.minLoop) {
    const shift = TIMING.minLoop - total;
    finaleStart += shift;
    exitStart += shift;
    exitEnd += shift;
    total = TIMING.minLoop;
  }
  return { steps, finaleStart, exitStart, exitEnd, total, k };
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

function buildSvg({ weeks, total, activeDays, first, last }, fx = FX, palette = PALETTE) {
  const cols = weeks.length;
  const geo = layout(cols);
  const { gridW, gridH, x0, cellX, cellY, noseX } = geo;

  const targets = collectLit(weeks).sort((a, b) => a.date.localeCompare(b.date));
  targets.forEach((target, index) => {
    if (index > 0 && target.date <= targets[index - 1].date) {
      throw new Error("targets are not in date order");
    }
  });

  // Consecutive calendar days build a combo; a gap starts a new one.
  let streak = 0;
  let bestStreak = 0;
  targets.forEach((target, index) => {
    streak = index > 0 && dayDiff(targets[index - 1].date, target.date) === 1 ? streak + 1 : 1;
    target.combo = streak;
    bestStreak = Math.max(bestStreak, streak);
  });

  if (fx.boss && targets.length > 0) {
    const boss = targets.reduce(
      (current, target) => (target.count > current.count ? target : current),
      targets[0],
    );
    boss.boss = true;
  }

  const plan = planFor(targets, geo);
  if (plan.steps.length !== targets.length) throw new Error("a lit cell was left without a shot");
  const { steps, finaleStart, exitStart, exitEnd } = plan;
  const loop = Math.ceil(plan.total * 1000) / 1000;
  const dur = `${loop}s`;
  const clearedTotal = targets.reduce((sum, target) => sum + target.count, 0);
  const daysInWindow = weeks.reduce((sum, days) => sum + days.filter(Boolean).length, 0);
  const rank = fx.rank ? rankFor(activeDays, daysInWindow) : "";

  // ---- Ship path: enters from off-screen left, sweeps, then exits right.
  // Both end points are outside the clipped card, so the loop restart is clean.
  const stops = [{ t: 0, x: -SHIP_OFF }];
  const goTo = (from, to, x) => {
    const lastStop = stops[stops.length - 1];
    if (from > lastStop.t + 1e-6) stops.push({ t: from, x: lastStop.x });
    if (to > stops[stops.length - 1].t + 1e-6) stops.push({ t: to, x });
  };
  steps.forEach((step) => {
    if (step.move > 0) goTo(step.moveStart, step.arrive, step.x);
  });
  if (steps.length === 0) {
    stops.push({ t: loop, x: CARD.w + SHIP_OFF });
  } else {
    goTo(exitStart, exitEnd, CARD.w + SHIP_OFF);
    if (loop > stops[stops.length - 1].t + 1e-6) stops.push({ t: loop, x: CARD.w + SHIP_OFF });
  }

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

  // ---- Shake, muzzle flash and recoil events (Tier 1/2 combat feel)
  const shakeEvents = [{ t: 0, v: 0 }];
  let lastShake = -Infinity;
  let shakeCount = 0;
  if (fx.shake) {
    steps.forEach((step) => {
      if (step.target.level !== 4 || shakeCount >= 12) return;
      if (step.impactStart - lastShake < 0.5) return;
      lastShake = step.impactStart;
      shakeCount += 1;
      shakeEvents.push(
        { t: step.impactStart, v: 0 },
        { t: step.impactStart + 0.03, v: 1.5 },
        { t: step.impactStart + 0.06, v: -1.5 },
        { t: step.impactStart + 0.12, v: 0 },
      );
    });
  }
  shakeEvents.push({ t: loop, v: 0 });
  const shake = shakeCount > 0 ? mergeEvents(shakeEvents, loop) : null;

  const flashEvents = [{ t: 0, v: 0 }];
  const critFlashEvents = [{ t: 0, v: 0 }];
  const recoilEvents = [{ t: 0, v: 0 }];
  if (fx.muzzle) {
    steps.forEach((step) => {
      step.hits.forEach((hit) => {
        const shot = hit.end - hit.start;
        flashEvents.push(
          { t: hit.start, v: 0 },
          { t: hit.start + shot * 0.25, v: 1 },
          { t: hit.end, v: 0 },
        );
        recoilEvents.push(
          { t: hit.start, v: 0 },
          { t: hit.start + shot * 0.25, v: -2.5 },
          { t: hit.end, v: 0 },
        );
        if (fx.crit && step.target.level === 4) {
          critFlashEvents.push(
            { t: hit.start, v: 0 },
            { t: hit.start + shot * 0.25, v: 1 },
            { t: hit.end, v: 0 },
          );
        }
      });
    });
  }
  flashEvents.push({ t: loop, v: 0 });
  critFlashEvents.push({ t: loop, v: 0 });
  recoilEvents.push({ t: loop, v: 0 });
  const flash = mergeEvents(flashEvents, loop);
  const critFlash = critFlashEvents.length > 2 ? mergeEvents(critFlashEvents, loop) : null;
  const recoil = mergeEvents(recoilEvents, loop);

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
  const gridCells = [
    bundle(empty, "ps-empty"),
    ...levelCells.map((cells, index) => bundle(cells, `ps-level-${index + 1}`)),
  ]
    .filter(Boolean)
    .join("\n    ");

  const cellsSvg = [];
  const boltsSvg = [];
  const hudSvg = [];
  const popupSvg = [];
  const bossSvg = [];

  let running = 0;
  const cumulative = steps.map((step) => (running += step.target.count));

  steps.forEach((step, index) => {
    const { target } = step;
    const x = cellX(target.col);
    const y = cellY(target.row);
    const cx = noseX(target.col);
    const cy = y + GRID.cell / 2;
    const color = palette.levels[target.level - 1];
    const next = steps[index + 1];
    const resetStart = exitStart + 0.2 + (target.col / cols) * 0.7;
    const resetEnd = resetStart + 0.3;
    const isCrit = target.level === 4 && fx.crit;

    const cellKeys = keyTimes(
      [0, step.impactStart, step.impactStart + 0.06, step.impactStart + 0.24, resetStart, resetEnd, loop],
      loop,
      "cell",
    );
    const ringKeys = keyTimes([0, step.impactStart, step.impactStart + 0.08, step.impactEnd, loop], loop, "ring");
    const reticleKeys = keyTimes([0, step.lockStart, step.lockStart + 0.04, step.lockEnd, loop], loop, "reticle");
    const sparkKeys = keyTimes([0, step.impactStart, step.impactStart + 0.05, step.impactStart + 0.4, loop], loop, "sparks");
    const critRing = isCrit
      ? `<circle class="ps-ring ps-ring-crit" cx="${f(cx)}" cy="${f(cy)}" r="4" opacity="0">
        <animate attributeName="r" keyTimes="${keyTimes([0, step.impactStart, step.impactStart + 0.1, step.impactStart + 0.45, loop], loop, "crit ring")}" values="4;4;26;26;26" dur="${dur}" repeatCount="indefinite"/>
        <animate attributeName="opacity" keyTimes="${keyTimes([0, step.impactStart, step.impactStart + 0.1, step.impactStart + 0.45, loop], loop, "crit ring")}" values="0;0;0.9;0;0" dur="${dur}" repeatCount="indefinite"/>
      </circle>`
      : "";

    step.hits.forEach((hit) => {
      const margin = Math.min(0.02, (hit.end - hit.start) * 0.25);
      const travelKeys = keyTimes([0, hit.start, hit.end, loop], loop, "bolt travel");
      const fadeKeys = keyTimes(
        [0, hit.start, hit.start + margin, hit.end - margin, hit.end, loop],
        loop,
        "bolt fade",
      );
      boltsSvg.push(`<g opacity="0">
        <animateTransform attributeName="transform" type="translate" keyTimes="${travelKeys}" values="${f(cx)},${SHIP_Y - 7};${f(cx)},${SHIP_Y - 7};${f(cx)},${f(cy)};${f(cx)},${f(cy)}" dur="${dur}" repeatCount="indefinite"/>
        <animate attributeName="opacity" keyTimes="${fadeKeys}" values="0;0;1;1;0;0" dur="${dur}" repeatCount="indefinite"/>
        <use href="#ps-bolt-${target.level}"/>
      </g>`);
    });

    // Readout: visible from this lock until the next lock, so every date
    // shows and the text never blanks between targets. The last one ends when
    // the finale panel takes over.
    const readEnd = next ? next.lockStart : finaleStart - 0.05;
    const readKeys = keyTimes([0, step.lockStart, readEnd, loop], loop, "readout");
    const scoreKeys = next
      ? keyTimes([0, step.impactStart, next.impactStart, loop], loop, "score")
      : keyTimes([0, step.impactStart, loop], loop, "score");
    const scoreValues = next ? "0;1;0;0" : "0;1;1";
    const score = `SCORE ${String(cumulative[index]).padStart(4, "0")}`;
    const readout =
      `LOCKED \u00b7 ${shortDate(target.date)} \u00b7 ` +
      `${target.count} contribution${target.count === 1 ? "" : "s"}`;

    cellsSvg.push(`<g>
      <rect x="${f(x)}" y="${f(y)}" width="${GRID.cell}" height="${GRID.cell}" fill="${color}">
        <animate attributeName="fill" keyTimes="${cellKeys}" values="${color};${color};${palette.sparks};${palette.empty};${palette.empty};${color};${color}" dur="${dur}" repeatCount="indefinite"/>
      </rect>
      <circle class="ps-reticle" cx="${f(cx)}" cy="${f(cy)}" r="9" opacity="0">
        <animate attributeName="r" keyTimes="${reticleKeys}" values="${isCrit ? "24;24;11;11;11" : "19.8;19.8;9;9;9"}" dur="${dur}" repeatCount="indefinite"/>
        <animate attributeName="opacity" keyTimes="${reticleKeys}" values="0;0;0.85;0;0" dur="${dur}" repeatCount="indefinite"/>
      </circle>
      <circle class="ps-ring" cx="${f(cx)}" cy="${f(cy)}" r="4" opacity="0">
        <animate attributeName="r" keyTimes="${ringKeys}" values="4;4;14;14;14" dur="${dur}" repeatCount="indefinite"/>
        <animate attributeName="opacity" keyTimes="${ringKeys}" values="0;0;0.8;0;0" dur="${dur}" repeatCount="indefinite"/>
      </circle>
      ${critRing}
      <g transform="translate(${f(cx)} ${f(cy)})">
        <g opacity="0">
          <animate attributeName="opacity" keyTimes="${sparkKeys}" values="0;0;0.9;0;0" dur="${dur}" repeatCount="indefinite"/>
          <animateTransform attributeName="transform" type="scale" keyTimes="${sparkKeys}" values="0.2;0.2;1;1;1" dur="${dur}" repeatCount="indefinite"/>
          <use href="#ps-sparks"/>
        </g>
      </g>
    </g>`);

    hudSvg.push(`<g>
      <text class="ps-score" x="932" y="30" text-anchor="end" opacity="0">${esc(score)}
        <animate attributeName="opacity" calcMode="discrete" keyTimes="${scoreKeys}" values="${scoreValues}" dur="${dur}" repeatCount="indefinite"/>
      </text>
      <text class="ps-read" x="800" y="30" text-anchor="end" opacity="0">${esc(readout)}
        <animate attributeName="opacity" calcMode="discrete" keyTimes="${readKeys}" values="0;1;0;0" dur="${dur}" repeatCount="indefinite"/>
      </text>
    </g>`);

    if (fx.combo && target.combo >= 2) {
      const comboText = `COMBO x${target.combo}`;
      hudSvg.push(`<text class="ps-combo" x="560" y="30" text-anchor="end" opacity="0">${esc(comboText)}
        <animate attributeName="opacity" calcMode="discrete" keyTimes="${readKeys}" values="0;1;0;0" dur="${dur}" repeatCount="indefinite"/>
      </text>`);
      if (target.combo % 5 === 0) {
        const flashKeys = keyTimes(
          [0, step.impactStart, step.impactStart + 0.04, step.impactStart + 0.16, loop],
          loop,
          "combo flash",
        );
        hudSvg.push(`<text class="ps-combo ps-combo-hit" x="560" y="30" text-anchor="end" opacity="0">${esc(comboText)}
          <animate attributeName="opacity" calcMode="discrete" keyTimes="${flashKeys}" values="0;0;1;0;0" dur="${dur}" repeatCount="indefinite"/>
        </text>`);
      }
    }

    if (fx.popups && target.level >= 3) {
      const crit = target.level === 4 && fx.crit;
      const popText = crit ? `CRIT! +${target.count}` : `+${target.count}`;
      const popStart = step.impactStart;
      const popEnd = popStart + 0.5;
      const popKeys = keyTimes([0, popStart, popStart + 0.05, popEnd, loop], loop, "popup");
      const popY = target.row === 0 ? cy + 6 : cy - 4;
      const rise = target.row === 0 ? 8 : 14;
      popupSvg.push(`<text class="ps-popup${crit ? " ps-crit" : ""}" x="${f(cx)}" y="${f(popY)}" text-anchor="middle" opacity="0">${esc(popText)}
        <animate attributeName="opacity" keyTimes="${popKeys}" values="0;0;1;0;0" dur="${dur}" repeatCount="indefinite"/>
        <animateTransform attributeName="transform" type="translate" keyTimes="${popKeys}" values="0,0;0,0;0,${f(-rise * 0.2)};0,${f(-rise)};0,${f(-rise)}" dur="${dur}" repeatCount="indefinite"/>
      </text>`);
    }

    if (target.boss) {
      const hpY = target.row === 0 ? y + GRID.cell + 2 : y - 4;
      const tagY = target.row === 0 ? hpY + 5 : hpY - 3;
      const segments = step.hits
        .map((hit, hitIndex) => {
          const hpKeys = keyTimes([0, hit.start, hit.start + 0.04, loop], loop, "boss hp");
          return `<rect x="${f(x + hitIndex * 4)}" y="${f(hpY)}" width="3.2" height="2" fill="${palette.sparks}" opacity="1">
            <animate attributeName="opacity" keyTimes="${hpKeys}" values="1;1;0;0" dur="${dur}" repeatCount="indefinite"/>
          </rect>`;
        })
        .join("");
      bossSvg.push(`<g class="ps-boss">
        <text class="ps-boss-tag" x="${f(cx)}" y="${f(tagY)}" text-anchor="middle">BOSS</text>
        ${segments}
      </g>`);
    }
  });

  // Idle score, READY / GO!, and the per-target HUD all share the top strip.
  const firstImpact = steps.length > 0 ? steps[0].impactStart : finaleStart;
  const firstLock = steps.length > 0 ? steps[0].lockStart : TIMING.intro + 0.8;
  const readyEnd = Math.min(0.6, firstLock * 0.5);
  const readyKeys = keyTimes([0, readyEnd, firstLock, loop], loop, "ready");
  const baseScore = `<text class="ps-score" x="932" y="30" text-anchor="end">SCORE 0000
      <animate attributeName="opacity" calcMode="discrete" keyTimes="${keyTimes([0, firstImpact, loop], loop, "base score")}" values="1;0;0" dur="${dur}" repeatCount="indefinite"/>
    </text>`;
  const readyGo = fx.hud
    ? `<text class="ps-ready" x="800" y="30" text-anchor="end" opacity="0">READY
        <animate attributeName="opacity" calcMode="discrete" keyTimes="${readyKeys}" values="1;0;0;0" dur="${dur}" repeatCount="indefinite"/>
      </text>
      <text class="ps-go" x="800" y="30" text-anchor="end" opacity="0">GO!
        <animate attributeName="opacity" calcMode="discrete" keyTimes="${readyKeys}" values="0;1;0;0" dur="${dur}" repeatCount="indefinite"/>
      </text>`
    : "";

  // ---- Combat effects are shared by the ship and the field layers.
  const shakeAnim = shake
    ? `<animateTransform attributeName="transform" type="translate" keyTimes="${keyTimes(shake.map((event) => event.t), loop, "shake")}" values="${shake.map((event) => `${f(event.v)},${f(event.v * 0.6)}`).join(";")}" dur="${dur}" repeatCount="indefinite"/>`
    : "";

  const flashKeys = keyTimes(flash.map((event) => event.t), loop, "muzzle");
  const muzzleAnim =
    fx.muzzle && steps.length > 0
      ? `<animate attributeName="opacity" keyTimes="${flashKeys}" values="${flash.map((event) => f(event.v)).join(";")}" dur="${dur}" repeatCount="indefinite"/>
        <animateTransform attributeName="transform" type="scale" keyTimes="${flashKeys}" values="${flash.map((event) => (event.v > 0.5 ? "1.35" : "0.7")).join(";")}" dur="${dur}" repeatCount="indefinite"/>`
      : "";
  const critFlashKeys = critFlash ? keyTimes(critFlash.map((event) => event.t), loop, "crit muzzle") : "";
  const critMuzzleAnim =
    critFlash && fx.muzzle && fx.crit
      ? `<animate attributeName="opacity" keyTimes="${critFlashKeys}" values="${critFlash.map((event) => f(event.v)).join(";")}" dur="${dur}" repeatCount="indefinite"/>
        <animateTransform attributeName="transform" type="scale" keyTimes="${critFlashKeys}" values="${critFlash.map((event) => (event.v > 0.5 ? "2.15" : "0.9")).join(";")}" dur="${dur}" repeatCount="indefinite"/>`
      : "";

  const recoilKeys = keyTimes(recoil.map((event) => event.t), loop, "recoil");
  const recoilAnim =
    fx.muzzle && steps.length > 0
      ? `<animateTransform attributeName="transform" type="translate" keyTimes="${recoilKeys}" values="${recoil.map((event) => `${f(event.v)},0`).join(";")}" dur="${dur}" repeatCount="indefinite"/>`
      : "";

  const field = `<g class="ps-field">
    ${shakeAnim}
    <g class="ps-grid">
      ${gridCells}
    </g>
    <g class="ps-cells">
      ${cellsSvg.join("\n")}
    </g>
    ${bossSvg.length > 0 ? `<g class="ps-boss-layer">\n${bossSvg.join("\n")}\n    </g>` : ""}
    <g class="ps-bolts">
      ${boltsSvg.join("\n")}
    </g>
  </g>`;

  const hudLayer = `<g class="ps-hud">
    ${baseScore}
    ${readyGo}
    ${hudSvg.join("\n")}
  </g>`;

  const popupLayer =
    popupSvg.length > 0 ? `<g class="ps-popups">\n${popupSvg.join("\n")}\n  </g>` : "";

  // ---- Progress bar: one rect, one keyframe per cleared day.
  let progress = "";
  if (fx.hud) {
    const progressTimes = [0];
    const progressWidths = [0];
    let cleared = 0;
    steps.forEach((step) => {
      cleared += step.target.count;
      progressTimes.push(step.impactStart);
      progressWidths.push(clearedTotal > 0 ? (cleared / clearedTotal) * gridW : 0);
    });
    progressTimes.push(loop);
    progressWidths.push(clearedTotal > 0 ? gridW : 0);
    progress = `<g class="ps-progress">
      <rect x="${f(x0)}" y="${f(SHIP_Y + 14)}" width="${f(gridW)}" height="2" rx="1" fill="${palette.border}" opacity="0.55"/>
      <rect x="${f(x0)}" y="${f(SHIP_Y + 14)}" width="0" height="2" rx="1" fill="${palette.accent}" opacity="0.8">
        <animate attributeName="width" keyTimes="${keyTimes(progressTimes, loop, "progress")}" values="${progressWidths.map((value) => f(value)).join(";")}" dur="${dur}" repeatCount="indefinite"/>
      </rect>
    </g>`;
  }

  // ---- Finale panel, centered over the now-dark grid.
  const finaleKeys = keyTimes(
    [0, finaleStart, finaleStart + TIMING.finalePop, loop - TIMING.finaleFade, loop],
    loop,
    "finale",
  );
  const finaleStats =
    `${nf.format(activeDays)} ${activeDays === 1 ? "DAY" : "DAYS"} \u00b7 ` +
    `${nf.format(clearedTotal)} ${clearedTotal === 1 ? "CONTRIBUTION" : "CONTRIBUTIONS"} \u00b7 ` +
    `BEST STREAK ${nf.format(bestStreak)}${rank ? ` \u00b7 RANK ${rank}` : ""}`;
  const finale = `<g class="ps-finale" opacity="0">
    <animate attributeName="opacity" keyTimes="${finaleKeys}" values="0;0;1;1;0" dur="${dur}" repeatCount="indefinite"/>
    <g transform="translate(${f(CARD.w / 2)} ${f(GRID.top + gridH / 2)})">
      <g>
        <animateTransform attributeName="transform" type="scale" keyTimes="${finaleKeys}" values="0.7;0.7;1;1;1" dur="${dur}" repeatCount="indefinite"/>
        <rect x="-210" y="-38" width="420" height="76" rx="10" fill="${palette.bg}" fill-opacity="0.86" stroke="${palette.border}" stroke-opacity="0.9"/>
        <text class="ps-finale-title" x="0" y="-8" text-anchor="middle">SIGNAL CLEAR</text>
        <line x1="-176" y1="2" x2="176" y2="2" stroke="${palette.accent}" stroke-opacity="0.35"/>
        <text class="ps-finale-stats" x="0" y="19" text-anchor="middle">${esc(finaleStats)}</text>
      </g>
    </g>
  </g>`;

  const overlay = fx.scanlines
    ? `<rect class="ps-scanlines" x="0" y="0" width="${CARD.w}" height="${CARD.h}" fill="url(#ps-scan)"/>
  <rect class="ps-vignette" x="0" y="0" width="${CARD.w}" height="${CARD.h}" fill="url(#ps-vignette)"/>`
    : "";
  const stars = fx.stars ? `<g class="ps-stars">\n    ${starfield(palette)}\n  </g>` : "";
  const nebula = fx.nebula
    ? `<ellipse class="ps-nebula" cx="${f(CARD.w / 2)}" cy="${f(GRID.top + gridH / 2)}" rx="380" ry="72" fill="${palette.accent}" opacity="0.1"/>`
    : "";
  const stage = fx.hud
    ? `<text class="ps-stage" x="${GUTTER}" y="47">STAGE ${esc(String(last).slice(0, 4))}</text>`
    : "";

  const title = `Playable Signal \u2014 ${nf.format(total)} contributions across ${nf.format(activeDays)} active days`;
  const description =
    `Animated contribution grid for @${LOGIN || "profile"}, ${first} to ${last}. ` +
    (steps.length > 0
      ? `A ship enters, shoots every one of the ${nf.format(steps.length)} active days in date order, clears the grid, and exits. `
      : "A ship crosses an empty grid. ") +
    "Public contributions only.";

  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD.w}" height="${CARD.h}" viewBox="0 0 ${CARD.w} ${CARD.h}" role="img" aria-labelledby="ps-title ps-desc">
<title id="ps-title">${esc(title)}</title>
<desc id="ps-desc">${esc(description)}</desc>
<defs>
  <clipPath id="ps-clip"><rect x="0.5" y="0.5" width="${CARD.w - 1}" height="${CARD.h - 1}" rx="${CARD.rx - 0.5}"/></clipPath>
  <radialGradient id="ps-glow-cyan">
    <stop offset="0" stop-color="${palette.accent}" stop-opacity="0.65"/>
    <stop offset="1" stop-color="${palette.accent}" stop-opacity="0"/>
  </radialGradient>
  <radialGradient id="ps-glow-mint">
    <stop offset="0" stop-color="${palette.accent}" stop-opacity="0.7"/>
    <stop offset="1" stop-color="${palette.accent}" stop-opacity="0"/>
  </radialGradient>
  <radialGradient id="ps-glow-crit">
    <stop offset="0" stop-color="${palette.sparks}" stop-opacity="0.85"/>
    <stop offset="0.45" stop-color="${palette.impact}" stop-opacity="0.35"/>
    <stop offset="1" stop-color="${palette.impact}" stop-opacity="0"/>
  </radialGradient>
  <pattern id="ps-scan" width="4" height="3" patternUnits="userSpaceOnUse">
    <rect width="4" height="1" fill="${palette.scanline}" opacity="0.06"/>
  </pattern>
  <radialGradient id="ps-vignette" cx="50%" cy="50%" r="72%">
    <stop offset="55%" stop-color="${palette.shade}" stop-opacity="0"/>
    <stop offset="100%" stop-color="${palette.shade}" stop-opacity="0.55"/>
  </radialGradient>
  <linearGradient id="ps-baseline" gradientUnits="userSpaceOnUse" x1="${f(x0 - 8)}" y1="${SHIP_Y}" x2="${f(x0 + gridW + 8)}" y2="${SHIP_Y}">
    <stop offset="0" stop-color="${palette.levels[0]}"/>
    <stop offset="0.5" stop-color="${palette.accent}"/>
    <stop offset="1" stop-color="${palette.impact}"/>
  </linearGradient>
  <g id="ps-bolt-1"><circle r="5" fill="url(#ps-glow-cyan)"/><circle r="1.7" fill="${palette.shipHi}"/></g>
  <g id="ps-bolt-2"><circle r="5.5" fill="url(#ps-glow-cyan)"/><circle r="2" fill="${palette.shipHi}"/></g>
  <g id="ps-bolt-3"><circle r="6.5" fill="url(#ps-glow-mint)"/><circle r="2.4" fill="${palette.shipHi}"/></g>
  <g id="ps-bolt-4"><circle r="10" fill="url(#ps-glow-crit)"/><circle r="4.2" fill="${palette.sparks}"/><circle r="6.5" fill="none" stroke="${palette.impact}" stroke-width="0.8" opacity="0.55"/></g>
  <g id="ps-muzzle"><circle r="3.2" fill="${palette.sparks}"/><path d="M-8 0H8M0 -8V8" stroke="${palette.accent}" stroke-width="1.1" stroke-linecap="round"/></g>
  <path id="ps-sparks" d="${sparkPath()}" fill="none" stroke="${palette.sparks}" stroke-width="1.3" stroke-linecap="round"/>
  <style>
    .ps-card text { font-family: 'Segoe UI', -apple-system, BlinkMacSystemFont, 'Helvetica Neue', Arial, sans-serif; }
    .ps-header { font-family: 'Cascadia Mono', 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace; font-size: ${FONT.header}px; letter-spacing: 2px; font-weight: 600; fill: ${palette.sub}; }
    .ps-stage { font-family: 'Cascadia Mono', 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace; font-size: 9px; letter-spacing: 1.4px; font-weight: 600; fill: ${palette.sub}; }
    .ps-month { font-size: ${FONT.month}px; fill: ${palette.sub}; }
    .ps-score { font-family: 'Cascadia Mono', 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace; font-size: ${FONT.hud}px; letter-spacing: 1px; font-weight: 600; fill: ${palette.score}; }
    .ps-read { font-family: 'Cascadia Mono', 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace; font-size: ${FONT.read}px; letter-spacing: 0.5px; fill: ${palette.accent}; }
    .ps-ready { font-family: 'Cascadia Mono', 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace; font-size: ${FONT.read}px; letter-spacing: 1px; fill: ${palette.sub}; }
    .ps-go { font-family: 'Cascadia Mono', 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace; font-size: ${FONT.read}px; letter-spacing: 1.5px; font-weight: 700; fill: ${palette.accent}; }
    .ps-combo { font-family: 'Cascadia Mono', 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace; font-size: ${FONT.read}px; letter-spacing: 1px; font-weight: 700; fill: ${palette.text}; }
    .ps-combo-hit { fill: ${palette.sparks}; }
    .ps-popup { font-family: 'Cascadia Mono', 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace; font-size: 9px; font-weight: 700; fill: ${palette.accent}; }
    .ps-crit { font-size: 10px; fill: ${palette.sparks}; }
    .ps-finale-title { font-family: 'Cascadia Mono', 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace; font-size: 22px; letter-spacing: 4px; font-weight: 700; fill: ${palette.accent}; }
    .ps-finale-stats { font-family: 'Cascadia Mono', 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace; font-size: 10px; letter-spacing: 0.8px; fill: ${palette.sub}; }
    .ps-boss-tag { font-family: 'Cascadia Mono', 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace; font-size: 6px; letter-spacing: 1px; font-weight: 700; fill: ${palette.sparks}; }
    .ps-empty { fill: ${palette.empty}; }
    .ps-level-1 { fill: ${palette.levels[0]}; }
    .ps-level-2 { fill: ${palette.levels[1]}; }
    .ps-level-3 { fill: ${palette.levels[2]}; }
    .ps-level-4 { fill: ${palette.levels[3]}; }
    .ps-reticle { fill: none; stroke: ${palette.accent}; stroke-width: 1.2; }
    .ps-ring { fill: none; stroke: ${palette.impact}; stroke-width: 1.4; }
    .ps-ring-crit { stroke: ${palette.impact}; stroke-width: 1.2; }
    .ps-engine { fill: ${palette.thruster}; }
    .ps-star, .ps-scanlines, .ps-vignette { pointer-events: none; }
  </style>
</defs>
<rect x="0.5" y="0.5" width="${CARD.w - 1}" height="${CARD.h - 1}" rx="${CARD.rx - 0.5}" fill="${palette.bg}" stroke="${palette.border}" stroke-opacity="0.6"/>
<g class="ps-card" clip-path="url(#ps-clip)">
  ${stars}
  <text class="ps-header" x="${GUTTER}" y="30">PLAYABLE SIGNAL \u00b7 @${esc(LOGIN || "profile")}</text>
  ${stage}
  ${months.join("\n  ")}${nebula ? `\n  ${nebula}` : ""}
  <line x1="${f(x0 - 8)}" y1="${SHIP_Y}" x2="${f(x0 + gridW + 8)}" y2="${SHIP_Y}" stroke="url(#ps-baseline)" stroke-opacity="0.55" stroke-dasharray="2 7"/>
  ${field}
  ${overlay}
  ${progress}
  ${finale}
  <g transform="translate(0 ${SHIP_Y})">
    <g class="ps-ship">
      <animateTransform attributeName="transform" type="translate" calcMode="spline" keySplines="${shipSplines}" keyTimes="${keyTimes(stops.map((stop) => stop.t), loop, "ship")}" values="${stops.map((stop) => `${f(stop.x)},0`).join(";")}" dur="${dur}" repeatCount="indefinite"/>
      <g class="ps-recoil">
        ${recoilAnim}
        <g class="ps-ship-bank">
          <animateTransform attributeName="transform" type="rotate" keyTimes="${keyTimes(bank.map((event) => event.t), loop, "bank")}" values="${bank.map((event) => `${f(event.v)} -16 0`).join(";")}" dur="${dur}" repeatCount="indefinite"/>
          <path d="M-30,-6 L-76,0 L-30,6 Z" fill="${palette.shipLo}" opacity="0">
            <animate attributeName="opacity" keyTimes="${keyTimes(trail.map((event) => event.t), loop, "trail")}" values="${trail.map((event) => f(event.v)).join(";")}" dur="${dur}" repeatCount="indefinite"/>
          </path>
          <path class="ps-engine" d="M -33,0 L -45,-4 L -45,4 Z">
            <animate attributeName="opacity" values="0.3;0.75;0.3" keyTimes="0;0.5;1" dur="0.5s" repeatCount="indefinite"/>
          </path>
          <path d="M 0,0 L -16,-3.5 L -32,-6 L -26,0 L -32,6 L -16,3.5 Z" fill="${palette.ship}"/>
          <circle cx="-14" cy="0" r="2.2" fill="${palette.shipHi}"/>
          <g transform="translate(0 -7)">
            <g class="ps-muzzle" opacity="0">
              ${muzzleAnim}
              <use href="#ps-muzzle"/>
            </g>
            ${critMuzzleAnim ? `<g class="ps-muzzle-crit" opacity="0">${critMuzzleAnim}<use href="#ps-muzzle"/></g>` : ""}
          </g>
        </g>
      </g>
    </g>
  </g>
  ${hudLayer}
  ${popupLayer}
</g>
</svg>
`,
    loop,
    report: {
      targets: steps.length,
      activeDays,
      total,
      bestStreak,
      cells: steps.map((step) => ({
        date: step.target.date,
        count: step.target.count,
        level: step.target.level,
        x: cellX(step.target.col),
        y: cellY(step.target.row),
        color: palette.levels[step.target.level - 1],
      })),
    },
  };
}

// ---- Colour inventory, guards and tests ----------------------------------

function rgbOf(hex) {
  let value = hex.slice(1);
  if (value.length === 3) {
    value = value
      .split("")
      .map((ch) => ch + ch)
      .join("");
  }
  return [0, 2, 4].map((index) => parseInt(value.slice(index, index + 2), 16));
}

function luminanceOf(hex) {
  const channels = rgbOf(hex).map((value) => {
    const channel = value / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastOf(a, b) {
  const first = luminanceOf(a);
  const second = luminanceOf(b);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

function hslOf(hex) {
  const [r, g, b] = rgbOf(hex).map((value) => value / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  let hue = 0;
  if (delta > 0) {
    if (max === r) hue = ((g - b) / delta + 6) % 6;
    else if (max === g) hue = (b - r) / delta + 2;
    else hue = (r - g) / delta + 4;
    hue *= 60;
  }
  const lightness = (max + min) / 2;
  const saturation = delta === 0 ? 0 : delta / (1 - Math.abs(2 * lightness - 1));
  return { hue, saturation, lightness };
}

function distinctColours(svg) {
  const counts = new Map();
  for (const match of svg.matchAll(/#[0-9a-fA-F]{3,8}\b/g)) {
    const hex = match[0].toUpperCase();
    counts.set(hex, (counts.get(hex) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

function rolesFor(hex) {
  return TOKEN_ROLES.filter(([, value]) => value.toUpperCase() === hex).map(
    ([name, , role]) => `${name} (${role})`,
  );
}

function printColourInventory(file, svg) {
  const rows = distinctColours(svg);
  console.log(`Colours in ${file} (${rows.length} distinct)\n`);
  console.log("HEX       COUNT  HUE  SAT   LUM    VS BG  ROLE");
  let unmapped = 0;
  for (const [hex, count] of rows) {
    const { hue, saturation, lightness } = hslOf(hex);
    const roles = rolesFor(hex);
    if (roles.length === 0) unmapped += 1;
    console.log(
      `${hex.padEnd(9)} ${String(count).padStart(5)}  ${String(Math.round(hue)).padStart(3)}  ` +
        `${saturation.toFixed(2)}  ${lightness.toFixed(2)}  ${contrastOf(hex, PALETTE.bg).toFixed(2).padStart(5)}  ` +
        `${roles.length > 0 ? roles.join(", ") : "UNMAPPED"}`,
    );
  }
  if (unmapped > 0) {
    console.error(`\n${unmapped} unmapped colour(s)`);
    process.exitCode = 1;
  }
}

const normaliseHex = (svg) => svg.replace(/#[0-9a-fA-F]{3,8}\b/g, "#");

function structureDiff(before, after) {
  const length = Math.max(before.length, after.length);
  for (let index = 0; index < length; index += 1) {
    if (before[index] !== after[index]) {
      return (
        `differs at character ${index}: ` +
        `${JSON.stringify(before.slice(Math.max(0, index - 40), index + 40))} vs ` +
        `${JSON.stringify(after.slice(Math.max(0, index - 40), index + 40))}`
      );
    }
  }
  return "";
}

// The baseline gradient is the single deliberate markup addition: the old solid
// dashed line now uses the same line painted by a gradient. Strip it when
// comparing against a file produced before the recolour.
const stripBaselineGradient = (svg) =>
  svg
    .replace(/\n  <linearGradient id="ps-baseline"[\s\S]*?<\/linearGradient>/, "")
    .replace(/url\(#ps-baseline\)/g, LEGACY.border);

function animationProfile(svg) {
  const tags = [...svg.matchAll(/<(animate|animateTransform|animateMotion)\b([^>]*)>/g)];
  const byTag = {};
  const attributes = [];
  for (const match of tags) {
    byTag[match[1]] = (byTag[match[1]] || 0) + 1;
    const attribute = /attributeName="([^"]*)"/.exec(match[2]);
    const type = /type="([^"]*)"/.exec(match[2]);
    attributes.push(`${match[1]}:${attribute ? attribute[1] : ""}:${type ? type[1] : ""}`);
  }
  return {
    count: tags.length,
    byTag,
    attributes: attributes.sort(),
    timing: [...svg.matchAll(/\b(keyTimes|dur|begin|calcMode|repeatCount|keySplines)="([^"]*)"/g)]
      .map((match) => `${match[1]}=${match[2]}`)
      .sort(),
  };
}

function xmlProblems(svg) {
  const problems = [];
  if (!svg.startsWith("<svg")) problems.push("does not start with <svg");
  if (!svg.trimEnd().endsWith("</svg>")) problems.push("does not end with </svg>");
  const stack = [];
  const tags = /<(\/?)([A-Za-z][\w:-]*)\b[^>]*?(\/?)>/g;
  let cursor = 0;
  let match;
  while ((match = tags.exec(svg))) {
    const text = svg.slice(cursor, match.index);
    if (/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/.test(text)) {
      problems.push(`unescaped & before <${match[2]}>`);
    }
    cursor = tags.lastIndex;
    if (match[1] === "/") {
      const open = stack.pop();
      if (open !== match[2]) problems.push(`</${match[2]}> closes <${open}>`);
    } else if (match[3] !== "/") {
      stack.push(match[2]);
    }
  }
  if (stack.length > 0) problems.push(`unclosed: ${stack.join(", ")}`);
  return problems;
}

// Runs on every write, not just --test: a green or unmapped colour stops the
// workflow before the asset is committed.
function guardBuild(svg) {
  const colours = distinctColours(svg);
  const green = colours.filter(([hex]) => {
    const { hue, saturation } = hslOf(hex);
    return hue >= 85 && hue <= 170 && saturation >= 0.2;
  });
  if (green.length > 0) {
    throw new Error(`green remains: ${green.map(([hex]) => hex).join(", ")}`);
  }

  const allowed = new Set(TOKEN_ROLES.map(([, value]) => value.toUpperCase()));
  const unknown = colours.map(([hex]) => hex).filter((hex) => !allowed.has(hex));
  if (unknown.length > 0) throw new Error(`unmapped colours: ${unknown.join(", ")}`);

  const low = TEXT_PAIRS.map(([name, hex]) => [name, contrastOf(hex, PALETTE.bg)]).filter(
    ([, ratio]) => ratio < 4.5,
  );
  if (low.length > 0) {
    throw new Error(`text contrast: ${low.map(([name, ratio]) => `${name} ${ratio.toFixed(2)}:1`).join(", ")}`);
  }

  const card = contrastOf(PALETTE.empty, PALETTE.bg);
  const lit = contrastOf(PALETTE.empty, PALETTE.levels[0]);
  if (card < 1.2 || lit < 2) {
    throw new Error(`empty cells: card ${card.toFixed(2)}:1, L1 ${lit.toFixed(2)}:1`);
  }

  const problems = xmlProblems(svg);
  if (problems.length > 0) throw new Error(problems.join("; "));
}

const TEST_DAYS = 371;

// 53 whole weeks, Sunday first, so the synthetic fixtures exercise the same
// layout (and the same partial first/last week handling) as the real calendar.
function calendarFromCounts(counts) {
  const start = Date.UTC(2025, 11, 28); // a Sunday
  const weeks = [];
  let day = 0;
  for (let week = 0; week < 53; week += 1) {
    const days = [];
    for (let row = 0; row < 7; row += 1) {
      const date = new Date(start + day * 86400000).toISOString().slice(0, 10);
      const count = counts[day] ?? 0;
      days.push({ date, count, level: count > 0 ? levelFor(count) : 0 });
      day += 1;
    }
    weeks.push(days);
  }
  const all = weeks.flat();
  return {
    weeks,
    total: all.reduce((sum, entry) => sum + entry.count, 0),
    activeDays: all.filter((entry) => entry.count > 0).length,
    restricted: 0,
    first: all[0].date,
    last: all[all.length - 1].date,
  };
}

function realisticCounts() {
  return Array.from({ length: TEST_DAYS }, (_, index) => {
    const roll = (Math.imul(index + 1, 2654435761) >>> 0) % 100;
    if (roll < 1) return 15; // level 4
    if (roll < 3) return 8; // level 3
    if (roll < 5) return 4; // level 2
    if (roll < 8) return 1; // level 1
    return 0;
  });
}

function levelsCounts() {
  const counts = Array(TEST_DAYS).fill(0);
  counts[0] = 1;
  counts[1] = 4;
  counts[2] = 8;
  counts[3] = 15;
  return counts;
}

function runTests() {
  let ok = true;
  const check = (name, fn) => {
    try {
      const detail = fn();
      console.log(`PASS  ${name}${detail ? ` \u2014 ${detail}` : ""}`);
    } catch (error) {
      ok = false;
      console.log(`FAIL  ${name} \u2014 ${error.message}`);
    }
  };

  const real = FIXTURE
    ? calendarFromPayload(JSON.parse(readFileSync(FIXTURE, "utf8")))
    : calendarFromCounts(realisticCounts());
  const zeros = calendarFromCounts(Array(TEST_DAYS).fill(0));
  const levels = calendarFromCounts(levelsCounts());

  const galaxy = buildSvg(real, FX, PALETTE);
  const legacy = buildSvg(real, FX, LEGACY);
  const beforeFile = process.env.PS_BEFORE;

  check("structure (palette swap only)", () => {
    const before = normaliseHex(legacy.svg);
    const after = normaliseHex(galaxy.svg);
    const diff = structureDiff(before, after);
    if (diff) throw new Error(diff);
    return `${after.length} characters identical`;
  });

  check("structure (true before)", () => {
    if (!beforeFile) return "skipped (set PS_BEFORE to a pre-recolour SVG)";
    const before = normaliseHex(stripBaselineGradient(readFileSync(beforeFile, "utf8")));
    const after = normaliseHex(stripBaselineGradient(galaxy.svg));
    const diff = structureDiff(before, after);
    if (diff) throw new Error(diff);
    return "identical after the baseline-gradient allowance";
  });

  check("no leftover green", () => {
    const green = distinctColours(galaxy.svg).filter(([hex]) => {
      const { hue, saturation } = hslOf(hex);
      return hue >= 85 && hue <= 170 && saturation >= 0.2;
    });
    if (green.length > 0) throw new Error(green.map(([hex]) => hex).join(", "));
    return `${distinctColours(galaxy.svg).length} colours checked`;
  });

  check("every colour is a palette token", () => {
    const allowed = new Set(TOKEN_ROLES.map(([, value]) => value.toUpperCase()));
    const unknown = distinctColours(galaxy.svg)
      .map(([hex]) => hex)
      .filter((hex) => !allowed.has(hex));
    if (unknown.length > 0) throw new Error(unknown.join(", "));
    return `${allowed.size} tokens`;
  });

  check("text contrast", () => {
    const low = TEXT_PAIRS.map(([name, hex]) => [name, contrastOf(hex, PALETTE.bg)]).filter(
      ([, ratio]) => ratio < 4.5,
    );
    if (low.length > 0) {
      throw new Error(low.map(([name, ratio]) => `${name} ${ratio.toFixed(2)}:1`).join(", "));
    }
    return `lowest ${Math.min(...TEXT_PAIRS.map(([, hex]) => contrastOf(hex, PALETTE.bg))).toFixed(2)}:1`;
  });

  check("empty cells", () => {
    const card = contrastOf(PALETTE.empty, PALETTE.bg);
    const lit = contrastOf(PALETTE.empty, PALETTE.levels[0]);
    if (card < 1.2) throw new Error(`empty/card ${card.toFixed(2)}:1`);
    if (lit < 2) throw new Error(`empty/L1 ${lit.toFixed(2)}:1`);
    return `card ${card.toFixed(2)}:1, L1 ${lit.toFixed(2)}:1`;
  });

  check("animations unchanged", () => {
    const before = animationProfile(legacy.svg);
    const after = animationProfile(galaxy.svg);
    if (JSON.stringify(before) !== JSON.stringify(after)) {
      throw new Error("animation set or timing changed");
    }
    return `${after.count} animations`;
  });

  check("animations (true before)", () => {
    if (!beforeFile) return "skipped (set PS_BEFORE to a pre-recolour SVG)";
    const before = animationProfile(readFileSync(beforeFile, "utf8"));
    const after = animationProfile(galaxy.svg);
    if (JSON.stringify(before) !== JSON.stringify(after)) {
      throw new Error("animation set or timing changed");
    }
    return `${after.count} animations`;
  });

  check("size within 10%", () => {
    const before = Buffer.byteLength(legacy.svg, "utf8");
    const after = Buffer.byteLength(galaxy.svg, "utf8");
    const delta = Math.abs(after - before) / before;
    if (delta > 0.1) throw new Error(`${(delta * 100).toFixed(1)}%`);
    return `${(after / 1024).toFixed(1)} KB vs ${(before / 1024).toFixed(1)} KB`;
  });

  check("well-formed SVG", () => {
    const problems = xmlProblems(galaxy.svg);
    if (problems.length > 0) throw new Error(problems.join("; "));
    const lint = spawnSync("xmllint", ["--noout", "-"], { input: galaxy.svg, encoding: "utf8" });
    if (!lint.error) {
      if (lint.status !== 0) throw new Error((lint.stderr || "xmllint failed").trim());
      return "xmllint --noout";
    }
    return "fallback checker (xmllint not installed)";
  });

  check("real data", () => {
    if (galaxy.report.cells.length === 0) throw new Error("no lit cells");
    for (const cell of galaxy.report.cells) {
      const tag = `<rect x="${f(cell.x)}" y="${f(cell.y)}" width="${GRID.cell}" height="${GRID.cell}" fill="${cell.color}">`;
      if (!galaxy.svg.includes(tag)) throw new Error(`${cell.date} is not in its level colour`);
    }
    if (!galaxy.svg.includes(`fill="${PALETTE.ship}"`)) throw new Error("ship not recoloured");
    if (!galaxy.svg.includes(`fill="${PALETTE.shipHi}"`)) throw new Error("shots not recoloured");
    const two =
      galaxy.report.cells.find((cell) => cell.date === "2026-12-12") ||
      galaxy.report.cells.find((cell) => cell.count === 2);
    return `${galaxy.report.cells.length} cells${two ? `, ${two.date} L${two.level} ${two.color}` : ""}`;
  });

  check("all zeros", () => {
    const empty = buildSvg(zeros, FX, PALETTE);
    if (empty.report.cells.length !== 0) throw new Error(`${empty.report.cells.length} lit cells`);
    const lit = PALETTE.levels.some((colour) =>
      empty.svg.includes(`width="10" height="10" fill="${colour}"`),
    );
    if (lit) throw new Error("a lit colour appears in an empty year");
    if (!empty.svg.includes('class="ps-ship"')) throw new Error("the ship is missing");
    if (!empty.svg.includes('values="-100,0;1060,0"')) throw new Error("the ship does not patrol");
    return `${empty.loop}s loop, empty grid`;
  });

  check("all four levels", () => {
    const built = buildSvg(levels, FX, PALETTE);
    for (let index = 0; index < 4; index += 1) {
      const colour = PALETTE.levels[index];
      if (!built.report.cells.some((cell) => cell.level === index + 1)) {
        throw new Error(`L${index + 1} cell missing`);
      }
      if (!built.svg.includes(`fill="${colour}"`)) throw new Error(`L${index + 1} colour missing`);
      if (!built.svg.includes(`.ps-level-${index + 1} { fill: ${colour}; }`)) {
        throw new Error(`L${index + 1} class missing`);
      }
    }
    const l4 = contrastOf(PALETTE.levels[3], PALETTE.bg);
    if (l4 < 4.5) throw new Error(`L4 contrast ${l4.toFixed(2)}:1`);
    return `L4 ${l4.toFixed(2)}:1 against the card`;
  });

  check("cell fade", () => {
    const cells = [
      ...galaxy.svg.matchAll(
        /<rect x="[^"]*" y="[^"]*" width="10" height="10" fill="([^"]*)">\s*<animate attributeName="fill" keyTimes="([^"]*)" values="([^"]*)"/g,
      ),
    ];
    if (cells.length !== galaxy.report.cells.length) {
      throw new Error(`${cells.length} animated cells for ${galaxy.report.cells.length} targets`);
    }
    for (const match of cells) {
      const fill = match[1];
      const values = match[3].split(";");
      if (values.length !== 7) throw new Error(`${values.length} fill values`);
      if (values[0] !== fill || values[1] !== fill) throw new Error("does not start at its level colour");
      if (values[2] !== PALETTE.sparks) throw new Error("impact flash is not the spark colour");
      if (values[3] !== PALETTE.empty || values[4] !== PALETTE.empty) {
        throw new Error("does not fade to empty");
      }
      if (values[5] !== fill || values[6] !== fill) throw new Error("does not reset");
    }
    return `${cells.length} cells fade to ${PALETTE.empty}`;
  });

  check("reduced motion unchanged", () => {
    const before = animationProfile(legacy.svg);
    const after = animationProfile(galaxy.svg);
    if (JSON.stringify(before.timing) !== JSON.stringify(after.timing)) {
      throw new Error("timing changed");
    }
    if (/prefers-reduced-motion|@media/.test(galaxy.svg)) {
      throw new Error("a media query was added");
    }
    return "same animation set, no new media query";
  });

  console.log(`\n${ok ? "PASS" : "FAIL"}  ${ok ? "all checks passed" : "some checks failed"}`);
  if (!ok) process.exitCode = 1;
}

try {
  if (TEST_MODE) {
    runTests();
  } else if (COLORS_MODE) {
    const file = COLORS_ARG ? COLORS_ARG.slice("--colors=".length) : OUTPUT;
    printColourInventory(file, readFileSync(file, "utf8"));
  } else {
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

    // Size guard: keep the core game and finale, and degrade the extras first.
    let fx = { ...FX };
    let built = buildSvg(calendar, fx, PALETTE);
    const degraded = [];
    if (Buffer.byteLength(built.svg, "utf8") > SIZE_BUDGET) {
      fx = { ...fx, popups: false, shake: false };
      degraded.push("popups", "shake");
      built = buildSvg(calendar, fx, PALETTE);
    }
    if (Buffer.byteLength(built.svg, "utf8") > SIZE_BUDGET) {
      fx = { ...fx, combo: false };
      degraded.push("combo");
      built = buildSvg(calendar, fx, PALETTE);
    }
    if (degraded.length > 0) {
      console.log(
        `signal: size guard dropped ${degraded.join(", ")} ` +
          `(${(Buffer.byteLength(built.svg, "utf8") / 1024).toFixed(1)} KB)`,
      );
    }
    guardBuild(built.svg);
    mkdirSync(fileURLToPath(new URL("../assets/", import.meta.url)), { recursive: true });
    writeFileSync(OUTPUT, built.svg);
    console.log(
      `signal: wrote assets/playable-signal.svg ` +
        `(${nf.format(calendar.total)} contributions, ${nf.format(calendar.activeDays)} active days, ` +
        `${calendar.weeks.length} weeks; ${built.loop}s loop; ${(Buffer.byteLength(built.svg, "utf8") / 1024).toFixed(1)} KB)`,
    );
  }
} catch (error) {
  console.error(`signal: ${error.message}`);
  process.exitCode = 1;
}
