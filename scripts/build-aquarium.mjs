#!/usr/bin/env node
/**
 * Builds assets/aquarium.svg: the deep ocean Repo Aquarium.
 *
 * Usage:
 *   node scripts/build-aquarium.mjs            live GitHub data
 *   node scripts/build-aquarium.mjs --sample   deterministic sample data
 *
 * Each fish is one of the owner's public repositories (the profile repo is
 * left out). The three with the most stars, then most recently updated, get
 * their own swimming lane. The script exits before writing on API failure so
 * the last good SVG stays live.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const MAX_FISH = 3;
const EXCLUDE = ["Arjun07707"]; // repositories to leave out

const CARD = { w: 960, h: 400, rx: 22 };
const LANES = [68, 176, 284];
const FISH = { base: 46, perStar: 7.5, perRecent: 1.35, recentCap: 16, cap: 70 };
const STEPS = 60;
const LABEL_TOP = 32;
const LABEL_H = 33;
const SIZE_LIMIT = 320 * 1024;

const OUTPUT = fileURLToPath(new URL("../assets/aquarium.svg", import.meta.url));
const FONTS = fileURLToPath(new URL("../assets-src/fonts/", import.meta.url));
const LOGIN =
  process.env.AQUARIUM_LOGIN ||
  process.env.GITHUB_LOGIN ||
  process.env.USERNAME ||
  "Arjun07707";
const TOKEN = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || "";
const SAMPLE = process.argv.includes("--sample");

const C = {
  waterTop: "#072C3D",
  waterMid: "#041A2E",
  waterDeep: "#020A17",
  border: "#1B3E4E",
  ink: "#EAF8FF",
  muted: "#9AC4D0",
  teal: "#2BC9B0",
  bubble: "#80EAF4",
  sandTop: "#0E3942",
  sandBottom: "#05161F",
  fishInk: "#04121F",
};

const FONT_SANS = "Inter, 'Segoe UI', -apple-system, Arial, sans-serif";

const LANGUAGES = {
  TypeScript: "#3984FF",
  JavaScript: "#F1E05A",
  Python: "#42D9FF",
  CSS: "#9270FF",
  HTML: "#FF7A59",
  Java: "#E8845A",
  "C++": "#6CA6E8",
  C: "#8FA6B8",
  "Jupyter Notebook": "#F59E42",
  Other: "#5FD6C8",
};

const SHAPE_ORDER = ["torpedo", "angelfish", "puffer"];

const SHAPES = {
  torpedo: {
    body: "M 43 0 C 37 -15 20 -22 -2 -20 C -14 -19 -24 -13 -31 -6 C -33 -3 -33 3 -31 6 C -24 13 -14 19 -2 20 C 20 22 37 15 43 0 Z",
    dorsal: "M -16 -15 C -12 -27 2 -32 14 -23 C 4 -21 -7 -18 -16 -15 Z",
    ventral: "M -14 15 C -8 27 4 29 14 22 C 4 20 -6 18 -14 15 Z",
    finRays:
      "M -10 -17 L 0 -26 M -7 -17 L 6 -25 M -4 -17 L 10 -22 M -8 17 L -3 24 M -4 17 L 3 24 M 0 17 L 8 22",
    tail: "M 2 0 C -8 -3 -18 -16 -31 -18 C -26 -8 -25 8 -31 18 C -18 16 -8 3 2 0 Z",
    tailRays: "M 0 0 L -27 -13 M 0 0 L -16 -2 M 0 0 L -16 2 M 0 0 L -27 13",
    pec: "M 0 0 C 7 6 16 11 24 9 C 16 5 9 2 0 0 Z",
    pecRays: "M 1 1 L 18 7 M 1 1 L 11 6 M 1 1 L 6 4",
    gill: "M 24 -9 C 20 -3 20 4 23 10",
    mouth: "M 41 1 C 37 2 35 2 33 1",
    eyeX: 30,
    eyeY: -6,
    eyeR: 3.3,
    tailX: -31,
    pecX: 4,
    pecY: 4,
  },
  angelfish: {
    body: "M 38 0 C 32 -14 16 -23 -2 -22 C -16 -21 -27 -14 -32 -6 C -34 -3 -34 3 -32 6 C -27 14 -16 21 -2 22 C 16 23 32 14 38 0 Z",
    dorsal: "M -10 -19 C -18 -28 -30 -34 -38 -30 C -28 -24 -20 -16 -14 -13 Z",
    ventral: "M -10 19 C -18 28 -28 33 -37 29 C -28 23 -20 16 -14 13 Z",
    finRays:
      "M -14 -18 L -26 -27 M -11 -18 L -20 -28 M -8 -18 L -13 -26 M -14 18 L -26 27 M -11 18 L -20 27 M -8 18 L -13 26",
    tail: "M 2 0 C -8 -4 -16 -14 -32 -22 C -25 -11 -22 -4 -20 0 C -22 4 -25 11 -32 22 C -16 14 -8 4 2 0 Z",
    tailRays: "M 0 0 L -26 -15 M 0 0 L -17 -4 M 0 0 L -17 4 M 0 0 L -26 15",
    pec: "M 0 0 C 6 7 14 12 22 10 C 14 6 8 2 0 0 Z",
    pecRays: "M 1 1 L 16 8 M 1 1 L 10 7 M 1 1 L 6 4",
    gill: "M 22 -10 C 18 -3 18 4 21 10",
    mouth: "M 36 1 C 32 2 30 2 28 1",
    eyeX: 27,
    eyeY: -5,
    eyeR: 3.1,
    tailX: -32,
    pecX: 2,
    pecY: 3,
  },
  puffer: {
    body: "M 38 0 C 38 -18 20 -31 -4 -31 C -26 -31 -42 -18 -42 0 C -42 18 -26 31 -4 31 C 20 31 38 18 38 0 Z",
    dorsal: "M -16 -27 C -12 -34 -2 -35 4 -29 C -4 -28 -10 -27 -16 -27 Z",
    ventral: "M -14 27 C -10 34 0 35 6 29 C -2 28 -8 27 -14 27 Z",
    finRays: "M -10 -28 L -7 -33 M -5 -28 L -2 -33 M -10 28 L -6 33 M -4 28 L 1 33",
    tail: "M 2 0 C -6 -3 -14 -13 -25 -15 C -20 -6 -19 6 -25 15 C -14 13 -6 3 2 0 Z",
    tailRays: "M 0 0 L -21 -10 M 0 0 L -13 -2 M 0 0 L -13 2 M 0 0 L -21 10",
    pec: "M 0 0 C 5 5 11 8 16 6 C 11 4 6 2 0 0 Z",
    pecRays: "M 1 1 L 11 5 M 1 1 L 7 5",
    gill: "M 20 -12 C 16 -4 16 5 20 12",
    mouth: "M 35 -2 C 32 0 32 2 35 3",
    eyeX: 16,
    eyeY: -8,
    eyeR: 4.2,
    tailX: -38,
    pecX: 8,
    pecY: 5,
  },
};

const nf = new Intl.NumberFormat("en-US");
const round = (value, digits = 2) => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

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

function hash(value) {
  let h = 2166136261;
  for (const ch of String(value)) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function hexToRgb(hex) {
  const n = Number.parseInt(hex.replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mix(a, b, t) {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  const c = (x, y) => Math.round(x + (y - x) * t);
  return `#${[c(r1, r2), c(g1, g2), c(b1, b2)]
    .map((v) => v.toString(16).padStart(2, "0"))
    .join("")}`;
}

function textWidth(text, size, weight = 400) {
  let width = 0;
  for (const ch of String(text)) {
    if (ch === "…") width += 0.9 * size;
    else if (ch === " ") width += 0.28 * size;
    else if (ch === "·" || ch === "★") width += 0.72 * size;
    else if (ch === "_") width += 0.58 * size;
    else if (/[MW@#%]/.test(ch)) width += 0.9 * size;
    else if (/[A-Z]/.test(ch)) width += 0.7 * size;
    else if (/[0-9]/.test(ch)) width += 0.62 * size;
    else if (/[ilI.,'|:;!]/.test(ch)) width += 0.3 * size;
    else if (/[mw]/.test(ch)) width += 0.86 * size;
    else width += 0.58 * size;
  }
  return width * (weight >= 600 ? 1.04 : 1);
}

function truncateLabel(name) {
  return name.length > 20 ? `${name.slice(0, 19)}…` : name;
}

function fontFaces() {
  return [400, 600, 700]
    .map((weight) => {
      const data = readFileSync(`${FONTS}Inter-${weight}.woff2`).toString("base64");
      return `@font-face { font-family: "Inter"; font-weight: ${weight}; src: url(data:font/woff2;base64,${data}) format("woff2"); }`;
    })
    .join("\n    ");
}

const SAMPLE_REPOS = [
  {
    name: "employee_management",
    language: "TypeScript",
    stars: 0,
    recentCommits: 16,
    pushedAt: "2026-12-27T11:26:13Z",
  },
  {
    name: "AI-Claims-Ace",
    language: "TypeScript",
    stars: 0,
    recentCommits: 7,
    pushedAt: "2025-11-05T15:38:36Z",
  },
  {
    name: "InsurEase",
    language: "TypeScript",
    stars: 0,
    recentCommits: 0,
    pushedAt: "2025-11-05T15:28:07Z",
  },
];

function sampleCalendar() {
  const weeks = Array.from({ length: 53 }, (_, i) => {
    const h = hash(`aquarium-sample-week:${i}`);
    const base = 6 + 4 * Math.sin(i * 0.42);
    return {
      start: `sample-week-${i}`,
      total: Math.max(0, Math.round(base + (h % 7) - 3)),
    };
  });
  const last30 = Array.from({ length: 30 }, (_, i) => {
    const h = hash(`aquarium-sample-day:${i}`);
    const boost = i > 22 ? 3 : 0;
    return {
      date: `sample-day-${i}`,
      count: Math.max(0, (h % 6) + boost - (i % 9 === 4 ? 2 : 0)),
    };
  });
  return { weeks, last30 };
}

async function api(path) {
  const headers = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "repo-aquarium-deep-ocean",
  };
  if (TOKEN) headers.Authorization = `Bearer ${TOKEN}`;
  const response = await fetch(`https://api.github.com${path}`, { headers });
  const payload = await response.json().catch(() => null);
  if (!response.ok || payload === null) {
    const detail = payload?.message ? `${payload.message}` : `HTTP ${response.status}`;
    throw new Error(`${path} failed: ${detail}`);
  }
  return { payload, headers: response.headers };
}

function countFromLink(linkHeader, fallback) {
  if (!linkHeader) return fallback;
  const match = linkHeader.match(/<[^>]+[?&]page=(\d+)[^>]*>;\s*rel="last"/);
  if (!match) return fallback;
  const last = Number.parseInt(match[1], 10);
  return Number.isFinite(last) ? last : fallback;
}

async function fetchRepoDetails(repo, since) {
  const slug = String(repo.full_name || repo.name)
    .split("/")
    .map(encodeURIComponent)
    .join("/");
  const [languages, recent] = await Promise.all([
    api(`/repos/${slug}/languages`),
    api(`/repos/${slug}/commits?per_page=1&since=${encodeURIComponent(since)}`),
  ]);
  const top = Object.entries(languages.payload || {})
    .filter(([, bytes]) => Number(bytes) > 0)
    .sort((a, b) => b[1] - a[1])[0]?.[0];
  const recentList = Array.isArray(recent.payload) ? recent.payload : [];
  return {
    name: repo.name,
    language: top || repo.language || "Other",
    stars: Number(repo.stargazers_count) || 0,
    recentCommits: countFromLink(recent.headers.get("link"), recentList.length),
    pushedAt: repo.pushed_at || "",
  };
}

const CALENDAR_QUERY = `query($login: String!) {
  user(login: $login) {
    contributionsCollection {
      contributionCalendar {
        weeks {
          contributionDays { date contributionCount }
        }
      }
    }
  }
}`;

async function fetchCalendar() {
  if (!TOKEN) throw new Error("GITHUB_TOKEN is empty");
  const response = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      Authorization: `bearer ${TOKEN}`,
      "Content-Type": "application/json",
      "User-Agent": "repo-aquarium-deep-ocean",
    },
    body: JSON.stringify({ query: CALENDAR_QUERY, variables: { login: LOGIN } }),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload || payload.errors) {
    const detail = payload?.errors ? JSON.stringify(payload.errors) : `HTTP ${response.status}`;
    throw new Error(`GitHub GraphQL failed: ${detail}`);
  }
  const calendar = payload.data?.user?.contributionsCollection?.contributionCalendar;
  if (!calendar || !Array.isArray(calendar.weeks) || calendar.weeks.length === 0) {
    throw new Error("GitHub GraphQL returned no contribution calendar");
  }
  const weeks = calendar.weeks.map((week, index) => {
    const days = Array.isArray(week.contributionDays) ? week.contributionDays : [];
    return {
      start: days[0]?.date || `week-${index}`,
      total: days.reduce((sum, day) => sum + (Number(day.contributionCount) || 0), 0),
    };
  });
  const days = calendar.weeks.flatMap((week) => week.contributionDays || []);
  if (days.length === 0) throw new Error("contribution calendar is empty");
  const today = new Date().toISOString().slice(0, 10);
  const pastDays = days.filter((day) => day.date <= today);
  const last30 = (pastDays.length > 0 ? pastDays : days)
    .slice(-30)
    .map((day) => ({
      date: day.date,
      count: Number(day.contributionCount) || 0,
    }));
  return { weeks, last30 };
}

async function loadData() {
  if (SAMPLE) {
    return {
      repos: SAMPLE_REPOS.map((repo) => ({ ...repo })),
      calendar: sampleCalendar(),
    };
  }
  if (!TOKEN) throw new Error("GITHUB_TOKEN is empty");
  const list = await api(
    `/users/${encodeURIComponent(LOGIN)}/repos?per_page=100&sort=pushed&type=owner`,
  );
  if (!Array.isArray(list.payload)) throw new Error("repository list was not an array");
  const excluded = new Set(EXCLUDE.map((name) => name.toLowerCase()));
  const chosen = list.payload
    .filter((repo) => !repo.fork && !repo.private && !excluded.has(repo.name.toLowerCase()))
    .sort((a, b) => {
      const stars = (Number(b.stargazers_count) || 0) - (Number(a.stargazers_count) || 0);
      if (stars !== 0) return stars;
      const pushed = String(b.pushed_at || "").localeCompare(String(a.pushed_at || ""));
      if (pushed !== 0) return pushed;
      return String(a.name).localeCompare(String(b.name));
    })
    .slice(0, MAX_FISH);
  if (chosen.length === 0) throw new Error("no public non-fork repositories found");

  const since = new Date(Date.now() - 30 * 864e5).toISOString();
  const [repos, calendar] = await Promise.all([
    Promise.all(chosen.map((repo) => fetchRepoDetails(repo, since))),
    fetchCalendar(),
  ]);
  return { repos, calendar };
}

function fishSize(repo) {
  return Math.min(
    FISH.cap,
    FISH.base +
      FISH.perStar * Math.log2(1 + Math.max(0, repo.stars)) +
      FISH.perRecent * Math.min(FISH.recentCap, Math.max(0, repo.recentCommits)),
  );
}

function createFish(repo, index, laneY) {
  const color = LANGUAGES[repo.language] || LANGUAGES.Other;
  const level = Math.min(1, Math.max(0, repo.recentCommits) / 20);
  const size = round(fishSize(repo), 2);
  const label = truncateLabel(repo.name);
  const detail = `${repo.language} · ★ ${nf.format(repo.stars)}`;
  const labelW = Math.ceil(
    Math.max(textWidth(label, 14, 600), textWidth(detail, 10, 400)) + 26,
  );
  const period = 38 + (hash(`${repo.name}:period`) % 18);
  const amp = 232 + (hash(`${repo.name}:amp`) % 46);
  const bob = 5 + (hash(`${repo.name}:bob`) % 3);
  const phase = ((hash(`${repo.name}:phase`) % 360) / 180) * Math.PI;
  const yPhase = ((hash(`${repo.name}:yphase`) % 360) / 180) * Math.PI;

  const fish = {
    ...repo,
    index,
    shape: SHAPE_ORDER[index % SHAPE_ORDER.length],
    color,
    bright: mix(color, "#FFFFFF", 0.16 + 0.42 * level),
    deep: mix(color, "#03101C", 0.68 - 0.46 * level),
    ridge: mix(color, "#FFFFFF", 0.45 + 0.4 * level),
    level,
    glow: 0.1 + 0.45 * level,
    size,
    label,
    detail,
    labelW,
    laneY,
    period,
    amp,
    bob,
    phase,
    yPhase,
    tailDur: 2.8 + (hash(`${repo.name}:tail`) % 18) / 10,
    tailDelay: -((hash(`${repo.name}:taildelay`) % 30) / 10),
    pecDur: 3.2 + (hash(`${repo.name}:pec`) % 20) / 10,
    pecDelay: -((hash(`${repo.name}:pecdelay`) % 30) / 10),
  };
  fish.motes = Array.from({ length: Math.round(level * 8) }, (_, j) => {
    const ha = hash(`${repo.name}:mote:${j}:a`);
    const hr = hash(`${repo.name}:mote:${j}:r`);
    const angle = (j / Math.max(1, Math.round(level * 8))) * Math.PI * 2 - Math.PI / 2 + ((ha % 100) / 100 - 0.5) * 0.7;
    const radius = size * (0.58 + ((hr % 100) / 100) * 0.3);
    const x = Math.cos(angle) * radius * 1.15;
    const y = Math.min(20, Math.sin(angle) * radius * 0.62);
    return {
      x: round(x, 1),
      y: round(y, 1),
      r: round(1 + ((hash(`${repo.name}:mote:${j}:s`) % 100) / 100) * 1.3, 2),
      dur: round(3.5 + ((hash(`${repo.name}:mote:${j}:d`) % 30) / 10), 1),
      delay: round(-((hash(`${repo.name}:mote:${j}:t`) % 50) / 10), 1),
      mx: round((((hash(`${repo.name}:mote:${j}:x`) % 100) / 100) - 0.5) * 8, 1),
      my: round(-3 - ((hash(`${repo.name}:mote:${j}:y`) % 100) / 100) * 5, 1),
    };
  });
  fish.start = pathPoint(fish, 0);
  return fish;
}

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function pathPoint(fish, t) {
  const omega = (Math.PI * 2) / fish.period;
  const alpha = fish.phase + omega * t;
  const x = CARD.w / 2 + fish.amp * Math.cos(alpha);
  const y = fish.laneY + fish.bob * Math.sin(alpha + fish.yPhase);
  const vx = -fish.amp * omega * Math.sin(alpha);
  const vy = fish.bob * omega * Math.cos(alpha + fish.yPhase);
  const vmax = fish.amp * omega;
  const scaleX = Math.tanh(vx / (0.22 * vmax));
  const rawTilt =
    Math.sign(vx) * Math.atan2(vy, Math.abs(vx) + 0.001) * Math.abs(scaleX);
  const tilt = clamp((rawTilt * 180) / Math.PI, -8, 8);
  return { x, y, scaleX, tilt };
}

function motionKeyframes(fish) {
  const move = [];
  const pose = [];
  for (let k = 0; k <= STEPS; k += 1) {
    const t = k === STEPS ? 0 : (k / STEPS) * fish.period;
    const s = pathPoint(fish, t);
    const pct = `${((k / STEPS) * 100).toFixed(3)}%`;
    move.push(
      `${pct} { transform: translate(${s.x.toFixed(2)}px, ${s.y.toFixed(2)}px); }`,
    );
    pose.push(
      `${pct} { transform: rotate(${s.tilt.toFixed(2)}deg) scaleX(${s.scaleX.toFixed(3)}); }`,
    );
  }
  return { move: move.join("\n      "), pose: pose.join("\n      ") };
}

function shapeDefs() {
  return Object.entries(SHAPES)
    .map(
      ([name, s]) => `<path id="aq-body-${name}" d="${s.body}"/>
    <path id="aq-dorsal-${name}" d="${s.dorsal}"/>
    <path id="aq-ventral-${name}" d="${s.ventral}"/>
    <path id="aq-finrays-${name}" d="${s.finRays}"/>
    <path id="aq-tail-${name}" d="${s.tail}"/>
    <path id="aq-tailrays-${name}" d="${s.tailRays}"/>
    <path id="aq-pec-${name}" d="${s.pec}"/>
    <path id="aq-pecrays-${name}" d="${s.pecRays}"/>
    <path id="aq-gill-${name}" d="${s.gill}"/>`,
    )
    .concat(
      `<path id="aq-bands-angelfish" d="M -10 -22 C -5 -10 -5 10 -10 22 M 8 -22 C 13 -10 13 10 8 22"/>
    <path id="aq-side-torpedo" d="M -22 -2 C -8 -7 12 -7 30 -1"/>`,
    )
    .join("\n    ");
}

function marksMarkup(shape) {
  if (shape === "angelfish") {
    return `<use href="#aq-bands-angelfish" fill="none" stroke="#03111E" stroke-opacity="0.14" stroke-width="2.4"/>`;
  }
  if (shape === "puffer") {
    return `<g fill="#03111E" opacity="0.16"><circle cx="-14" cy="-12" r="3"/><circle cx="5" cy="-15" r="2.2"/><circle cx="-21" cy="5" r="2.8"/><circle cx="8" cy="10" r="2.2"/><circle cx="-5" cy="14" r="1.8"/></g>`;
  }
  return `<use href="#aq-side-torpedo" fill="none" stroke="#03111E" stroke-opacity="0.15" stroke-width="1.6" stroke-linecap="round"/>`;
}

function fishMarkup(fish) {
  const s = SHAPES[fish.shape];
  const i = fish.index;
  const start = fish.start;
  const motes = fish.motes
    .map(
      (m) =>
        `<circle class="aq-mote" cx="${m.x}" cy="${m.y}" r="${m.r}" fill="${fish.bright}" style="--md:${m.dur}s;--mde:${m.delay}s;--mx:${m.mx}px;--my:${m.my}px"/>`,
    )
    .join("");
  return `<g class="aq-unit aq-unit-${i}" transform="translate(${start.x.toFixed(2)} ${start.y.toFixed(2)})">
    <ellipse class="aq-glow" cx="0" cy="0" rx="${(fish.size * 0.95).toFixed(1)}" ry="${(fish.size * 0.6).toFixed(1)}" fill="url(#aq-glow-${i})" opacity="${fish.glow.toFixed(3)}"/>
    ${motes}
    <g class="aq-pose aq-pose-${i}" transform="rotate(${start.tilt.toFixed(2)}) scale(${start.scaleX.toFixed(3)} 1)">
      <g transform="scale(${(fish.size / 100).toFixed(3)})">
        <g transform="translate(${s.tailX} 0)">
          <g class="aq-tail" style="--td:${fish.tailDur}s;--tde:${fish.tailDelay}s">
            <use href="#aq-tail-${fish.shape}" fill="${fish.bright}" fill-opacity="0.5" stroke="${fish.bright}" stroke-opacity="0.65" stroke-width="1.2" stroke-linejoin="round"/>
            <g color="${fish.ridge}"><use href="#aq-tailrays-${fish.shape}" fill="none" stroke="currentColor" stroke-opacity="0.45" stroke-width="1"/></g>
          </g>
        </g>
        <use href="#aq-dorsal-${fish.shape}" fill="${fish.bright}" fill-opacity="0.32" stroke="${fish.bright}" stroke-opacity="0.45" stroke-width="1" stroke-linejoin="round"/>
        <use href="#aq-ventral-${fish.shape}" fill="${fish.bright}" fill-opacity="0.28" stroke="${fish.bright}" stroke-opacity="0.4" stroke-width="1" stroke-linejoin="round"/>
        <g color="${fish.bright}"><use href="#aq-finrays-${fish.shape}" fill="none" stroke="currentColor" stroke-opacity="0.36" stroke-width="0.9"/></g>
        <use href="#aq-body-${fish.shape}" fill="url(#aq-body-${i})"/>
        <use href="#aq-body-${fish.shape}" fill="url(#aq-scales)"/>
        <use href="#aq-body-${fish.shape}" fill="url(#aq-shade)"/>
        ${marksMarkup(fish.shape)}
        <use href="#aq-body-${fish.shape}" fill="none" stroke="${fish.ridge}" stroke-opacity="0.5" stroke-width="1.2"/>
        <use href="#aq-gill-${fish.shape}" fill="none" stroke="#03111E" stroke-opacity="0.3" stroke-width="1.5" stroke-linecap="round"/>
        <path d="${s.mouth}" fill="none" stroke="#03111E" stroke-opacity="0.45" stroke-width="1.4" stroke-linecap="round"/>
        <g transform="translate(${s.eyeX} ${s.eyeY})">
          <circle r="${s.eyeR}" fill="#F1FBFF"/>
          <circle cx="${(s.eyeR * 0.22).toFixed(2)}" r="${(s.eyeR * 0.62).toFixed(2)}" fill="${C.fishInk}"/>
          <circle cx="${(-s.eyeR * 0.2).toFixed(2)}" cy="${(-s.eyeR * 0.24).toFixed(2)}" r="${(s.eyeR * 0.24).toFixed(2)}" fill="#FFFFFF" opacity="0.9"/>
        </g>
        <g transform="translate(${s.pecX} ${s.pecY})">
          <g class="aq-pec" style="--pd:${fish.pecDur}s;--pde:${fish.pecDelay}s">
            <use href="#aq-pec-${fish.shape}" fill="${fish.bright}" fill-opacity="0.42" stroke="${fish.bright}" stroke-opacity="0.55" stroke-width="1" stroke-linejoin="round"/>
            <g color="${fish.ridge}"><use href="#aq-pecrays-${fish.shape}" fill="none" stroke="currentColor" stroke-opacity="0.45" stroke-width="0.8"/></g>
          </g>
        </g>
      </g>
    </g>
    <g class="aq-label aq-label-${i}" transform="translate(0 ${LABEL_TOP})">
      <rect x="${(-fish.labelW / 2).toFixed(1)}" y="0" width="${fish.labelW}" height="${LABEL_H}" rx="8.5" fill="#04121F" fill-opacity="0.72" stroke="${fish.bright}" stroke-opacity="0.48"/>
      <text class="aq-name" x="0" y="15.5" text-anchor="middle">${esc(fish.label)}</text>
      <text class="aq-detail" x="0" y="27" text-anchor="middle">${esc(fish.detail)}</text>
    </g>
  </g>`;
}

function seaweed(weeks) {
  const max = Math.max(1, ...weeks.map((week) => week.total));
  return weeks
    .map((week, index) => {
      const h = hash(`${week.start}:${index}`);
      const progress = weeks.length > 1 ? index / (weeks.length - 1) : 0.5;
      const x = 28 + progress * 904 + ((h >>> 5) % 7) - 3;
      const rootY = 360 + (h % 5) - 2;
      const ratio = Math.sqrt(Math.max(0, week.total) / max);
      const height = 16 + ratio * 64;
      const width = 1.8 + (h % 12) / 10;
      const duration = 4.5 + (h % 30) / 10;
      const delay = -((h % 70) / 10);
      const tipX = x + ((h >>> 9) % 9) - 4;
      const opacity = 0.58 + ratio * 0.38;
      return `<path class="aq-weed" style="--wd:${duration}s;--wde:${delay}s" d="M ${x.toFixed(1)} ${rootY.toFixed(1)} C ${(x - 4).toFixed(1)} ${(rootY - height * 0.35).toFixed(1)}, ${(x + 5).toFixed(1)} ${(rootY - height * 0.7).toFixed(1)}, ${tipX.toFixed(1)} ${(rootY - height).toFixed(1)}" fill="none" stroke="url(#aq-weed)" stroke-width="${width.toFixed(1)}" stroke-linecap="round" stroke-opacity="${opacity.toFixed(2)}"/>`;
    })
    .join("\n");
}

function bubbles(days) {
  return days
    .map((day, index) => {
      const h = hash(`${day.date}:${index}`);
      const x = 34 + (h % 892);
      const startY = 330 + ((h >>> 6) % 26);
      const r = Math.min(6.5, 1.8 + Math.sqrt(Math.max(0, day.count)) * 1.1);
      const duration = 9 + (h % 7);
      const delay = -((h % (duration * 10)) / 10);
      const drift = (((h >>> 12) % 25) - 12).toFixed(1);
      return `<circle class="aq-bubble" style="--bd:${duration}s;--bde:${delay}s;--bx:${drift}px" cx="${x}" cy="${startY}" r="${r.toFixed(1)}" fill="none" stroke="${C.bubble}" stroke-width="${(0.8 + r * 0.13).toFixed(2)}" opacity="0.5"/>`;
    })
    .join("\n");
}

function plankton() {
  const dots = [];
  for (let i = 0; i < 26; i += 1) {
    const hx = hash(`plankton:${i}:x`);
    const hy = hash(`plankton:${i}:y`);
    const hr = hash(`plankton:${i}:r`);
    const hd = hash(`plankton:${i}:d`);
    const ht = hash(`plankton:${i}:t`);
    const hdx = hash(`plankton:${i}:dx`);
    const hdy = hash(`plankton:${i}:dy`);
    const x = 16 + (hx % 928);
    const y = 26 + (hy % 312);
    const r = 0.65 + ((hr % 100) / 100) * 1.15;
    const opacity = 0.13 + ((hash(`plankton:${i}:o`) % 100) / 100) * 0.24;
    const dur = 10 + (hd % 12);
    const delay = -((ht % 120) / 10);
    const dx = ((hdx % 24) - 12) * 0.9;
    const dy = -6 - ((hdy % 100) / 100) * 14;
    dots.push(
      `<circle class="aq-plankton" cx="${x}" cy="${y}" r="${r.toFixed(2)}" fill="#C7F8FF" opacity="${opacity.toFixed(2)}" style="--pd:${dur}s;--pde:${delay}s;--px:${dx.toFixed(1)}px;--py:${dy.toFixed(1)}px;--po:${opacity.toFixed(2)}"/>`,
    );
  }
  return dots.join("\n");
}

function reefMarkup() {
  return `<g class="aq-reef">
    <path d="M 0 360 L 0 334 C 22 326 36 314 54 320 C 70 324 82 336 98 342 C 112 322 132 314 152 326 C 170 336 184 344 202 350 L 248 352 L 248 360 Z" fill="#041A2A" opacity="0.72"/>
    <path d="M 640 360 C 652 336 672 330 690 336 C 702 314 726 308 744 322 C 758 318 772 326 782 338 C 802 328 826 332 842 346 C 858 338 880 338 896 348 C 916 340 938 342 960 350 L 960 360 Z" fill="#041A2A" opacity="0.72"/>
    <path d="M 0 360 L 0 348 C 30 342 52 334 78 340 C 100 346 118 350 140 352 L 190 352 L 190 360 Z" fill="#062434" opacity="0.9"/>
    <path d="M 500 360 C 522 348 548 350 570 342 C 592 334 612 322 640 330 C 662 336 682 344 704 348 C 732 338 760 342 784 348 C 812 338 842 342 864 352 L 900 360 Z" fill="#062434" opacity="0.9"/>
    <g fill="none" stroke="#0B4853" stroke-width="2.6" stroke-linecap="round" opacity="0.42">
      <path d="M 64 352 C 60 332 68 318 72 300 M 66 326 C 78 322 84 312 86 302 M 62 338 C 48 334 42 324 40 314"/>
      <path d="M 884 352 C 880 332 888 318 894 302 M 885 328 C 872 324 866 314 864 304 M 884 340 C 898 336 904 326 906 316"/>
      <path d="M 720 348 C 718 338 724 330 726 322 M 722 336 C 714 334 710 328 708 322 M 722 342 C 730 340 734 334 736 328"/>
    </g>
    <g fill="#062838">
      <ellipse cx="318" cy="352" rx="26" ry="9"/>
      <ellipse cx="356" cy="355" rx="15" ry="6"/>
      <ellipse cx="606" cy="355" rx="20" ry="7"/>
    </g>
  </g>`;
}

function fishGradients(fish) {
  return `<linearGradient id="aq-body-${fish.index}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${fish.bright}"/>
      <stop offset="0.42" stop-color="${fish.color}"/>
      <stop offset="1" stop-color="${fish.deep}"/>
    </linearGradient>
    <radialGradient id="aq-glow-${fish.index}" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="${fish.bright}" stop-opacity="0.55"/>
      <stop offset="0.55" stop-color="${fish.color}" stop-opacity="0.18"/>
      <stop offset="1" stop-color="${fish.color}" stop-opacity="0"/>
    </radialGradient>`;
}

function backdropDefs() {
  return `<linearGradient id="aq-water" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${C.waterTop}"/>
      <stop offset="0.48" stop-color="${C.waterMid}"/>
      <stop offset="1" stop-color="${C.waterDeep}"/>
    </linearGradient>
    <radialGradient id="aq-surface" cx="0.5" cy="0" r="0.78">
      <stop offset="0" stop-color="#3ED8D2" stop-opacity="0.2"/>
      <stop offset="0.55" stop-color="#1B93A8" stop-opacity="0.06"/>
      <stop offset="1" stop-color="#020A17" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="aq-ray" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#B8F8FF" stop-opacity="0.5"/>
      <stop offset="0.65" stop-color="#7FE6F2" stop-opacity="0.12"/>
      <stop offset="1" stop-color="#7FE6F2" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="aq-sand" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${C.sandTop}"/>
      <stop offset="0.45" stop-color="#0A2B33"/>
      <stop offset="1" stop-color="${C.sandBottom}"/>
    </linearGradient>
    <linearGradient id="aq-footer" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#020A17" stop-opacity="0"/>
      <stop offset="1" stop-color="#020A17" stop-opacity="0.72"/>
    </linearGradient>
    <linearGradient id="aq-weed" x1="0" y1="1" x2="0" y2="0">
      <stop offset="0" stop-color="#0E6A5F" stop-opacity="0.55"/>
      <stop offset="0.62" stop-color="#2FAF9A" stop-opacity="0.85"/>
      <stop offset="1" stop-color="#7FF0D8" stop-opacity="0.95"/>
    </linearGradient>
    <pattern id="aq-scales" width="8" height="6" patternUnits="userSpaceOnUse">
      <path d="M 0 0 Q 4 5 8 0" fill="none" stroke="#E8FCFF" stroke-opacity="0.2" stroke-width="0.7"/>
    </pattern>
    <linearGradient id="aq-shade" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#FFFFFF" stop-opacity="0.18"/>
      <stop offset="0.35" stop-color="#FFFFFF" stop-opacity="0"/>
      <stop offset="0.62" stop-color="#020A17" stop-opacity="0"/>
      <stop offset="1" stop-color="#020A17" stop-opacity="0.58"/>
    </linearGradient>`;
}

function rayMarkup() {
  const rays = [
    ["M 92 0 L 168 0 L 246 352 L 24 352 Z", "0.18", "11s", "-3s"],
    ["M 286 0 L 342 0 L 456 352 L 260 352 Z", "0.13", "14s", "-8s"],
    ["M 468 0 L 528 0 L 668 352 L 458 352 Z", "0.16", "12s", "-5s"],
    ["M 650 0 L 722 0 L 866 352 L 672 352 Z", "0.12", "15s", "-1s"],
    ["M 806 0 L 858 0 L 958 352 L 836 352 Z", "0.1", "13s", "-6s"],
  ];
  return `<g class="aq-rays">
    ${rays
      .map(
        ([d, opacity, dur, delay]) =>
          `<path class="aq-ray" style="--rd:${dur};--rde:${delay}" d="${d}" fill="url(#aq-ray)" opacity="${opacity}"/>`,
      )
      .join("\n    ")}
  </g>`;
}

function causticMarkup() {
  const lines = [
    [
      "M -30 66 C 90 48 185 86 305 66 C 430 46 545 88 670 66 C 790 46 885 80 990 64",
      "11s",
      "-3s",
      "0.16",
    ],
    [
      "M -30 98 C 110 80 210 116 340 98 C 458 82 570 120 700 98 C 816 78 902 108 990 94",
      "13s",
      "-7s",
      "0.13",
    ],
    [
      "M -30 128 C 96 112 196 144 318 128 C 444 110 552 146 678 126 C 792 108 884 134 990 122",
      "15s",
      "-10s",
      "0.1",
    ],
  ];
  return `<g class="aq-caustics" fill="none" stroke="#A6F7F4" stroke-width="1.25" stroke-linecap="round">
    ${lines
      .map(
        ([d, dur, delay, opacity]) =>
          `<path class="aq-caustic" style="--cd:${dur};--cde:${delay}" d="${d}" opacity="${opacity}"/>`,
      )
      .join("\n    ")}
  </g>`;
}

function distantReefMarkup() {
  return `<g class="aq-far-reefs">
    <path d="M 0 360 L 0 312 C 58 300 112 318 176 326 C 248 335 306 316 374 322 C 452 329 512 312 588 318 C 668 324 736 302 808 306 C 868 310 918 320 960 314 L 960 360 Z" fill="#062638" opacity="0.6"/>
    <path d="M 0 360 L 0 332 C 76 326 132 338 206 342 C 292 346 344 330 426 336 C 518 342 584 334 666 338 C 748 342 812 326 886 332 C 918 335 940 338 960 336 L 960 360 Z" fill="#052031" opacity="0.85"/>
  </g>`;
}

function sandMarkup() {
  return `<path d="M 0 346 C 118 340 218 352 330 348 C 460 344 560 356 690 350 C 790 346 880 354 960 348 L 960 400 L 0 400 Z" fill="url(#aq-sand)"/>`;
}

function legendMarkup() {
  return `<text class="aq-legend" x="480" y="385" text-anchor="middle"><tspan class="aq-legend-hi">Size</tspan> stars + recent commits <tspan class="aq-dot">·</tspan> <tspan class="aq-legend-hi">Brightness</tspan> commits in 30 days <tspan class="aq-dot">·</tspan> <tspan class="aq-legend-hi">Seaweed</tspan> weekly contributions <tspan class="aq-dot">·</tspan> <tspan class="aq-legend-hi">Bubbles</tspan> last 30 days</text>`;
}

function makeStyles(fishList) {
  const fishCss = fishList
    .map((fish) => {
      const { move, pose } = motionKeyframes(fish);
      return `.aq-unit-${fish.index} { animation: aq-move-${fish.index} ${fish.period}s linear infinite; }
    .aq-pose-${fish.index} { animation: aq-pose-${fish.index} ${fish.period}s linear infinite; }
    @keyframes aq-move-${fish.index} {
      ${move}
    }
    @keyframes aq-pose-${fish.index} {
      ${pose}
    }`;
    })
    .join("\n    ");

  return `<style>
    ${fontFaces()}
    .aq-unit, .aq-pose { transform-origin: 0 0; }
    .aq-name { font-family: ${FONT_SANS}; font-size: 14px; font-weight: 600; fill: ${C.ink}; letter-spacing: 0.005em; }
    .aq-detail { font-family: ${FONT_SANS}; font-size: 10px; font-weight: 400; fill: ${C.muted}; letter-spacing: 0.015em; }
    .aq-legend { font-family: ${FONT_SANS}; font-size: 11px; font-weight: 400; fill: #A9C9D4; letter-spacing: 0.015em; }
    .aq-legend-hi { fill: #DDF7FB; font-weight: 600; }
    .aq-dot { fill: #4F8593; }
    .aq-tail { transform-box: fill-box; transform-origin: 100% 50%; animation: aq-tail var(--td) ease-in-out var(--tde) infinite alternate; }
    .aq-pec { transform-box: fill-box; transform-origin: 0% 50%; animation: aq-pec var(--pd) ease-in-out var(--pde) infinite alternate; }
    .aq-mote { animation: aq-mote var(--md) ease-in-out var(--mde) infinite; }
    .aq-weed { transform-box: fill-box; transform-origin: 50% 100%; animation: aq-sway var(--wd) ease-in-out var(--wde) infinite alternate; }
    .aq-bubble { animation: aq-rise var(--bd) linear var(--bde) infinite; }
    .aq-plankton { animation: aq-plank var(--pd) ease-in-out var(--pde) infinite; }
    .aq-ray { animation: aq-ray var(--rd) ease-in-out var(--rde) infinite alternate; }
    .aq-caustic { animation: aq-caustic var(--cd) ease-in-out var(--cde) infinite alternate; }
    ${fishCss}
    @keyframes aq-tail { from { transform: rotate(-8deg); } to { transform: rotate(9deg); } }
    @keyframes aq-pec { from { transform: rotate(-12deg); } to { transform: rotate(10deg); } }
    @keyframes aq-mote {
      0%, 100% { transform: translate(0, 0); opacity: 0.22; }
      50% { transform: translate(var(--mx), var(--my)); opacity: 0.9; }
    }
    @keyframes aq-sway { from { transform: rotate(-3.2deg); } to { transform: rotate(3.4deg); } }
    @keyframes aq-rise {
      0% { transform: translate(0, 0); opacity: 0; }
      10% { opacity: 0.55; }
      80% { opacity: 0.38; }
      100% { transform: translate(var(--bx, 6px), -355px); opacity: 0; }
    }
    @keyframes aq-plank {
      0%, 100% { transform: translate(0, 0); opacity: calc(var(--po, 0.3) * 0.5); }
      50% { transform: translate(var(--px), var(--py)); opacity: var(--po, 0.3); }
    }
    @keyframes aq-ray { from { opacity: 0.12; } to { opacity: 0.3; } }
    @keyframes aq-caustic { from { transform: translateX(-18px); opacity: 0.07; } to { transform: translateX(18px); opacity: 0.2; } }
    @media (prefers-reduced-motion: reduce) {
      * { animation: none !important; transition: none !important; }
    }
  </style>`;
}

function buildSvg(fishList, calendar) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD.w}" height="${CARD.h}" viewBox="0 0 ${CARD.w} ${CARD.h}" role="img" aria-labelledby="aq-title aq-desc">
  <title id="aq-title">The Repo Aquarium</title>
  <desc id="aq-desc">Animated underwater scene where each fish is one of Arjun07707's repositories. The more active it is, the brighter it swims.</desc>
  ${makeStyles(fishList)}
  <defs>
    ${backdropDefs()}
    ${fishList.map(fishGradients).join("\n    ")}
    ${shapeDefs()}
    <clipPath id="aq-clip"><rect width="${CARD.w}" height="${CARD.h}" rx="${CARD.rx}"/></clipPath>
  </defs>
  <g clip-path="url(#aq-clip)">
    <rect width="${CARD.w}" height="${CARD.h}" fill="url(#aq-water)"/>
    <rect width="${CARD.w}" height="${CARD.h}" fill="url(#aq-surface)"/>
    ${causticMarkup()}
    ${rayMarkup()}
    ${distantReefMarkup()}
    ${sandMarkup()}
    ${reefMarkup()}
    <rect x="0" y="340" width="${CARD.w}" height="60" fill="url(#aq-footer)"/>
    ${seaweed(calendar.weeks)}
    ${bubbles(calendar.last30)}
    ${plankton()}
    <g class="aq-fish">
      ${fishList.map(fishMarkup).join("\n      ")}
    </g>
    ${legendMarkup()}
  </g>
  <rect x="0.75" y="0.75" width="${CARD.w - 1.5}" height="${CARD.h - 1.5}" rx="${CARD.rx - 0.75}" fill="none" stroke="${C.border}" stroke-width="1.5"/>
</svg>
`;
}

async function main() {
  const data = await loadData();
  const fishList = data.repos
    .slice(0, MAX_FISH)
    .map((repo, index) => createFish(repo, index, LANES[index]));
  const svg = buildSvg(fishList, data.calendar);
  const bytes = Buffer.byteLength(svg, "utf8");
  if (bytes > SIZE_LIMIT) {
    throw new Error(
      `generated SVG is ${(bytes / 1024).toFixed(1)} KB, over the ${SIZE_LIMIT / 1024} KB limit`,
    );
  }
  writeFileSync(OUTPUT, svg, "utf8");
  console.log(
    `${SAMPLE ? "[sample] " : ""}Wrote assets/aquarium.svg (${(bytes / 1024).toFixed(1)} KB, ${fishList.length} fish)`,
  );
}

main().catch((error) => {
  console.error(`Aquarium build failed: ${error.message}`);
  process.exitCode = 1;
});



