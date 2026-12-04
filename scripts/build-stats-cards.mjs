#!/usr/bin/env node
/**
 * Builds the self-hosted GitHub stats cards:
 *   assets/stats-overview.svg  (statistics + most-used languages, 960x290)
 *   assets/streak-card.svg     (total contributions + streaks, 960x210)
 *
 * Usage:
 *   node scripts/build-stats-cards.mjs
 *   node scripts/build-stats-cards.mjs --sample[=normal|empty|active-today|active-yesterday|gap|tie|one-language|repo-heavy]
 *   node scripts/build-stats-cards.mjs --test
 *
 * --sample uses deterministic fake data and writes preview SVGs. Add
 * --out-dir <dir> to keep previews out of assets/.
 *
 * Public data only. Every number comes from the GitHub GraphQL API. If any
 * request fails the script exits before writing, so the last good SVGs stay
 * live.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const USERNAME =
  process.env.STATS_USERNAME ||
  process.env.GITHUB_LOGIN ||
  process.env.USERNAME ||
  "Arjun07707";
const TOKEN = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || "";
const OUT_DIR = resolve(process.cwd(), flag("--out-dir", "assets"));

const W = 960;
const OVERVIEW_H = 290;
const STREAK_H = 210;
const CARD_W = 470;
const CARD_GAP = 20;
const PAD = 24;
const CYCLE = 14;
const MIN_SEGMENT = 3;
const DAY = 86400000;
const NEBULA = process.env.NEBULA !== "false";

const COLORS = {
  bg0: "#0A0F1C",
  bg1: "#101827",
  border: "#202C40",
  title: "#3984FF",
  text: "#F5F7FF",
  label: "#9BA8BD",
  date: "#68758A",
  cyan: "#42D9FF",
  violet: "#9270FF",
  star: "#F5F7FF",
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

function starfield(seed, width, height, count, x0 = 0, y0 = 0) {
  const random = mulberry32(hash(seed));
  const stars = [];
  for (let index = 0; index < count; index += 1) {
    const x = x0 + 8 + random() * (width - 16);
    const y = y0 + 8 + random() * (height - 16);
    const radius = 0.4 + random() * 0.9;
    const opacity = 0.15 + random() * 0.45;
    stars.push(
      `<circle class="st-star st-twinkle-${index % 3}" cx="${f(x)}" cy="${f(y)}" r="${f(radius)}" fill="${COLORS.star}" fill-opacity="${f(opacity)}"/>`,
    );
  }
  return stars.join("\n    ");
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

function gauge(cx, cy, radius, fraction) {
  const orbit = radius + 10;
  const offset = 1 - clamp(fraction, 0, 1);
  const satellite =
    fraction > 0
      ? `<circle cx="${f(cx)}" cy="${f(cy - orbit)}" r="3" fill="${COLORS.cyan}">
        <animateTransform attributeName="transform" type="rotate" values="0 ${f(cx)} ${f(cy)};360 ${f(cx)} ${f(cy)}" keyTimes="0;1" dur="20s" repeatCount="indefinite"/>
      </circle>`
      : `<circle cx="${f(cx)}" cy="${f(cy - orbit)}" r="3" fill="${COLORS.cyan}"/>`;
  const arc =
    fraction > 0
      ? `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(radius)}" fill="none" stroke="url(#st-grad)" stroke-width="7" stroke-linecap="round" pathLength="1" stroke-dasharray="1" stroke-dashoffset="${f(offset)}" transform="rotate(-90 ${f(cx)} ${f(cy)})">
        <animate attributeName="stroke-dashoffset" dur="${CYCLE}s" repeatCount="indefinite" keyTimes="${keyTimes(0, 0.06, 0.24, 0.9, 0.96, 1)}" values="1;1;${f(offset)};${f(offset)};1;1"/>
      </circle>`
      : "";

  return `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(orbit)}" fill="none" stroke="${COLORS.border}" stroke-width="1.2" stroke-dasharray="2 6" opacity="0.8"/>
      ${arc}
      ${satellite}`;
}

function styleBlock() {
  return `<style>
    .st-text { font-family: -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif; }
    .st-title { font-size: 15px; font-weight: 700; fill: ${COLORS.title}; }
    .st-row-label { font-size: 12px; fill: ${COLORS.label}; }
    .st-row-value { font-size: 14px; font-weight: 600; fill: ${COLORS.text}; }
    .st-ring-value { font-size: 30px; font-weight: 700; fill: ${COLORS.text}; }
    .st-ring-value-small { font-size: 25px; font-weight: 700; fill: ${COLORS.text}; }
    .st-ring-label { font-size: 9px; letter-spacing: 1px; fill: ${COLORS.label}; }
    .st-lang-name { font-size: 11px; fill: ${COLORS.label}; }
    .st-lang-pct { font-size: 11px; font-weight: 600; fill: ${COLORS.text}; }
    .st-empty { font-size: 12px; fill: ${COLORS.date}; }
    .st-streak-title { font-size: 11px; font-weight: 700; letter-spacing: 1.8px; fill: ${COLORS.title}; }
    .st-streak-number { font-size: 38px; font-weight: 700; fill: ${COLORS.text}; }
    .st-streak-label { font-size: 12px; font-weight: 600; letter-spacing: 0.5px; fill: ${COLORS.title}; }
    .st-streak-range { font-size: 11px; fill: ${COLORS.date}; }
    .st-star { fill: ${COLORS.star}; }
    .st-twinkle-0 { animation: st-twinkle-a 7s ease-in-out infinite alternate; }
    .st-twinkle-1 { animation: st-twinkle-b 8.5s ease-in-out infinite alternate; }
    .st-twinkle-2 { animation: st-twinkle-c 10s ease-in-out infinite alternate; }
    @keyframes st-twinkle-a { from { fill-opacity: 0.08; } to { fill-opacity: 0.72; } }
    @keyframes st-twinkle-b { from { fill-opacity: 0.5; } to { fill-opacity: 0.12; } }
    @keyframes st-twinkle-c { from { fill-opacity: 0.2; } to { fill-opacity: 0.62; } }
  </style>`;
}

function gradientDefs() {
  const nebula = NEBULA
    ? `<radialGradient id="st-nebula-blue" cx="50%" cy="50%" r="50%">
        <stop offset="0" stop-color="${COLORS.title}" stop-opacity="0.18"/>
        <stop offset="1" stop-color="${COLORS.title}" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="st-nebula-violet" cx="50%" cy="50%" r="50%">
        <stop offset="0" stop-color="${COLORS.violet}" stop-opacity="0.16"/>
        <stop offset="1" stop-color="${COLORS.violet}" stop-opacity="0"/>
      </radialGradient>`
    : "";
  return `<linearGradient id="st-bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${COLORS.bg0}"/>
      <stop offset="1" stop-color="${COLORS.bg1}"/>
    </linearGradient>
    <linearGradient id="st-grad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${COLORS.cyan}"/>
      <stop offset="1" stop-color="${COLORS.violet}"/>
    </linearGradient>
    ${nebula}`;
}

function buildOverview(data) {
  const name = data.name || data.login;
  const leftX = 0;
  const rightX = CARD_W + CARD_GAP;
  const barX = rightX + PAD;
  const barW = CARD_W - PAD * 2;
  const rows = [
    ["Total stars", data.totalStars],
    ["Commits (last year)", data.commitsLastYear],
    ["Pull requests", data.pullRequests],
    ["Issues", data.issues],
    ["Followers", data.followers],
  ];
  const activeFraction = clamp(data.activeDays / 365, 0, 1);
  const languages = largestRemainder(data.languages);
  const widths = barWidths(languages, barW);
  const legendX = [barX, barX + 224];
  const legendY = 96;
  const legendStep = 28;

  const rowSvg = rows
    .map(([label, value], index) => {
      const y = 80 + index * 32;
      const start = 0.04 + index * 0.016;
      const end = start + 0.03;
      const separator =
        index > 0
          ? `<line x1="${leftX + PAD}" x2="${leftX + 294}" y1="${f(y - 14)}" y2="${f(y - 14)}" stroke="${COLORS.border}" opacity="0.45"/>`
          : "";
      return `<g class="st-row" opacity="1">
        <animate attributeName="opacity" dur="${CYCLE}s" repeatCount="indefinite" keyTimes="${keyTimes(0, start, end, 0.9, 0.96, 1)}" values="0;0;1;1;0;0"/>
        <animateTransform attributeName="transform" type="translate" dur="${CYCLE}s" repeatCount="indefinite" keyTimes="${keyTimes(0, start, end, 0.9, 0.96, 1)}" values="-10,0;-10,0;0,0;0,0;0,0;0,0"/>
        ${separator}
        <text class="st-row-label" x="${leftX + PAD}" y="${y}">${esc(label)}</text>
        <text class="st-row-value" x="${leftX + 294}" y="${y}" text-anchor="end">${nf.format(value)}</text>
      </g>`;
    })
    .join("\n      ");

  const segments = languages
    .map((item, index) => {
      const width = widths[index];
      const x = barX + widths.slice(0, index).reduce((sum, value) => sum + value, 0);
      const start = 0.08 + index * 0.02;
      const end = start + 0.04;
      return `<rect class="st-bar-seg" x="${f(x)}" y="58" width="${f(width)}" height="14" fill="${languageColor(item.name, index)}">
          <animate attributeName="width" dur="${CYCLE}s" repeatCount="indefinite" keyTimes="${keyTimes(0, start, end, 0.96, 1)}" values="0;0;${f(width)};${f(width)};${f(width)}"/>
        </rect>`;
    })
    .join("\n        ");

  const legend = languages
    .map((item, index) => {
      const column = index % 2;
      const row = Math.floor(index / 2);
      const x = legendX[column];
      const y = legendY + row * legendStep;
      const start = 0.14 + index * 0.018;
      const end = start + 0.03;
      return `<g class="st-legend-row" opacity="1">
        <animate attributeName="opacity" dur="${CYCLE}s" repeatCount="indefinite" keyTimes="${keyTimes(0, start, end, 0.9, 0.96, 1)}" values="0;0;1;1;0;0"/>
        <animateTransform attributeName="transform" type="translate" dur="${CYCLE}s" repeatCount="indefinite" keyTimes="${keyTimes(0, start, end, 0.9, 0.96, 1)}" values="0,4;0,4;0,0;0,0;0,0;0,0"/>
        <circle class="st-legend-dot" cx="${f(x + 3)}" cy="${f(y - 4)}" r="3.2" fill="${languageColor(item.name, index)}"/>
        <text class="st-lang-name" x="${f(x + 12)}" y="${y}">${esc(truncate(item.name, 16))}</text>
        <text class="st-lang-pct" x="${f(x + 176)}" y="${y}" text-anchor="end">${item.percent.toFixed(1)}%</text>
      </g>`;
    })
    .join("\n      ");

  const emptyLanguage =
    languages.length === 0
      ? `<text class="st-empty" x="${barX}" y="84">No language data yet</text>`
      : "";

  const leftNebula = NEBULA
    ? `<ellipse cx="${f(leftX + 410)}" cy="40" rx="170" ry="120" fill="url(#st-nebula-blue)"/>`
    : "";
  const rightNebula = NEBULA
    ? `<ellipse cx="${f(rightX + 60)}" cy="40" rx="170" ry="120" fill="url(#st-nebula-violet)"/>`
    : "";

  const title = `GitHub statistics and most used languages for ${name}`;
  const description =
    `Two animated cards for @${data.login}. Total stars, commits in the last year, ` +
    `pull requests, issues, followers and active days, followed by the most used public languages. ` +
    `Public data only.`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${OVERVIEW_H}" viewBox="0 0 ${W} ${OVERVIEW_H}" role="img" aria-labelledby="st-title st-desc">
<title id="st-title">${esc(title)}</title>
<desc id="st-desc">${esc(description)}</desc>
<defs>
  ${gradientDefs()}
  <clipPath id="st-clip-left"><rect x="0.5" y="0.5" width="${CARD_W - 1}" height="${OVERVIEW_H - 1}" rx="12"/></clipPath>
  <clipPath id="st-clip-right"><rect x="${f(rightX + 0.5)}" y="0.5" width="${CARD_W - 1}" height="${OVERVIEW_H - 1}" rx="12"/></clipPath>
  <clipPath id="st-bar-clip"><rect x="${f(barX)}" y="58" width="${f(barW)}" height="14" rx="7"/></clipPath>
  ${styleBlock()}
</defs>
<g class="st-text st-root" opacity="1">
  <animate attributeName="opacity" dur="${CYCLE}s" repeatCount="indefinite" keyTimes="${keyTimes(0, 0.04, 0.9, 0.96, 1)}" values="0;1;1;0;0"/>

  <g class="st-card">
    <g clip-path="url(#st-clip-left)">
      <rect x="0.5" y="0.5" width="${CARD_W - 1}" height="${OVERVIEW_H - 1}" rx="12" fill="url(#st-bg)"/>
      ${leftNebula}
      ${starfield(`${data.login}-overview-left`, CARD_W, OVERVIEW_H, 25)}
      <text class="st-title" x="${leftX + PAD}" y="36">${esc(`${name} \u00b7 GitHub statistics`)}</text>
      ${rowSvg}
      <g>
        ${gauge(leftX + 372, 150, 58, activeFraction)}
        <text class="st-ring-value" x="${f(leftX + 372)}" y="156" text-anchor="middle">${nf.format(data.activeDays)}</text>
        <text class="st-ring-label" x="${f(leftX + 372)}" y="176" text-anchor="middle">active days</text>
      </g>
    </g>
    <rect x="0.5" y="0.5" width="${CARD_W - 1}" height="${OVERVIEW_H - 1}" rx="12" fill="none" stroke="${COLORS.border}"/>
  </g>

  <g class="st-card">
    <g clip-path="url(#st-clip-right)">
      <rect x="${f(rightX + 0.5)}" y="0.5" width="${CARD_W - 1}" height="${OVERVIEW_H - 1}" rx="12" fill="url(#st-bg)"/>
      ${rightNebula}
      ${starfield(`${data.login}-overview-right`, CARD_W, OVERVIEW_H, 25, rightX)}
      <text class="st-title" x="${f(rightX + PAD)}" y="36">Most used languages</text>
      <rect x="${f(barX)}" y="58" width="${f(barW)}" height="14" rx="7" fill="${COLORS.border}" opacity="0.55"/>
      <g clip-path="url(#st-bar-clip)">
        ${segments}
      </g>
      ${emptyLanguage}
      ${legend}
    </g>
    <rect x="${f(rightX + 0.5)}" y="0.5" width="${CARD_W - 1}" height="${OVERVIEW_H - 1}" rx="12" fill="none" stroke="${COLORS.border}"/>
  </g>
</g>
</svg>
`;
}

function buildStreak(data) {
  const current = data.currentStreak;
  const longest = data.longestStreak;
  const currentFraction = longest.length > 0 ? clamp(current.length / longest.length, 0, 1) : 0;
  const totalRange = `${formatMonthYear(data.createdAt)} \u2013 Present`;
  const currentRange = current.length > 0 ? formatRange(current.start, current.end) : "No active streak";
  const longestRange = longest.length > 0 ? formatRange(longest.start, longest.end) : "No streak yet";
  const currentLabel = "Current streak";
  const longestLabel = "Longest streak";
  const title = `Contribution streak for ${data.name || data.login}`;
  const description =
    `Total contributions since ${formatMonthYear(data.createdAt)}, the current daily streak ` +
    `(${currentRange}), and the longest daily streak (${longestRange}). Public data only.`;
  const nebula = NEBULA
    ? `<ellipse cx="890" cy="36" rx="170" ry="120" fill="url(#st-nebula-blue)"/>`
    : "";

  const column = (start, content) => {
    const end = start + 0.06;
    return `<g opacity="1">
        <animate attributeName="opacity" dur="${CYCLE}s" repeatCount="indefinite" keyTimes="${keyTimes(0, start, end, 0.9, 0.96, 1)}" values="0;0;1;1;0;0"/>
        <animateTransform attributeName="transform" type="translate" dur="${CYCLE}s" repeatCount="indefinite" keyTimes="${keyTimes(0, start, end, 0.9, 0.96, 1)}" values="0,6;0,6;0,0;0,0;0,0;0,0"/>
        ${content}
      </g>`;
  };

  const divider = (x, start) => {
    const end = start + 0.06;
    return `<line x1="${x}" x2="${x}" y1="44" y2="178" stroke="${COLORS.border}" opacity="0.7">
        <animate attributeName="opacity" dur="${CYCLE}s" repeatCount="indefinite" keyTimes="${keyTimes(0, start, end, 0.9, 0.96, 1)}" values="0;0;0.7;0.7;0;0"/>
      </line>`;
  };

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${STREAK_H}" viewBox="0 0 ${W} ${STREAK_H}" role="img" aria-labelledby="st-title st-desc">
<title id="st-title">${esc(title)}</title>
<desc id="st-desc">${esc(description)}</desc>
<defs>
  ${gradientDefs()}
  <clipPath id="st-clip-streak"><rect x="0.5" y="0.5" width="${W - 1}" height="${STREAK_H - 1}" rx="12"/></clipPath>
  ${styleBlock()}
</defs>
<g class="st-text st-root" opacity="1">
  <animate attributeName="opacity" dur="${CYCLE}s" repeatCount="indefinite" keyTimes="${keyTimes(0, 0.04, 0.9, 0.96, 1)}" values="0;1;1;0;0"/>
  <g class="st-card">
    <g clip-path="url(#st-clip-streak)">
      <rect x="0.5" y="0.5" width="${W - 1}" height="${STREAK_H - 1}" rx="12" fill="url(#st-bg)"/>
      ${nebula}
      ${starfield(`${data.login}-streak`, W, STREAK_H, 25)}
      <text class="st-streak-title" x="${PAD}" y="28">CONTRIBUTION STREAK</text>
      ${divider(320, 0.1)}
      ${divider(640, 0.1)}

      ${column(
        0.1,
        `<text class="st-streak-number" x="160" y="96" text-anchor="middle">${nf.format(data.totalContributions)}</text>
        <text class="st-streak-label" x="160" y="126" text-anchor="middle">Total contributions</text>
        <text class="st-streak-range" x="160" y="150" text-anchor="middle">${esc(totalRange)}</text>`,
      )}

      ${column(
        0.14,
        `${gauge(480, 92, 40, currentFraction)}
        <text class="st-ring-value-small" x="480" y="99" text-anchor="middle">${nf.format(current.length)}</text>
        <text class="st-streak-label" x="480" y="158" text-anchor="middle">${esc(currentLabel)}</text>
        <text class="st-streak-range" x="480" y="176" text-anchor="middle">${esc(currentRange)}</text>`,
      )}

      ${column(
        0.18,
        `<text class="st-streak-number" x="800" y="96" text-anchor="middle">${nf.format(longest.length)}</text>
        <text class="st-streak-label" x="800" y="126" text-anchor="middle">${esc(longestLabel)}</text>
        <text class="st-streak-range" x="800" y="150" text-anchor="middle">${esc(longestRange)}</text>`,
      )}
    </g>
    <rect x="0.5" y="0.5" width="${W - 1}" height="${STREAK_H - 1}" rx="12" fill="none" stroke="${COLORS.border}"/>
  </g>
</g>
</svg>
`;
}

function validateSvg(svg) {
  const problems = [];
  if (/NaN|undefined|Infinity/.test(svg)) problems.push("non-finite value");
  if (/<script|foreignObject|<filter|mix-blend-mode|<image|@import/i.test(svg)) {
    problems.push("unsupported feature");
  }
  if (/id="(?!st-)/.test(svg) || /class="(?!st-)/.test(svg)) {
    problems.push("unprefixed id or class");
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
    assertTest(overviewBytes < 60 * 1024, `overview is ${overviewBytes} bytes`);
    assertTest(streakBytes < 60 * 1024, `streak is ${streakBytes} bytes`);
    return `${(overviewBytes / 1024).toFixed(1)} KB + ${(streakBytes / 1024).toFixed(1)} KB`;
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
