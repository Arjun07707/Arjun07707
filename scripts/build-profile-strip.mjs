#!/usr/bin/env node
/**
 * Builds the three compact galaxy badges shown under the README hero:
 *   assets/badge-views.svg
 *   assets/badge-followers.svg
 *   assets/badge-status.svg
 *
 * Usage:
 *   node scripts/build-profile-strip.mjs
 *   node scripts/build-profile-strip.mjs --sample[=normal|zero|one|many|huge|no-status|long-status|limited|no-views|zero-views|expired]
 *   node scripts/build-profile-strip.mjs --test
 *
 * Views: by default the count comes from the public hits.sh stats endpoint that
 * backs the 1x1 tracking pixel in README.md. Set VIEWS_COUNT_URL (or COUNTER_URL)
 * to a worker base URL or its /count endpoint to use your own counter instead.
 * Without a reachable counter the views badge is skipped and any stale file is removed.
 *
 * Public data only. If the GitHub API fails, the script exits before writing,
 * so the last good badges stay live.
 */

import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const USERNAME =
  process.env.STATS_USERNAME ||
  process.env.GITHUB_LOGIN ||
  process.env.USERNAME ||
  "Arjun07707";
const TOKEN = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || "";
const OUT_DIR = resolve(process.cwd(), flag("--out-dir", "assets"));
const VIEWS_COUNT_URL = (process.env.VIEWS_COUNT_URL || process.env.COUNTER_URL || "").trim();
const DEFAULT_VIEWS_STATS_URL = "https://hits.sh/api/urns/github.com/Arjun07707";
const VIEWS_STATS_URL =
  process.env.VIEWS_STATS_URL && process.env.VIEWS_STATS_URL.trim()
    ? process.env.VIEWS_STATS_URL.trim()
    : VIEWS_COUNT_URL
      ? ""
      : DEFAULT_VIEWS_STATS_URL;
const SHOW_VIEWS = process.env.SHOW_VIEWS !== "false";
const STATUS_TEXT = (process.env.STATUS_TEXT || "").trim();

const BADGE_H = 32;
const RADIUS = 6;
const PAD = 14;
const ICON = 14;
const ICON_GAP = 6;
const LABEL_SIZE = 14;
const VALUE_SIZE = 14;
const LABEL_SPACING = 1.2;
const STATUS_MAX = 26;

const COLORS = {
  bg: "#0A0F1C",
  border: "#202C40",
  label: "#9BA8BD",
  dark: "#05070D",
  star: "#F5F7FF",
  cyan: "#42D9FF",
  blue: "#3984FF",
  violet: "#9270FF",
  amber: "#F5A623",
};

const FONT_STACK = "-apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";
const LINE_Y = 21;
const ICON_CX = PAD + ICON / 2;
const ICON_CY = BADGE_H / 2;

const BADGES = {
  views: {
    key: "views",
    file: "badge-views.svg",
    label: "PROFILE VIEWS",
    title: "Profile views",
    icon: "views",
    gradient: [COLORS.cyan, COLORS.blue],
  },
  followers: {
    key: "followers",
    file: "badge-followers.svg",
    label: "FOLLOWERS",
    title: "Followers",
    icon: "followers",
    gradient: [COLORS.violet, COLORS.blue],
  },
  status: {
    key: "status",
    file: "badge-status.svg",
    label: "STATUS",
    title: "GitHub status",
    icon: "status",
    gradient: [COLORS.blue, COLORS.violet],
  },
};

const ALL_BADGE_FILES = Object.values(BADGES).map((badge) => badge.file);
const ANIMATION_DELAY = { views: -1.2, followers: -2.6, status: -4.1 };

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

