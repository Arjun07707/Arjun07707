#!/usr/bin/env node
/**
 * Builds assets/hero-galaxy.svg: a cinematic developer galaxy made from the
 * baked universe artwork in assets-src/universe/ and live repository activity.
 *
 * Usage:
 *   node scripts/build-universe.mjs            live GitHub data
 *   node scripts/build-universe.mjs --sample   deterministic sample data
 *
 * The script exits before writing if any API request fails or if the layout
 * cannot be made collision-free, so the last good SVG stays live.
 */

import { readFileSync, writeFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

const W = 1200;
const H = 420;
const RX = 20; // card corner radius
const CX = 810;
const CY = 198;
const STAR_CORE = 22;
const TEXT_RIGHT = 435;
const MARGIN_X = 18;
const MARGIN_Y = 16;
const LABEL_GAP = 8;
const LABEL_HALF_H = 18;
const ORBIT_DURATION = 90;
const ORBIT_STEPS = 72;
const SEARCH_SAMPLES = 180;
const SIZE_LIMIT = 400 * 1024;

const OUTPUT = fileURLToPath(new URL("../assets/hero-galaxy.svg", import.meta.url));
const ART = fileURLToPath(new URL("../assets-src/universe/", import.meta.url));
const LOGIN = process.env.UNIVERSE_LOGIN || process.env.GITHUB_LOGIN || "Arjun07707";
const TOKEN = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || "";
const SAMPLE = process.argv.includes("--sample");

const C = {
  bg: "#05070D",
  bgLift: "#101A2E",
  border: "#202C40",
  ink: "#F5F7FF",
  muted: "#9BA8BD",
  dim: "#68758A",
  blue: "#3984FF",
  cyan: "#42D9FF",
  violet: "#9270FF",
  gold: "#FFC857",
  goldBright: "#FFE3A3",
};

const FONT_SANS =
  "'Segoe UI', -apple-system, BlinkMacSystemFont, 'Helvetica Neue', Arial, sans-serif";

// The three repositories from the plan, in orbit order (inner -> outer).
const PLANETS = [
  {
    repo: "employee_management",
    texture: "ocean",
    radius: 22,
    rotation: 24,
    rim: C.blue,
    ring: false,
    orbit: { name: "inner", rx: 108, ry: 58, tilt: -8, scaleMin: 0.88, scaleMax: 1.12 },
  },
  {
    repo: "AI-Claims-Ace",
    texture: "gas",
    radius: 26,
    rotation: 18,
    rim: C.cyan,
    ring: true,
    orbit: { name: "middle", rx: 142, ry: 78, tilt: 6, scaleMin: 0.85, scaleMax: 1.15 },
  },
  {
    repo: "InsurEase",
    texture: "rocky",
    radius: 18,
    rotation: 30,
    rim: C.violet,
    ring: false,
    orbit: { name: "outer", rx: 172, ry: 82, tilt: -14, scaleMin: 0.82, scaleMax: 1.18 },
  },
];

const SAMPLE_DATA = {
  employee_management: { language: "TypeScript", commits: 16, hoursSinceCommit: 5 },
  "AI-Claims-Ace": { language: "TypeScript", commits: 7, hoursSinceCommit: 360 },
  InsurEase: { language: "TypeScript", commits: 6, hoursSinceCommit: 720 },
};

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

function hash(value) {
  let h = 2166136261;
  for (const ch of String(value)) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function dataUri(name) {
  const bytes = readFileSync(`${ART}${name}.webp`);
  return `data:image/webp;base64,${bytes.toString("base64")}`;
}

function formatAge(hours) {
  if (!Number.isFinite(hours) || hours <= 0) return "<1h";
  if (hours < 1) return "<1h";
  if (hours < 24) return `${Math.round(hours)}h`;
  return `${Math.round(hours / 24)}d`;
}

function detailFor(planet, entry) {
  const commits = Math.max(0, Math.round(Number(entry.commits) || 0));
  const noun = commits === 1 ? "commit" : "commits";
  return `${entry.language} · ${nf.format(commits)} ${noun} · ${formatAge(entry.hoursSinceCommit)}`;
}

function labelMetrics(planet, entry) {
  const name = planet.repo;
  const detail = detailFor(planet, entry);
  // Conservative text widths for the 16px / 12px label stack. The system
  // sans fallback is never narrower than the measured Segoe UI advances.
  const nameWidth = name.length * 9.2 + 8;
  const detailWidth = detail.length * 5.6 + 10;
  return {
    name,
    detail,
    width: Math.max(nameWidth, detailWidth),
    halfW: Math.max(nameWidth, detailWidth) / 2,
    halfH: LABEL_HALF_H,
  };
}

function activity(entry) {
  const commits = Math.max(0, Number(entry.commits) || 0);
  const level = Math.min(1, commits / 20);
  return {
    level,
    atmosphere: 0.25 + 0.6 * level,
    halo: 0.1 + 0.45 * level,
    particles: Math.round(level * 10),
    fresh: entry.hoursSinceCommit <= 48,
  };
}

function orbitState(planet, entry, theta) {
  const o = planet.orbit;
  const tilt = (o.tilt * Math.PI) / 180;
  const ex = o.rx * Math.cos(theta);
  const ey = o.ry * Math.sin(theta);
  const x = ex * Math.cos(tilt) - ey * Math.sin(tilt);
  const y = ex * Math.sin(tilt) + ey * Math.cos(tilt);
  const yMax = Math.sqrt(
    (o.rx * Math.sin(tilt)) ** 2 + (o.ry * Math.cos(tilt)) ** 2,
  );
  const depth = yMax > 0 ? Math.max(-1, Math.min(1, y / yMax)) : 0;
  const scale = o.scaleMin + (o.scaleMax - o.scaleMin) * ((depth + 1) / 2);

  const posX = CX + x;
  const posY = CY + y;
  const len = Math.hypot(x, y) || 1;
  const ux = x / len;
  const uy = y / len;

  const ringRx = planet.ring ? planet.radius * 1.55 : 0;
  const clearBase = planet.ring ? ringRx : planet.radius;
  const clear = clearBase * scale;
  const metrics = planet.metrics;
  const support = Math.abs(ux) * metrics.halfW + Math.abs(uy) * metrics.halfH;
  const distance = clear + LABEL_GAP + support;

  return {
    x: posX,
    y: posY,
    scale,
    clear,
    ux,
    uy,
    label: {
      x: posX + ux * distance,
      y: posY + uy * distance,
      halfW: metrics.halfW,
      halfH: metrics.halfH,
    },
  };
}

function rectBox(label) {
  return {
    x0: label.x - label.halfW,
    x1: label.x + label.halfW,
    y0: label.y - label.halfH,
    y1: label.y + label.halfH,
  };
}

function boxesOverlap(a, b, pad = 4) {
  return !(
    a.x1 + pad < b.x0 ||
    b.x1 + pad < a.x0 ||
    a.y1 + pad < b.y0 ||
    b.y1 + pad < a.y0
  );
}

function rectCircleOverlap(box, cx, cy, r) {
  const nx = Math.max(box.x0, Math.min(cx, box.x1));
  const ny = Math.max(box.y0, Math.min(cy, box.y1));
  return (nx - cx) ** 2 + (ny - cy) ** 2 < r * r;
}

function layoutIsValid(planets, phases) {
  const N = SEARCH_SAMPLES;
  for (let k = 0; k < N; k += 1) {
    const t = k / N;
    const states = planets.map((planet, i) =>
      orbitState(planet, planet.entry, phases[i] + t * Math.PI * 2),
    );

    for (let i = 0; i < states.length; i += 1) {
      const s = states[i];
      const box = rectBox(s.label);

      if (
        box.x0 < MARGIN_X ||
        box.x1 > W - MARGIN_X ||
        box.y0 < MARGIN_Y ||
        box.y1 > H - MARGIN_Y ||
        box.x0 < TEXT_RIGHT
      ) {
        return false;
      }

      // Labels never cross the central star or its immediate corona.
      if (rectCircleOverlap(box, CX, CY, STAR_CORE + 6)) return false;

      // Planets keep clear of the central star.
      if (Math.hypot(s.x - CX, s.y - CY) < STAR_CORE + s.clear + 2) return false;

      for (let j = i + 1; j < states.length; j += 1) {
        const other = states[j];
        const otherBox = rectBox(other.label);

        if (boxesOverlap(box, otherBox, 4)) return false;
        if (Math.hypot(s.x - other.x, s.y - other.y) < s.clear + other.clear + 4) {
          return false;
        }
        if (rectCircleOverlap(box, other.x, other.y, other.clear + 2)) return false;
        if (rectCircleOverlap(otherBox, s.x, s.y, s.clear + 2)) return false;
      }
    }
  }
  return true;
}

function orbitBoundsValid(planet, pad = 0) {
  for (let k = 0; k < 360; k += 1) {
    const theta = (k / 360) * Math.PI * 2;
    const s = orbitState(planet, planet.entry, theta);
    const box = rectBox(s.label);
    if (
      box.x0 < TEXT_RIGHT + pad ||
      box.x1 > W - MARGIN_X - pad ||
      box.y0 < MARGIN_Y + pad ||
      box.y1 > H - MARGIN_Y - pad
    ) {
      return false;
    }
  }
  return true;
}

// The plan asks for resizing the orbits when the labels need more room. Shrink
// only the axis that is out of bounds, keeping the planet radii untouched.
function fitOrbits(planets) {
  for (const planet of planets) {
    let guard = 0;
    while (guard < 120 && !orbitBoundsValid(planet, 1)) {
      let horizontal = false;
      let vertical = false;
      for (let k = 0; k < 120; k += 1) {
        const theta = (k / 120) * Math.PI * 2;
        const s = orbitState(planet, planet.entry, theta);
        const box = rectBox(s.label);
        if (box.x0 < TEXT_RIGHT + 1 || box.x1 > W - MARGIN_X - 1) horizontal = true;
        if (box.y0 < MARGIN_Y + 1 || box.y1 > H - MARGIN_Y - 1) vertical = true;
      }
      if (horizontal) planet.orbit.rx *= 0.98;
      if (vertical) planet.orbit.ry *= 0.98;
      if (!horizontal && !vertical) break;
      guard += 1;
    }
    if (!orbitBoundsValid(planet, 0)) {
      throw new Error(`${planet.repo} labels cannot fit inside the card even after resizing its orbit`);
    }
  }
}

function choosePhases(planets) {
  const offsets = [0];
  for (let d = 5; d <= 60; d += 5) offsets.push(d, -d);
  const starts = [210, 240, 270, 180, 300, 150, 330, 120, 90, 30, 60, 0];

  for (const start of starts) {
    for (const d1 of offsets) {
      for (const d2 of offsets) {
        const degrees = [start, start + 120 + d1, start + 240 + d2];
        const phases = degrees.map((deg) => ((deg % 360) + 360) % 360);
        const radians = phases.map((deg) => (deg * Math.PI) / 180);
        if (layoutIsValid(planets, radians)) return { degrees: phases, radians };
      }
    }
  }
  throw new Error("could not find a collision-free starting position for the planets");
}

async function api(path) {
  const headers = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "cinematic-universe-builder",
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

async function fetchEntry(planet) {
  const slug = `${encodeURIComponent(LOGIN)}/${encodeURIComponent(planet.repo)}`;
  const [languages, commits] = await Promise.all([
    api(`/repos/${slug}/languages`),
    api(`/repos/${slug}/commits?per_page=1`),
  ]);

  const top = Object.entries(languages.payload || {})
    .filter(([, bytes]) => Number(bytes) > 0)
    .sort((a, b) => b[1] - a[1])[0];
  const language = top?.[0] || "Other";

  const list = Array.isArray(commits.payload) ? commits.payload : [];
  if (list.length === 0) throw new Error(`${planet.repo} has no commits`);
  const first = list[0];
  const committerDate = first.commit?.committer?.date || first.commit?.author?.date;
  const when = Date.parse(committerDate);
  if (!Number.isFinite(when)) throw new Error(`${planet.repo} has no usable commit date`);

  const total = countFromLink(commits.headers.get("link"), list.length);
  return {
    language,
    commits: Math.max(0, total),
    hoursSinceCommit: Math.max(0, (Date.now() - when) / 3600000),
  };
}

async function loadData() {
  if (SAMPLE) {
    return Object.fromEntries(
      PLANETS.map((planet) => [planet.repo, { ...SAMPLE_DATA[planet.repo] }]),
    );
  }
  const entries = await Promise.all(PLANETS.map((planet) => fetchEntry(planet)));
  return Object.fromEntries(PLANETS.map((planet, i) => [planet.repo, entries[i]]));
}

function unwrapAngles(samples) {
  const result = [];
  let prev = null;
  for (const sample of samples) {
    let angle = sample;
    if (prev !== null) {
      while (angle - prev > 180) angle -= 360;
      while (angle - prev < -180) angle += 360;
    }
    result.push(angle);
    prev = angle;
  }
  return result;
}

function percent(k, total) {
  return `${((k / total) * 100).toFixed(3)}%`;
}

function moverKeyframes(planet, phase) {
  const lines = [];
  for (let k = 0; k <= ORBIT_STEPS; k += 1) {
    const theta = phase + (k / ORBIT_STEPS) * Math.PI * 2;
    const s = orbitState(planet, planet.entry, theta);
    lines.push(
      `${percent(k, ORBIT_STEPS)} { transform: translate(${s.x.toFixed(2)}px, ${s.y.toFixed(2)}px) scale(${s.scale.toFixed(4)}); }`,
    );
  }
  return lines.join("\n      ");
}

function labelKeyframes(planet, phase) {
  const lines = [];
  for (let k = 0; k <= ORBIT_STEPS; k += 1) {
    const theta = phase + (k / ORBIT_STEPS) * Math.PI * 2;
    const s = orbitState(planet, planet.entry, theta);
    lines.push(
      `${percent(k, ORBIT_STEPS)} { transform: translate(${s.label.x.toFixed(2)}px, ${s.label.y.toFixed(2)}px); }`,
    );
  }
  return lines.join("\n      ");
}

function lightingKeyframes(planet, phase) {
  const raw = [];
  for (let k = 0; k <= ORBIT_STEPS; k += 1) {
    const theta = phase + (k / ORBIT_STEPS) * Math.PI * 2;
    const s = orbitState(planet, planet.entry, theta);
    const dx = s.x - CX;
    const dy = s.y - CY;
    const toSun = (Math.atan2(-dy, -dx) * 180) / Math.PI;
    raw.push(toSun - 180);
  }
  const angles = unwrapAngles(raw);
  return angles
    .map(
      (angle, k) =>
        `${percent(k, ORBIT_STEPS)} { transform: rotate(${angle.toFixed(2)}deg); }`,
    )
    .join("\n      ");
}

function starMarkup() {
  const palette = [C.ink, "#CFE0FF", C.goldBright, "#C9B5FF"];
  const out = [];
  for (let i = 0; i < 180 && out.length < 62; i += 1) {
    const hx = hash(`universe-star:${i}:x`);
    const hy = hash(`universe-star:${i}:y`);
    const x = 14 + (hx % (W - 28));
    const y = 12 + (hy % (H - 24));
    if (x < TEXT_RIGHT + 8 && y > 68 && y < 388) continue;
    if (Math.hypot(x - CX, y - CY) < 78) continue;

    const hs = hash(`universe-star:${i}:size`);
    const ho = hash(`universe-star:${i}:opacity`);
    const hd = hash(`universe-star:${i}:duration`);
    const ht = hash(`universe-star:${i}:delay`);
    const hc = hash(`universe-star:${i}:color`);
    const r = 0.45 + ((hs % 100) / 100) * 0.95;
    const opacity = 0.3 + ((ho % 100) / 100) * 0.62;
    const duration = 7 + (hd % 6);
    const delay = -((ht % 100) / 100) * duration;
    const fill = palette[hc % palette.length];
    out.push(
      `<circle class="star" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(2)}" fill="${fill}" opacity="${opacity.toFixed(2)}" style="--star-duration:${duration}s;--star-delay:${delay.toFixed(2)}s"/>`,
    );
  }
  return out.join("\n    ");
}

function particlesMarkup(planet, index, count) {
  if (count <= 0) return "";
  const dots = [];
  for (let j = 0; j < count; j += 1) {
    const angle = (j / count) * Math.PI * 2 + (hash(`${planet.repo}:particle:${j}`) % 100) / 100;
    const radius =
      planet.radius * (1.12 + ((hash(`${planet.repo}:radius:${j}`) % 100) / 100) * 0.2);
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    const size = 0.7 + ((hash(`${planet.repo}:size:${j}`) % 100) / 100) * 0.65;
    const color = j % 3 === 0 ? C.goldBright : planet.rim;
    dots.push(
      `<circle cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" r="${size.toFixed(2)}" fill="${color}" opacity="0.82"/>`,
    );
  }
  return `<g class="particles particles-${index}" transform="rotate(0)">${dots.join("")}</g>`;
}

function planetMarkup(planet, index, phase, textureSize = 256) {
  const { radius, rim, ring, rotation } = planet;
  const act = planet.activity;
  const tile = radius * 4;
  const scale = tile / textureSize;
  const ringRx = radius * 1.55;
  const ringRy = ringRx * 0.32;

  const ringBack = ring
    ? `<g transform="rotate(-18)">
        <ellipse cx="0" cy="0" rx="${ringRx.toFixed(2)}" ry="${ringRy.toFixed(2)}" fill="none" stroke="url(#ring-grad)" stroke-width="3" opacity="0.55"/>
        <ellipse cx="0" cy="0" rx="${(ringRx * 0.82).toFixed(2)}" ry="${(ringRy * 0.82).toFixed(2)}" fill="none" stroke="${C.muted}" stroke-width="0.8" opacity="0.28"/>
      </g>`
    : "";

  const ringFront = ring
    ? `<g transform="rotate(-18)">
        <path d="M ${(-ringRx).toFixed(2)},0 A ${ringRx.toFixed(2)},${ringRy.toFixed(2)} 0 0,0 ${ringRx.toFixed(2)},0" fill="none" stroke="url(#ring-grad)" stroke-width="3.4" stroke-linecap="round"/>
        <path d="M ${(-ringRx * 0.82).toFixed(2)},0 A ${(ringRx * 0.82).toFixed(2)},${(ringRy * 0.82).toFixed(2)} 0 0,0 ${(ringRx * 0.82).toFixed(2)},0" fill="none" stroke="${C.muted}" stroke-width="0.85" opacity="0.36"/>
      </g>`
    : "";

  const start = orbitState(planet, planet.entry, phase);
  const startLight =
    (Math.atan2(-(start.y - CY), -(start.x - CX)) * 180) / Math.PI - 180;

  return `<g class="planet-mover planet-mover-${index}" transform="translate(${start.x.toFixed(2)} ${start.y.toFixed(2)}) scale(${start.scale.toFixed(4)})">
    <circle r="${(radius * 2.25).toFixed(2)}" fill="url(#halo-${index})" opacity="${act.halo.toFixed(3)}"/>
    ${ringBack}
    <g clip-path="url(#planet-clip-${index})">
      <g class="surface surface-${index}" transform="translate(0)">
        <use href="#tex-${planet.texture}" transform="translate(${(-tile / 2).toFixed(2)} ${(-radius).toFixed(2)}) scale(${scale.toFixed(5)})"/>
        <use href="#tex-${planet.texture}" transform="translate(${(tile / 2).toFixed(2)} ${(-radius).toFixed(2)}) scale(${scale.toFixed(5)})"/>
      </g>
    </g>
    <circle r="${radius}" fill="url(#shade-${index})"/>
    <g class="lighting lighting-${index}" transform="rotate(${startLight.toFixed(2)})">
      <circle r="${radius}" fill="url(#night-${index})"/>
      <ellipse cx="${(-radius * 0.42).toFixed(2)}" cy="${(-radius * 0.34).toFixed(2)}" rx="${(radius * 0.27).toFixed(2)}" ry="${(radius * 0.17).toFixed(2)}" fill="#FFFFFF" opacity="0.15"/>
    </g>
    <circle r="${(radius + 0.5).toFixed(2)}" fill="none" stroke="${rim}" stroke-opacity="${act.atmosphere.toFixed(3)}" stroke-width="1.6"/>
    ${ringFront}
    ${particlesMarkup(planet, index, act.particles)}
  </g>`;
}

function labelMarkup(planet, index, phase) {
  const start = orbitState(planet, planet.entry, phase);
  const { name, detail } = planet.metrics;
  return `<g class="label-group label-${index}" transform="translate(${start.label.x.toFixed(2)} ${start.label.y.toFixed(2)})">
    <text class="label-name-shadow" x="1" y="0" text-anchor="middle">${esc(name)}</text>
    <text class="label-name" x="0" y="-1" text-anchor="middle">${esc(name)}</text>
    <text class="label-detail-shadow" x="1" y="15" text-anchor="middle">${esc(detail)}</text>
    <text class="label-detail" x="0" y="14" text-anchor="middle">${esc(detail)}</text>
  </g>`;
}

function shootingStarMarkup(planet, freshIndex) {
  if (!planet) return "";
  const h = hash(`shoot:${planet.repo}:${freshIndex}`);
  const startX = 520 + (h % 80);
  const startY = 54 + ((h >>> 8) % 36);
  const endX = startX + 330;
  const endY = startY + 96;
  const dur = 17 + (h % 5);
  const delay = -((h >>> 16) % 100) / 10;
  const color = planet.rim;
  return `<g class="shooting-star" transform="translate(${startX} ${startY})" opacity="0" style="--shoot-duration:${dur}s;--shoot-delay:${delay}s">
    <g transform="rotate(16)">
      <line x1="-58" y1="0" x2="0" y2="0" stroke="url(#shoot-tail-${freshIndex})" stroke-width="2" stroke-linecap="round"/>
      <circle r="5" fill="${color}" opacity="0.35"/>
      <circle r="2.3" fill="${C.goldBright}"/>
    </g>
  </g>`;
}

function buildSvg(planets, phases, textures, skyUri) {
  const title = `Subhamita Adhikari - cinematic developer galaxy`;
  const description =
    `An animated galaxy where each planet is a GitHub repository: ` +
    planets
      .map((planet) => `${planet.repo} (${planet.metrics.detail})`)
      .join(", ") +
    `. Planet texture, lighting and particles reflect each project's activity.`;

  const ringBase = PLANETS.find((p) => p.ring);
  const ringRx = ringBase ? ringBase.radius * 1.55 : 40;

  const defsGradients = planets
    .map(
      (planet, i) => `<radialGradient id="halo-${i}" cx="50%" cy="50%" r="50%">
      <stop offset="0" stop-color="${planet.rim}" stop-opacity="0.9"/>
      <stop offset="0.45" stop-color="${planet.rim}" stop-opacity="0.36"/>
      <stop offset="1" stop-color="${planet.rim}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="shade-${i}" cx="50%" cy="50%" r="50%">
      <stop offset="0" stop-color="#000000" stop-opacity="0"/>
      <stop offset="0.58" stop-color="#000000" stop-opacity="0"/>
      <stop offset="0.86" stop-color="#000000" stop-opacity="0.42"/>
      <stop offset="1" stop-color="#000000" stop-opacity="0.8"/>
    </radialGradient>
    <linearGradient id="night-${i}" x1="0%" y1="50%" x2="100%" y2="50%">
      <stop offset="0" stop-color="#05070D" stop-opacity="0"/>
      <stop offset="0.38" stop-color="#05070D" stop-opacity="0"/>
      <stop offset="0.7" stop-color="#05070D" stop-opacity="0.46"/>
      <stop offset="1" stop-color="#03050A" stop-opacity="0.86"/>
    </linearGradient>
    <clipPath id="planet-clip-${i}"><circle cx="0" cy="0" r="${planet.radius}"/></clipPath>`,
    )
    .join("\n    ");

  const textureDefs = Object.entries(textures)
    .map(
      ([key, tex]) =>
        `<image id="tex-${key}" width="${tex.w}" height="${tex.h}" href="${tex.uri}"/>`,
    )
    .join("\n    ");

  const planetActivity = planets.map((planet) => planet.activity);
  const freshIndex = planetActivity.reduce(
    (best, act, i) =>
      act.fresh &&
      (best < 0 || planets[i].entry.hoursSinceCommit < planets[best].entry.hoursSinceCommit)
        ? i
        : best,
    -1,
  );

  const orbitLines = planets
    .map(
      (planet, i) =>
        `<ellipse cx="${CX}" cy="${CY}" rx="${planet.orbit.rx}" ry="${planet.orbit.ry}" transform="rotate(${planet.orbit.tilt} ${CX} ${CY})" fill="none" stroke="${C.muted}" stroke-opacity="${(0.26 - i * 0.04).toFixed(2)}" stroke-width="1" stroke-dasharray="2 7"/>`,
    )
    .join("\n    ");

  const keyframes = planets
    .map(
      (planet, i) => `@keyframes mover-${i} {
      ${moverKeyframes(planet, phases.radians[i])}
    }
    @keyframes label-${i} {
      ${labelKeyframes(planet, phases.radians[i])}
    }
    @keyframes lighting-${i} {
      ${lightingKeyframes(planet, phases.radians[i])}
    }
    @keyframes surface-${i} {
      from { transform: translateX(0px); }
      to { transform: translateX(-${(planet.radius * 4).toFixed(2)}px); }
    }`,
    )
    .join("\n    ");

  const moverRules = planets
    .map(
      (planet, i) => `.planet-mover-${i} { animation: mover-${i} ${ORBIT_DURATION}s linear infinite; }
    .label-${i} { animation: label-${i} ${ORBIT_DURATION}s linear infinite; }
    .lighting-${i} { animation: lighting-${i} ${ORBIT_DURATION}s linear infinite; }
    .surface-${i} { animation: surface-${i} ${planet.rotation}s linear infinite; }
    .particles-${i} { animation: particleSpin ${16 + i * 4}s linear infinite; }`,
    )
    .join("\n    ");

  const planetVisuals = planets
    .map((planet, i) => planetMarkup(planet, i, phases.radians[i], textures[planet.texture].w))
    .join("\n  ");

  const labels = planets
    .map((planet, i) => labelMarkup(planet, i, phases.radians[i]))
    .join("\n  ");

  const shootPlanet = freshIndex >= 0 ? planets[freshIndex] : null;
  const shootRim = shootPlanet ? shootPlanet.rim : C.gold;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="universe-title universe-desc">
  <title id="universe-title">${esc(title)}</title>
  <desc id="universe-desc">${esc(description)}</desc>
  <defs>
    <clipPath id="card-clip"><rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="${RX}"/></clipPath>
    <radialGradient id="star-glow" cx="50%" cy="50%" r="50%">
      <stop offset="0" stop-color="${C.gold}" stop-opacity="0.42"/>
      <stop offset="0.35" stop-color="${C.gold}" stop-opacity="0.17"/>
      <stop offset="1" stop-color="${C.gold}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="star-halo" cx="50%" cy="50%" r="50%">
      <stop offset="0" stop-color="${C.goldBright}" stop-opacity="0.95"/>
      <stop offset="0.45" stop-color="${C.gold}" stop-opacity="0.55"/>
      <stop offset="1" stop-color="${C.gold}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="star-core" cx="42%" cy="38%" r="62%">
      <stop offset="0" stop-color="#FFFFFF"/>
      <stop offset="0.42" stop-color="#FFF1C4"/>
      <stop offset="1" stop-color="${C.gold}"/>
    </radialGradient>
    <linearGradient id="ring-grad" x1="${(-ringRx).toFixed(2)}" y1="0" x2="${ringRx.toFixed(2)}" y2="0" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="${C.muted}" stop-opacity="0.12"/>
      <stop offset="0.28" stop-color="${C.cyan}" stop-opacity="0.72"/>
      <stop offset="0.52" stop-color="${C.gold}" stop-opacity="0.62"/>
      <stop offset="0.78" stop-color="${C.violet}" stop-opacity="0.72"/>
      <stop offset="1" stop-color="${C.muted}" stop-opacity="0.12"/>
    </linearGradient>
    <linearGradient id="shoot-tail-${freshIndex}" x1="-58" y1="0" x2="0" y2="0" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="${shootRim}" stop-opacity="0"/>
      <stop offset="0.7" stop-color="${shootRim}" stop-opacity="0.4"/>
      <stop offset="1" stop-color="${C.goldBright}" stop-opacity="0.95"/>
    </linearGradient>
    ${defsGradients}
    ${textureDefs}
    <style>
    svg { font-family: ${FONT_SANS}; }
    .tag { font-size: 12px; font-weight: 600; fill: ${C.cyan}; letter-spacing: 3px; }
    .h1 { font-size: 58px; font-weight: 700; fill: ${C.ink}; letter-spacing: 1px; }
    .tagline { font-size: 21px; font-weight: 400; fill: ${C.muted}; letter-spacing: 0.3px; }
    .intro { font-size: 15px; font-weight: 400; fill: ${C.dim}; letter-spacing: 0.4px; }
    .legend { font-size: 12px; font-weight: 400; fill: ${C.dim}; }
    .label-name { font-size: 16px; font-weight: 600; fill: #FFFFFF; }
    .label-name-shadow { font-size: 16px; font-weight: 600; fill: #000000; opacity: 0.25; }
    .label-detail { font-size: 12px; font-weight: 400; fill: ${C.ink}; opacity: 0.88; }
    .label-detail-shadow { font-size: 12px; font-weight: 400; fill: #000000; opacity: 0.25; }
    .star { animation: starTwinkle var(--star-duration, 8s) ease-in-out infinite; animation-delay: var(--star-delay, 0s); }
    .sky-drift { animation: skyDrift 64s ease-in-out infinite alternate; }
    .star-breathe { animation: starBreathe 8s ease-in-out infinite; transform-origin: 0 0; transform-box: view-box; }
    .planet-mover, .label-group, .lighting, .particles { transform-origin: 0 0; transform-box: view-box; }
    ${moverRules}
    @keyframes starTwinkle { 0%, 100% { opacity: 0.3; } 50% { opacity: 0.95; } }
    @keyframes skyDrift { from { transform: translate(0px, 0px); } to { transform: translate(-10px, -3px); } }
    @keyframes starBreathe { 0%, 100% { transform: scale(1); opacity: 0.94; } 50% { transform: scale(1.06); opacity: 1; } }
    @keyframes particleSpin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
    .shooting-star { animation: shootStar var(--shoot-duration, 18s) linear infinite; animation-delay: var(--shoot-delay, 0s); }
    @keyframes shootStar {
      0% { transform: translate(520px, 70px); opacity: 0; }
      2% { transform: translate(548px, 78px); opacity: 0; }
      4% { transform: translate(584px, 90px); opacity: 0.92; }
      11% { transform: translate(760px, 140px); opacity: 0.92; }
      15% { transform: translate(860px, 172px); opacity: 0; }
      100% { transform: translate(860px, 172px); opacity: 0; }
    }
    ${keyframes}
    @media (prefers-reduced-motion: reduce) {
      svg *, svg { animation: none !important; }
      .shooting-star { opacity: 0 !important; }
    }
    </style>
  </defs>
  <g clip-path="url(#card-clip)">
    <rect x="0" y="0" width="${W}" height="${H}" fill="${C.bg}"/>
    <g class="sky-drift" transform="translate(0)">
      <image href="${esc(skyUri)}" x="-12" y="-4.2" width="${W + 24}" height="${((W + 24) * 420) / 1200}" preserveAspectRatio="none"/>
    </g>
    <g class="stars">
    ${starMarkup()}
    </g>
    <g class="orbits">
    ${orbitLines}
    </g>
    <g transform="translate(${CX} ${CY})">
      <g class="star-breathe" transform="scale(1)">
        <circle r="76" fill="url(#star-glow)"/>
        <circle r="34" fill="none" stroke="${C.gold}" stroke-opacity="0.24" stroke-width="1.4" stroke-dasharray="2 5"/>
        <circle r="27" fill="url(#star-halo)"/>
        <circle r="16" fill="url(#star-core)"/>
        <path d="M -40,0 L 40,0 M 0,-40 L 0,40" stroke="${C.goldBright}" stroke-opacity="0.28" stroke-width="1"/>
      </g>
    </g>
    <g class="planets">
  ${planetVisuals}
    </g>
    ${shootingStarMarkup(shootPlanet, freshIndex)}
    <g class="labels">
  ${labels}
    </g>
    <g class="copy">
      <text class="tag" x="64" y="96">PORTFOLIO / 2026</text>
      <text class="h1" x="64" y="170">SUBHAMITA</text>
      <text class="h1" x="64" y="230">ADHIKARI</text>
      <text class="tagline" x="64" y="266">Beyond the Code. Into the Cosmos.</text>
      <text class="intro" x="64" y="322">AI/ML · Full-stack · Interface design</text>
      <text class="legend" x="64" y="364">Each planet is a repository. Light marks activity.</text>
    </g>
  </g>
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="${RX}" fill="none" stroke="${C.border}"/>
</svg>
`;
}

try {
  const data = await loadData();
  for (const planet of PLANETS) {
    planet.entry = data[planet.repo];
    planet.metrics = labelMetrics(planet, planet.entry);
    planet.activity = activity(planet.entry);
  }

  fitOrbits(PLANETS);
  const phases = choosePhases(PLANETS);
  const textures = {
    ocean: { uri: dataUri("ocean"), w: 256, h: 128 },
    gas: { uri: dataUri("gas"), w: 256, h: 128 },
    rocky: { uri: dataUri("rocky"), w: 256, h: 128 },
  };
  const skyUri = dataUri("sky");
  const svg = buildSvg(PLANETS, phases, textures, skyUri);

  const bytes = Buffer.byteLength(svg, "utf8");
  if (bytes > SIZE_LIMIT) {
    throw new Error(`generated SVG is ${(bytes / 1024).toFixed(1)} KB (limit 400 KB)`);
  }

  writeFileSync(OUTPUT, svg, "utf8");
  const sizeKb = (statSync(OUTPUT).size / 1024).toFixed(1);
  console.log(
    `universe: wrote assets/hero-galaxy.svg (${sizeKb} KB, ${SAMPLE ? "sample" : "live"} data, phases ${phases.degrees.map((d) => `${d.toFixed(0)}deg`).join(" / ")})`,
  );
  for (const planet of PLANETS) {
    console.log(
      `  ${planet.repo}: ${planet.metrics.detail} | level ${planet.activity.level.toFixed(2)}, rim ${planet.activity.atmosphere.toFixed(2)}, halo ${planet.activity.halo.toFixed(2)}, particles ${planet.activity.particles}${planet.activity.fresh ? ", fresh" : ""}`,
    );
  }
} catch (error) {
  console.error(`universe: ${error.message}`);
  process.exitCode = 1;
}
