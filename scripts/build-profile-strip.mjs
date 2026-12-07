#!/usr/bin/env node
/**
 * Builds the self-hosted profile strip:
 *   assets/profile-strip.svg (followers, profile views, GitHub status, 760x112)
 *
 * Usage:
 *   node scripts/build-profile-strip.mjs
 *   node scripts/build-profile-strip.mjs --sample[=normal|zero|one|many|huge|no-status|long-status|limited|no-views|zero-views|expired]
 *   node scripts/build-profile-strip.mjs --test
 *
 * Route B: set COUNTER_URL to the worker base URL or its /count endpoint.
 * Without a reachable counter the views tile is hidden and the strip re-centres.
 * Route A: set SHOW_VIEWS=false and add the hosted badge in the README.
 *
 * Public data only. If the GitHub API fails, the script exits before writing,
 * so the last good SVG stays live.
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
const COUNTER_URL = (process.env.COUNTER_URL || "").trim();
const SHOW_VIEWS = process.env.SHOW_VIEWS !== "false";
const STATUS_TEXT = (process.env.STATUS_TEXT || "").trim();
const NEBULA = process.env.NEBULA !== "false";

const W = 760;
const H = 112;
const GAP = 20;
const TILE_H = 112;
const TILE_PAD = 20;
const LABEL_Y = 34;
const NUMBER_Y = 86;
const TILE_W = { followers: 200, views: 200, status: 320 };

const COLORS = {
  bg0: "#0A0F1C",
  bg1: "#101827",
  border: "#202C40",
  title: "#5B9BFF",
  text: "#F5F7FF",
  label: "#9BA8BD",
  cyan: "#42D9FF",
  violet: "#9270FF",
  amber: "#F5A623",
  star: "#F5F7FF",
  nebulaBlue: "#3984FF",
};

const TYPE = {
  label: 14,
  number: 30,
  status: 15,
  footnote: 14,
  plus: 14,
  floor: 14,
};

const FONT_STACK = "-apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";
const PLACEHOLDER = "No status set";

const TEXT_STYLES = {
  label: { size: TYPE.label, weight: 600, color: COLORS.label, spacing: 1.4, className: "ps-label" },
  number: { size: TYPE.number, weight: 700, color: COLORS.text, spacing: 0, className: "ps-number" },
  status: { size: TYPE.status, weight: 500, color: COLORS.text, spacing: 0, className: "ps-status" },
  placeholder: { size: TYPE.status, weight: 500, color: COLORS.label, spacing: 0, className: "ps-placeholder" },
  footnote: { size: TYPE.footnote, weight: 500, color: COLORS.label, spacing: 0, className: "ps-footnote" },
  plus: { size: TYPE.plus, weight: 600, color: COLORS.label, spacing: 0, className: "ps-plus" },
};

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

function textWidth(text, size, letterSpacing = 0, weight = 400) {
  const chars = [...String(text)].length;
  const factor = weight >= 700 ? 0.6 : weight >= 600 ? 0.58 : 0.56;
  return chars * size * factor + Math.max(0, chars - 1) * letterSpacing;
}

function textBox(text, x, y, size, anchor = "start", letterSpacing = 0, weight = 400) {
  const width = textWidth(text, size, letterSpacing, weight);
  const left = anchor === "middle" ? x - width / 2 : anchor === "end" ? x - width : x;
  return { x: left, y: y - size * 0.8, w: width, h: size };
}

function addText(layout, styleName, text, x, y, anchor = "start") {
  const style = TEXT_STYLES[styleName];
  layout.push({ text: String(text), ...style, box: textBox(text, x, y, style.size, anchor, style.spacing, style.weight) });
  const anchorAttr = anchor === "start" ? "" : ` text-anchor="${anchor}"`;
  const spacingAttr = style.spacing ? ` letter-spacing="${f(style.spacing)}"` : "";
  return `<text class="${style.className}" x="${f(x)}" y="${f(y)}"${anchorAttr}${spacingAttr}>${esc(text)}</text>`;
}

function checkTextLayout(layout, container, label) {
  for (const item of layout) {
    const box = item.box;
    if (item.size < TYPE.floor) throw new Error(`${label}: "${item.text}" is below the 14px floor`);
    if (String(item.color).toLowerCase() === "#68758a") {
      throw new Error(`${label}: "${item.text}" uses the forbidden dim text colour`);
    }
    if (
      box.x < container.x - 0.5 ||
      box.y < container.y - 0.5 ||
      box.x + box.w > container.x + container.w + 0.5 ||
      box.y + box.h > container.y + container.h + 0.5
    ) {
      throw new Error(
        `${label}: "${item.text}" overflows its card ` +
          `(${f(box.x)}, ${f(box.y)}, ${f(box.w)}, ${f(box.h)})`,
      );
    }
  }

  for (let first = 0; first < layout.length; first += 1) {
    for (let second = first + 1; second < layout.length; second += 1) {
      const a = layout[first].box;
      const b = layout[second].box;
      if (a.x < b.x + b.w - 0.5 && a.x + a.w > b.x + 0.5 && a.y < b.y + b.h - 0.5 && a.y + a.h > b.y + 0.5) {
        throw new Error(`${label}: "${layout[first].text}" overlaps "${layout[second].text}"`);
      }
    }
  }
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

function checkContrast(layout, label) {
  for (const item of layout) {
    const ratio = Math.min(contrastRatio(item.color, COLORS.bg0), contrastRatio(item.color, COLORS.bg1));
    if (ratio < 4.5) throw new Error(`${label}: "${item.text}" has contrast ${ratio.toFixed(2)}:1`);
  }
}

function pointInBox(x, y, box) {
  return x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h;
}

function box(x, y, w, h) {
  return { x, y, w, h };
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

function wrapStatus(text, maxChars = 25, maxLines = 2) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const lines = [];
  let rest = clean;

  for (let line = 0; line < maxLines && rest; line += 1) {
    const last = line === maxLines - 1;
    if (rest.length <= maxChars) {
      lines.push(rest);
      rest = "";
      break;
    }

    let cut = rest.slice(0, maxChars + 1);
    let breakAt = cut.lastIndexOf(" ");
    if (breakAt < Math.floor(maxChars * 0.5)) breakAt = maxChars;
    let piece = rest.slice(0, breakAt).trimEnd();
    rest = rest.slice(breakAt).trimStart();

    if (last && (rest || clean.length > maxChars * maxLines)) {
      piece = `${piece.slice(0, maxChars - 1).trimEnd()}\u2026`;
    }
    lines.push(piece);
  }

  return lines;
}

function resolveStatus(status, nowIso, fallback) {
  const message = String(status?.message || "").trim();
  const expiresAt = status?.expiresAt ? Date.parse(status.expiresAt) : NaN;
  const expired = Number.isFinite(expiresAt) && expiresAt <= Date.parse(nowIso);
  if (!status || !message || expired) {
    const placeholder = fallback || PLACEHOLDER;
    return { message: placeholder, full: placeholder, limited: false, placeholder: true, expired };
  }
  return {
    message,
    full: message,
    limited: Boolean(status.indicatesLimitedAvailability),
    placeholder: false,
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
      "User-Agent": "Arjun07707-profile-strip",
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

async function readCounter(url, quiet = false) {
  try {
    const endpoint = /\/count\/?$/.test(url) ? url : `${url.replace(/\/+$/, "")}/count`;
    const response = await fetch(endpoint, {
      headers: { "Cache-Control": "no-cache", "User-Agent": "Arjun07707-profile-strip" },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error(`counter returned ${response.status}`);
    const body = await response.json();
    const count = Number(typeof body === "object" && body !== null ? body.count : body);
    if (!Number.isFinite(count) || count < 0) throw new Error("counter did not return a count");
    return Math.round(count);
  } catch (error) {
    if (!quiet) console.warn(`profile strip: views hidden (${error.message})`);
    return null;
  }
}

async function fetchViews() {
  if (!SHOW_VIEWS || !COUNTER_URL) return null;
  return readCounter(COUNTER_URL);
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

function nebulaEllipse(cx, cy, rx, ry, id) {
  return NEBULA ? `<ellipse cx="${f(cx)}" cy="${f(cy)}" rx="${f(rx)}" ry="${f(ry)}" fill="url(#${id})"/>` : "";
}

function starfield(seed, x0, y0, width, height, boxes = []) {
  const random = mulberry32(hash(seed));
  const points = [];
  let index = 0;

  for (let count = 0; count < 15; count += 1) {
    let placed = null;
    for (let attempt = 0; attempt < 200 && !placed; attempt += 1) {
      const x = x0 + 8 + random() * (width - 16);
      const y = y0 + 8 + random() * (height - 16);
      if (!boxes.some((box) => pointInBox(x, y, box))) placed = { x, y };
    }
    if (!placed) continue;
    const radius = 0.35 + random() * 1.1;
    const opacity = 0.18 + random() * 0.6;
    points.push(
      `<circle class="ps-star ps-twinkle-${index % 3}" cx="${f(placed.x)}" cy="${f(placed.y)}" r="${f(radius)}" fill="${COLORS.star}" fill-opacity="${f(opacity)}"/>`,
    );
    index += 1;
  }

  return points.join("\n      ");
}

function followerMedallion(cx, cy, radius, count, layout) {
  const shown = Math.min(Math.max(0, Number(count) || 0), 12);
  const stars = Array.from({ length: shown }, (_, index) => {
    const angle = -Math.PI / 2 + (index / shown) * Math.PI * 2;
    return `<circle class="ps-follower-star" cx="${f(cx + Math.cos(angle) * radius)}" cy="${f(cy + Math.sin(angle) * radius)}" r="2.6" fill="${COLORS.cyan}" fill-opacity="0.95"/>`;
  }).join("\n        ");

  const plusX = cx + radius * 0.72;
  const plusY = cy + radius * 0.72;
  const plus =
    count > 12
      ? `<circle cx="${f(plusX)}" cy="${f(plusY)}" r="8" fill="${COLORS.bg0}" stroke="${COLORS.border}" stroke-width="1"/>
      ${addText(layout, "plus", "+", plusX, plusY + 4.5, "middle")}`
      : "";

  return `<g>
        <animateTransform attributeName="transform" type="rotate" from="0 ${f(cx)} ${f(cy)}" to="360 ${f(cx)} ${f(cy)}" dur="60s" repeatCount="indefinite"/>
        <circle cx="${f(cx)}" cy="${f(cy)}" r="${f(radius)}" fill="none" stroke="${COLORS.title}" stroke-width="1.3" stroke-dasharray="2 4" opacity="0.55"/>
        ${stars}
      </g>
      ${plus}`;
}

function radarMedallion(cx, cy, radius) {
  const rings = [radius, radius * 0.66, radius * 0.33]
    .map(
      (ring) =>
        `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(ring)}" fill="none" stroke="${COLORS.title}" stroke-width="1" opacity="0.38"/>`,
    )
    .join("\n      ");
  const spokes = [0, 60, 120]
    .map((degrees) => {
      const angle = (degrees * Math.PI) / 180;
      const dx = Math.cos(angle) * radius;
      const dy = Math.sin(angle) * radius;
      return `<line x1="${f(cx - dx)}" y1="${f(cy - dy)}" x2="${f(cx + dx)}" y2="${f(cy + dy)}" stroke="${COLORS.title}" stroke-width="0.8" opacity="0.28"/>`;
    })
    .join("\n      ");
  const wedgeAngle = Math.PI / 6;
  const wedgeX = cx + radius * Math.cos(wedgeAngle);
  const wedgeY = cy + radius * Math.sin(wedgeAngle);
  const sweep = `<g>
        <animateTransform attributeName="transform" type="rotate" from="0 ${f(cx)} ${f(cy)}" to="360 ${f(cx)} ${f(cy)}" dur="8s" repeatCount="indefinite"/>
        <path d="M${f(cx)},${f(cy)} L${f(cx + radius)},${f(cy)} A${f(radius)},${f(radius)} 0 0 1 ${f(wedgeX)},${f(wedgeY)} Z" fill="url(#ps-sweep)" opacity="0.55"/>
        <line x1="${f(cx)}" y1="${f(cy)}" x2="${f(cx + radius)}" y2="${f(cy)}" stroke="${COLORS.cyan}" stroke-width="1.6" stroke-linecap="round" opacity="0.85"/>
        <circle cx="${f(cx + radius)}" cy="${f(cy)}" r="2.2" fill="${COLORS.cyan}" fill-opacity="0.95"/>
      </g>`;

  return `${rings}
      ${spokes}
      ${sweep}
      <circle cx="${f(cx)}" cy="${f(cy)}" r="2.2" fill="${COLORS.cyan}" fill-opacity="0.9"/>`;
}

function statusDot(x, y, color) {
  return `<circle cx="${f(x)}" cy="${f(y)}" r="11" fill="${color}" fill-opacity="0.12"/>
      <circle cx="${f(x)}" cy="${f(y)}" r="6" fill="${color}"/>
      <circle cx="${f(x)}" cy="${f(y)}" r="6" fill="none" stroke="${color}" stroke-width="1.4" opacity="0.6">
        <animate attributeName="r" values="6;18" dur="3s" repeatCount="indefinite"/>
        <animate attributeName="opacity" values="0.6;0" dur="3s" repeatCount="indefinite"/>
      </circle>`;
}

function gradientDefs() {
  const nebula = NEBULA
    ? `<radialGradient id="ps-nebula-blue" cx="50%" cy="50%" r="50%">
        <stop offset="0" stop-color="${COLORS.nebulaBlue}" stop-opacity="0.2"/>
        <stop offset="1" stop-color="${COLORS.nebulaBlue}" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="ps-nebula-violet" cx="50%" cy="50%" r="50%">
        <stop offset="0" stop-color="${COLORS.violet}" stop-opacity="0.18"/>
        <stop offset="1" stop-color="${COLORS.violet}" stop-opacity="0"/>
      </radialGradient>`
    : "";

  return `<linearGradient id="ps-bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${COLORS.bg0}"/>
      <stop offset="1" stop-color="${COLORS.bg1}"/>
    </linearGradient>
    <linearGradient id="ps-sweep" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="${COLORS.cyan}" stop-opacity="0.45"/>
      <stop offset="1" stop-color="${COLORS.cyan}" stop-opacity="0"/>
    </linearGradient>
    ${nebula}`;
}

function styleBlock() {
  return `<style>
    .ps-text { font-family: ${FONT_STACK}; }
    .ps-label { font-size: ${TYPE.label}px; font-weight: 600; letter-spacing: 1.4px; fill: ${COLORS.label}; }
    .ps-number { font-size: ${TYPE.number}px; font-weight: 700; fill: ${COLORS.text}; font-variant-numeric: tabular-nums; }
    .ps-status { font-size: ${TYPE.status}px; font-weight: 500; fill: ${COLORS.text}; }
    .ps-placeholder { font-size: ${TYPE.status}px; font-weight: 500; fill: ${COLORS.label}; }
    .ps-footnote { font-size: ${TYPE.footnote}px; font-weight: 500; fill: ${COLORS.label}; }
    .ps-plus { font-size: ${TYPE.plus}px; font-weight: 600; fill: ${COLORS.label}; }
    .ps-follower-star { animation: ps-orbit-twinkle 6s ease-in-out infinite alternate; }
    .ps-twinkle-0 { animation: ps-twinkle-a 7s ease-in-out infinite alternate; }
    .ps-twinkle-1 { animation: ps-twinkle-b 8.5s ease-in-out infinite alternate; }
    .ps-twinkle-2 { animation: ps-twinkle-c 10s ease-in-out infinite alternate; }
    @keyframes ps-orbit-twinkle { from { fill-opacity: 0.68; } to { fill-opacity: 1; } }
    @keyframes ps-twinkle-a { from { fill-opacity: 0.12; } to { fill-opacity: 0.72; } }
    @keyframes ps-twinkle-b { from { fill-opacity: 0.5; } to { fill-opacity: 0.14; } }
    @keyframes ps-twinkle-c { from { fill-opacity: 0.2; } to { fill-opacity: 0.62; } }
  </style>`;
}

function tileGroup(tile) {
  const clip = `ps-clip-${tile.index}`;
  const delay = f(tile.index * 0.35);
  const nebula =
    tile.accent === "violet"
      ? nebulaEllipse(tile.x + 32, 100, 110, 70, "ps-nebula-violet")
      : nebulaEllipse(tile.x + tile.width - 28, 18, 105, 76, "ps-nebula-blue");
  const stars = starfield(tile.seed, tile.x, 0, tile.width, H, tile.boxes);

  return `<g class="ps-tile" opacity="1">
      <animate attributeName="opacity" values="0.85;1" dur="0.45s" begin="${delay}s" fill="freeze"/>
      <g clip-path="url(#${clip})">
        <rect x="${f(tile.x + 0.5)}" y="0.5" width="${f(tile.width - 1)}" height="${H - 1}" rx="12" fill="url(#ps-bg)"/>
        ${nebula}
        ${stars}
        ${tile.content}
      </g>
      <rect x="${f(tile.x + 0.5)}" y="0.5" width="${f(tile.width - 1)}" height="${H - 1}" rx="12" fill="none" stroke="${COLORS.border}" stroke-width="1"/>
    </g>`;
}

function buildProfileStrip(data) {
  const showViews = viewsVisible(data);
  const status = resolveStatus(data.status, data.now || new Date().toISOString(), STATUS_TEXT);
  const widths = showViews
    ? [TILE_W.followers, TILE_W.views, TILE_W.status]
    : [TILE_W.followers, TILE_W.status];
  const total = widths.reduce((sum, width) => sum + width, 0) + GAP * (widths.length - 1);
  const positions = [];
  let cursor = (W - total) / 2;
  for (const width of widths) {
    positions.push(cursor);
    cursor += width + GAP;
  }

  const followerX = positions[0];
  const followerTexts = [];
  const followerMedallionSvg = followerMedallion(followerX + 164, 70, 26, data.followers, followerTexts);
  const followerLabel = addText(followerTexts, "label", "FOLLOWERS", followerX + TILE_PAD, LABEL_Y);
  const followerNumber = addText(
    followerTexts,
    "number",
    formatCount(data.followers),
    followerX + TILE_PAD,
    NUMBER_Y,
  );
  const followerBoxes = followerTexts.map((item) => item.box);
  checkTextLayout(followerTexts, box(followerX + 6, 4, TILE_W.followers - 12, H - 8), "followers tile");
  checkContrast(followerTexts, "followers tile");

  const tiles = [
    {
      index: 0,
      x: followerX,
      width: TILE_W.followers,
      seed: `${data.login}-followers`,
      accent: "blue",
      boxes: followerBoxes,
      content: `${followerLabel}
      ${followerNumber}
      ${followerMedallionSvg}`,
    },
  ];

  if (showViews) {
    const viewsX = positions[1];
    const viewsTexts = [];
    const radar = radarMedallion(viewsX + 164, 70, 26);
    const viewsLabel = addText(viewsTexts, "label", "PROFILE VIEWS", viewsX + TILE_PAD, LABEL_Y);
    const viewsNumber = addText(viewsTexts, "number", formatCount(data.views), viewsX + TILE_PAD, NUMBER_Y);
    const viewsBoxes = viewsTexts.map((item) => item.box);
    checkTextLayout(viewsTexts, box(viewsX + 6, 4, TILE_W.views - 12, H - 8), "views tile");
    checkContrast(viewsTexts, "views tile");
    tiles.push({
      index: 1,
      x: viewsX,
      width: TILE_W.views,
      seed: `${data.login}-views`,
      accent: "violet",
      boxes: viewsBoxes,
      content: `${viewsLabel}
      ${viewsNumber}
      ${radar}`,
    });
  }

  const statusX = positions[positions.length - 1];
  const statusTexts = [];
  const lines = wrapStatus(status.message, 25, 2);
  const footnote = status.limited ? "Limited availability" : "";
  const lineYs = lines.length > 1 ? [66, 86] : footnote ? [76] : [82];
  const dotX = statusX + 32;
  const dotY = lineYs[0] - 5;
  const messageX = statusX + 52;
  const dotColor = status.limited ? COLORS.amber : status.placeholder ? COLORS.label : COLORS.cyan;

  const statusLabel = addText(statusTexts, "label", "STATUS", statusX + TILE_PAD, LABEL_Y);
  const statusLines = lines
    .map((line, index) =>
      addText(statusTexts, status.placeholder ? "placeholder" : "status", line, messageX, lineYs[index]),
    )
    .join("\n      ");
  const statusFootnote = footnote
    ? addText(statusTexts, "footnote", footnote, messageX, 104)
    : "";
  const statusBoxes = [
    ...statusTexts.map((item) => item.box),
    box(statusX + 20, dotY - 12, 24, 24),
  ];
  checkTextLayout(statusTexts, box(statusX + 6, 4, TILE_W.status - 12, H - 8), "status tile");
  checkContrast(statusTexts, "status tile");

  tiles.push({
    index: showViews ? 2 : 1,
    x: statusX,
    width: TILE_W.status,
    seed: `${data.login}-status`,
    accent: "violet",
    boxes: statusBoxes,
    content: `${statusDot(dotX, dotY, dotColor)}
      ${statusLabel}
      ${statusLines}
      ${statusFootnote}`,
  });

  const clips = tiles
    .map(
      (tile) =>
        `<clipPath id="ps-clip-${tile.index}"><rect x="${f(tile.x + 0.5)}" y="0.5" width="${f(tile.width - 1)}" height="${H - 1}" rx="12"/></clipPath>`,
    )
    .join("\n    ");

  const name = data.name || data.login;
  const fullStatus = `${status.full}${status.limited ? " (limited availability)" : ""}`;
  const descriptionParts = [
    `${nf.format(data.followers)} ${data.followers === 1 ? "follower" : "followers"}`,
  ];
  if (showViews) {
    descriptionParts.push(
      `${nf.format(data.views)} profile ${data.views === 1 ? "view" : "views"} (approximate)`,
    );
  }
  descriptionParts.push(`GitHub status: ${fullStatus}`);
  const title = `Profile strip for ${name}`;
  const description = `${descriptionParts.join("; ")}.`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="ps-title ps-desc">
<title id="ps-title">${esc(title)}</title>
<desc id="ps-desc">${esc(description)}</desc>
<defs>
  ${gradientDefs()}
  ${clips}
  ${styleBlock()}
</defs>
<g class="ps-text">
  ${tiles.map((tile) => tileGroup(tile)).join("\n  ")}
</g>
</svg>
`.replace(/[ \t]+$/gm, "");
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

function validateSvg(svg) {
  const problems = [];
  checkXmlStructure(svg);
  if (/NaN|undefined|Infinity/.test(svg)) problems.push("non-finite value");
  if (/<script|foreignObject|<filter|mix-blend-mode|<image|@import/i.test(svg)) {
    problems.push("unsupported feature");
  }
  if (/id="(?!ps-)/.test(svg) || /class="(?!ps-)/.test(svg)) {
    problems.push("unprefixed id or class");
  }
  if (Buffer.byteLength(svg, "utf8") > 40 * 1024) {
    problems.push("over 40 KB");
  }

  for (const match of svg.matchAll(/<(animate|animateTransform)\b([^>]*)>/g)) {
    const attrs = match[2];
    const keyTimesValue = (attrs.match(/keyTimes="([^"]*)"/) || [])[1];
    const values = (attrs.match(/values="([^"]*)"/) || [])[1];
    const duration = (attrs.match(/dur="([^"]*)"/) || [])[1];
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
    const svg = buildProfileStrip(data);
    validateSvg(svg);
    return svg;
  };
  const count = (svg, pattern) => (svg.match(pattern) || []).length;

  await record("0 followers", () => {
    const data = makeSample("zero", now);
    const svg = build(data);
    assertTest(data.followers === 0, "sample followers should be 0");
    assertTest(count(svg, /class="ps-follower-star/g) === 0, "empty orbit should have no stars");
    assertTest(svg.includes(">0</text>"), "missing the 0 number");
    return "empty orbit and 0";
  });

  await record("1 follower", () => {
    const data = makeSample("one", now);
    const svg = build(data);
    assertTest(count(svg, /class="ps-follower-star/g) === 1, "expected one follower star");
    assertTest(svg.includes("1 follower;"), "expected the singular follower description");
    return "one star";
  });

  await record("15 followers", () => {
    const data = makeSample("many", now);
    const svg = build(data);
    assertTest(count(svg, /class="ps-follower-star/g) === 12, "expected 12 follower stars");
    assertTest(svg.includes('class="ps-plus"'), "expected a plus marker");
    return "12 stars plus +";
  });

  await record("12,345 followers", () => {
    const data = makeSample("huge", now);
    const svg = build(data);
    assertTest(svg.includes(">12.3K</text>"), "expected 12.3K");
    return "12.3K";
  });

  await record("status null", () => {
    const data = makeSample("no-status", now);
    const svg = build(data);
    assertTest(svg.includes(">No status set</text>"), "expected the placeholder");
    return "placeholder";
  });

  await record("status over 50 characters", () => {
    const data = makeSample("long-status", now);
    const svg = build(data);
    const lines = count(svg, /class="ps-status"/g);
    assertTest(lines === 2, `expected 2 status lines, got ${lines}`);
    assertTest(svg.includes("\u2026"), "expected an ellipsis");
    return "two lines with ellipsis";
  });

  await record("limited availability", () => {
    const data = makeSample("limited", now);
    const svg = build(data);
    assertTest(svg.includes(">Limited availability</text>"), "expected the footnote");
    assertTest(svg.includes(COLORS.amber), "expected the amber dot");
    return "amber dot and footnote";
  });

  await record("expired status", () => {
    const data = makeSample("expired", now);
    const svg = build(data);
    assertTest(svg.includes(">No status set</text>"), "expired status should use the placeholder");
    return "placeholder for an expired status";
  });

  await record("counter unreachable", async () => {
    const views = await readCounter("http://127.0.0.1:1/count", true);
    assertTest(views === null, "unreachable counter should return null");
    const svg = build(makeSample("no-views", now));
    assertTest(!svg.includes("PROFILE VIEWS"), "views tile should be hidden");
    assertTest(svg.includes("FOLLOWERS") && svg.includes("STATUS"), "followers and status should remain");
    return "views hidden, strip still builds";
  });

  await record("views visible", () => {
    const data = makeSample("normal", now);
    const svg = build(data);
    assertTest(svg.includes("PROFILE VIEWS"), "expected the views label");
    assertTest(svg.includes(">128</text>"), "expected the view count");
    return "views tile present";
  });

  await record("contrast and type floor", () => {
    const svg = build(makeSample("normal", now));
    const styles = new Map(Object.values(TEXT_STYLES).map((style) => [style.className, style]));
    let minimum = Infinity;
    for (const match of svg.matchAll(/<text class="(ps-[a-z-]+)"[^>]*>/g)) {
      const style = styles.get(match[1]);
      if (!style) continue;
      assertTest(style.size >= TYPE.floor, `${style.className} is below the type floor`);
      minimum = Math.min(
        minimum,
        contrastRatio(style.color, COLORS.bg0),
        contrastRatio(style.color, COLORS.bg1),
      );
    }
    assertTest(minimum >= 4.5, `minimum contrast ${minimum.toFixed(2)}:1`);
    return `minimum ${minimum.toFixed(2)}:1`;
  });

  await record("compact numbers stay short", () => {
    const cases = [
      [0, "0"],
      [15, "15"],
      [999, "999"],
      [1234, "1,234"],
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
      const svg = build(makeSample(mode, now));
      largest = Math.max(largest, Buffer.byteLength(svg, "utf8"));
    }
    assertTest(largest < 40 * 1024, `largest sample is ${largest} bytes`);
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
    console.log(`profile strip: ${file} is unchanged`);
    return false;
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
  console.log(`profile strip: wrote ${file} (${Buffer.byteLength(content, "utf8")} bytes)`);
  return true;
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
  const svg = buildProfileStrip(data);
  validateSvg(svg);
  writeIfChanged(join(OUT_DIR, "profile-strip.svg"), svg);

  const status = resolveStatus(data.status, data.now || new Date().toISOString(), STATUS_TEXT);
  console.log(
    `profile strip: ${nf.format(data.followers)} ${data.followers === 1 ? "follower" : "followers"}, ` +
      `${viewsVisible(data) ? `${nf.format(data.views)} views` : "views hidden"}, ` +
      `status ${status.placeholder ? "placeholder" : status.limited ? "limited" : "set"}` +
      `${sampleMode ? ` (sample: ${sampleMode})` : ""}`,
  );
}

main().catch((error) => {
  console.error(`profile strip: ${error.message}`);
  process.exit(1);
});