function formatCount(value) {
  const number = Math.max(0, Math.round(Number(value) || 0));
  if (number < 10000) return nf.format(number);
  if (number < 1000000) {
    const thousands = number / 1000;
    if (thousands >= 999.95) return `${(number / 1000000).toFixed(1)}M`;
    return `${thousands.toFixed(1)}K`;
  }
  if (number < 1000000000) {
    const millions = number / 1000000;
    if (millions >= 999.95) return `${(number / 1000000000).toFixed(1)}B`;
    return `${millions.toFixed(1)}M`;
  }
  return `${(number / 1000000000).toFixed(1)}B`;
}

/**
 * The plan's sizing rule: characters x 14 x 0.7. textLength then locks the
 * rendered width, so the badge does not depend on whichever font is installed.
 */
function estimateTextWidth(text, size = LABEL_SIZE, letterSpacing = 0) {
  const chars = [...String(text)].length;
  return Math.round((chars * size * 0.7 + Math.max(0, chars - 1) * letterSpacing) * 10) / 10;
}

function statusText(message, maxChars = STATUS_MAX) {
  const clean = String(message || "").replace(/\s+/g, " ").trim();
  if (!clean) return null;
  const visible = clean.toUpperCase();
  const chars = [...visible];
  if (chars.length <= maxChars) return { visible, full: clean, shortened: false };
  const cut = chars.slice(0, maxChars - 1).join("").trimEnd();
  return { visible: `${cut}\u2026`, full: clean, shortened: true };
}

function resolveStatus(status, nowIso, fallback) {
  const raw = String(status?.message || fallback || "").replace(/\s+/g, " ").trim();
  const expiresAt = status?.expiresAt ? Date.parse(status.expiresAt) : NaN;
  const expired = Number.isFinite(expiresAt) && expiresAt <= Date.parse(nowIso);
  if (expired) return null;
  if (!raw) return null;
  return {
    message: raw,
    limited: Boolean(status?.indicatesLimitedAvailability),
    expired: false,
  };
}

function viewsVisible(data) {
  return Boolean(SHOW_VIEWS && data.views !== null && data.views !== undefined);
}

