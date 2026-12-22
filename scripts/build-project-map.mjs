#!/usr/bin/env node
/**
 * scripts/build-project-map.mjs
 *
 * Builds assets/project-map.svg: a galaxy map of public repositories linked by
 * the technologies they share (markdown/projectmap/projmap.md). Node 20, no
 * dependencies.
 *
 * Usage:
 *   node scripts/build-project-map.mjs                  build from the live API
 *   node scripts/build-project-map.mjs --sample[=real|one|zero|many|fork|nopkg|moons]
 *   node scripts/build-project-map.mjs --test           fixture + guard tests
 *   node scripts/build-project-map.mjs --out <file>     write somewhere else
 *
 * Public data only. If any API request or the avatar download fails, the
 * script exits before writing, so the last good SVG stays live.
 */

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { LANG_ICONS } from "./lang-icons.mjs";

// ── Plan constants ───────────────────────────────────────────────────────────

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const OUT_FILE = resolve(ROOT, "assets", "project-map.svg");
// The workflow sets USERNAME=Arjun07707; Windows shells also define USERNAME
// as the local account name, so only accept it when it is the profile login.
const ENV_USERNAME = process.env.USERNAME || "";
const LOGIN = process.env.GITHUB_LOGIN || process.env.PROJECT_MAP_LOGIN ||
  (ENV_USERNAME.toLowerCase() === "arjun07707" ? ENV_USERNAME : "Arjun07707");
const TOKEN = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || "";

const W = 760;
const H = 450;
const CX = 380;
const CY = 190;
const AVATAR_R = 34;
const PROJECT_ORBIT = { rx: 210, ry: 120 };
const INNER_ORBIT = { rx: 120, ry: 66 };
const OUTER_ORBIT = { rx: 270, ry: 128 };
const PROJECT_START_DEG = 210;
const MAX_PROJECTS = 8;
const MAX_HUBS = 6;
const MAX_MOONS = 4;
const MIN_TEXT = 14;
const STAR_COUNT = 40;
const STAR_PAD = 6;
const LABEL_PAD = 6;
const EDGE_BOW = 0.18;
const LEGEND_Y = 432;
const SIZE_LIMIT = 60 * 1024;

// One-line switch: "code" (default) or "stars".
const SIZE_BY = "code";
// Optional shooting star, off by default.
const SHOOTING = false;

const C = {
  bg0: "#05070D",
  bg1: "#0A0F1C",
  ink: "#F5F7FF",
  muted: "#9BA8BD",
  hub: "#CFE0FF",
  gold: "#FFC857",
  blue: "#3984FF",
  violet: "#9270FF",
  cyan: "#42D9FF",
};
const TEMPS = ["#CFE0FF", "#FFFFFF", "#FFF3D6", "#FFD2A1"];
const FORBIDDEN_TEXT = "#68758A";

// ── Data allowlist ───────────────────────────────────────────────────────────

const TECH_ORDER = [
  "Next.js", "React", "TypeScript", "Tailwind CSS", "Firebase", "Mongoose",
  "MongoDB", "Zod", "JWT", "Genkit", "Recharts", "Google AI", "Radix UI",
];

const PACKAGE_TECH = {
  next: "Next.js",
  react: "React",
  typescript: "TypeScript",
  tailwindcss: "Tailwind CSS",
  firebase: "Firebase",
  mongoose: "Mongoose",
  mongodb: "MongoDB",
  zod: "Zod",
  jsonwebtoken: "JWT",
  jose: "JWT",
  genkit: "Genkit",
  recharts: "Recharts",
  "@genkit-ai/googleai": "Google AI",
  "@genkit-ai/google-genai": "Google AI",
  "@radix-ui/*": "Radix UI",
};

const TOPIC_TECH = {
  next: "Next.js",
  nextjs: "Next.js",
  "next.js": "Next.js",
  react: "React",
  reactjs: "React",
  typescript: "TypeScript",
  tailwind: "Tailwind CSS",
  tailwindcss: "Tailwind CSS",
  "tailwind-css": "Tailwind CSS",
  firebase: "Firebase",
  mongoose: "Mongoose",
  mongodb: "MongoDB",
  zod: "Zod",
  jwt: "JWT",
  jsonwebtoken: "JWT",
  jose: "JWT",
  genkit: "Genkit",
  recharts: "Recharts",
  "google-ai": "Google AI",
  googleai: "Google AI",
  genai: "Google AI",
  radix: "Radix UI",
  "radix-ui": "Radix UI",
};

const LANG_TECH = {
  TypeScript: "TypeScript",
  JavaScript: "JavaScript",
  CSS: "CSS",
  HTML: "HTML",
  Python: "Python",
  Rust: "Rust",
  Go: "Go",
  Java: "Java",
  "C++": "C++",
  Shell: "Shell",
  Dockerfile: "Dockerfile",
  Nix: "Nix",
};

const HUES = {
  employee_management: C.blue,
  "ai-claims-ace": C.violet,
  insurease: C.cyan,
};
const DISPLAY_NAMES = {
  employee_management: "Employee Management",
  "ai-claims-ace": "AI Claims Ace",
  insurease: "InsurEase",
};
const FALLBACK_HUES = [C.blue, C.violet, C.cyan, "#5AD1A0", "#FFB454", "#FF7AA2", "#8BD3FF", "#C6A0FF"];

function packageLabel(name) {
  if (Object.prototype.hasOwnProperty.call(PACKAGE_TECH, name)) return PACKAGE_TECH[name];
  if (name.startsWith("@radix-ui/")) return "Radix UI";
  return null;
}

function techsFromPackage(pkg) {
  const found = new Set();
  if (!pkg || typeof pkg !== "object") return [];
  for (const section of [pkg.dependencies, pkg.devDependencies]) {
    if (!section || typeof section !== "object") continue;
    for (const name of Object.keys(section)) {
      const label = packageLabel(name);
      if (label) found.add(label);
    }
  }
  return TECH_ORDER.filter((label) => found.has(label));
}

function techsFromFallback(topics, languages) {
  const found = [];
  const add = (label) => { if (label && !found.includes(label)) found.push(label); };
  for (const raw of Array.isArray(topics) ? topics : []) {
    const key = String(raw).toLowerCase();
    if (TOPIC_TECH[key]) add(TOPIC_TECH[key]);
  }
  const main = Object.entries(languages || {}).sort((a, b) => Number(b[1]) - Number(a[1]))[0]?.[0];
  if (main && LANG_TECH[main]) add(LANG_TECH[main]);
  return found;
}

function hueFor(name) {
  const key = String(name).toLowerCase();
  if (HUES[key]) return HUES[key];
  return FALLBACK_HUES[hashSeed(key) % FALLBACK_HUES.length];
}

