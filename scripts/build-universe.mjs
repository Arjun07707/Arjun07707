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
 * cannot be read, so the last good SVG stays live.
 */

import { readFileSync, writeFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

const W = 1200;
const H = 420;
const RX = 20; // card corner radius
const CX = 815;
const CY = 174;
const ORBIT_STEPS = 120;
const TEXT_RIGHT = 435;
const SIZE_LIMIT = 400 * 1024;

const OUTPUT = fileURLToPath(new URL("../assets/hero-galaxy.svg", import.meta.url));
const ART = fileURLToPath(new URL("../assets-src/universe/", import.meta.url));
const FONTS = fileURLToPath(new URL("../assets-src/fonts/", import.meta.url));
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

const FONT_SANS = "Inter, 'Segoe UI', -apple-system, Arial, sans-serif";

// The three repositories from the plan, in orbit order (inner -> outer).
const PLANETS = [
  {
    repo: "employee_management",
    texture: "ocean",
    radius: 22,
    rotation: 24,
    rim: C.blue,
    ring: false,
    orbit: { rx: 112, ry: 48, tilt: -6, scaleMin: 0.86, scaleMax: 1.1 },
    period: 44,
    phase: 150,
  },
  {
    repo: "AI-Claims-Ace",
    texture: "gas",
    radius: 26,
    rotation: 18,
    rim: C.cyan,
    ring: true,
    orbit: { rx: 214, ry: 88, tilt: -6, scaleMin: 0.84, scaleMax: 1.12 },
    period: 68,
    phase: 20,
  },
  {
    repo: "InsurEase",
    texture: "rocky",
    radius: 18,
    rotation: 30,
    rim: C.violet,
    ring: false,
    orbit: { rx: 318, ry: 126, tilt: -6, scaleMin: 0.82, scaleMax: 1.16 },
    period: 100,
    phase: 245,
  },
];

const SAMPLE_DATA = {
  employee_management: { language: "TypeScript", commits: 16, hoursSinceCommit: 5 },
  "AI-Claims-Ace": { language: "TypeScript", commits: 7, hoursSinceCommit: 360 },
  InsurEase: { language: "TypeScript", commits: 0, total: 12, hoursSinceCommit: 9000 },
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
  // A quiet project shows its lifetime count, which reads better than "0 commits".
  const [count, period] = commits > 0 ? [commits, "/ 30d"] : [entry.total, "total"];
  return `${entry.language} · ${nf.format(count)} commit${count === 1 ? "" : "s"} ${period}`;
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

function orbitState(planet, theta) {
  const o = planet.orbit;
  const tilt = (o.tilt * Math.PI) / 180;
  const ex = o.rx * Math.cos(theta);
  const ey = o.ry * Math.sin(theta);
  return {
    x: CX + ex * Math.cos(tilt) - ey * Math.sin(tilt),
    y: CY + ex * Math.sin(tilt) + ey * Math.cos(tilt),
    scale: o.scaleMin + (o.scaleMax - o.scaleMin) * ((Math.sin(theta) + 1) / 2),
  };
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
  const match = linkHeader?.match(/<[^>]+[?&]page=(\d+)[^>]*>;\s*rel="last"/);
  return match ? Number.parseInt(match[1], 10) : fallback;
}

async function fetchEntry(planet) {
  const slug = `${encodeURIComponent(LOGIN)}/${encodeURIComponent(planet.repo)}`;
  const since = new Date(Date.now() - 30 * 864e5).toISOString();
  const [languages, latest, recent] = await Promise.all([
    api(`/repos/${slug}/languages`),
    api(`/repos/${slug}/commits?per_page=1`),
    api(`/repos/${slug}/commits?per_page=1&since=${since}`),
  ]);

  const top = Object.entries(languages.payload || {}).sort((a, b) => b[1] - a[1])[0];
  const first = latest.payload?.[0];
  const when = Date.parse(first?.commit?.committer?.date || first?.commit?.author?.date);
  if (!Number.isFinite(when)) throw new Error(`${planet.repo} has no usable commit date`);

  return {
    language: top?.[0] || "Other",
    commits: countFromLink(recent.headers.get("link"), recent.payload.length),
    total: countFromLink(latest.headers.get("link"), latest.payload.length),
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
    const s = orbitState(planet, phase + (k / ORBIT_STEPS) * Math.PI * 2);
    lines.push(`${percent(k, ORBIT_STEPS)} { transform: translate(${s.x.toFixed(2)}px, ${s.y.toFixed(2)}px) scale(${s.scale.toFixed(4)}); }`);
  }
  return lines.join("\n      ");
}

// The lower half of an orbit is in front of the star, the upper half behind it.
function depthKeyframes(phase, front) {
  const turn = Math.PI * 2;
  const isFront = (f) => Math.sin(phase + f * turn) >= 0;
  const switches = [0, Math.PI]
    .map((a) => ((((a - phase) % turn) + turn) % turn) / turn)
    .sort((a, b) => a - b);
  const at = (f, sample) => `${(f * 100).toFixed(3)}% { opacity: ${isFront(sample) === front ? 1 : 0}; }`;
  return [at(0, 0.00001), ...switches.map((f) => at(f, f + 0.00001)), at(1, 0.99999)].join(" ");
}

function lightingKeyframes(planet, phase) {
  const raw = [];
  for (let k = 0; k <= ORBIT_STEPS; k += 1) {
    const s = orbitState(planet, phase + (k / ORBIT_STEPS) * Math.PI * 2);
    raw.push((Math.atan2(CY - s.y, CX - s.x) * 180) / Math.PI - 180);
  }
  return unwrapAngles(raw)
    .map((angle, k) => `${percent(k, ORBIT_STEPS)} { transform: rotate(${angle.toFixed(2)}deg); }`)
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

  const start = orbitState(planet, phase);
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

function cardMarkup(planet, index) {
  const x = 452 + index * 246;
  const size = 30 / 128;
  const fresh = planet.activity.fresh
    ? `<circle class="fresh" cx="214" cy="14" r="3.5" fill="${C.goldBright}"/>`
    : "";
  return `<g transform="translate(${x} 340)">
    <rect width="234" height="60" rx="12" fill="#0A1124" fill-opacity="0.72" stroke="${planet.rim}" stroke-opacity="0.45"/>
    <g transform="translate(27 30)">
      <g clip-path="url(#card-planet)"><use href="#tex-${planet.texture}" transform="translate(-30 -15) scale(${size})"/></g>
      <circle r="15" fill="url(#shade-${index})"/>
      <circle r="15.5" fill="none" stroke="${planet.rim}" stroke-width="1.4"/>
    </g>
    <text class="card-name" x="52" y="26">${esc(planet.repo)}</text>
    <text class="card-detail" x="52" y="45">${esc(planet.metrics.detail)}</text>
    ${fresh}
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

function fontFaces() {
  return [400, 600, 700]
    .map((weight) => {
      const data = readFileSync(`${FONTS}Inter-${weight}.woff2`).toString("base64");
      return `@font-face { font-family: "Inter"; font-weight: ${weight}; src: url(data:font/woff2;base64,${data}) format("woff2"); }`;
    })
    .join("\n    ");
}

function buildSvg(planets, textures, skyUri) {
  const radians = planets.map((planet) => (planet.phase * Math.PI) / 180);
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
        `<ellipse cx="${CX}" cy="${CY}" rx="${planet.orbit.rx}" ry="${planet.orbit.ry}" transform="rotate(${planet.orbit.tilt} ${CX} ${CY})" fill="none" stroke="${planet.rim}" stroke-opacity="${(0.34 - i * 0.05).toFixed(2)}" stroke-width="1"/>`,
    )
    .join("\n    ");

  const keyframes = planets
    .map(
      (planet, i) => `@keyframes mover-${i} {
      ${moverKeyframes(planet, radians[i])}
    }
    @keyframes lighting-${i} {
      ${lightingKeyframes(planet, radians[i])}
    }
    @keyframes front-${i} { ${depthKeyframes(radians[i], true)} }
    @keyframes back-${i} { ${depthKeyframes(radians[i], false)} }
    @keyframes surface-${i} {
      from { transform: translateX(0px); }
      to { transform: translateX(-${(planet.radius * 4).toFixed(2)}px); }
    }`,
    )
    .join("\n    ");

  const moverRules = planets
    .map(
      (planet, i) => `.planet-mover-${i} { animation: mover-${i} ${planet.period}s linear infinite; }
    .lighting-${i} { animation: lighting-${i} ${planet.period}s linear infinite; }
    .front-${i} { animation: front-${i} ${planet.period}s step-end infinite; }
    .back-${i} { animation: back-${i} ${planet.period}s step-end infinite; }
    .surface-${i} { animation: surface-${i} ${planet.rotation}s linear infinite; }
    .particles-${i} { animation: particleSpin ${16 + i * 4}s linear infinite; }`,
    )
    .join("\n    ");

  const layer = (front) => {
    const order = planets.map((_, i) => i);
    if (!front) order.reverse();
    return order
      .map((i) => {
        const visible = Math.sin(radians[i]) >= 0 === front ? 1 : 0;
        return `<g class="${front ? "front" : "back"}-${i}" opacity="${visible}">${planetMarkup(planets[i], i, radians[i], textures[planets[i].texture].w)}</g>`;
      })
      .join("\n  ");
  };

  const cards = planets.map(cardMarkup).join("\n  ");

  const shootPlanet = freshIndex >= 0 ? planets[freshIndex] : null;
  const shootRim = shootPlanet ? shootPlanet.rim : C.gold;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="universe-title universe-desc">
  <title id="universe-title">${esc(title)}</title>
  <desc id="universe-desc">${esc(description)}</desc>
  <defs>
    <clipPath id="card-planet"><circle r="15"/></clipPath>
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
    ${fontFaces()}
    svg { font-family: ${FONT_SANS}; }
    .tag { font-size: 13px; font-weight: 600; fill: ${C.cyan}; letter-spacing: 3px; }
    .h1 { font-size: 50px; font-weight: 700; fill: ${C.ink}; }
    .tagline { font-size: 20px; font-weight: 400; fill: #D3DBEC; }
    .intro { font-size: 16px; font-weight: 600; fill: #B4C2DC; }
    .legend { font-size: 13px; font-weight: 400; fill: #9FADCA; }
    .card-name { font-size: 15px; font-weight: 600; fill: #FFFFFF; }
    .card-detail { font-size: 12px; font-weight: 400; fill: #C3CEE3; }
    .fresh { animation: freshGlow 4s ease-in-out infinite; }
    @keyframes freshGlow { 50% { opacity: 0.35; } }
    .star { animation: starTwinkle var(--star-duration, 8s) ease-in-out infinite; animation-delay: var(--star-delay, 0s); }
    .sky-drift { animation: skyDrift 64s ease-in-out infinite alternate; }
    .star-breathe { animation: starBreathe 8s ease-in-out infinite; transform-origin: 0 0; transform-box: view-box; }
    .planet-mover, .lighting, .particles { transform-origin: 0 0; transform-box: view-box; }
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
      .shooting-star { display: none; }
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
    <g class="planets-back">
  ${layer(false)}
    </g>
    <g transform="translate(${CX} ${CY})">
      <g class="star-breathe" transform="scale(1)">
        <circle r="76" fill="url(#star-glow)"/>
        <circle r="27" fill="url(#star-halo)"/>
        <circle r="17" fill="url(#star-core)"/>
      </g>
    </g>
    <g class="planets-front">
  ${layer(true)}
    </g>
    ${shootingStarMarkup(shootPlanet, freshIndex)}
    <g class="cards">
  ${cards}
    </g>
    <g class="copy">
      <text class="tag" x="64" y="96">PORTFOLIO / 2027</text>
      <text class="h1" x="64" y="170">SUBHAMITA</text>
      <text class="h1" x="64" y="230">ADHIKARI</text>
      <text class="tagline" x="64" y="266">Beyond the Code. Into the Cosmos.</text>
      <text class="intro" x="64" y="322">AI/ML · Full-stack · Interface design</text>
      <text class="legend" x="64" y="364">Brighter planets have more recent commits.</text>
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
    planet.metrics = { detail: detailFor(planet, planet.entry) };
    planet.activity = activity(planet.entry);
  }

  const textures = {
    ocean: { uri: dataUri("ocean"), w: 256, h: 128 },
    gas: { uri: dataUri("gas"), w: 256, h: 128 },
    rocky: { uri: dataUri("rocky"), w: 256, h: 128 },
  };
  const skyUri = dataUri("sky");
  const svg = buildSvg(PLANETS, textures, skyUri);

  const bytes = Buffer.byteLength(svg, "utf8");
  if (bytes > SIZE_LIMIT) {
    throw new Error(`generated SVG is ${(bytes / 1024).toFixed(1)} KB (limit 400 KB)`);
  }

  writeFileSync(OUTPUT, svg, "utf8");
  const sizeKb = (statSync(OUTPUT).size / 1024).toFixed(1);
  console.log(
    `universe: wrote assets/hero-galaxy.svg (${sizeKb} KB, ${SAMPLE ? "sample" : "live"} data)`,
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