async function graphql(query, variables) {
  const response = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      Authorization: `bearer ${TOKEN}`,
      "Content-Type": "application/json",
      "User-Agent": "Arjun07707-profile-badges",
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

const PROFILE_QUERY = `query($login: String!) {
  user(login: $login) {
    name
    login
    followers { totalCount }
    status { message emoji indicatesLimitedAvailability expiresAt }
  }
}`;

function parseCount(body) {
  const value = typeof body === "object" && body !== null ? (body.count ?? body.total ?? body.value) : body;
  const count = Number(value);
  if (!Number.isFinite(count) || count < 0) throw new Error("counter did not return a count");
  return Math.round(count);
}

async function readJsonCount(endpoint, quiet = false) {
  try {
    const response = await fetch(endpoint, {
      headers: { "Cache-Control": "no-cache", "User-Agent": "Arjun07707-profile-badges" },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error(`counter returned ${response.status}`);
    return parseCount(await response.json());
  } catch (error) {
    if (!quiet) console.warn(`profile badges: views hidden (${error.message})`);
    return null;
  }
}

async function readCounter(url, quiet = false) {
  const endpoint = /\/count\/?$/.test(url) ? url : `${url.replace(/\/+$/, "")}/count`;
  return readJsonCount(endpoint, quiet);
}

async function readStatsCounter(url, quiet = false) {
  return readJsonCount(url, quiet);
}

async function fetchViews() {
  if (!SHOW_VIEWS) return null;
  if (VIEWS_COUNT_URL) return readCounter(VIEWS_COUNT_URL);
  if (VIEWS_STATS_URL) return readStatsCounter(VIEWS_STATS_URL);
  return null;
}

async function fetchLiveData(login) {
  if (!TOKEN) throw new Error("GITHUB_TOKEN is required");
  const data = await graphql(PROFILE_QUERY, { login });
  const user = data?.user;
  if (!user) throw new Error(`user ${login} was not returned`);
  const views = await fetchViews();
  return {
    login: user.login,
    name: user.name || user.login,
    followers: Number(user.followers?.totalCount) || 0,
    status: user.status || null,
    views,
    now: new Date().toISOString(),
  };
}

function makeSample(mode = "normal", now = new Date()) {
  const data = {
    login: "Arjun07707",
    name: "Subhamita Adhikari",
    followers: 4,
    views: 128,
    status: {
      message: "Reading the star's mail",
      indicatesLimitedAvailability: false,
      expiresAt: null,
    },
    now: now.toISOString(),
  };

  if (mode === "zero" || mode === "empty") {
    data.followers = 0;
    data.views = 0;
    data.status = null;
  } else if (mode === "one") {
    data.followers = 1;
  } else if (mode === "many") {
    data.followers = 15;
  } else if (mode === "huge") {
    data.followers = 12345;
    data.views = 987654;
  } else if (mode === "no-status") {
    data.status = null;
  } else if (mode === "long-status") {
    data.status = {
      message: "Shipping small experiments, reading about exoplanets, and learning to keep interfaces calm",
      indicatesLimitedAvailability: false,
      expiresAt: null,
    };
  } else if (mode === "limited") {
    data.status = {
      message: "Deep in exam week, replies may be slow",
      indicatesLimitedAvailability: true,
      expiresAt: null,
    };
  } else if (mode === "no-views") {
    data.views = null;
  } else if (mode === "zero-views") {
    data.views = 0;
  } else if (mode === "expired") {
    data.status = {
      message: "Old status",
      indicatesLimitedAvailability: false,
      expiresAt: "2020-01-01T00:00:00Z",
    };
  }

  return data;
}

function pointInBox(x, y, box) {
  return x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h;
}

function starsFor(seed, labelPillW, labelTextW) {
  const random = mulberry32(hash(`${seed}-stars`));
  const iconBox = { x: PAD - 1, y: 7, w: ICON + 2, h: 18 };
  const textBox = { x: PAD + ICON + ICON_GAP, y: 9, w: labelTextW, h: 16 };
  const slots = [
    { x: 6, y: 7 },
    { x: 7.5, y: 25 },
    { x: labelPillW - 7, y: 7 },
    { x: labelPillW - 9, y: 25 },
    { x: PAD + ICON + ICON_GAP + labelTextW * 0.25, y: 4 },
    { x: PAD + ICON + ICON_GAP + labelTextW * 0.72, y: 28 },
  ];

  return slots
    .map((slot, index) => {
      let placed = null;
      for (let attempt = 0; attempt < 80 && !placed; attempt += 1) {
        const x = clamp(slot.x + (random() - 0.5) * 2.4, 2.4, labelPillW - 2.4);
        const y = clamp(slot.y + (random() - 0.5) * 2, 2.4, BADGE_H - 2.4);
        if (!pointInBox(x, y, iconBox) && !pointInBox(x, y, textBox)) placed = { x, y };
      }
      if (!placed) return "";
      const radius = 0.35 + random() * 0.45;
      const opacity = 0.18 + random() * 0.42;
      return `<circle class="pb-star pb-twinkle-${index % 3}" cx="${f(placed.x)}" cy="${f(placed.y)}" r="${f(radius)}" fill="${COLORS.star}" fill-opacity="${f(opacity)}"/>`;
    })
    .filter(Boolean)
    .join("\n      ");
}

function viewsIcon(delay) {
  return `<g class="pb-icon">
        <circle cx="${f(ICON_CX)}" cy="${f(ICON_CY)}" r="5.5" fill="none" stroke="${COLORS.cyan}" stroke-width="1" opacity="0.55"/>
        <g>
          <animateTransform attributeName="transform" type="rotate" from="0 ${f(ICON_CX)} ${f(ICON_CY)}" to="360 ${f(ICON_CX)} ${f(ICON_CY)}" dur="6s" begin="${delay}s" repeatCount="indefinite"/>
          <circle cx="${f(ICON_CX)}" cy="${f(ICON_CY - 5.5)}" r="1.7" fill="${COLORS.cyan}"/>
        </g>
      </g>`;
}

function followersIcon(delay) {
  const stars = [
    { x: 17, y: 20, r: 1.35, fill: COLORS.violet },
    { x: 21, y: 12.5, r: 1.55, fill: COLORS.cyan },
    { x: 25.5, y: 20.5, r: 1.2, fill: COLORS.star },
  ];
  return `<g class="pb-icon">
        <line x1="${stars[0].x}" y1="${stars[0].y}" x2="${stars[1].x}" y2="${stars[1].y}" stroke="${COLORS.violet}" stroke-width="0.7" opacity="0.3"/>
        <line x1="${stars[1].x}" y1="${stars[1].y}" x2="${stars[2].x}" y2="${stars[2].y}" stroke="${COLORS.blue}" stroke-width="0.7" opacity="0.3"/>
        <line x1="${stars[0].x}" y1="${stars[0].y}" x2="${stars[2].x}" y2="${stars[2].y}" stroke="${COLORS.blue}" stroke-width="0.7" opacity="0.22"/>
        ${stars
          .map(
            (star, index) =>
              `<circle class="pb-star pb-follower-star" style="animation-delay:${f(delay + index * 0.55)}s" cx="${star.x}" cy="${star.y}" r="${star.r}" fill="${star.fill}"/>`,
          )
          .join("\n        ")}
      </g>`;
}

function statusIcon(limited, delay) {
  const color = limited ? COLORS.amber : COLORS.cyan;
  return `<g class="pb-icon">
        <circle cx="${f(ICON_CX)}" cy="${f(ICON_CY)}" r="5" fill="${color}" fill-opacity="0.12"/>
        <circle cx="${f(ICON_CX)}" cy="${f(ICON_CY)}" r="2.6" fill="${color}"/>
        <circle cx="${f(ICON_CX)}" cy="${f(ICON_CY)}" r="2.6" fill="none" stroke="${color}" stroke-width="1.2" opacity="0.7">
          <animate attributeName="r" values="2.6;7" dur="3s" begin="${delay}s" repeatCount="indefinite"/>
          <animate attributeName="opacity" values="0.7;0" dur="3s" begin="${delay}s" repeatCount="indefinite"/>
        </circle>
      </g>`;
}

function badgeIcon(cfg, limited, delay) {
  if (cfg.icon === "views") return viewsIcon(delay);
  if (cfg.icon === "followers") return followersIcon(delay);
  return statusIcon(limited, delay);
}

function styleBlock(delay) {
  return `<style>
    .pb-label, .pb-value { font-family: ${FONT_STACK}; }
    .pb-label { font-size: ${LABEL_SIZE}px; font-weight: 600; letter-spacing: ${LABEL_SPACING}px; fill: ${COLORS.label}; }
    .pb-value { font-size: ${VALUE_SIZE}px; font-weight: 700; fill: ${COLORS.dark}; font-variant-numeric: tabular-nums; }
    .pb-star { animation: pb-twinkle-a 4.2s ease-in-out infinite alternate; animation-delay: ${delay}s; }
    .pb-follower-star { animation-duration: 4s; }
    .pb-twinkle-0 { animation-name: pb-twinkle-a; animation-duration: 3.6s; }
    .pb-twinkle-1 { animation-name: pb-twinkle-b; animation-duration: 4.2s; }
    .pb-twinkle-2 { animation-name: pb-twinkle-c; animation-duration: 4.8s; }
    @keyframes pb-twinkle-a { from { fill-opacity: 0.12; } to { fill-opacity: 0.72; } }
    @keyframes pb-twinkle-b { from { fill-opacity: 0.5; } to { fill-opacity: 0.14; } }
    @keyframes pb-twinkle-c { from { fill-opacity: 0.2; } to { fill-opacity: 0.62; } }
  </style>`;
}

function buildBadge(cfg, value, options = {}) {
  const labelTextW = estimateTextWidth(cfg.label, LABEL_SIZE, LABEL_SPACING);
  const valueTextW = estimateTextWidth(value, VALUE_SIZE);
  const labelPillW = Math.round(PAD * 2 + ICON + ICON_GAP + labelTextW);
  const valuePillW = Math.round(PAD * 2 + valueTextW);
  const width = labelPillW + valuePillW;
  const labelX = PAD + ICON + ICON_GAP;
  const valueX = labelPillW + PAD;
  const stars = starsFor(`${cfg.key}-${value}`, labelPillW, labelTextW);
  const delay = ANIMATION_DELAY[cfg.key] ?? 0;
  const limited = Boolean(options.limited);
  const full = String(options.full || value);
  const title = `${cfg.title}: ${full}`;
  const description =
    cfg.key === "status"
      ? `GitHub status: ${full}${limited ? " (limited availability)" : ""}.`
      : cfg.key === "views"
        ? `Approximate profile views: ${full}.`
        : `GitHub followers: ${full}.`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${BADGE_H}" viewBox="0 0 ${width} ${BADGE_H}" role="img" aria-labelledby="pb-title pb-desc">
<title id="pb-title">${esc(title)}</title>
<desc id="pb-desc">${esc(description)}</desc>
<defs>
  <linearGradient id="pb-value-grad" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="${cfg.gradient[0]}"/>
    <stop offset="1" stop-color="${cfg.gradient[1]}"/>
  </linearGradient>
  <linearGradient id="pb-shine" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#FFFFFF" stop-opacity="0"/>
    <stop offset="0.5" stop-color="#FFFFFF" stop-opacity="0.08"/>
    <stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/>
  </linearGradient>
  <clipPath id="pb-clip"><rect width="${width}" height="${BADGE_H}" rx="${RADIUS}"/></clipPath>
  <clipPath id="pb-value-clip"><rect x="${labelPillW}" width="${valuePillW}" height="${BADGE_H}"/></clipPath>
  ${styleBlock(delay)}
</defs>
<g clip-path="url(#pb-clip)">
  <rect width="${labelPillW}" height="${BADGE_H}" fill="${COLORS.bg}"/>
  <rect x="${labelPillW}" width="${valuePillW}" height="${BADGE_H}" fill="url(#pb-value-grad)"/>
  <g clip-path="url(#pb-value-clip)">
    <g>
      <animateTransform attributeName="transform" type="translate" values="-60 0;${valuePillW + 60} 0" dur="8s" begin="${delay}s" repeatCount="indefinite"/>
      <rect x="${labelPillW}" y="-12" width="22" height="56" fill="url(#pb-shine)" transform="rotate(18 ${labelPillW} 16)"/>
    </g>
  </g>
  ${stars}
  ${badgeIcon(cfg, limited, delay)}
  <text class="pb-label" x="${labelX}" y="${LINE_Y}" textLength="${f(labelTextW)}" lengthAdjust="spacing">${esc(cfg.label)}</text>
  <text class="pb-value" x="${valueX}" y="${LINE_Y}" textLength="${f(valueTextW)}" lengthAdjust="spacing">${esc(value)}</text>
</g>
<rect x="0.5" y="0.5" width="${width - 1}" height="${BADGE_H - 1}" rx="${RADIUS - 0.5}" fill="none" stroke="${COLORS.border}" stroke-width="1"/>
<line x1="${labelPillW}" y1="0" x2="${labelPillW}" y2="${BADGE_H}" stroke="${COLORS.border}" stroke-width="1"/>
</svg>
`.replace(/[ \t]+$/gm, "");
}

function buildBadges(data) {
  const status = resolveStatus(data.status, data.now || new Date().toISOString(), STATUS_TEXT);
  const badges = [];

  if (viewsVisible(data)) {
    badges.push({
      ...BADGES.views,
      svg: buildBadge(BADGES.views, formatCount(data.views), {
        full: nf.format(Math.max(0, Math.round(Number(data.views) || 0))),
      }),
    });
  }

  badges.push({
    ...BADGES.followers,
    svg: buildBadge(BADGES.followers, formatCount(data.followers), {
      full: nf.format(Math.max(0, Math.round(Number(data.followers) || 0))),
    }),
  });

  if (status) {
    const text = statusText(status.message);
    badges.push({
      ...BADGES.status,
      svg: buildBadge(BADGES.status, text.visible, {
        full: text.full,
        limited: status.limited,
      }),
    });
  }

  return { badges, status };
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

function validateSvg(svg, label = "badge") {
  const problems = [];
  checkXmlStructure(svg);
  if (/NaN|undefined|Infinity/.test(svg)) problems.push("non-finite value");
  if (/<script|foreignObject|<filter|mix-blend-mode|<image|@import/i.test(svg)) {
    problems.push("unsupported feature");
  }
  if (/id="(?!pb-)/.test(svg) || /class="(?!pb-)/.test(svg)) {
    problems.push("unprefixed id or class");
  }
  if (Buffer.byteLength(svg, "utf8") > 20 * 1024) {
    problems.push("over 20 KB");
  }

  for (const match of svg.matchAll(/<text\b([^>]*)>/g)) {
    const attrs = match[1];
    if (!/textLength="[0-9.]+"/.test(attrs)) problems.push("missing textLength");
    if (!/lengthAdjust="spacing"/.test(attrs)) problems.push("missing lengthAdjust");
  }

  for (const match of svg.matchAll(/<(animate|animateTransform)\b([^>]*)>/g)) {
    const attrs = match[2];
    const values = (attrs.match(/values="([^"]*)"/) || [])[1];
    const duration = (attrs.match(/dur="([^"]*)"/) || [])[1];
    if (!duration) problems.push("missing dur");
    if (values && values.split(";").some((value) => !value.trim())) problems.push("empty value");
  }

  if (problems.length > 0) {
    throw new Error(`invalid ${label} SVG: ${[...new Set(problems)].join(", ")}`);
  }
  return true;
}

function linearChannel(value) {
  const channel = value / 255;
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

function luminance(hex) {
  const value = hex.replace("#", "");
  const red = linearChannel(Number.parseInt(value.slice(0, 2), 16));
  const green = linearChannel(Number.parseInt(value.slice(2, 4), 16));
  const blue = linearChannel(Number.parseInt(value.slice(4, 6), 16));
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrastRatio(foreground, background) {
  const first = luminance(foreground);
  const second = luminance(background);
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
}

function badgeByKey(badges, key) {
  return badges.find((badge) => badge.key === key);
}

function assertTest(condition, message) {
  if (!condition) throw new Error(message);
}

async function runTests() {
  const results = [];
  const record = async (name, fn) => {
    try {
      const detail = await fn();
      results.push({ name, pass: true, detail });
    } catch (error) {
      results.push({ name, pass: false, detail: error.message });
    }
  };
  const now = new Date();
  const build = (data) => {
    const result = buildBadges(data);
    for (const badge of result.badges) validateSvg(badge.svg, badge.key);
    return result;
  };

  await record("0 followers", () => {
    const data = makeSample("zero", now);
    const { badges } = build(data);
    const badge = badgeByKey(badges, "followers");
    assertTest(data.followers === 0, "sample followers should be 0");
    assertTest(badge.svg.includes(">0</text>"), "missing the 0 value");
    assertTest(!badgeByKey(badges, "status"), "no status badge expected");
    return "0 value, status skipped";
  });

  await record("1 follower", () => {
    const data = makeSample("one", now);
    const { badges } = build(data);
    const badge = badgeByKey(badges, "followers");
    assertTest(badge.svg.includes(">1</text>"), "expected the 1 value");
    assertTest(badge.svg.includes("GitHub followers: 1."), "expected the singular description");
    return "one follower";
  });

  await record("12,345 followers", () => {
    const data = makeSample("huge", now);
    const { badges } = build(data);
    const badge = badgeByKey(badges, "followers");
    assertTest(badge.svg.includes(">12.3K</text>"), "expected 12.3K");
    assertTest(badge.svg.includes("GitHub followers: 12,345."), "expected the full follower count");
    return "12.3K";
  });

  await record("very long status", () => {
    const data = makeSample("long-status", now);
    const { badges } = build(data);
    const badge = badgeByKey(badges, "status");
    assertTest(badge.svg.includes("\u2026"), "expected an ellipsis");
    assertTest(badge.svg.includes(data.status.message), "expected the full status in the description");
    assertTest(/aria-labelledby="pb-title pb-desc"/.test(badge.svg), "expected the title and description");
    return "uppercase, ellipsis, full text in desc";
  });

  await record("amber limited status", () => {
    const data = makeSample("limited", now);
    const { badges } = build(data);
    const badge = badgeByKey(badges, "status");
    assertTest(badge.svg.includes(COLORS.amber), "expected the amber dot");
    assertTest(badge.svg.includes("(limited availability)"), "expected the limited note");
    return "amber dot and limited note";
  });

  await record("missing views", () => {
    const data = makeSample("no-views", now);
    const { badges } = build(data);
    assertTest(!badgeByKey(badges, "views"), "views badge should be skipped");
    assertTest(Boolean(badgeByKey(badges, "followers")), "followers badge should remain");
    assertTest(Boolean(badgeByKey(badges, "status")), "status badge should remain");
    return "views skipped, other badges remain";
  });

  await record("unreachable counter", async () => {
    const views = await readCounter("http://127.0.0.1:1/count", true);
    assertTest(views === null, "unreachable counter should return null");
    return "counter returns null";
  });

  await record("counter JSON shapes", () => {
    const cases = [
      [{ count: 12 }, 12],
      [{ total: 34 }, 34],
      [{ value: 56 }, 56],
      [78, 78],
    ];
    for (const [body, expected] of cases) {
      assertTest(parseCount(body) === expected, `parseCount(${JSON.stringify(body)}) !== ${expected}`);
    }
    return "worker and stats payloads";
  });

  await record("views visible", () => {
    const data = makeSample("normal", now);
    const { badges } = build(data);
    const badge = badgeByKey(badges, "views");
    assertTest(Boolean(badge), "expected a views badge");
    assertTest(badge.svg.includes("PROFILE VIEWS"), "expected the views label");
    assertTest(badge.svg.includes(">128</text>"), "expected the view count");
    return "views badge present";
  });

  await record("compact numbers stay short", () => {
    const cases = [
      [0, "0"],
      [15, "15"],
      [999, "999"],
      [1234, "1,234"],
      [1802, "1,802"],
      [9999, "9,999"],
      [12345, "12.3K"],
      [999999, "1.0M"],
    ];
    for (const [input, expected] of cases) {
      const actual = formatCount(input);
      assertTest(actual === expected, `formatCount(${input}) = ${actual}, expected ${expected}`);
    }
    return "1,234 -> 1,234, 12,345 -> 12.3K";
  });

  await record("contrast pairs", () => {
    let minimum = Math.min(
      contrastRatio(COLORS.label, COLORS.bg),
      contrastRatio(COLORS.dark, COLORS.violet),
      contrastRatio(COLORS.dark, COLORS.blue),
      contrastRatio(COLORS.dark, COLORS.cyan),
    );
    assertTest(minimum >= 4.5, `minimum contrast ${minimum.toFixed(2)}:1`);
    return `minimum ${minimum.toFixed(2)}:1`;
  });

  await record("textLength fits each badge", () => {
    const { badges } = build(makeSample("long-status", now));
    for (const badge of badges) {
      const width = Number((badge.svg.match(/<svg[^>]*width="([0-9.]+)"/) || [])[1]);
      for (const match of badge.svg.matchAll(/<text\b([^>]*)>([^<]*)<\/text>/g)) {
        const attrs = match[1];
        const x = Number((attrs.match(/x="([0-9.]+)"/) || [])[1]);
        const textLength = Number((attrs.match(/textLength="([0-9.]+)"/) || [])[1]);
        assertTest(Number.isFinite(x) && Number.isFinite(textLength), `${badge.key}: unreadable text metrics`);
        assertTest(x >= PAD && x + textLength <= width - PAD + 0.5, `${badge.key}: text outside padding`);
      }
      const bytes = Buffer.byteLength(badge.svg, "utf8");
      assertTest(bytes < 8 * 1024, `${badge.key}: ${bytes} bytes is not a few KB`);
    }
    return "all text fits, all badges under 8 KB";
  });

  await record("expired status is skipped", () => {
    const data = makeSample("expired", now);
    const { badges } = build(data);
    assertTest(!badgeByKey(badges, "status"), "expired status should skip the badge");
    return "status skipped";
  });

  await record("all samples validate", () => {
    const modes = [
      "normal",
      "zero",
      "one",
      "many",
      "huge",
      "no-status",
      "long-status",
      "limited",
      "no-views",
      "zero-views",
      "expired",
    ];
    let largest = 0;
    for (const mode of modes) {
      const { badges } = build(makeSample(mode, now));
      assertTest(badges.length >= 1, `${mode}: no badges were built`);
      for (const badge of badges) largest = Math.max(largest, Buffer.byteLength(badge.svg, "utf8"));
    }
    return `${modes.length} samples, max ${(largest / 1024).toFixed(1)} KB`;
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
    console.log(`profile badges: ${file} is unchanged`);
    return false;
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
  console.log(`profile badges: wrote ${file} (${Buffer.byteLength(content, "utf8")} bytes)`);
  return true;
}

function removeIfExists(file) {
  if (!existsSync(file)) return;
  unlinkSync(file);
  console.log(`profile badges: removed stale ${file}`);
}

function syncBadges(badges, prune) {
  const wanted = new Set(badges.map((badge) => badge.file));
  for (const badge of badges) writeIfChanged(join(OUT_DIR, badge.file), badge.svg);
  if (!prune) return;
  for (const file of ALL_BADGE_FILES) {
    if (!wanted.has(file)) removeIfExists(join(OUT_DIR, file));
  }
}

async function main() {
  if (process.argv.includes("--test")) {
    await runTests();
    return;
  }

  const sampleArg = process.argv.find((arg) => arg === "--sample" || arg.startsWith("--sample="));
  const sampleMode = sampleArg
    ? sampleArg.includes("=")
      ? sampleArg.split("=")[1]
      : "normal"
    : null;
  const data = sampleMode ? makeSample(sampleMode) : await fetchLiveData(USERNAME);
  const { badges, status } = buildBadges(data);

  for (const badge of badges) validateSvg(badge.svg, badge.key);
  syncBadges(badges, !sampleMode);

  console.log(
    `profile badges: ${nf.format(data.followers)} ${data.followers === 1 ? "follower" : "followers"}, ` +
      `${viewsVisible(data) ? `${nf.format(data.views)} views` : "views hidden"}, ` +
      `status ${status ? (status.limited ? "limited" : "set") : "skipped"}` +
      `${sampleMode ? ` (sample: ${sampleMode})` : ""}`,
  );
}

main().catch((error) => {
  console.error(`profile badges: ${error.message}`);
  process.exit(1);
});
