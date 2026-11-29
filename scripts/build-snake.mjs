import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const USERNAME = process.env.USERNAME || "Arjun07707";
const TOKEN = process.env.GITHUB_TOKEN;
const OUT_DIR = process.env.OUT_DIR || "dist";

if (!TOKEN) {
  console.error("snake: GITHUB_TOKEN is required");
  process.exit(1);
}

const CELL = 12;
const GAP = 4;
const PITCH = CELL + GAP;
const ORIGIN = 2;
const PADDING = 4;
const SEGMENTS = 5;
const SEGMENT_SIZES = [14.4, 12.3, 10.8, 9.9, 9.3];
const MIN_LOOP_SECONDS = 8;
const STEP_SECONDS = 0.09;
const FADE_SECONDS = 0.6;

const THEMES = {
  light: {
    empty: "#EBF1FA",
    levels: ["#EBF1FA", "#C9DCF7", "#8FB8F0", "#5A93EA", "#3984FF"],
    snake: "#3984FF",
    file: "github-contribution-grid-snake.svg",
  },
  dark: {
    empty: "#101827",
    levels: ["#101827", "#173055", "#1D4A85", "#2A6FD6", "#42D9FF"],
    snake: "#42D9FF",
    file: "github-contribution-grid-snake-dark.svg",
  },
};

const STROKE = "#1b1f230a";
const LEVELS = {
  NONE: 0,
  FIRST_QUARTILE: 1,
  SECOND_QUARTILE: 2,
  THIRD_QUARTILE: 3,
  FOURTH_QUARTILE: 4,
};

const key = (col, row) => `${col},${row}`;
const format = (value) => {
  const rounded = Math.round(value * 1000) / 1000;
  return String(rounded);
};
const seconds = (value) => `${format(value)}s`;
const position = (cell) => `${ORIGIN + PITCH * cell.col},${ORIGIN + PITCH * cell.row}`;
const rect = (cell, fill) =>
  `<rect x="${ORIGIN + PITCH * cell.col}" y="${ORIGIN + PITCH * cell.row}" width="${CELL}" height="${CELL}" rx="2" ry="2" fill="${fill}" stroke="${STROKE}" stroke-width="1"/>`;