function displayNameFor(name) {
  const key = String(name).toLowerCase();
  return DISPLAY_NAMES[key] || name;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

const assert = (ok, msg) => { if (!ok) throw new Error(msg); };
const esc = (v) => String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const unesc = (v) => String(v).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const n2 = (v) => { const r = Math.round(v * 100) / 100; return Object.is(r, -0) ? "0" : String(r); };
const rnd = (v, d = 2) => Number(v.toFixed(d));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const textWidth = (text, size) => [...String(text)].length * size * 0.58;

function hashSeed(str) {
  let h = 2166136261 >>> 0;
  for (const ch of String(str)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}
function rng(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hexRgb(hex) {
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}
function rgbHex(rgb) {
  return "#" + rgb.map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, "0")).join("").toUpperCase();
}
function mix(a, b, t) {
  const [ar, ag, ab] = hexRgb(a), [br, bg, bb] = hexRgb(b);
  return rgbHex([ar + (br - ar) * t, ag + (bg - ag) * t, ab + (bb - ab) * t]);
}
function formatSize(kb) {
  if (kb >= 1024) return `${(kb / 1024).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(kb))} KB`;
}
function degRad(deg) { return (deg * Math.PI) / 180; }
function radDeg(rad) { return (rad * 180) / Math.PI; }
function pointOnEllipse(rx, ry, deg) {
  const a = degRad(deg);
  return { x: CX + rx * Math.cos(a), y: CY + ry * Math.sin(a) };
}

// ── Live data (GitHub API, public only) ──────────────────────────────────────

async function fetchJson(path) {
  const headers = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "project-map-builder",
  };
  if (TOKEN) headers.Authorization = `Bearer ${TOKEN}`;
  const res = await fetch(`https://api.github.com${path}`, { headers });
  if (!res.ok) {
    const err = new Error(`GitHub API ${path} responded ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

async function fetchPackageJson(login, repo) {
  try {
    const data = await fetchJson(`/repos/${encodeURIComponent(login)}/${encodeURIComponent(repo)}/contents/package.json`);
    if (!data || typeof data.content !== "string") return null;
    const raw = Buffer.from(data.content.replace(/\n/g, ""), "base64").toString("utf8");
    try { return JSON.parse(raw); } catch { return null; }
  } catch (error) {
    if (error.status === 404) return null;
    throw error;
  }
}

async function fetchAvatar(login) {
  const res = await fetch(`https://github.com/${encodeURIComponent(login)}.png?size=160`, {
    headers: { "User-Agent": "project-map-builder" },
    redirect: "follow",
  });
  if (!res.ok) throw new Error(`avatar download responded ${res.status}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  if (!bytes.length) throw new Error("avatar download was empty");
  const type = (res.headers.get("content-type") || "image/jpeg").split(";")[0].trim();
  if (!/^image\//i.test(type)) throw new Error(`avatar download is not an image (${type})`);
  return `data:${type};base64,${bytes.toString("base64")}`;
}

async function loadLive() {
  const repos = await fetchJson(`/users/${encodeURIComponent(LOGIN)}/repos?per_page=100&type=owner&sort=updated`);
  assert(Array.isArray(repos), "Unexpected repository payload");
  const eligible = repos
    .filter((r) => r && !r.fork && !r.private && String(r.name).toLowerCase() !== LOGIN.toLowerCase())
    .sort((a, b) => (Number(b.size) || 0) - (Number(a.size) || 0) || String(a.name).localeCompare(String(b.name)))
    .slice(0, MAX_PROJECTS);
  const raw = [];
  for (const repo of eligible) {
    const [languages, pkg] = await Promise.all([
      fetchJson(`/repos/${encodeURIComponent(LOGIN)}/${encodeURIComponent(repo.name)}/languages`),
      fetchPackageJson(LOGIN, repo.name),
    ]);
    raw.push({
      name: repo.name,
      fork: Boolean(repo.fork),
      private: Boolean(repo.private),
      archived: Boolean(repo.archived),
      stargazers_count: Number(repo.stargazers_count) || 0,
      topics: Array.isArray(repo.topics) ? repo.topics : [],
      pushed_at: repo.pushed_at || null,
      size: Number(repo.size) || 0,
      language: repo.language || null,
      languages: languages && typeof languages === "object" ? languages : {},
      packageJson: pkg,
    });
  }
  const avatar = await fetchAvatar(LOGIN);
  return { raw, avatar, login: LOGIN };
}

// ── Sample fixtures ──────────────────────────────────────────────────────────

const SAMPLE_AVATAR_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#3984FF"/><stop offset="1" stop-color="#9270FF"/></linearGradient></defs><rect width="160" height="160" fill="#0A0F1C"/><circle cx="80" cy="62" r="30" fill="url(#g)"/><path d="M26 150c4-34 28-50 54-50s50 16 54 50" fill="url(#g)"/></svg>`;
const SAMPLE_AVATAR = `data:image/svg+xml;base64,${Buffer.from(SAMPLE_AVATAR_SVG).toString("base64")}`;

const REAL_COMMON = {
  dependencies: {
    next: "16.0.0",
    react: "19.2.0",
    "@radix-ui/react-slot": "1.2.0",
    "@radix-ui/react-dialog": "1.1.0",
    recharts: "3.0.0",
    zod: "4.0.0",
  },
  devDependencies: { typescript: "5.9.0", tailwindcss: "4.0.0" },
};

const SAMPLE_CASES = {
  real: [
    {
      name: "employee_management", size: 475, stargazers_count: 0, archived: false, fork: false,
      topics: ["jwt", "mongodb", "mongoose", "nextjs", "tailwindcss", "typescript"],
      languages: { TypeScript: 367651, CSS: 7685, Dockerfile: 1460, JavaScript: 465 },
      packageJson: {
        dependencies: { ...REAL_COMMON.dependencies, mongoose: "8.0.0", jose: "6.0.0" },
        devDependencies: { ...REAL_COMMON.devDependencies },
      },
    },
    {
      name: "AI-Claims-Ace", size: 205, stargazers_count: 0, archived: false, fork: false,
      topics: ["firebase", "genkit", "google-ai", "insurance", "nextjs", "typescript"],
      languages: { TypeScript: 183601, CSS: 2434, Nix: 1304, JavaScript: 135 },
      packageJson: {
        dependencies: {
          ...REAL_COMMON.dependencies,
          firebase: "12.0.0",
          genkit: "1.0.0",
          "@genkit-ai/google-genai": "1.0.0",
        },
        devDependencies: { ...REAL_COMMON.devDependencies },
      },
    },
    {
      name: "InsurEase", size: 212, stargazers_count: 0, archived: false, fork: false,
      topics: ["firebase", "insurance", "nextjs", "recharts", "tailwindcss", "typescript"],
      languages: { TypeScript: 214905, CSS: 1775, Nix: 1280, JavaScript: 135 },
      packageJson: {
        dependencies: {
          ...REAL_COMMON.dependencies,
          firebase: "12.0.0",
          genkit: "1.0.0",
          "@genkit-ai/google-genai": "1.0.0",
        },
        devDependencies: { ...REAL_COMMON.devDependencies },
      },
    },
  ],
  one: [
    {
      name: "Solo Orbit", size: 160, stargazers_count: 0, archived: false, fork: false,
      topics: [], languages: { TypeScript: 120000, CSS: 1200 },
      packageJson: {
        dependencies: { next: "16.0.0", react: "19.2.0" },
        devDependencies: { typescript: "5.9.0", tailwindcss: "4.0.0" },
      },
    },
  ],
  zero: [],
  many: [
    ["Atlas", 480, 12, true, ["mongodb"], ["jose"]],
    ["Beacon", 430, 4, false, ["next"], ["tailwindcss"]],
    ["Cinder", 380, 0, true, ["next"], ["zod"]],
    ["Dune", 330, 2, false, ["firebase"], ["mongoose"]],
    ["Echo", 280, 0, true, ["firebase"], ["recharts"]],
    ["Fjord", 230, 1, false, ["genkit"], ["@radix-ui/react-slot"]],
    ["Grove", 180, 0, true, ["react"], ["typescript"]],
    ["Harbor", 140, 0, false, ["react"], ["jsonwebtoken"]],
    ["Ion", 110, 0, false, ["next"], ["typescript"]],
    ["Juniper", 90, 0, false, ["next"], ["typescript"]],
  ].map(([name, size, stars, archived, deps, devDeps]) => ({
    name, size, stargazers_count: stars, archived, fork: false,
    topics: [], languages: { TypeScript: size * 900, CSS: 1200, Nix: 300 },
    packageJson: {
      dependencies: Object.fromEntries(deps.map((d) => [d, "1.0.0"])),
      devDependencies: Object.fromEntries(devDeps.map((d) => [d, "1.0.0"])),
    },
  })),
  fork: [
    {
      name: "Forked Giant", size: 999, stargazers_count: 50, archived: false, fork: true,
      topics: [], languages: { TypeScript: 900000 },
      packageJson: { dependencies: { next: "16.0.0" } },
    },
    {
      name: "Kept Main", size: 300, stargazers_count: 0, archived: false, fork: false,
      topics: [], languages: { TypeScript: 150000 },
      packageJson: { dependencies: { next: "16.0.0", react: "19.0.0" }, devDependencies: { typescript: "5.0.0" } },
    },
    {
      name: "Old Archive", size: 210, stargazers_count: 0, archived: true, fork: false,
      topics: [], languages: { TypeScript: 90000 },
      packageJson: { dependencies: { next: "15.0.0", react: "18.0.0" }, devDependencies: { typescript: "5.0.0" } },
    },
  ],
  nopkg: [
    {
      name: "Topic One", size: 300, stargazers_count: 0, archived: false, fork: false,
      topics: ["nextjs", "mongodb"], languages: { TypeScript: 120000, CSS: 500 },
      packageJson: null,
    },
    {
      name: "Topic Two", size: 200, stargazers_count: 0, archived: false, fork: false,
      topics: ["nextjs", "firebase"], languages: { TypeScript: 80000 },
      packageJson: null,
    },
  ],
  moons: [
    {
      name: "Moon Collector", size: 120, stargazers_count: 0, archived: false, fork: false,
      topics: [], languages: { TypeScript: 60000 },
      packageJson: {
        dependencies: {
          next: "16.0.0", react: "19.0.0", firebase: "12.0.0", mongoose: "8.0.0",
          mongodb: "6.0.0", zod: "4.0.0", jsonwebtoken: "9.0.0", genkit: "1.0.0",
          recharts: "3.0.0", "@radix-ui/react-slot": "1.2.0",
        },
        devDependencies: { typescript: "5.9.0", tailwindcss: "4.0.0" },
      },
    },
  ],
};

export const FIXTURES = SAMPLE_CASES;

// ── Project data ─────────────────────────────────────────────────────────────

function buildProjects(rawInput, login = LOGIN) {
  const raw = (rawInput || [])
    .filter((r) => r && !r.fork && !r.private && String(r.name).toLowerCase() !== login.toLowerCase())
    .slice()
    .sort((a, b) => (Number(b.size) || 0) - (Number(a.size) || 0) || String(a.name).localeCompare(String(b.name)))
    .slice(0, MAX_PROJECTS);
  return raw.map((repo, index) => {
    const languages = repo.languages && typeof repo.languages === "object" ? repo.languages : {};
    const langEntries = Object.entries(languages).sort((a, b) => Number(b[1]) - Number(a[1]));
    const language = langEntries[0]?.[0] || repo.language || "Other";
    const hasPackage = repo.packageJson && typeof repo.packageJson === "object";
    const techs = hasPackage
      ? techsFromPackage(repo.packageJson)
      : techsFromFallback(repo.topics, languages);
    return {
      repo: repo.name,
      name: displayNameFor(repo.name),
      hue: hueFor(repo.name),
      fallbackHue: FALLBACK_HUES[index % FALLBACK_HUES.length],
      archived: Boolean(repo.archived),
      stars: Math.max(0, Number(repo.stargazers_count) || 0),
      sizeKB: Math.max(0, Number(repo.size) || 0),
      language,
      languageBytes: langEntries.reduce((sum, [, bytes]) => sum + Number(bytes || 0), 0),
      languages,
      techs,
      hasPackage: Boolean(hasPackage),
      topics: Array.isArray(repo.topics) ? repo.topics.slice() : [],
    };
  });
}

function sizeMetric(project) {
  return SIZE_BY === "stars" ? project.stars : project.sizeKB;
}

function projectRadius(project, maxMetric) {
  return 22 + 18 * Math.sqrt(maxMetric > 0 ? sizeMetric(project) / maxMetric : 0);
}

function selectHubs(projects) {
  const n = projects.length;
  if (n < 2) return [];
  const stats = new Map();
  for (const label of TECH_ORDER) stats.set(label, []);
  for (const project of projects) {
    for (const tech of project.techs) {
      if (!stats.has(tech)) stats.set(tech, []);
      stats.get(tech).push(project.repo);
    }
  }
  for (const [tech, repos] of [...stats.entries()]) {
    if (repos.length < 2) stats.delete(tech);
  }
  const card = (tech) => {
    const idx = TECH_ORDER.indexOf(tech);
    return idx < 0 ? TECH_ORDER.length : idx;
  };
  const allShared = [...stats.entries()]
    .filter(([, repos]) => repos.length === n)
    .sort((a, b) => card(a[0]) - card(b[0]));
  const partial = [...stats.entries()]
    .filter(([, repos]) => repos.length < n)
    .sort((a, b) => b[1].length - a[1].length || card(a[0]) - card(b[0]));
  // Keep one slot for the most-shared partial technology when there is one:
  // on the real repos this is what puts Firebase on the outer ellipse.
  const allLimit = partial.length ? Math.min(MAX_HUBS - 1, allShared.length) : Math.min(MAX_HUBS, allShared.length);
  const chosen = [
    ...allShared.slice(0, allLimit).map(([tech, repos]) => ({ tech, repos, all: true })),
    ...partial.slice(0, Math.max(0, MAX_HUBS - allLimit)).map(([tech, repos]) => ({ tech, repos, all: false })),
  ];
  return chosen.map((h) => ({ ...h, repos: projects.filter((p) => h.repos.includes(p.repo)).map((p) => p.repo) }));
}

function meanAngle(projects, repoNames) {
  let sx = 0, sy = 0;
  for (const project of projects) {
    if (!repoNames.includes(project.repo)) continue;
    const a = degRad(project.angle);
    sx += Math.cos(a);
    sy += Math.sin(a);
  }
  if (Math.hypot(sx, sy) < 1e-6) return projects.find((p) => repoNames.includes(p.repo))?.angle || 0;
  return radDeg(Math.atan2(sy, sx));
}

function innerHubClearance(projects, deg) {
  const from = pointOnEllipse(INNER_ORBIT.rx, INNER_ORBIT.ry, deg);
  let min = Infinity;
  for (const p of projects) {
    const edge = quadraticEdge(from, { x: p.x, y: p.y });
    for (let k = 0; k <= 48; k += 1) {
      const q = sampleQuad(edge, k / 48);
      min = Math.min(min, Math.hypot(q.x - CX, q.y - CY));
    }
  }
  return min;
}

function hubAnglesInGaps(n, count, projects) {
  if (count <= 0 || n <= 0) return [];
  const step = 360 / n;
  const fractionsByCount = {
    1: [0.78],
    2: [0.18, 0.82],
    3: [0.12, 0.25, 0.88],
    4: [0.10, 0.22, 0.78, 0.90],
    5: [0.08, 0.18, 0.28, 0.80, 0.90],
    6: [0.08, 0.16, 0.24, 0.76, 0.84, 0.92],
  };
  const buckets = Array.from({ length: n }, () => []);
  for (let k = 0; k < count; k += 1) buckets[k % n].push(k);
  const angles = new Array(count);
  buckets.forEach((items, gapIndex) => {
    if (!items.length) return;
    const start = PROJECT_START_DEG + step * gapIndex;
    const end = start + step;
    const safe = [];
    for (let a = Math.ceil(start + 1); a <= Math.floor(end - 1); a += 1) {
      if (innerHubClearance(projects, a) >= 45.5) safe.push(a);
    }
    const fractions = fractionsByCount[items.length] || fractionsByCount[6].slice(0, items.length);
    const targetList = items.map((_, j) => start + step * fractions[j]);
    const chosen = [];
    items.forEach((hubIndex, j) => {
      const target = targetList[j];
      let pick = null;
      if (safe.length) {
        const pool = safe.filter((a) => chosen.every((b) => Math.abs(a - b) >= 4));
        const candidates = pool.length ? pool : safe;
        pick = candidates.slice().sort((a, b) => Math.abs(a - target) - Math.abs(b - target) || a - b)[0];
      }
      if (pick === null) pick = Math.round(target);
      chosen.push(pick);
      angles[hubIndex] = pick;
    });
  });
  return angles.map((a) => ((a % 360) + 360) % 360);
}

function quadraticEdge(from, to) {
  const dx = to.x - from.x, dy = to.y - from.y;
  const len = Math.hypot(dx, dy) || 1e-6;
  const mx = (from.x + to.x) / 2, my = (from.y + to.y) / 2;
  const n1 = { x: -dy / len, y: dx / len };
  const outward = (mx - CX) * n1.x + (my - CY) * n1.y;
  const normal = outward >= 0 ? n1 : { x: -n1.x, y: -n1.y };
  const ctrl = { x: mx + normal.x * EDGE_BOW * len, y: my + normal.y * EDGE_BOW * len };
  return { from, to, ctrl, len };
}

function sampleQuad(edge, t) {
  const u = 1 - t;
  return {
    x: u * u * edge.from.x + 2 * u * t * edge.ctrl.x + t * t * edge.to.x,
    y: u * u * edge.from.y + 2 * u * t * edge.ctrl.y + t * t * edge.to.y,
  };
}

function edgePath(edge) {
  return `M${n2(edge.from.x)},${n2(edge.from.y)} Q${n2(edge.ctrl.x)},${n2(edge.ctrl.y)} ${n2(edge.to.x)},${n2(edge.to.y)}`;
}

// ── Geometry ─────────────────────────────────────────────────────────────────

function buildGeometry(projects) {
  const n = projects.length;
  const maxKB = Math.max(0, ...projects.map((p) => sizeMetric(p)));
  const step = n > 0 ? 360 / n : 0;

  projects.forEach((p, i) => {
    p.index = i;
    p.angle = PROJECT_START_DEG + i * step;
    p.r = projectRadius(p, maxKB);
  });
  for (const p of projects) {
    const pos = pointOnEllipse(PROJECT_ORBIT.rx, PROJECT_ORBIT.ry, p.angle);
    p.x = pos.x;
    p.y = pos.y;
  }

  const hubs = selectHubs(projects);
  const allHubs = hubs.filter((h) => h.all);
  const innerAngles = hubAnglesInGaps(n, allHubs.length, projects);
  let innerIdx = 0;
  allHubs.forEach((h) => {
    h.angle = innerAngles[innerIdx];
    innerIdx += 1;
    const pos = pointOnEllipse(INNER_ORBIT.rx, INNER_ORBIT.ry, h.angle);
    h.x = pos.x; h.y = pos.y;
  });
  hubs.filter((h) => !h.all).forEach((h) => {
    h.angle = meanAngle(projects, h.repos);
    const pos = pointOnEllipse(OUTER_ORBIT.rx, OUTER_ORBIT.ry, h.angle);
    h.x = pos.x; h.y = pos.y;
  });
  hubs.forEach((h, i) => { h.index = i; });

  const edges = [];
  for (const hub of hubs) {
    for (const repo of hub.repos) {
      const project = projects.find((p) => p.repo === repo);
      if (!project) continue;
      const edge = quadraticEdge({ x: hub.x, y: hub.y }, { x: project.x, y: project.y });
      edges.push({ ...edge, hub, project, tech: hub.tech, index: edges.length });
    }
  }

  // Single-project technologies become moons; max 4 per project.
  for (const project of projects) {
    const counts = new Map();
    for (const p of projects) {
      for (const tech of p.techs) counts.set(tech, (counts.get(tech) || 0) + 1);
    }
    const unique = project.techs.filter((tech) => counts.get(tech) === 1);
    const ordered = [
      ...TECH_ORDER.filter((t) => unique.includes(t)),
      ...unique.filter((t) => !TECH_ORDER.includes(t)),
    ];
    const shown = ordered.slice(0, MAX_MOONS);
    const extra = Math.max(0, ordered.length - shown.length);
    project.moons = shown.map((tech, k) => {
      const a = degRad(-15 + project.index * 47 + k * (360 / Math.max(1, shown.length)));
      const ringR = project.r + 14;
      return {
        tech,
        angle: a,
        x: project.x + ringR * Math.cos(a),
        y: project.y + ringR * Math.sin(a),
        r: 4 + (k % 3) * 0.5,
        planetIndex: project.index,
      };
    });
    project.extraMoons = extra;
  }

  return { projects, hubs, edges, maxKB };
}

function projectSizeText(project) {
  return SIZE_BY === "stars" ? `${project.stars} ★` : formatSize(project.sizeKB);
}

function projectSubline(project) {
  const base = `${project.language} · ${projectSizeText(project)}`;
  if (SIZE_BY === "code" && project.stars > 0) return `${base} · ★ ${project.stars}`;
  return base;
}

function legendText() {
  return `● project · size = ${SIZE_BY === "stars" ? "stars" : "code size"}, ✦ shared technology, · moon = one project only, — uses`;
}

function labelBoxes(geo) {
  const boxes = [];
  const eyebrow = { kind: "eyebrow", text: "PROJECT MAP", size: 14, x0: 24, x1: 24 + textWidth("PROJECT MAP", 14), y0: 34 - 14, y1: 34 + 4 };
  boxes.push(eyebrow);
  const legend = { kind: "legend", text: legendText(), size: 14, x0: 0, x1: 0, y0: LEGEND_Y - 14, y1: LEGEND_Y + 4 };
  const lw = textWidth(legend.text, 14);
  legend.x0 = (W - lw) / 2;
  legend.x1 = legend.x0 + lw;
  boxes.push(legend);

  if (geo.projects.length === 0 && geo.note) {
    const text = geo.note;
    const tw = textWidth(text, 16);
    geo.noteBox = { kind: "note", text, size: 16, x0: (W - tw) / 2, x1: (W + tw) / 2, y0: 272 - 16, y1: 272 + 4 };
    boxes.push(geo.noteBox);
  }

  const projectLabelDefs = [];
  for (const p of geo.projects) {
    const title = p.name;
    const sub = projectSubline(p);
    const w = Math.max(textWidth(title, 16), textWidth(sub, 14));
    projectLabelDefs.push({ project: p, title, sub, w, h: 36 });
  }
  const hubLabelDefs = geo.hubs.map((h) => {
    const w = textWidth(h.tech, 14);
    return { hub: h, text: h.tech, w, h: 18 };
  });

  const placedLabels = [];
  const nodeCircles = [
    ...geo.projects.map((p) => ({ kind: "project", x: p.x, y: p.y, r: p.r, pad: 2 })),
    ...geo.hubs.map((h) => ({ kind: "hub", x: h.x, y: h.y, r: 8, pad: 2 })),
    { kind: "avatar", x: CX, y: CY, r: AVATAR_R + 6, pad: 0 },
    ...geo.projects.flatMap((p) => p.moons.map((m) => ({ kind: "moon", x: m.x, y: m.y, r: m.r, pad: 0 }))),
  ];

  const overlaps = (a, b, pad = 0) => a.x0 < b.x1 + pad && a.x1 > b.x0 - pad && a.y0 < b.y1 + pad && a.y1 > b.y0 - pad;
  const hitsNode = (box, node) => {
    const nx = clamp(node.x, box.x0, box.x1);
    const ny = clamp(node.y, box.y0, box.y1);
    return Math.hypot(node.x - nx, node.y - ny) < node.r + node.pad + 3;
  };
  const crossesEdge = (box, edge) => {
    for (let k = 1; k <= 18; k += 1) {
      const p = sampleQuad(edge, k / 19);
      if (p.x > box.x0 - 2 && p.x < box.x1 + 2 && p.y > box.y0 - 2 && p.y < box.y1 + 2) return true;
    }
    return false;
  };

  const fixedBoxes = [...boxes];
  for (const p of geo.projects) {
    if (p.extraMoons > 0) {
      const a = degRad(38 + p.index * 17);
      const dist = p.r + 24;
      const text = `+${p.extraMoons}`;
      const size = 14;
      const w = textWidth(text, size);
      const tx = p.x + dist * Math.cos(a);
      const ty = p.y + dist * Math.sin(a);
      const x0 = tx;
      fixedBoxes.push({
        kind: "more", text, size, x0, x1: x0 + w, y0: ty - size, y1: ty + 3,
        anchor: "start", x: tx, y: ty, project: p,
      });
    }
  }

  function candidatesFor(node, w, h) {
    const out = [];
    const nx = node.x, ny = node.y, R = node.r + 10;
    const add = (x0, y0, tag) => {
      const box = { x0, y0, x1: x0 + w, y1: y0 + h, tag };
      if (box.x0 < 24 || box.x1 > W - 24) return;
      if (box.y0 < 42 || box.y1 > 416) return;
      out.push(box);
    };
    // Immediate cardinal sides with a few edge-safe alignments.
    add(nx + node.r + 10, ny - h / 2, "right");
    add(nx - node.r - 10 - w, ny - h / 2, "left");
    const ysAbove = ny - node.r - 10 - h;
    const ysBelow = ny + node.r + 10;
    const xOpts = [nx - w / 2, nx - w, nx, nx - w + node.r, nx - node.r];
    for (const x of xOpts) {
      add(clamp(x, 24, W - 24 - w), ysAbove, "above");
      add(clamp(x, 24, W - 24 - w), ysBelow, "below");
    }
    // Diagonals and rings of radial candidates, including a few farther out
    // so a crowded eight-project map can still place every label clearly.
    for (const extra of [0, 30, 60, 90]) {
      for (let deg = 0; deg < 360; deg += 15) {
        const a = degRad(deg);
        const ux = Math.cos(a), uy = Math.sin(a);
        const px = nx + ux * (R + extra), py = ny + uy * (R + extra);
        const x = ux > 0.35 ? px : ux < -0.35 ? px - w : px - w / 2;
        const y = uy > 0.35 ? py : uy < -0.35 ? py - h : py - h / 2;
        add(clamp(x, 24, W - 24 - w), clamp(y, 42, 416 - h), `rad${deg}+${extra}`);
      }
    }
    return out;
  }

  function chooseLabel(node, w, h, outward, tag) {
    const outwardUnit = { x: outward.x, y: outward.y };
    let best = null;
    const consider = (cand) => {
      const box = { ...cand, kind: tag };
      if (fixedBoxes.some((b) => overlaps(box, b, LABEL_PAD))) return;
      if (placedLabels.some((l) => overlaps(box, l.box, 4))) return;
      if (nodeCircles.some((n) => hitsNode(box, n))) return;
      const cxBox = (box.x0 + box.x1) / 2, cyBox = (box.y0 + box.y1) / 2;
      const dx = cxBox - node.x, dy = cyBox - node.y;
      const dl = Math.hypot(dx, dy) || 1;
      const align = (dx * outwardUnit.x + dy * outwardUnit.y) / dl;
      const edgeHits = geo.edges.reduce((sum, e) => sum + (crossesEdge(box, e) ? 1 : 0), 0);
      const centerPenalty = Math.hypot(cxBox - CX, cyBox - CY) < 90 ? 5 : 0;
      const score = (1 - align) * 10 + edgeHits * 2.5 + centerPenalty + (Math.hypot(dx, dy) / 1000);
      if (!best || score < best.score) best = { box, score, anchor: cand.tag };
    };
    for (const cand of candidatesFor({ ...node, r: node.r }, w, h)) consider(cand);
    if (!best) {
      for (let x = 24; x <= W - 24 - w; x += 8) {
        for (let y = 42; y <= 416 - h; y += 8) {
          consider({ x0: x, y0: y, x1: x + w, y1: y + h, tag: `grid${x},${y}` });
        }
      }
    }
    if (!best && process.env.PM_DEBUG) {
      console.error("LABEL FAIL", tag, n2(node.x), n2(node.y), "w", n2(w), "h", h);
      for (const cand of candidatesFor({ ...node, r: node.r }, w, h)) {
        const box = { ...cand, kind: tag };
        const fb = fixedBoxes.filter((b) => overlaps(box, b, LABEL_PAD));
        const pl = placedLabels.filter((l) => overlaps(box, l.box, 4));
        const nd = nodeCircles.filter((n) => hitsNode(box, n));
        if (fb.length + pl.length + nd.length <= 2) console.error(" cand", cand.tag, n2(cand.x0), n2(cand.y0), "fixed", fb.map(b=>b.kind+":"+b.text?.slice(0,8)+"@"+n2(b.x0)+","+n2(b.y0)), "placed", pl.map(l=>l.box.kind+":"+l.box.tag+"@"+n2(l.box.x0)+","+n2(l.box.y0)), "nodes", nd.map(n=>n.kind+"@"+n2(n.x)+","+n2(n.y)+"r"+n2(n.r)));
      }
    }
    assert(best, `${tag} at (${n2(node.x)}, ${n2(node.y)}): no clear label placement`);
    placedLabels.push({ box: best.box, label: true });
    return best.box;
  }

  geo.labels = [];
  for (const def of projectLabelDefs) {
    const p = def.project;
    const len = Math.hypot(p.x - CX, p.y - CY) || 1;
    const outward = { x: (p.x - CX) / len, y: (p.y - CY) / len };
    const box = chooseLabel({ x: p.x, y: p.y, r: p.r, pad: 0 }, def.w, def.h, outward, "project");
    const titleBaseline = box.y0 + 13;
    const subBaseline = box.y0 + 31;
    let anchor = "start", tx = box.x0;
    if (box.tag === "right") { anchor = "start"; tx = box.x0; }
    else if (box.tag === "left") { anchor = "end"; tx = box.x1; }
    else if (box.tag === "above" || box.tag === "below" || box.tag.startsWith("rad")) {
      if (Math.abs((box.x0 + box.x1) / 2 - p.x) < 1) { anchor = "middle"; tx = (box.x0 + box.x1) / 2; }
      else { anchor = "start"; tx = box.x0; }
    }
    p.label = {
      title: def.title, sub: def.sub,
      titleX: tx, titleY: titleBaseline, subX: tx, subY: subBaseline,
      anchor, box: { ...box, x0: box.x0, x1: box.x1, y0: box.y0, y1: box.y0 + def.h },
      width: def.w,
    };
    geo.labels.push({ kind: "project", project: p, box: { x0: box.x0, x1: box.x1, y0: box.y0, y1: box.y0 + def.h }, ...p.label });
  }
  for (const def of hubLabelDefs) {
    const h = def.hub;
    const len = Math.hypot(h.x - CX, h.y - CY) || 1;
    const outward = { x: (h.x - CX) / len, y: (h.y - CY) / len };
    const box = chooseLabel({ x: h.x, y: h.y, r: 7, pad: 0 }, def.w, def.h, outward, "hub");
    const baseline = box.y0 + 13;
    let anchor = "start", tx = box.x0;
    if (box.tag === "left") { anchor = "end"; tx = box.x1; }
    else if ((box.x0 + box.x1) / 2 === h.x) { anchor = "middle"; tx = h.x; }
    h.label = {
      text: def.text, x: tx, y: baseline, anchor,
      box: { x0: box.x0, x1: box.x1, y0: box.y0, y1: box.y1 }, width: def.w,
    };
    geo.labels.push({ kind: "hub", hub: h, box: { x0: box.x0, x1: box.x1, y0: box.y0, y1: box.y1 }, ...h.label });
  }

  geo.eyebrow = eyebrow;
  geo.legend = legend;
  geo.moreLabels = fixedBoxes.filter((b) => b.kind === "more").map((b) => ({
    text: b.text, x: b.x, y: b.y, anchor: b.anchor, box: { x0: b.x0, x1: b.x1, y0: b.y0, y1: b.y1 }, project: b.project,
  }));
  return geo;
}

// ── Stars, nebula, and rendering ─────────────────────────────────────────────

const NEBULAE = [
  { id: "pm-neb-blue", cx: 330, cy: 165, rx: 270, ry: 165, color: C.blue, peak: 0.16 },
  { id: "pm-neb-violet", cx: 600, cy: 335, rx: 225, ry: 125, color: C.violet, peak: 0.14 },
];
const NEBULA_STOPS = [[0, 1], [0.12, 0.5], [0.50, 0.125], [1, 0]];

function nebulaOpacityAt(neb, x, y) {
  const d = Math.hypot((x - neb.cx) / neb.rx, (y - neb.cy) / neb.ry);
  if (d >= 1) return 0;
  for (let i = 0; i < NEBULA_STOPS.length - 1; i += 1) {
    const [d0, k0] = NEBULA_STOPS[i];
    const [d1, k1] = NEBULA_STOPS[i + 1];
    if (d <= d1) {
      const t = (d - d0) / (d1 - d0);
      return neb.peak * (k0 + (k1 - k0) * clamp(t, 0, 1));
    }
  }
  return 0;
}

function starZones(geo) {
  const eyebrowBox = { x0: 23, x1: 24 + textWidth("PROJECT MAP", 14) + 10 * 2.4 + 2, y0: 19, y1: 39 };
  const boxes = [
    eyebrowBox,
    geo.legend,
    geo.noteBox,
    ...geo.labels.map((l) => l.box),
    ...geo.moreLabels.map((l) => l.box),
  ].filter(Boolean).map((b) => ({
    x0: b.x0 - 1.5, x1: b.x1 + 1.5, y0: b.y0 - 1.5, y1: b.y1 + 1.5,
  }));
  const nodes = [
    ...geo.projects.map((p) => ({ x: p.x, y: p.y, r: p.r })),
    ...geo.hubs.map((h) => ({ x: h.x, y: h.y, r: 11 })),
    ...geo.projects.flatMap((p) => p.moons.map((m) => ({ x: m.x, y: m.y, r: m.r }))),
  ];
  return { boxes, nodes };
}

function generateStars(geo) {
  const random = rng(hashSeed("project-map-stars-v1"));
  const { boxes, nodes } = starZones(geo);
  const inBox = (x, y, b) => x > b.x0 - STAR_PAD && x < b.x1 + STAR_PAD && y > b.y0 - STAR_PAD && y < b.y1 + STAR_PAD;
  const inNode = (x, y, n) => Math.hypot(x - n.x, y - n.y) < n.r + STAR_PAD;
  const inAvatar = (x, y) => Math.hypot(x - CX, y - CY) < AVATAR_R + STAR_PAD;
  const inOrbit = (x, y) => Math.hypot((x - CX) / (44 + STAR_PAD), (y - CY) / (20 + STAR_PAD)) < 1;
  const stars = [];
  let attempts = 0;
  while (stars.length < STAR_COUNT && attempts < 120000) {
    attempts += 1;
    const x = 8 + random() * (W - 16);
    const y = 10 + random() * (H - 20);
    if (boxes.some((b) => inBox(x, y, b))) continue;
    if (nodes.some((n) => inNode(x, y, n))) continue;
    if (inAvatar(x, y) || inOrbit(x, y)) continue;
    const tierRoll = ((stars.length + 1) * 0.6180339887498949) % 1;
    let tier, r, op;
    if (tierRoll < 0.70) { tier = "far"; r = 0.55 + random() * 0.25; op = 0.55 + random() * 0.15; }
    else if (tierRoll < 0.92) { tier = "mid"; r = 0.85 + random() * 0.3; op = 0.75 + random() * 0.15; }
    else { tier = "near"; r = 1.35 + random() * 0.35; op = 1; }
    const color = TEMPS[Math.floor(random() * TEMPS.length)];
    const tw = (stars.length % 3) + 1;
    stars.push({ x: rnd(x), y: rnd(y), r: rnd(r), tier, op: rnd(op), color, tw });
  }
  assert(stars.length === STAR_COUNT, `only placed ${stars.length}/${STAR_COUNT} stars`);
  return stars;
}

function hubStarPath(x, y, R = 6.5, inner = 1.35) {
  return `M${n2(x)},${n2(y - R)} Q${n2(x + inner)},${n2(y - inner)} ${n2(x + R)},${n2(y)} ` +
    `Q${n2(x + inner)},${n2(y + inner)} ${n2(x)},${n2(y + R)} ` +
    `Q${n2(x - inner)},${n2(y + inner)} ${n2(x - R)},${n2(y)} ` +
    `Q${n2(x - inner)},${n2(y - inner)} ${n2(x)},${n2(y - R)} Z`;
}

function moonDuration(index, count) {
  if (count <= 1) return 12;
  return 12 + (index * 12) / count;
}

function buildCss(geo) {
  const edgeCount = geo.edges.length;
  const activePct = edgeCount ? Math.min(40, 100 / edgeCount) : 40;
  const beamDelays = geo.edges.map((e) => `.pm-b${e.index}{animation-delay:${rnd((e.index * 10) / edgeCount, 4)}s}`);
  const pulseDelays = geo.hubs.map((h) => `.pm-p${h.index}{animation-delay:${rnd((h.index * 6) / geo.hubs.length, 4)}s}`);
  const moonDurs = geo.projects.map((p) => `.pm-m${p.index}{animation-duration:${rnd(moonDuration(p.index, geo.projects.length), 3)}s}`);
  const running = edgeCount > 0;
  return [
    "svg{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif}",
    "text{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif}",
    ".pm-edge{fill:none;stroke-width:1}",
    ".pm-beam{fill:none;stroke:#F5F7FF;stroke-width:1.6;stroke-linecap:round;stroke-dasharray:.12 2;stroke-dashoffset:.12;animation:pm-run 10s linear infinite}",
    ...beamDelays,
    `@keyframes pm-run{0%{stroke-dashoffset:.12}${rnd(activePct, 3)}%,100%{stroke-dashoffset:-1}}`,
    ".pm-moon{transform-box:view-box;animation:pm-orbit 16s linear infinite}",
    ...moonDurs,
    "@keyframes pm-orbit{to{transform:rotate(360deg)}}",
    ".pm-pulse{transform-box:view-box;fill:none;stroke:#CFE0FF;stroke-width:1;animation:pm-pulse 6s ease-out infinite}",
    ...pulseDelays,
    "@keyframes pm-pulse{0%{transform:scale(1);opacity:.35}100%{transform:scale(2.6);opacity:0}}",
    ".pm-halo{animation:pm-breathe 8s ease-in-out infinite}",
    "@keyframes pm-breathe{0%,100%{opacity:.35}50%{opacity:.6}}",
    ".pm-orbit{transform-box:view-box;animation:pm-turn 90s linear infinite}",
    "@keyframes pm-turn{to{transform:rotate(360deg)}}",
    ".pm-tw1{animation:pm-tw 5s ease-in-out infinite}",
    ".pm-tw2{animation:pm-tw 7s ease-in-out -2s infinite}",
    ".pm-tw3{animation:pm-tw 11s ease-in-out -5s infinite}",
    "@keyframes pm-tw{0%,100%{opacity:1}50%{opacity:.55}}",
    "@media (prefers-reduced-motion:reduce){[class*=\"pm-\"]{animation:none}}",
    running ? "" : "",
  ].filter(Boolean).join("\n");
}

function buildSvg(geo, avatar) {
  const defs = [];
  defs.push(`<linearGradient id="pm-card-bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.bg0}"/><stop offset="1" stop-color="${C.bg1}"/></linearGradient>`);
  defs.push(`<linearGradient id="pm-border" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="${W}" y2="${H}"><stop offset="0" stop-color="${C.blue}"/><stop offset="1" stop-color="${C.violet}"/></linearGradient>`);
  defs.push(`<clipPath id="pm-card-clip"><rect x="0.75" y="0.75" width="${W - 1.5}" height="${H - 1.5}" rx="20"/></clipPath>`);
  defs.push(`<clipPath id="pm-avatar-clip"><circle cx="${CX}" cy="${CY}" r="${AVATAR_R}"/></clipPath>`);
  for (const neb of NEBULAE) {
    defs.push(`<radialGradient id="${neb.id}" cx=".5" cy=".5" r=".5">` +
      `<stop offset="0" stop-color="${neb.color}" stop-opacity="${neb.peak}"/>` +
      `<stop offset=".12" stop-color="${neb.color}" stop-opacity=".08"/>` +
      `<stop offset=".5" stop-color="${neb.color}" stop-opacity=".02"/>` +
      `<stop offset="1" stop-color="${neb.color}" stop-opacity="0"/></radialGradient>`);
  }
  defs.push(`<radialGradient id="pm-avatar-halo" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="${C.gold}" stop-opacity="0"/><stop offset=".58" stop-color="${C.gold}" stop-opacity=".08"/><stop offset=".84" stop-color="${C.gold}" stop-opacity=".4"/><stop offset="1" stop-color="${C.gold}" stop-opacity="0"/></radialGradient>`);
  defs.push(`<radialGradient id="pm-hub-halo" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="${C.hub}" stop-opacity=".28"/><stop offset=".55" stop-color="${C.hub}" stop-opacity=".08"/><stop offset="1" stop-color="${C.hub}" stop-opacity="0"/></radialGradient>`);

  geo.projects.forEach((p) => {
    const light = mix(p.hue, "#FFFFFF", 0.45);
    const dark = mix(p.hue, C.bg0, 0.68);
    defs.push(`<radialGradient id="pm-planet-${p.index}" cx=".35" cy=".28" r=".8"><stop offset="0" stop-color="${light}"/><stop offset=".48" stop-color="${p.hue}"/><stop offset="1" stop-color="${dark}"/></radialGradient>`);
  });
  geo.edges.forEach((e) => {
    defs.push(`<linearGradient id="pm-edge-grad-${e.index}" gradientUnits="userSpaceOnUse" x1="${n2(e.hub.x)}" y1="${n2(e.hub.y)}" x2="${n2(e.project.x)}" y2="${n2(e.project.y)}"><stop offset="0" stop-color="${C.hub}" stop-opacity=".42"/><stop offset="1" stop-color="${e.project.hue}" stop-opacity=".42"/></linearGradient>`);
  });

  const starsSvg = geo.stars.map((s) =>
    `<circle class="pm-tw${s.tw}" cx="${n2(s.x)}" cy="${n2(s.y)}" r="${n2(s.r)}" fill="${s.color}" opacity="${n2(s.op)}"/>`).join("\n");

  const edgesSvg = geo.edges.map((e) => {
    const d = edgePath(e);
    return `<path class="pm-edge" data-tech="${esc(e.tech)}" data-repo="${esc(e.project.repo)}" d="${d}" stroke="url(#pm-edge-grad-${e.index})"/>\n` +
      `<path class="pm-beam pm-b${e.index}" data-tech="${esc(e.tech)}" data-repo="${esc(e.project.repo)}" d="${d}" pathLength="1"/>`;
  }).join("\n");

  const hubsSvg = geo.hubs.map((h) =>
    `<g class="pm-hub" data-tech="${esc(h.tech)}" data-projects="${esc(h.repos.join(","))}" data-orbit="${h.all ? "inner" : "outer"}">` +
    `<circle cx="${n2(h.x)}" cy="${n2(h.y)}" r="15" fill="url(#pm-hub-halo)"/>` +
    `<circle class="pm-pulse pm-p${h.index}" cx="${n2(h.x)}" cy="${n2(h.y)}" r="7" style="transform-origin:${n2(h.x)}px ${n2(h.y)}px"/>` +
    `<path class="pm-hub-star" d="${hubStarPath(h.x, h.y)}" fill="${C.hub}"/>` +
    `</g>`).join("\n");

  const planetsSvg = geo.projects.map((p) => {
    const icon = LANG_ICONS[p.language];
    let mark;
    if (icon) {
      const scale = (p.r * 0.9) / 24;
      const tx = p.x - 12 * scale;
      const ty = p.y - 12 * scale;
      mark = `<g transform="translate(${n2(tx)} ${n2(ty)}) scale(${n2(scale)})"><path d="${icon.path}" fill="${C.bg0}" fill-opacity=".8"/></g>`;
    } else {
      const badge = p.language && p.language !== "Other" ? p.language.slice(0, 2).toUpperCase() : "?";
      mark = `<text class="pm-lang-badge" x="${n2(p.x)}" y="${n2(p.y + 5)}" text-anchor="middle" font-size="14" font-weight="700" fill="${C.bg0}">${esc(badge)}</text>`;
    }
    return `<g class="pm-planet${p.archived ? " pm-archived" : ""}" data-repo="${esc(p.repo)}" data-archived="${p.archived}" data-size-kb="${p.sizeKB}" data-stars="${p.stars}"${p.archived ? ` opacity="0.6"` : ""}>` +
      `<circle cx="${n2(p.x)}" cy="${n2(p.y)}" r="${n2(p.r)}" fill="url(#pm-planet-${p.index})"/>` +
      mark +
      `</g>`;
  }).join("\n");

  const moonsSvg = geo.projects.flatMap((p) => p.moons.map((m) =>
    `<circle class="pm-moon pm-m${p.index}" data-tech="${esc(m.tech)}" data-planet="${esc(p.repo)}" cx="${n2(m.x)}" cy="${n2(m.y)}" r="${n2(m.r)}" fill="${p.hue}" stroke="${C.ink}" stroke-opacity=".4" stroke-width=".8" style="transform-origin:${n2(p.x)}px ${n2(p.y)}px"/>`)).join("\n");

  const moreSvg = geo.moreLabels.map((m) =>
    `<text class="pm-more" x="${n2(m.x)}" y="${n2(m.y)}" text-anchor="start" font-size="14" font-weight="600" fill="${C.hub}">${esc(m.text)}</text>`).join("\n");

  const projectLabelsSvg = geo.projects.map((p) =>
    `<g class="pm-label pm-label-project" data-repo="${esc(p.repo)}">` +
    `<text class="pm-project-name" x="${n2(p.label.titleX)}" y="${n2(p.label.titleY)}" text-anchor="${p.label.anchor}" font-size="16" font-weight="700" fill="${C.ink}">${esc(p.label.title)}</text>` +
    `<text class="pm-project-sub" x="${n2(p.label.subX)}" y="${n2(p.label.subY)}" text-anchor="${p.label.anchor}" font-size="14" font-weight="500" fill="${C.muted}">${esc(p.label.sub)}</text>` +
    `</g>`).join("\n");

  const hubLabelsSvg = geo.hubs.map((h) =>
    `<text class="pm-hub-label" data-tech="${esc(h.tech)}" x="${n2(h.label.x)}" y="${n2(h.label.y)}" text-anchor="${h.label.anchor}" font-size="14" font-weight="600" fill="${C.hub}">${esc(h.label.text)}</text>`).join("\n");

  const noteSvg = geo.note
    ? `<text class="pm-note" x="${CX}" y="272" text-anchor="middle" font-size="16" font-weight="600" fill="${C.ink}">${esc(geo.note)}</text>`
    : "";

  const projectSummary = geo.projects.length
    ? geo.projects.map((p) => `${p.name} (${p.language}, ${projectSizeText(p)})`).join(", ")
    : "No public projects yet";
  const hubSummary = geo.hubs.length ? ` Shared technologies: ${geo.hubs.map((h) => h.tech).join(", ")}.` : "";
  const desc = `Project map centered on the avatar: ${projectSummary}.${hubSummary}`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="pm-title pm-desc" data-size-by="${SIZE_BY}" data-project-count="${geo.projects.length}" data-hub-count="${geo.hubs.length}">
<title id="pm-title">Project map — projects linked by shared technology</title>
<desc id="pm-desc">${esc(desc)}</desc>
<style>${buildCss(geo)}</style>
<defs>
${defs.join("\n")}
</defs>
<g clip-path="url(#pm-card-clip)">
<rect x="0" y="0" width="${W}" height="${H}" fill="url(#pm-card-bg)"/>
<ellipse cx="${NEBULAE[0].cx}" cy="${NEBULAE[0].cy}" rx="${NEBULAE[0].rx}" ry="${NEBULAE[0].ry}" fill="url(#pm-neb-blue)"/>
<ellipse cx="${NEBULAE[1].cx}" cy="${NEBULAE[1].cy}" rx="${NEBULAE[1].rx}" ry="${NEBULAE[1].ry}" fill="url(#pm-neb-violet)"/>
<g class="pm-stars">
${starsSvg}
</g>
<g class="pm-edges">
${edgesSvg}
</g>
<g class="pm-hubs">
${hubsSvg}
</g>
<g class="pm-planets">
${planetsSvg}
</g>
<g class="pm-moons">
${moonsSvg}
</g>
<g class="pm-avatar">
<circle class="pm-halo" cx="${CX}" cy="${CY}" r="42" fill="url(#pm-avatar-halo)"/>
<ellipse class="pm-orbit" cx="${CX}" cy="${CY}" rx="44" ry="20" fill="none" stroke="${C.gold}" stroke-opacity=".3" stroke-width="1" stroke-dasharray="3 5" style="transform-origin:${CX}px ${CY}px"/>
<image class="pm-avatar-img" href="${avatar}" x="${CX - AVATAR_R}" y="${CY - AVATAR_R}" width="${AVATAR_R * 2}" height="${AVATAR_R * 2}" preserveAspectRatio="xMidYMid slice" clip-path="url(#pm-avatar-clip)"/>
<circle cx="${CX}" cy="${CY}" r="${AVATAR_R}" fill="none" stroke="${C.gold}" stroke-width="2.5"/>
</g>
<g class="pm-labels">
<text class="pm-eyebrow" x="24" y="34" font-size="14" font-weight="600" letter-spacing="2.4" fill="${C.muted}">PROJECT MAP</text>
${projectLabelsSvg}
${hubLabelsSvg}
${moreSvg}
${noteSvg}
<text class="pm-legend" x="${CX}" y="${LEGEND_Y}" text-anchor="middle" font-size="14" font-weight="500" fill="${C.muted}">${esc(legendText())}</text>
</g>
</g>
<rect class="pm-card-border" x="0.75" y="0.75" width="${W - 1.5}" height="${H - 1.5}" rx="20" fill="none" stroke="url(#pm-border)" stroke-opacity=".5" stroke-width="1.5"/>
</svg>
`;
}

function buildArtifact(rawRepos, avatar, login = LOGIN) {
  const projects = buildProjects(rawRepos, login);
  const geo = buildGeometry(projects);
  geo.note = projects.length === 0 ? "No public projects yet" : null;
  labelBoxes(geo);
  geo.stars = generateStars(geo);
  geo.avatar = avatar;
  geo.svg = buildSvg(geo, avatar);
  return { geo, svg: geo.svg, projects, hubs: geo.hubs, edges: geo.edges, stars: geo.stars };
}

export function renderSample(caseName = "real") {
  assert(Object.prototype.hasOwnProperty.call(SAMPLE_CASES, caseName), `unknown sample "${caseName}" (choose ${Object.keys(SAMPLE_CASES).join(", ")})`);
  return buildArtifact(SAMPLE_CASES[caseName], SAMPLE_AVATAR, LOGIN);
}

// ── Parsing helpers ──────────────────────────────────────────────────────────

function parseTree(svg) {
  const root = { name: "#root", attrs: {}, children: [], parent: null, text: "" };
  const stack = [root];
  const re = /<(\/?)([A-Za-z][\w:.-]*)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>|([^<]+)/g;
  let m;
  while ((m = re.exec(svg))) {
    if (m[5] !== undefined) { stack[stack.length - 1].text += m[5]; continue; }
    const [, closing, name, rawAttrs, selfClose] = m;
    if (closing) { if (stack.length > 1) stack.pop(); continue; }
    const attrs = {};
    for (const am of rawAttrs.matchAll(/([\w:.-]+)\s*=\s*"([^"]*)"/g)) attrs[am[1]] = am[2];
    const node = { name, attrs, children: [], parent: stack[stack.length - 1], text: "" };
    stack[stack.length - 1].children.push(node);
    if (!selfClose) stack.push(node);
  }
  return root;
}

function* walk(node) {
  yield node;
  for (const child of node.children) yield* walk(child);
}
function findAll(node, pred) {
  const out = [];
  for (const el of walk(node)) if (el !== node && pred(el)) out.push(el);
  return out;
}
function findFirst(node, pred) { return findAll(node, pred)[0] || null; }
function hasClass(el, name) { return (el.attrs.class || "").split(/\s+/).includes(name); }
function elementText(node) {
  let out = "";
  for (const el of walk(node)) out += el.text;
  return unesc(out);
}
function extractCss(svg) {
  const m = svg.match(/<style>([\s\S]*?)<\/style>/);
  return m ? m[1] : "";
}
function parseCss(css) {
  const out = [];
  let i = 0;
  while (i < css.length) {
    const open = css.indexOf("{", i);
    if (open < 0) break;
    const prelude = css.slice(i, open).trim();
    let depth = 1, j = open + 1;
    while (j < css.length && depth > 0) {
      if (css[j] === "{") depth += 1;
      else if (css[j] === "}") depth -= 1;
      j += 1;
    }
    const body = css.slice(open + 1, j - 1);
    if (prelude.startsWith("@keyframes")) out.push({ type: "keyframes", name: prelude.slice("@keyframes".length).trim(), body });
    else if (prelude.startsWith("@media")) out.push({ type: "media", condition: prelude.slice("@media".length).trim(), body: parseCss(body) });
    else if (prelude.startsWith("@")) out.push({ type: "at", prelude, body });
    else out.push({ type: "rule", selector: prelude, body });
    i = j;
  }
  return out;
}
function walkRules(nodes, fn, media = null) {
  for (const node of nodes) {
    if (node.type === "media") walkRules(node.body, fn, node.condition);
    else fn(node, media);
  }
}
const hasAnimation = (body) => /(^|[;{])\s*animation(-[a-z]+)?\s*:/.test(body);
const selectorClasses = (selector) => [...selector.matchAll(/\.([A-Za-z0-9_-]+)/g)].map((m) => m[1]);
const selectorIsPmOnly = (selector) => selector.split(",").every((part) => {
  const s = part.trim();
  if (s === '[class*="pm-"]') return true;
  const classes = selectorClasses(s);
  return classes.length > 0 && classes.every((c) => c.startsWith("pm-")) &&
    /^(\.[A-Za-z0-9_-]+)+$/.test(s);
});

function parseTextElement(el) {
  const text = elementText(el);
  const size = Number(el.attrs["font-size"] || 0);
  const chars = [...text].length;
  const letter = Number(el.attrs["letter-spacing"] || 0);
  const formulaWidth = chars * size * 0.58;
  const width = formulaWidth + Math.max(0, chars - 1) * letter;
  const anchor = el.attrs["text-anchor"] || "start";
  const x = Number(el.attrs.x || 0);
  const y = Number(el.attrs.y || 0);
  const x0 = anchor === "middle" ? x - width / 2 : anchor === "end" ? x - width : x;
  return {
    text, size, chars, width, formulaWidth, letter, anchor, x, y,
    x0, x1: x0 + width,
    y0: y - size * 0.85,
    y1: y + size * 0.25,
    fill: el.attrs.fill || "",
    cls: (el.attrs.class || "").split(/\s+/).filter(Boolean),
  };
}

function boxOverlap(a, b, pad = 0) {
  return a.x0 < b.x1 + pad && a.x1 > b.x0 - pad && a.y0 < b.y1 + pad && a.y1 > b.y0 - pad;
}
function circleHitsBox(circle, box, pad = 0) {
  const nx = clamp(circle.x, box.x0, box.x1);
  const ny = clamp(circle.y, box.y0, box.y1);
  return Math.hypot(circle.x - nx, circle.y - ny) < circle.r + pad;
}

// ── Guards ───────────────────────────────────────────────────────────────────

const ALLOWED_KEYFRAMES = ["pm-run", "pm-orbit", "pm-pulse", "pm-breathe", "pm-turn", "pm-tw"];

function guardAnimationAllowlist(built) {
  const css = extractCss(built.svg);
  const tree = parseTree(built.svg);
  const parsed = parseCss(css);
  walkRules(parsed, (node, media) => {
    if (node.type === "keyframes") {
      assert(ALLOWED_KEYFRAMES.includes(node.name), `@keyframes ${node.name} is not on the allowlist`);
      return;
    }
    if (node.type !== "rule" || !hasAnimation(node.body)) return;
    if (media && /prefers-reduced-motion/.test(media)) {
      assert(/animation\s*:\s*none/.test(node.body), "reduced-motion rule must only disable animation");
      return;
    }
    assert(selectorIsPmOnly(node.selector), `animation declared on non-pm- selector "${node.selector}"`);
  });
  for (const el of walk(tree)) {
    assert(!/\banimation(-[a-z]+)?\s*:/i.test(el.attrs.style || ""), `inline animation on <${el.name}>`);
  }
  for (const tag of ["animate", "animateTransform", "animateMotion", "animateColor", "set"]) {
    assert(!findAll(tree, (el) => el.name === tag).length, `<${tag}> is forbidden`);
  }
  const animated = new Set();
  walkRules(parsed, (node, media) => {
    if (node.type === "rule" && hasAnimation(node.body) && !(media && /prefers-reduced-motion/.test(media))) {
      for (const part of node.selector.split(",")) {
        for (const cls of selectorClasses(part)) if (cls.startsWith("pm-")) animated.add(cls);
      }
    }
  });
  for (const el of walk(tree)) {
    if (el.name !== "text") continue;
    for (let node = el; node && node.name !== "#root"; node = node.parent) {
      const hit = (node.attrs.class || "").split(/\s+/).find((c) => animated.has(c));
      assert(!hit, `<text> "${elementText(el)}" or an ancestor carries animated class .${hit}`);
    }
  }
  return `only pm- selectors animate; keyframes ${ALLOWED_KEYFRAMES.join(", ")}; no SMIL; no text or ancestor animated`;
}

function guardReducedMotion(built) {
  const css = extractCss(built.svg);
  assert(/@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)/.test(css), "missing prefers-reduced-motion: reduce block");
  const parsed = parseCss(css);
  let ok = false;
  for (const node of parsed) {
    if (node.type !== "media" || !/prefers-reduced-motion\s*:\s*reduce/.test(node.condition)) continue;
    for (const rule of node.body) {
      if (rule.type !== "rule") continue;
      if (rule.selector.split(",").some((s) => s.trim() === '[class*="pm-"]' || /^\.pm-/.test(s.trim()))) {
        if (/animation\s*:\s*none/.test(rule.body)) ok = true;
      }
    }
  }
  assert(ok, "reduced motion must switch animation to none for every pm- class");
  assert(!/\.pm-shoot/.test(css), "shooting star is off; no pm-shoot rules expected");
  return "every pm- animation is switched off by prefers-reduced-motion: reduce";
}

function guardFirstFrame(built) {
  const css = extractCss(built.svg);
  const tree = parseTree(built.svg);
  const parsed = parseCss(css);
  for (const node of parsed) {
    if (node.type === "rule") {
      assert(!/(^|[;{])\s*opacity\s*:\s*0(\s*;|\s*$)/.test(node.body), `static rule "${node.selector}" starts at opacity 0`);
      assert(!/display\s*:\s*none|visibility\s*:\s*hidden/.test(node.body), `rule "${node.selector}" hides content`);
    }
    if (node.type === "keyframes") {
      for (const block of node.body.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
        const sels = block[1].split(",").map((s) => s.trim());
        if (!sels.includes("0%") && !sels.includes("from")) continue;
        const om = block[2].match(/opacity\s*:\s*([\d.]+)/);
        if (om) assert(Number(om[1]) > 0, `@keyframes ${node.name} starts hidden at opacity 0`);
        assert(Number(om ? om[1] : 1) >= 0.35, `@keyframes ${node.name} starts below the 35% halo floor`);
      }
    }
  }
  for (const el of walk(tree)) {
    if (el.name === "#root") continue;
    const op = el.attrs.opacity !== undefined ? Number(el.attrs.opacity) : 1;
    assert(op > 0, `<${el.name}> starts at opacity 0`);
    if (el.name === "text") {
      let minOp = 1;
      for (let node = el; node && node.name !== "#root"; node = node.parent) {
        if (node.attrs.opacity !== undefined) minOp = Math.min(minOp, Number(node.attrs.opacity));
        const archived = hasClass(node, "pm-archived");
        if (archived) minOp = Math.min(minOp, 0.6);
      }
      assert(minOp >= 0.6 - 1e-9, `<text> "${elementText(el)}" starts dimmed below 60%`);
    }
  }
  const projectGroups = findAll(tree, (el) => el.name === "g" && hasClass(el, "pm-planet"));
  assert(projectGroups.length === built.geo.projects.length, "planet node count mismatch");
  for (const p of projectGroups) {
    const circle = findFirst(p, (el) => el.name === "circle");
    assert(circle, "planet without a circle body");
    const archived = p.attrs["data-archived"] === "true" || hasClass(p, "pm-archived");
    const op = Number(p.attrs.opacity || 1);
    if (archived) assert(op <= 0.75 && op >= 0.5, "archived planet should be dimmed");
    else assert(op >= 1, "live planet should be fully visible");
  }
  const hubStars = findAll(tree, (el) => hasClass(el, "pm-hub-star"));
  assert(hubStars.length === built.geo.hubs.length, "hub count mismatch at frame 0");
  for (const h of hubStars) assert(h.attrs.fill === C.hub, "hub star fill must be #CFE0FF");
  const edges = findAll(tree, (el) => hasClass(el, "pm-edge"));
  assert(edges.length === built.geo.edges.length, "edge count mismatch at frame 0");
  for (const e of edges) assert(e.attrs.stroke && e.attrs.stroke !== "none", "edge without stroke");
  const avatarImg = findFirst(tree, (el) => el.name === "image" && hasClass(el, "pm-avatar-img"));
  assert(avatarImg && /^data:image\/[a-z0-9.+-]+;base64,/i.test(avatarImg.attrs.href || ""), "avatar image is not an embedded base64 image");
  assert(!/^https?:/i.test(avatarImg.attrs.href || ""), "avatar image must not be external");
  const ring = findFirst(tree, (el) => el.name === "circle" && el.attrs.stroke === C.gold && Number(el.attrs.r) === AVATAR_R);
  assert(ring, "avatar gold ring missing");
  const beams = findAll(tree, (el) => hasClass(el, "pm-beam"));
  assert(beams.length === built.geo.edges.length, "beam count mismatch");
  for (const p of beams) assert(p.attrs.pathLength === "1", "beam is missing pathLength=1");
  assert(/stroke-dasharray:\.12 2/.test(css), "beam dasharray missing");
  return "nodes, labels, edges and avatar are fully visible at t=0; beams rest hidden; text never fades";
}

function labelNodes(built, tree) {
  const planets = findAll(tree, (el) => el.name === "g" && hasClass(el, "pm-planet")).map((g) => {
    const c = findFirst(g, (el) => el.name === "circle");
    return { kind: "project", x: Number(c.attrs.cx), y: Number(c.attrs.cy), r: Number(c.attrs.r) };
  });
  const hubs = findAll(tree, (el) => el.name === "circle" && hasClass(el, "pm-pulse")).map((c) => ({
    kind: "hub", x: Number(c.attrs.cx), y: Number(c.attrs.cy), r: 7.5,
  }));
  const moons = findAll(tree, (el) => el.name === "circle" && hasClass(el, "pm-moon")).map((c) => ({
    kind: "moon", x: Number(c.attrs.cx), y: Number(c.attrs.cy), r: Number(c.attrs.r),
  }));
  return [
    ...planets,
    ...hubs,
    ...moons,
    { kind: "avatar", x: CX, y: CY, r: AVATAR_R },
  ];
}

function guardLabels(built) {
  const tree = parseTree(built.svg);
  const textEls = findAll(tree, (el) => el.name === "text");
  const parsedTexts = textEls.map((el) => ({ el, ...parseTextElement(el) }));
  for (const t of parsedTexts) {
    assert(t.size >= MIN_TEXT, `text "${t.text}" is ${t.size} units (< ${MIN_TEXT})`);
    assert(t.fill.toUpperCase() !== FORBIDDEN_TEXT, `text "${t.text}" uses forbidden ${FORBIDDEN_TEXT}`);
  }
  const labels = parsedTexts.filter((t) => !t.cls.includes("pm-lang-badge"));
  for (const t of labels) {
    assert(t.x0 >= 24 - 0.75 && t.x1 <= W - 24 + 0.75,
      `label "${t.text}" spans x ${t.x0.toFixed(1)}..${t.x1.toFixed(1)} outside 24..${W - 24}`);
  }
  for (let i = 0; i < labels.length; i += 1) {
    for (let j = i + 1; j < labels.length; j += 1) {
      assert(!boxOverlap(labels[i], labels[j], 0),
        `labels overlap: "${labels[i].text}" and "${labels[j].text}"`);
    }
  }
  const nodes = labelNodes(built, tree);
  for (const t of labels) {
    for (const n of nodes) {
      assert(!circleHitsBox(n, t, 0), `label "${t.text}" overlaps ${n.kind} at (${n2(n.x)}, ${n2(n.y)})`);
    }
  }
  const legendEl = findFirst(tree, (el) => el.name === "text" && hasClass(el, "pm-legend"));
  assert(legendEl, "legend missing");
  const legend = parseTextElement(legendEl);
  assert(legend.text === legendText(), `legend text is "${legend.text}", expected "${legendText()}"`);
  assert(Math.abs(legend.y - LEGEND_Y) < 1e-6, `legend baseline is ${legend.y}, expected ${LEGEND_Y}`);
  for (const t of labels) {
    if (t.el === legendEl) continue;
    assert(!boxOverlap(t, legend, 0), `label "${t.text}" overlaps the legend`);
  }
  const widest = labels.reduce((best, t) => (t.width > best.width ? t : best), labels[0]);
  return `${labels.length} labels ≥${MIN_TEXT} units, inside x 24..736, no overlaps with each other, nodes or legend (widest "${widest.text}" ${widest.width.toFixed(1)} units)`;
}

function guardAvatarClearance(built) {
  const tree = parseTree(built.svg);
  const edges = findAll(tree, (el) => el.name === "path" && hasClass(el, "pm-edge"));
  assert(edges.length === built.geo.edges.length, "edge count mismatch");
  let closest = Infinity;
  for (const el of edges) {
    const m = (el.attrs.d || "").match(/^M([-\d.]+),([-\d.]+) Q([-\d.]+),([-\d.]+) ([-\d.]+),([-\d.]+)$/);
    assert(m, `edge path is not a quadratic curve: ${el.attrs.d}`);
    const edge = {
      from: { x: Number(m[1]), y: Number(m[2]) },
      ctrl: { x: Number(m[3]), y: Number(m[4]) },
      to: { x: Number(m[5]), y: Number(m[6]) },
    };
    for (let k = 0; k <= 120; k += 1) {
      const p = sampleQuad(edge, k / 120);
      const d = Math.hypot(p.x - CX, p.y - CY);
      assert(d >= AVATAR_R + 10 - 1e-6, `edge passes ${d.toFixed(1)} from centre (< ${AVATAR_R + 10})`);
      if (d < closest) closest = d;
    }
  }
  return `${edges.length} edges sampled; closest approach ${edges.length ? closest.toFixed(1) : "n/a"} ≥ ${AVATAR_R + 10} units from the avatar`;
}

function contrastLum(rgb) {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrastRatio(a, b) {
  const [hi, lo] = [contrastLum(a), contrastLum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function backgroundAt(x, y) {
  const t = clamp(y / H, 0, 1);
  const bg0 = hexRgb(C.bg0), bg1 = hexRgb(C.bg1);
  let rgb = bg0.map((v, i) => v + (bg1[i] - v) * t);
  let decor = 0;
  for (const neb of NEBULAE) {
    const a = nebulaOpacityAt(neb, x, y);
    if (a <= 0) continue;
    const c = hexRgb(neb.color);
    rgb = rgb.map((v, i) => v + (c[i] - v) * a);
    decor = 1 - (1 - decor) * (1 - a);
  }
  return { rgb, decor };
}

function guardContrast(built) {
  const tree = parseTree(built.svg);
  const textEls = findAll(tree, (el) => el.name === "text");
  const planetForText = new Map();
  for (const g of findAll(tree, (el) => el.name === "g" && hasClass(el, "pm-planet"))) {
    const repo = g.attrs["data-repo"];
    const p = built.geo.projects.find((x) => x.repo === repo);
    for (const t of findAll(g, (el) => el.name === "text")) planetForText.set(t, p);
  }
  let worst = { ratio: Infinity, label: "" };
  let worstDecor = { value: 0, label: "" };
  for (const el of textEls) {
    const t = parseTextElement(el);
    assert(t.size >= MIN_TEXT, `text "${t.text}" smaller than ${MIN_TEXT}`);
    assert(t.fill.toUpperCase() !== FORBIDDEN_TEXT, `text "${t.text}" uses ${FORBIDDEN_TEXT}`);
    const color = hexRgb(t.fill);
    const planet = planetForText.get(el);
    for (let sx = 0; sx <= 4; sx += 1) {
      for (let sy = 0; sy <= 3; sy += 1) {
        const x = t.x0 + (t.width * sx) / 4;
        const y = t.y0 + ((t.y1 - t.y0) * sy) / 3;
        let bg;
        if (planet) {
          const light = mix(planet.hue, "#FFFFFF", 0.45);
          bg = { rgb: hexRgb(light), decor: 0 };
        } else {
          bg = backgroundAt(x, y);
          if (bg.decor > worstDecor.value) worstDecor = { value: bg.decor, label: t.text };
          assert(bg.decor <= 0.08 + 1e-6, `backdrop opacity ${(bg.decor * 100).toFixed(1)}% behind "${t.text}" (> 8%)`);
        }
        const ratio = contrastRatio(color, bg.rgb);
        if (ratio < worst.ratio) worst = { ratio, label: `${t.text.slice(0, 28)} ${t.fill}` };
        assert(ratio >= 4.5, `contrast ${ratio.toFixed(2)}:1 < 4.5:1 for "${t.text}" (${t.fill})`);
      }
    }
  }
  return `all ${textEls.length} texts ≥4.5:1 (worst ${worst.ratio.toFixed(2)}:1, "${worst.label}"); nebula ≤${(worstDecor.value * 100).toFixed(1)}% behind text`;
}

function guardDecor(built) {
  const tree = parseTree(built.svg);
  const textEls = findAll(tree, (el) => el.name === "text");
  const boxes = textEls.map(parseTextElement);
  const nodes = labelNodes(built, tree).map((n) => n.kind === "avatar"
    ? { ...n, r: n.r + STAR_PAD }
    : { ...n, r: n.r });
  for (const n of nodes) n.r += n.kind === "avatar" ? 0 : STAR_PAD;
  const stars = findAll(tree, (el) => el.name === "circle" &&
    (hasClass(el, "pm-tw1") || hasClass(el, "pm-tw2") || hasClass(el, "pm-tw3"))).map((el) => ({
    x: Number(el.attrs.cx), y: Number(el.attrs.cy), r: Number(el.attrs.r),
    op: Number(el.attrs["opacity"] ?? el.attrs["fill-opacity"] ?? 1),
    color: el.attrs.fill,
    cls: (el.attrs.class || "").split(/\s+/).filter((c) => c.startsWith("pm-tw"))[0],
  }));
  assert(stars.length === STAR_COUNT, `expected ${STAR_COUNT} stars, found ${stars.length}`);
  for (const s of stars) {
    assert(TEMPS.includes(s.color), `star colour ${s.color} is not in the three-tier palette`);
    assert(s.op >= 0.5, `star starts below 50% opacity (${s.op})`);
    assert(s.x >= 0 && s.x <= W && s.y >= 0 && s.y <= H, "star outside the card");
    for (const b of boxes) {
      assert(!(s.x > b.x0 - STAR_PAD && s.x < b.x1 + STAR_PAD && s.y > b.y0 - STAR_PAD && s.y < b.y1 + STAR_PAD),
        `star at (${n2(s.x)}, ${n2(s.y)}) is inside the exclusion zone of "${b.text.slice(0, 24)}"`);
    }
    for (const n of nodes) {
      assert(Math.hypot(s.x - n.x, s.y - n.y) >= n.r - 1e-6,
        `star at (${n2(s.x)}, ${n2(s.y)}) is inside the exclusion zone of ${n.kind}`);
    }
  }
  const tiers = { far: 0, mid: 0, near: 0 };
  for (const s of stars) {
    if (s.r < 0.8) tiers.far += 1;
    else if (s.r < 1.3) tiers.mid += 1;
    else tiers.near += 1;
  }
  const shares = [tiers.far / stars.length, tiers.mid / stars.length, tiers.near / stars.length];
  assert(Math.abs(shares[0] - 0.70) <= 0.05 && Math.abs(shares[1] - 0.22) <= 0.05 && Math.abs(shares[2] - 0.08) <= 0.05,
    `star tiers ${shares.map((x) => Math.round(x * 100)).join("/")} deviate from 70/22/8`);
  const twFrames = parseCss(extractCss(built.svg)).find((n) => n.type === "keyframes" && n.name === "pm-tw");
  assert(twFrames, "pm-tw keyframes missing");
  const twMins = [...twFrames.body.matchAll(/opacity\s*:\s*([\d.]+)/g)].map((m) => Number(m[1]));
  assert(twMins.length && Math.min(...twMins) >= 0.5, "twinkle dips below 50%");
  return `${stars.length} seeded stars (${tiers.far}/${tiers.mid}/${tiers.near}) clear of text, nodes and avatar +${STAR_PAD}; twinkle minimum ${Math.min(...twMins) * 100}%`;
}

function guardHonesty(built) {
  const { geo } = built;
  const tree = parseTree(built.svg);
  const legendEl = findFirst(tree, (el) => el.name === "text" && hasClass(el, "pm-legend"));
  const legend = legendEl ? elementText(legendEl) : "";
  assert(legend === legendText(), "legend is not the honest caption");
  if (SIZE_BY !== "stars") assert(!/\bstars?\b/i.test(legend), "caption mentions stars while size encodes code size");
  else assert(/size = stars/.test(legend), "caption must say size = stars in stars mode");
  assert(!/★\s*0(?:\D|$)/.test(built.svg), "★ 0 must never appear");
  const planetGroups = findAll(tree, (el) => el.name === "g" && hasClass(el, "pm-planet"));
  assert(planetGroups.length === geo.projects.length && planetGroups.length <= MAX_PROJECTS, "project count/cap mismatch");
  const parsedRepos = planetGroups.map((g) => g.attrs["data-repo"]);
  assert(new Set(parsedRepos).size === parsedRepos.length, "duplicate project planet");
  for (const p of geo.projects) {
    assert(!p.fork, "fork leaked into projects");
    assert(String(p.repo).toLowerCase() !== LOGIN.toLowerCase(), "profile repo is not a project");
    const g = planetGroups.find((x) => x.attrs["data-repo"] === p.repo);
    assert(g, `planet for ${p.repo} missing`);
    assert(Number(g.attrs["data-size-kb"]) === p.sizeKB, `${p.repo}: size attribute mismatch`);
    assert(Number(g.attrs["data-stars"]) === p.stars, `${p.repo}: star count mismatch`);
    const subEl = findFirst(tree, (el) => el.name === "text" && hasClass(el, "pm-project-sub") && el.parent?.attrs["data-repo"] === p.repo);
    assert(subEl, `${p.repo}: sub-line missing`);
    const sub = elementText(subEl);
    if (SIZE_BY === "code") assert(sub.includes(formatSize(p.sizeKB)), `${p.repo}: sub-line does not show ${formatSize(p.sizeKB)}`);
    if (p.stars === 0) assert(!sub.includes("★"), `${p.repo}: zero-star project shows ★`);
    if (SIZE_BY === "code" && p.stars > 0) assert(sub.includes(`★ ${p.stars}`), `${p.repo}: star count missing from sub-line`);
    const expectedR = projectRadius(p, geo.maxKB);
    const body = findFirst(g, (el) => el.name === "circle");
    assert(Math.abs(Number(body.attrs.r) - expectedR) < 0.02, `${p.repo}: radius does not follow ${SIZE_BY} size`);
    if (p.archived) assert(hasClass(g, "pm-archived"), `${p.repo}: archived repo is not dimmed`);
    else assert(!hasClass(g, "pm-archived"), `${p.repo}: live repo marked archived`);
    if (Object.prototype.hasOwnProperty.call(HUES, String(p.repo).toLowerCase())) {
      assert(p.hue === HUES[String(p.repo).toLowerCase()], `${p.repo}: fixed project hue drifted`);
    }
  }
  const hubEls = findAll(tree, (el) => el.name === "g" && hasClass(el, "pm-hub"));
  assert(hubEls.length === geo.hubs.length && geo.hubs.length <= MAX_HUBS, "hub count/cap mismatch");
  const expectedHubs = selectHubs(geo.projects);
  assert(JSON.stringify(geo.hubs.map((h) => [h.tech, h.repos])) === JSON.stringify(expectedHubs.map((h) => [h.tech, h.repos])),
    "hub selection is not most-shared-first with a partial slot");
  for (const h of geo.hubs) {
    const owners = geo.projects.filter((p) => p.techs.includes(h.tech));
    assert(owners.length >= 2, `hub ${h.tech} is not shared by at least two projects`);
    assert(JSON.stringify(owners.map((p) => p.repo)) === JSON.stringify(h.repos), `hub ${h.tech} connects to the wrong projects`);
    assert(h.all === (owners.length === geo.projects.length), `hub ${h.tech} orbit type mismatch`);
    const el = hubEls.find((x) => x.attrs["data-tech"] === h.tech);
    assert(el && el.attrs["data-projects"] === h.repos.join(","), `hub ${h.tech} markup mismatch`);
  }
  const edgeEls = findAll(tree, (el) => el.name === "path" && hasClass(el, "pm-edge"));
  assert(edgeEls.length === geo.hubs.reduce((n, h) => n + h.repos.length, 0), "edge count mismatch");
  for (const e of edgeEls) {
    const tech = e.attrs["data-tech"], repo = e.attrs["data-repo"];
    const p = geo.projects.find((x) => x.repo === repo);
    assert(p && p.techs.includes(tech), `edge ${tech}→${repo} is not backed by the repo's tech list`);
  }
  const moonTechCounts = new Map();
  for (const p of geo.projects) for (const t of p.techs) moonTechCounts.set(t, (moonTechCounts.get(t) || 0) + 1);
  for (const p of geo.projects) {
    assert(p.moons.length <= MAX_MOONS, `${p.repo}: more than ${MAX_MOONS} moons`);
    assert(p.moons.length + p.extraMoons === p.techs.filter((t) => moonTechCounts.get(t) === 1).length,
      `${p.repo}: moon and +n counts do not add up`);
    for (const m of p.moons) assert(moonTechCounts.get(m.tech) === 1, `${p.repo}: moon ${m.tech} is shared`);
    if (p.extraMoons > 0) {
      const more = findFirst(tree, (el) => el.name === "text" && hasClass(el, "pm-more") && elementText(el) === `+${p.extraMoons}`);
      assert(more, `${p.repo}: +${p.extraMoons} note missing`);
    }
  }
  if (geo.projects.length === 0) {
    const note = findFirst(tree, (el) => el.name === "text" && hasClass(el, "pm-note"));
    assert(note && elementText(note) === "No public projects yet", "zero-project note missing");
    assert(hubEls.length === 0 && edgeEls.length === 0, "zero projects must have no hubs or beams");
  }
  return `caption "${legend}"; ${geo.projects.length} projects, ${geo.hubs.length} hubs, ${geo.edges.length} edges all backed by dependency data; sizes/radii and stars honest`;
}

function guardNoForbidden(built) {
  const tree = parseTree(built.svg);
  const forbidden = ["filter", "mask", "foreignObject", "script", "animate", "animateMotion", "animateColor", "animateTransform", "set", "feGaussianBlur"];
  for (const el of walk(tree)) {
    assert(!forbidden.includes(el.name), `<${el.name}> is forbidden`);
    for (const [name, value] of Object.entries(el.attrs)) {
      if (name === "xmlns" || name === "xmlns:xlink") continue;
      if (value.startsWith("data:")) continue;
      assert(!/^(?:https?:)?\/\//i.test(value.trim()) && !/^https?:/i.test(value.trim()), `external URL in ${name}="${value}"`);
    }
  }
  const css = extractCss(built.svg);
  assert(!/@import/.test(css) && !/url\(\s*["']?(?:https?:)?\/\//i.test(css), "external URL in CSS");
  assert(!/filter\s*:/i.test(css) && !/blur\(/i.test(css), "blur/filter effect in CSS");
  assert(!/@font-face/i.test(css), "webfonts are forbidden; system fonts only");
  assert(!/prefers-color-scheme/.test(css), "prefers-color-scheme makes themes differ");
  assert(!/currentColor/i.test(built.svg), "currentColor would inherit page theme");
  assert(!built.svg.includes(FORBIDDEN_TEXT), `forbidden text colour ${FORBIDDEN_TEXT} found`);
  assert(/font-family:[^;}]*-apple-system/.test(css) && /'Segoe UI'/.test(css), "system font stack missing");
  return "no filter/mask/foreignObject/script/SMIL, no blur, no external URL, no webfont, system fonts only";
}

function guardGeometrySpecs(built) {
  const { geo } = built;
  const tree = parseTree(built.svg);
  const root = tree.children.find((c) => c.name === "svg");
  assert(root, "no <svg> root");
  assert(root.attrs.viewBox === `0 0 ${W} ${H}`, `viewBox is ${root.attrs.viewBox}, expected 0 0 ${W} ${H}`);
  const n = geo.projects.length;
  const step = n > 0 ? 360 / n : 0;
  geo.projects.forEach((p, i) => {
    assert(Math.abs(p.angle - (PROJECT_START_DEG + i * step)) < 1e-6, `${p.repo}: wrong project angle`);
    const pos = pointOnEllipse(PROJECT_ORBIT.rx, PROJECT_ORBIT.ry, p.angle);
    assert(Math.abs(p.x - pos.x) < 0.01 && Math.abs(p.y - pos.y) < 0.01, `${p.repo}: not on the 210×120 ellipse`);
    assert(Math.abs(p.r - projectRadius(p, geo.maxKB)) < 1e-6, `${p.repo}: wrong planet radius`);
    for (const m of p.moons) {
      const d = Math.hypot(m.x - p.x, m.y - p.y);
      assert(Math.abs(d - (p.r + 14)) < 0.02, `${p.repo}: moon not on r+14 ring (${d.toFixed(2)})`);
    }
  });
  for (const h of geo.hubs) {
    if (h.all) {
      const pos = pointOnEllipse(INNER_ORBIT.rx, INNER_ORBIT.ry, h.angle);
      assert(Math.abs(h.x - pos.x) < 0.01 && Math.abs(h.y - pos.y) < 0.01, `${h.tech}: not on inner 120×66 ellipse`);
    } else {
      const pos = pointOnEllipse(OUTER_ORBIT.rx, OUTER_ORBIT.ry, h.angle);
      assert(Math.abs(h.x - pos.x) < 0.01 && Math.abs(h.y - pos.y) < 0.01, `${h.tech}: not on outer ellipse`);
      assert(Math.abs(h.angle - meanAngle(geo.projects, h.repos)) < 1e-6, `${h.tech}: outer hub not at mean angle`);
    }
  }
  for (const e of geo.edges) {
    const dx = e.to.x - e.from.x, dy = e.to.y - e.from.y;
    const len = Math.hypot(dx, dy);
    const mid = { x: (e.from.x + e.to.x) / 2, y: (e.from.y + e.to.y) / 2 };
    let nx = -dy / len, ny = dx / len;
    if ((mid.x - CX) * nx + (mid.y - CY) * ny < 0) { nx = -nx; ny = -ny; }
    const ctrl = { x: mid.x + nx * EDGE_BOW * len, y: mid.y + ny * EDGE_BOW * len };
    assert(Math.abs(e.ctrl.x - ctrl.x) < 0.02 && Math.abs(e.ctrl.y - ctrl.y) < 0.02, "edge control point is not the plan's outward bow");
  }
  const eyebrow = findFirst(tree, (el) => el.name === "text" && hasClass(el, "pm-eyebrow"));
  assert(eyebrow && Number(eyebrow.attrs.x) === 24 && Number(eyebrow.attrs.y) === 34 && Number(eyebrow.attrs["font-size"]) === 14 && elementText(eyebrow) === "PROJECT MAP",
    "eyebrow must be PROJECT MAP at (24, 34), 14 units");
  assert(Number(eyebrow.attrs["letter-spacing"]) > 0, "eyebrow is not letter-spaced");
  const orbit = findFirst(tree, (el) => el.name === "ellipse" && hasClass(el, "pm-orbit"));
  assert(orbit && (orbit.attrs["stroke-dasharray"] || "").trim().length > 0, "avatar dashed orbit missing");
  const halo = findFirst(tree, (el) => el.name === "circle" && hasClass(el, "pm-halo"));
  assert(halo && Math.abs(Number(halo.attrs.cx) - CX) < 0.01 && Math.abs(Number(halo.attrs.cy) - CY) < 0.01, "avatar halo not centered");
  const card = findFirst(tree, (el) => el.name === "linearGradient" && el.attrs.id === "pm-card-bg");
  assert(card && card.children.some((s) => s.attrs["stop-color"] === C.bg0) && card.children.some((s) => s.attrs["stop-color"] === C.bg1),
    "card gradient must run #05070D to #0A0F1C");
  const border = findFirst(tree, (el) => el.name === "rect" && hasClass(el, "pm-card-border"));
  assert(border && border.attrs.stroke === "url(#pm-border)" && Math.abs(Number(border.attrs["stroke-opacity"]) - 0.5) < 0.01,
    "card border must be blue→violet at ~50% opacity");
  const edgeSamples = findAll(tree, (el) => el.name === "path" && hasClass(el, "pm-edge"));
  for (const e of edgeSamples) {
    const stroke = e.attrs.stroke || "";
    assert(/^url\(#pm-edge-grad-\d+\)$/.test(stroke), "edge is not using its gradient stroke");
  }
  for (const g of findAll(tree, (el) => el.name === "linearGradient" && /^pm-edge-grad-\d+$/.test(el.attrs.id || ""))) {
    const stops = g.children.filter((c) => c.name === "stop");
    assert(stops.length === 2 && Math.abs(Number(stops[0].attrs["stop-opacity"]) - 0.42) < 0.05 &&
      Math.abs(Number(stops[1].attrs["stop-opacity"]) - 0.42) < 0.05, "edge gradient opacity should be about 40%");
  }
  const husks = findAll(tree, (el) => el.name === "g" && hasClass(el, "pm-planet"));
  for (const g of husks) {
    const fill = findFirst(g, (el) => el.name === "circle")?.attrs.fill || "";
    assert(/^url\(#pm-planet-\d+\)$/.test(fill), "planet must use a radial-gradient sphere");
  }
  const radial = findAll(tree, (el) => el.name === "radialGradient" && /^pm-planet-\d+$/.test(el.attrs.id || ""));
  assert(radial.length === geo.projects.length, "planet gradients count mismatch");
  return `viewBox 760×450, projects on 210×120 ellipse from 210°, inner hubs on 120×66, outer at mean angles, edge bow ${EDGE_BOW}, moons on r+14, card/avatar styling match the plan`;
}

function guardMotionSpecs(built) {
  const css = extractCss(built.svg);
  const parsed = parseCss(css);
  const ruleMap = new Map();
  const keyframes = new Map();
  walkRules(parsed, (node) => {
    if (node.type === "keyframes") keyframes.set(node.name, node.body);
    if (node.type === "rule") ruleMap.set(node.selector.trim(), node.body);
  });
  const edgeCount = built.edges.length;
  const activePct = edgeCount ? Math.min(40, 100 / edgeCount) : 40;
  assert(/animation:pm-run 10s linear infinite/.test(ruleMap.get(".pm-beam") || ""), "beam cycle must be 10s linear");
  const run = keyframes.get("pm-run") || "";
  assert(/0%\{stroke-dashoffset:\.12\}/.test(run), "beam keyframe must start hidden before the path");
  const stop = run.match(/([\d.]+)%?,100%\{stroke-dashoffset:-1\}/);
  assert(stop, "beam keyframe end state missing");
  assert(Math.abs(Number(stop[1]) - activePct) < 0.01, "beam active fraction does not guarantee one at a time");
  const totalBeamFrac = edgeCount ? (activePct / 100) / (1 / edgeCount) : 0;
  assert(totalBeamFrac <= 1.0001, "beam active window is wider than its stagger slot");
  built.edges.forEach((e) => {
    const rule = ruleMap.get(`.pm-b${e.index}`) || "";
    const m = rule.match(/animation-delay:([\d.]+)s/);
    assert(m, `delay rule for edge ${e.index} missing`);
    const expected = (e.index * 10) / edgeCount;
    assert(Math.abs(Number(m[1]) - expected) < 0.001, `edge ${e.index} delay ${m[1]}s, expected ${expected.toFixed(4)}s`);
  });
  assert(/animation:pm-orbit 16s linear infinite/.test(ruleMap.get(".pm-moon") || ""), "moon orbit base missing");
  const moonDurs = built.geo.projects.map((p) => {
    const rule = ruleMap.get(`.pm-m${p.index}`) || "";
    const m = rule.match(/animation-duration:([\d.]+)s/);
    assert(m, `moon duration rule for planet ${p.index} missing`);
    const d = Number(m[1]);
    assert(d >= 12 && d <= 24, `moon duration ${d}s outside 12–24s`);
    return d;
  });
  assert(new Set(moonDurs).size === moonDurs.length, "moon durations should differ per planet");
  const moonEls = findAll(parseTree(built.svg), (el) => el.name === "circle" && hasClass(el, "pm-moon"));
  for (const m of moonEls) {
    const planet = built.geo.projects.find((p) => p.repo === m.attrs["data-planet"]);
    assert(planet, "moon points at unknown planet");
    const origin = (m.attrs.style || "").match(/transform-origin:([-\d.]+)px ([-\d.]+)px/);
    assert(origin, "moon is missing its viewBox transform-origin");
    assert(Math.abs(Number(origin[1]) - planet.x) < 0.02 && Math.abs(Number(origin[2]) - planet.y) < 0.02,
      "moon transform-origin is not its planet centre");
  }
  assert(/animation:pm-pulse 6s ease-out infinite/.test(ruleMap.get(".pm-pulse") || ""), "hub pulse must be 6s");
  built.hubs.forEach((h) => {
    const rule = ruleMap.get(`.pm-p${h.index}`) || "";
    const m = rule.match(/animation-delay:([\d.]+)s/);
    assert(m, `pulse delay for hub ${h.index} missing`);
    const expected = (h.index * 6) / built.hubs.length;
    assert(Math.abs(Number(m[1]) - expected) < 0.001, `hub pulse delay mismatch for ${h.tech}`);
  });
  assert(/animation:pm-breathe 8s ease-in-out infinite/.test(ruleMap.get(".pm-halo") || ""), "avatar halo must breathe over 8s");
  assert(/0%,100%\{opacity:\.35\}50%\{opacity:\.6\}/.test(keyframes.get("pm-breathe") || ""), "avatar halo must breathe 35%–60%");
  assert(/animation:pm-turn 90s linear infinite/.test(ruleMap.get(".pm-orbit") || ""), "dashed orbit must turn over 90s");
  const tw = { pm1: "5s", pm2: "7s", pm3: "11s" };
  for (const [key, dur] of Object.entries(tw)) {
    const cls = `.pm-tw${key.slice(-1)}`;
    assert(new RegExp(`animation:pm-tw ${dur} ease-in-out`).test(ruleMap.get(cls) || ""), `${cls} cycle must be ${dur}`);
  }
  assert(!keyframes.has("pm-shoot") && !/pm-shoot/.test(css), "SHOOTING is false; no shooting star should exist");
  return `beams 10s staggered by edgeIndex×10/${edgeCount} (${activePct.toFixed(2)}% active, one at a time); moon orbits ${moonDurs.map((d) => `${d}s`).join("/")}; hubs pulse 6s staggered; halo 8s 35–60%; orbit 90s; twinkle 5/7/11s`;
}

function guardValidityBudget(built) {
  const bytes = Buffer.byteLength(built.svg, "utf8");
  assert(bytes < SIZE_LIMIT, `${(bytes / 1024).toFixed(1)} KB exceeds 60 KB`);
  const tree = parseTree(built.svg);
  const ids = findAll(tree, (el) => el.attrs.id).map((el) => el.attrs.id);
  assert(new Set(ids).size === ids.length, "duplicate SVG id");
  let checker = "internal parser";
  const xmllint = spawnSync("xmllint", ["--noout", "-"], { input: built.svg, encoding: "utf8" });
  if (!xmllint.error || xmllint.error.code !== "ENOENT") {
    assert(xmllint.status === 0, `xmllint: ${(xmllint.stderr || "failed").trim()}`);
    checker = "xmllint";
  } else {
    let parsed = false;
    for (const bin of ["python", "python3"]) {
      const py = spawnSync(bin, ["-c", "import sys, xml.etree.ElementTree as ET; ET.fromstring(sys.stdin.read())"], { input: built.svg, encoding: "utf8" });
      if (!py.error && py.status === 0) { parsed = true; checker = `${bin} ElementTree`; break; }
    }
    assert(parsed, "XML parse failed (no xmllint or python available)");
  }
  return `${(bytes / 1024).toFixed(1)} KB < 60 KB, well-formed (${checker}), ${ids.length} unique ids`;
}

function runGuards(built) {
  const checks = [
    ["animation allowlist", guardAnimationAllowlist],
    ["reduced motion", guardReducedMotion],
    ["first frame", guardFirstFrame],
    ["labels fit and overlap", guardLabels],
    ["avatar clearance", guardAvatarClearance],
    ["contrast / nebula behind text", guardContrast],
    ["decor stars", guardDecor],
    ["honesty", guardHonesty],
    ["forbidden effects / fonts", guardNoForbidden],
    ["geometry specs", guardGeometrySpecs],
    ["animation specs", guardMotionSpecs],
    ["validity / budget", guardValidityBudget],
  ];
  const results = [];
  for (const [name, fn] of checks) {
    try { results.push({ name, ok: true, detail: fn(built) }); }
    catch (error) { results.push({ name, ok: false, detail: error.message }); }
  }
  return results;
}

// ── CLI / tests ──────────────────────────────────────────────────────────────

function readArgs(argv) {
  let sample = null;
  let out = null;
  let test = false;
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--test") test = true;
    else if (a === "--sample") {
      const next = argv[i + 1];
      if (next && !next.startsWith("--")) { sample = next; i += 1; }
      else sample = "real";
    } else if (a.startsWith("--sample=")) sample = a.slice("--sample=".length) || "real";
    else if (a === "--out" || a === "-o") { out = argv[i + 1] || null; i += 1; }
    else if (a.startsWith("--out=")) out = a.slice("--out=".length);
  }
  return { sample, out, test };
}

const ARGS = readArgs(process.argv.slice(2));
const OUT_PATH = ARGS.out ? resolve(process.cwd(), ARGS.out) : OUT_FILE;

function assertAllGuards(built, label) {
  const results = runGuards(built);
  const failed = results.filter((r) => !r.ok);
  if (failed.length) throw new Error(`${label}: ${failed.map((f) => `${f.name}: ${f.detail}`).join("; ")}`);
  return results;
}

function runTests() {
  const results = [];
  const record = (name, fn) => {
    try { results.push({ name, ok: true, detail: fn() }); }
    catch (error) { results.push({ name, ok: false, detail: error.message }); }
  };

  record("real repos — 3 planets, Next.js/TypeScript/Tailwind/Firebase hubs, hero sizes", () => {
    const built = renderSample("real");
    assertAllGuards(built, "real");
    assert(built.projects.length === 3, `expected 3 projects, found ${built.projects.length}`);
    const hubs = built.hubs.map((h) => h.tech);
    for (const need of ["Next.js", "TypeScript", "Tailwind CSS", "Firebase"]) {
      assert(hubs.includes(need), `expected hub ${need}, found ${hubs.join(", ")}`);
    }
    assert(built.hubs.find((h) => h.tech === "Firebase")?.all === false, "Firebase should be an outer (partial) hub");
    const subs = [...built.svg.matchAll(/class="pm-project-sub"[^>]*>([^<]+)</g)].map((m) => m[1]);
    for (const size of ["475 KB", "205 KB", "212 KB"]) {
      assert(subs.some((s) => s.includes(size)), `missing ${size} in project sub-lines (${subs.join(" | ")})`);
    }
    assert(!built.svg.includes("★ 0"), "must not show ★ 0");
    return `3 planets, ${built.hubs.length} hubs (${hubs.join(", ")}), sizes ${subs.join(" / ")}; all guards pass`;
  });

  record("1 project — lone planet with moons, no hubs, no beams", () => {
    const built = renderSample("one");
    assertAllGuards(built, "one");
    assert(built.projects.length === 1, "expected 1 project");
    assert(built.projects[0].moons.length > 0, "expected moons on the lone planet");
    assert(built.hubs.length === 0, "expected no hubs");
    assert(built.edges.length === 0, "expected no beams/edges");
    assert(!/class="pm-beam/.test(built.svg), "no beam elements expected");
    return `1 planet, ${built.projects[0].moons.length} moons, 0 hubs, 0 beams`;
  });

  record("0 projects — avatar alone with the honest empty note", () => {
    const built = renderSample("zero");
    assertAllGuards(built, "zero");
    assert(built.projects.length === 0 && built.hubs.length === 0 && built.edges.length === 0, "zero-project map should have no nodes or edges");
    assert(built.svg.includes(">No public projects yet<"), "missing 'No public projects yet' note");
    return "avatar + note 'No public projects yet', no planets/hubs/beams; all guards pass";
  });

  record("8 projects — cap applies and layout stays clear of overlaps", () => {
    const raw = FIXTURES.many;
    assert(raw.length === 10, "many fixture should exercise the cap with 10 repos");
    const built = renderSample("many");
    assertAllGuards(built, "many");
    assert(built.projects.length === MAX_PROJECTS, `expected ${MAX_PROJECTS} projects, found ${built.projects.length}`);
    const names = built.projects.map((p) => p.repo);
    assert(names.includes("Atlas") && names.includes("Harbor"), "largest 8 should be kept");
    assert(!names.includes("Ion") && !names.includes("Juniper"), "smallest repos should be capped out");
    return `10 eligible repos → ${built.projects.length} planets (Ion, Juniper capped), ${built.hubs.length} hubs, labels/edges/decor clear`;
  });

  record("fork + archived — fork excluded, archived planet dimmed", () => {
    const built = renderSample("fork");
    assertAllGuards(built, "fork");
    assert(!built.svg.includes("Forked Giant"), "fork must be excluded");
    assert(built.projects.every((p) => p.repo !== "Forked Giant"), "fork leaked into project list");
    assert(built.projects.length === 2, `expected 2 eligible projects, found ${built.projects.length}`);
    const tree = parseTree(built.svg);
    const archived = findAll(tree, (el) => el.name === "g" && hasClass(el, "pm-planet"))
      .find((g) => g.attrs["data-repo"] === "Old Archive");
    assert(archived && hasClass(archived, "pm-archived") && Number(archived.attrs.opacity) <= 0.75, "archived planet is not dimmed");
    const kept = findAll(tree, (el) => el.name === "g" && hasClass(el, "pm-planet"))
      .find((g) => g.attrs["data-repo"] === "Kept Main");
    assert(kept && !hasClass(kept, "pm-archived") && Number(kept.attrs.opacity || 1) === 1, "live planet should not be dimmed");
    return "Forked Giant excluded; Old Archive carries .pm-archived at opacity 0.6; Kept Main unchanged";
  });

  record("no package.json — falls back to topics and languages", () => {
    const built = renderSample("nopkg");
    assertAllGuards(built, "nopkg");
    const one = built.projects.find((p) => p.repo === "Topic One");
    const two = built.projects.find((p) => p.repo === "Topic Two");
    assert(one && two && one.hasPackage === false && two.hasPackage === false, "fixture should have no package.json");
    assert(one.techs.includes("Next.js") && one.techs.includes("MongoDB") && one.techs.includes("TypeScript"),
      `Topic One fallback techs were ${one.techs.join(", ")}`);
    assert(two.techs.includes("Next.js") && two.techs.includes("Firebase") && two.techs.includes("TypeScript"),
      `Topic Two fallback techs were ${two.techs.join(", ")}`);
    assert(built.hubs.some((h) => h.tech === "Next.js"), "Next.js topic should become a shared hub");
    return `Topic One: ${one.techs.join(", ")}; Topic Two: ${two.techs.join(", ")}; Next.js and TypeScript hubs from fallback`;
  });

  record("12 unique dependencies — 4 moons plus +8", () => {
    const built = renderSample("moons");
    assertAllGuards(built, "moons");
    const p = built.projects[0];
    assert(p.moons.length === 4, `expected 4 moons, found ${p.moons.length}`);
    assert(p.extraMoons === 8, `expected +8 overflow, found +${p.extraMoons}`);
    const moonEls = findAll(parseTree(built.svg), (el) => el.name === "circle" && hasClass(el, "pm-moon"));
    assert(moonEls.length === 4, `SVG has ${moonEls.length} moon circles, expected 4`);
    assert(built.svg.includes(">+8<"), "missing +8 overflow label");
    assert(p.techs.length === 12, `expected 12 unique techs, found ${p.techs.length}`);
    assert(p.moons.length + p.extraMoons === 12, "moons + overflow should account for all 12 technologies");
    return "Moon Collector: 4 moon circles + '+8' label (12 single-project technologies)";
  });

  record("reduced motion — fully still map", () => {
    const built = renderSample("real");
    const detail = guardReducedMotion(built);
    const css = extractCss(built.svg);
    const parsed = parseCss(css);
    const animatedClasses = new Set();
    walkRules(parsed, (node, media) => {
      if (node.type === "rule" && hasAnimation(node.body) && !(media && /prefers-reduced-motion/.test(media))) {
        for (const part of node.selector.split(",")) for (const c of selectorClasses(part)) animatedClasses.add(c);
      }
    });
    assert(animatedClasses.size > 0, "expected animation rules");
    for (const cls of animatedClasses) assert(cls.startsWith("pm-"), `animated class ${cls} is outside pm-`);
    return `${detail}; ${animatedClasses.size} animated classes all match [class*="pm-"] { animation: none }`;
  });

  record("determinism — two builds are byte-identical", () => {
    const a = renderSample("real"), b = renderSample("real");
    assert(a.svg === b.svg, "two runs differ");
    return `two builds match byte for byte (${Buffer.byteLength(a.svg, "utf8")} bytes)`;
  });

  record("guards catch dishonest or unsafe mutations", () => {
    const built = renderSample("real");
    const badHonesty = { ...built, svg: built.svg.replace("size = code size", "size = stars") };
    const h = runGuards(badHonesty).find((r) => r.name === "honesty");
    assert(h && !h.ok, "honesty guard did not reject a stars caption in code mode");
    const badText = { ...built, svg: built.svg.replace("Employee Management", "Employee Management <animate/>") };
    const a = runGuards(badText).find((r) => r.name === "animation allowlist");
    assert(a && !a.ok, "animation allowlist did not reject an <animate> element");
    const badLabel = { ...built, svg: built.svg.replace('x="24" y="34"', 'x="8" y="34"') };
    const l = runGuards(badLabel).find((r) => r.name === "labels fit and overlap");
    assert(l && !l.ok, "label guard did not reject a label outside x 24..736");
    return "mutations for stars caption, <animate> and out-of-bounds text are rejected";
  });

  for (const r of results) {
    console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name} — ${r.detail}`);
  }
  const failed = results.filter((r) => !r.ok);
  if (failed.length) {
    console.error(`${failed.length} test(s) failed`);
    process.exitCode = 1;
  } else {
    console.log(`\n${results.length} tests passed`);
  }
}

async function main() {
  if (ARGS.test) {
    runTests();
    return;
  }
  try {
    const built = ARGS.sample
      ? renderSample(ARGS.sample)
      : await (async () => {
        const live = await loadLive();
        return buildArtifact(live.raw, live.avatar, live.login);
      })();
    const guards = runGuards(built);
    const failed = guards.filter((g) => !g.ok);
    if (failed.length) {
      for (const g of failed) console.error(`FAIL  ${g.name} — ${g.detail}`);
      console.error(`${failed.length} guard(s) failed — nothing written`);
      process.exitCode = 1;
      return;
    }
    mkdirSync(dirname(OUT_PATH), { recursive: true });
    writeFileSync(OUT_PATH, built.svg);
    const legendEl = findFirst(parseTree(built.svg), (el) => el.name === "text" && hasClass(el, "pm-legend"));
    console.log(`built ${OUT_PATH} (${Buffer.byteLength(built.svg, "utf8")} bytes, ${W}x${H}, ${built.projects.length} projects, ${built.hubs.length} hubs, ${built.edges.length} edges)${ARGS.sample ? ` [sample:${ARGS.sample}]` : ""}`);
    for (const g of guards) console.log(`PASS  ${g.name} — ${g.detail}`);
    if (legendEl && built.projects.length === 0) console.log("note: No public projects yet");
  } catch (error) {
    console.error(`FAIL  build — ${error.message}`);
    process.exitCode = 1;
  }
}

export { buildProjects, buildGeometry, buildArtifact, runGuards, guardReducedMotion, guardAnimationAllowlist, guardHonesty, parseTree, parseCss, extractCss };

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