async function fetchCalendar() {
  const query = `query($login: String!) {
    user(login: $login) {
      contributionsCollection {
        contributionCalendar {
          weeks {
            contributionDays {
              date
              contributionCount
              contributionLevel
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
      "User-Agent": "Arjun07707-contribution-snake",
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
  return weeks;
}

function buildGrid(weeks) {
  const cells = [];
  const byKey = new Map();

  weeks.forEach((week, col) => {
    for (const day of week.contributionDays) {
      const row = new Date(`${day.date}T00:00:00Z`).getUTCDay();
      const cell = {
        col,
        row,
        count: day.contributionCount,
        level: LEVELS[day.contributionLevel] ?? 0,
      };
      cells.push(cell);
      byKey.set(key(col, row), cell);
    }
  });

  if (cells.length === 0) throw new Error("contribution calendar has no days");
  return { cells, byKey };
}

function neighbours(cell, byKey) {
  return [
    { col: cell.col + 1, row: cell.row },
    { col: cell.col - 1, row: cell.row },
    { col: cell.col, row: cell.row + 1 },
    { col: cell.col, row: cell.row - 1 },
  ].filter((next) => byKey.has(key(next.col, next.row)));
}

function walk(start, blocked, byKey) {
  const startKey = key(start.col, start.row);
  const distance = new Map([[startKey, 0]]);
  const previous = new Map([[startKey, null]]);
  const queue = [start];

  for (let index = 0; index < queue.length; index += 1) {
    const current = queue[index];
    const currentDistance = distance.get(key(current.col, current.row));

    for (const next of neighbours(current, byKey)) {
      const nextKey = key(next.col, next.row);
      if (distance.has(nextKey) || blocked.has(nextKey)) continue;
      distance.set(nextKey, currentDistance + 1);
      previous.set(nextKey, key(current.col, current.row));
      queue.push(next);
    }
  }

  return { distance, previous };
}

function route(start, targetKey, result) {
  const steps = [];
  let cursor = targetKey;

  while (cursor !== key(start.col, start.row)) {
    const [col, row] = cursor.split(",").map(Number);
    steps.push({ col, row });
    cursor = result.previous.get(cursor);
    if (cursor === undefined) return null;
  }

  return steps.reverse();
}

function planPath(cells, byKey) {
  const start = cells.find((cell) => cell.col === 0 && cell.row === 0) || cells[0];
  const path = [{ col: start.col, row: start.row }];
  const trail = [start];
  const pending = new Set(
    cells.filter((cell) => cell.count > 0).map((cell) => key(cell.col, cell.row)),
  );
  const arrival = new Map();

  if (pending.delete(key(start.col, start.row))) {
    arrival.set(key(start.col, start.row), 0);
  }

  while (pending.size > 0) {
    let head = path[path.length - 1];
    let blocked = new Set(trail.map((cell) => key(cell.col, cell.row)));
    blocked.delete(key(head.col, head.row));

    let result = walk(head, blocked, byKey);
    let best = null;
    let bestDistance = Infinity;

    for (const target of pending) {
      const distance = result.distance.get(target);
      if (distance !== undefined && distance < bestDistance) {
        bestDistance = distance;
        best = target;
      }
    }

    // A wall of the snake's own body can trap the head for a moment. If that
    // happens, allow the head to cross its own trail so the loop can finish.
    if (best === null) {
      result = walk(head, new Set(), byKey);
      for (const target of pending) {
        const distance = result.distance.get(target);
        if (distance !== undefined && distance < bestDistance) {
          bestDistance = distance;
          best = target;
        }
      }
    }

    if (best === null) break;

    const steps = route(head, best, result);
    if (!steps) break;

    for (const step of steps) {
      head = step;
      path.push(step);
      trail.push(step);
      if (trail.length > SEGMENTS) trail.shift();

      const stepKey = key(step.col, step.row);
      if (pending.delete(stepKey)) {
        arrival.set(stepKey, path.length - 1);
      }
    }
  }

  return { path, arrival };
}

function motion(path, lag, steps, duration) {
  const head = path[steps];
  const last = path[Math.max(0, steps - lag)];

  if (steps === 0) return { values: `${position(head)};${position(head)}`, keyTimes: "0;1" };

  const values = [];
  const times = [];
  for (let index = 0; index <= steps; index += 1) {
    values.push(position(path[Math.max(0, index - lag)]));
    times.push((index * STEP_SECONDS) / duration);
  }

  if (steps * STEP_SECONDS < duration) {
    values.push(position(last));
    times.push(1);
  }

  return { values: values.join(";"), keyTimes: times.map(format).join(";") };
}

function render(theme, grid, plan) {
  const { cells } = grid;
  const { path, arrival } = plan;
  const steps = path.length - 1;
  const duration = Math.max(MIN_LOOP_SECONDS, steps * STEP_SECONDS);

  const cellMarkup = cells.map((cell) => {
    const cellKey = key(cell.col, cell.row);
    const fill = theme.levels[cell.level] ?? theme.empty;
    const arrived = arrival.get(cellKey);

    if (arrived === undefined) return rect(cell, fill);

    const at = (arrived * STEP_SECONDS) / duration;
    const end = 0.99;
    const turn = Math.min(Math.max(at, 0.001), end - 0.001);
    const before = Math.max(0.0001, turn - 0.001);

    return `<rect x="${ORIGIN + PITCH * cell.col}" y="${ORIGIN + PITCH * cell.row}" width="${CELL}" height="${CELL}" rx="2" ry="2" fill="${fill}" stroke="${STROKE}" stroke-width="1"><animate attributeName="fill" values="${fill};${fill};${theme.empty};${theme.empty};${fill}" keyTimes="0;${format(before)};${format(turn)};${end};1" dur="${seconds(duration)}" repeatCount="indefinite"/></rect>`;
  });

  const snakeMarkup = SEGMENT_SIZES.map((size, index) => {
    const offset = (CELL - size) / 2;
    const { values, keyTimes } = motion(path, index, steps, duration);
    return `<rect x="${format(offset)}" y="${format(offset)}" width="${format(size)}" height="${format(size)}" rx="${format(size * 0.3125)}" ry="${format(size * 0.3125)}" fill="${theme.snake}"><animateTransform attributeName="transform" type="translate" values="${values}" keyTimes="${keyTimes}" dur="${seconds(duration)}" repeatCount="indefinite"/></rect>`;
  }).join("");

  const fadeIn = Math.min(FADE_SECONDS / duration, 0.1);
  const active = steps * STEP_SECONDS;
  const fadeOut =
    steps === 0 || active >= duration ? 1 - FADE_SECONDS / duration : active / duration;

  const maxX = Math.max(...cells.map((cell) => ORIGIN + PITCH * cell.col + CELL));
  const maxY = Math.max(...cells.map((cell) => ORIGIN + PITCH * cell.row + CELL));
  const width = maxX - ORIGIN + PADDING * 2;
  const height = maxY - ORIGIN + PADDING * 2;
  const viewBox = `${ORIGIN - PADDING} ${ORIGIN - PADDING} ${width} ${height}`;

  return `<svg viewBox="${viewBox}" width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg"><desc>Contribution snake for ${USERNAME}</desc><g shape-rendering="geometricPrecision">${cellMarkup.join("")}</g><g opacity="1">${snakeMarkup}<animate attributeName="opacity" values="0;1;1;0" keyTimes="0;${format(fadeIn)};${format(fadeOut)};1" dur="${seconds(duration)}" repeatCount="indefinite"/></g></svg>`;
}

async function main() {
  const weeks = await fetchCalendar();
  const grid = buildGrid(weeks);
  const plan = planPath(grid.cells, grid.byKey);
  const steps = plan.path.length - 1;
  const duration =
    steps === 0 ? MIN_LOOP_SECONDS : Math.max(MIN_LOOP_SECONDS, steps * STEP_SECONDS);

  mkdirSync(OUT_DIR, { recursive: true });

  for (const [name, theme] of Object.entries(THEMES)) {
    const svg = render(theme, grid, plan);
    writeFileSync(join(OUT_DIR, theme.file), svg);
    console.log(
      `snake: wrote ${theme.file} (${name}, ${grid.cells.length} cells, ${steps} steps, ${format(duration)}s)`,
    );
  }
}

main().catch((error) => {
  console.error(`snake: ${error.message}`);
  process.exit(1);
});
