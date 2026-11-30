import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const CARD = { w: 960, h: 400 };
const FONT = {
  eyebrow: 18,
  total: 80,
  totalLabel: 20,
  stat: 52,
  statLabel: 20,
  statSub: 16,
  footer: 16,
  radarLabel: 16,
  radarTick: 12,
};
const LAYOUT = {
  textX: 32,
  textColW: 340,
  gutter: 24,
  cityX: 364,
  cityW: 580,
  cityY: 20,
  cityH: 360,
  statColW: 160,
  eyebrowY: 54,
  totalY: 145,
  totalLabelY: 180,
  ruleY: 200,
  statsY: 268,
  statLabelY: 296,
  statSubY: 320,
  handleY: 352,
  creditY: 376,
};
const RADAR = { cx: 824, cy: 124, R: 60, scale: 1 };
const RING_LABELS = ["10", "100", "1K", "10K"];
// Axis label, GraphQL field, and angle in degrees clockwise from up.
const AXES = [
  ["Commit", "totalCommitContributions", -90],
  ["Issue", "totalIssueContributions", -18],
  ["PullReq", "totalPullRequestContributions", 54],
  ["Review", "totalPullRequestReviewContributions", 126],
  ["Repo", "totalRepositoryContributions", 198],
];

// One isometric tile per day, matching the original city's proportions.
const CITY = {
  originX: 440,
  originY: 42,
  stepX: 9.4,
  stepY: 5.43,
  halfW: 8.46,
  halfH: 4.885,
  maxH: 30,
  wave: 1.2,
};
const CYCLE = 9;
const LEVELS = [
  { top: "#0F5C54", left: "#0D4D46", right: "#0B403B" },
  { top: "#1B8E80", left: "#17776B", right: "#13635A" },
  { top: "#22AC9B", left: "#1C9082", right: "#18786D" },
  { top: "#2BC9B0", left: "#24A893", right: "#1E8D7B" },
  { top: "#7DE8D5", left: "#69C2B2", right: "#58A295" },
];

const MODE = (process.env.MODE || "readme").toLowerCase() === "web" ? "web" : "readme";
const IS_WEB = MODE === "web";

const OUTPUT = process.env.OUT_FILE
  ? process.env.OUT_FILE
  : fileURLToPath(
      new URL(
        IS_WEB ? "../docs/contribution-city-web.svg" : "../assets/contribution-city.svg",
        import.meta.url,
      ),
    );

const TOKEN = process.env.GITHUB_TOKEN;
const USERNAME = process.env.USERNAME || "Arjun07707";
const SAMPLE = process.argv.includes("--sample");

const QUERY = `query($login: String!) {
  user(login: $login) {
    contributionsCollection {
      totalCommitContributions
      totalIssueContributions
      totalPullRequestContributions
      totalPullRequestReviewContributions
      totalRepositoryContributions
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount } }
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

const coord = (value) => {
  const rounded = Math.round(value * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
};


function formatDate(iso) {
  if (!iso) return "\u2014";
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

async function fetchCalendar() {
  if (!TOKEN) throw new Error("GITHUB_TOKEN is empty");

  const response = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      Authorization: `bearer ${TOKEN}`,
      "Content-Type": "application/json",
      "User-Agent": "contribution-city-card",
    },
    body: JSON.stringify({ query: QUERY, variables: { login: USERNAME } }),
  });

  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload || payload.errors) {
    const detail = payload?.errors ? JSON.stringify(payload.errors) : `HTTP ${response.status}`;
    throw new Error(`GitHub GraphQL failed: ${detail}`);
  }

  const collection = payload.data?.user?.contributionsCollection;
  const calendar = collection?.contributionCalendar;
  if (!calendar || !Array.isArray(calendar.weeks)) {
    throw new Error("GitHub GraphQL returned no contribution calendar");
  }

  const days = [];
  calendar.weeks.forEach((week, weekIndex) => {
    (week.contributionDays || []).forEach((day) => {
      const date = day.date;
      const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
      days.push({
        date,
        count: Number(day.contributionCount) || 0,
        weekIndex,
        dow,
      });
    });
  });
  if (days.length === 0) throw new Error("contribution calendar is empty");

  const sum = days.reduce((total, day) => total + day.count, 0);
  const total = Number(calendar.totalContributions) || sum;
  if (sum !== total) {
    console.warn(`city card: calendar sum ${sum} differs from total ${total}; using total`);
  }

  let activeDays = 0;
  let busiest = { count: 0, date: null };
  for (const day of days) {
    if (day.count > 0) activeDays += 1;
    if (
      day.count > busiest.count ||
      (day.count === busiest.count && day.count > 0 && day.date > busiest.date)
    ) {
      busiest = { count: day.count, date: day.date };
    }
  }

  return {
    total,
    activeDays,
    busiest,
    mix: Object.fromEntries(
      AXES.map(([, field]) => [field, Math.max(0, Number(collection?.[field]) || 0)]),
    ),
    days,
  };
}

function sampleStats() {
  const pattern = [0, 0, 1, 0, 0, 2, 0, 0, 0, 3, 0, 0, 0, 1, 0, 0, 4, 0, 0, 0, 2, 0, 0, 0, 0, 5, 0, 0, 0, 1];
  const days = [];
  for (let weekIndex = 0; weekIndex < 53; weekIndex += 1) {
    for (let dow = 0; dow < 7; dow += 1) {
      const index = weekIndex * 7 + dow;
      const count = index < 365 ? pattern[index % pattern.length] : 0;
      days.push({
        date: `2026-01-${String((index % 28) + 1).padStart(2, "0")}`,
        count,
        weekIndex,
        dow,
      });
    }
  }

  const total = days.reduce((sum, day) => sum + day.count, 0);
  const activeDays = days.filter((day) => day.count > 0).length;
  const busiest = days.reduce(
    (best, day) => (day.count > best.count ? { count: day.count, date: day.date } : best),
    { count: 0, date: null },
  );

  return {
    total,
    activeDays,
    busiest,
    mix: {
      totalCommitContributions: 120,
      totalIssueContributions: 8,
      totalPullRequestContributions: 20,
      totalPullRequestReviewContributions: 4,
      totalRepositoryContributions: 12,
    },
    days,
  };
}

function levelFor(count) {
  if (count <= 0) return 0;
  if (count <= 2) return 1;
  if (count <= 5) return 2;
  if (count <= 9) return 3;
  return 4;
}

function heightFor(count) {
  if (count <= 0) return 0;
  return Math.min(CITY.maxH, 3 + Math.log2(count + 1) * 4.2);
}

function buildCity(days) {
  const cells = days.map((day) => ({
    ...day,
    x: CITY.originX + (day.weekIndex - day.dow) * CITY.stepX,
    y: CITY.originY + (day.weekIndex + day.dow) * CITY.stepY,
  }));

  const xs = cells.map((cell) => cell.x);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const spanX = Math.max(1, maxX - minX);

  // A tile under every day, so a collapsed bar never exposes the card background.
  const ground = cells
    .map(
      ({ x, y }) =>
        `M${coord(x)} ${coord(y)}` +
        `L${coord(x + CITY.halfW)} ${coord(y - CITY.halfH)}` +
        `L${coord(x)} ${coord(y - CITY.halfH * 2)}` +
        `L${coord(x - CITY.halfW)} ${coord(y - CITY.halfH)}Z`,
    )
    .join("");

  const lit = cells
    .filter((cell) => cell.count > 0)
    .sort((a, b) => a.y - b.y || a.x - b.x);

  // One reusable block per distinct count; days only translate it into place.
  const p = (x, y) => `${coord(x)},${coord(y)}`;
  const counts = [...new Set(lit.map((cell) => cell.count))].sort((a, b) => a - b);
  const symbols = counts
    .map((count) => {
      const height = heightFor(count);
      const level = LEVELS[levelFor(count)];
      const w = CITY.halfW;
      const hh = CITY.halfH;
      return (
        `<g id="cc-b${count}">` +
        `<polygon fill="${level.left}" points="${p(-w, -hh)} ${p(0, 0)} ${p(0, -height)} ${p(-w, -hh - height)}"/>` +
        `<polygon fill="${level.right}" points="${p(0, 0)} ${p(w, -hh)} ${p(w, -hh - height)} ${p(0, -height)}"/>` +
        `<polygon fill="${level.top}" points="${p(0, -height)} ${p(w, -hh - height)} ${p(0, -hh * 2 - height)} ${p(-w, -hh - height)}"/>` +
        `</g>`
      );
    })
    .join("\n    ");

  const bars = lit
    .map(({ x, y, count, dow }) => {
      const phase = (x - minX) / spanX;
      // Web mode waits for the observer, so a positive delay waves left to right.
      const delay = IS_WEB
        ? CITY.wave * phase + dow * 0.01
        : -(CITY.wave * (1 - phase));
      return (
        `<g class="cc-bar" style="animation-delay:${coord(delay)}s">` +
        `<use href="#cc-b${count}" transform="translate(${coord(x)} ${coord(y)})"/>` +
        `</g>`
      );
    })
    .join("");

  const body = `<g class="cc-city">
      <path d="${ground}" fill="${LEVELS[0].top}"/>
      ${bars}
    </g>`;

  return { symbols, body };
}

function buildRadar(mix) {
  const R = RADAR.R * RADAR.scale;
  const { cx, cy } = RADAR;
  const rad = (deg) => (deg * Math.PI) / 180;
  const radiusFor = (value) => R * Math.min(1, Math.log10(Math.max(value, 1)) / 4);
  const vertex = (deg, radius) => [radius * Math.cos(rad(deg)), radius * Math.sin(rad(deg))];

  const axes = AXES.map(([label, field, deg]) => ({
    label,
    deg,
    value: Math.max(0, Number(mix[field]) || 0),
  }));

  const rings = RING_LABELS.map((label, index) => {
    const radius = (R * (index + 1)) / 4;
    const points = axes
      .map((axis) => vertex(axis.deg, radius).map(coord).join(","))
      .join(" ");
    return `<polygon class="cc-radar-ring" points="${points}"/>`;
  });

  const lines = axes.map((axis) => {
    const [x, y] = vertex(axis.deg, R);
    return `<line class="cc-radar-axis" x1="0" y1="0" x2="${coord(x)}" y2="${coord(y)}"/>`;
  });

  const ticks = RING_LABELS.map((label, index) => {
    const radius = (R * (index + 1)) / 4;
    return `<text class="cc-radar-tick" x="7" y="${coord(-radius)}" dominant-baseline="middle">${label}</text>`;
  });

  const allZero = axes.every((axis) => axis.value === 0);
  const shape = allZero
    ? `<circle class="cc-radar-shape cc-radar-dot" cx="0" cy="0" r="2.5"/>`
    : `<polygon class="cc-radar-shape" points="${axes
        .map((axis) => vertex(axis.deg, radiusFor(axis.value)).map(coord).join(","))
        .join(" ")}"/>`;

  const placeLabel = (deg, x, y) => {
    if (deg === -90) return [x, y - 12, "middle"];
    if (deg === -18) return [x + 5, y + 5, "start"];
    if (deg === 198) return [x - 5, y + 5, "end"];
    return [x, y + 20, "middle"];
  };

  const labels = axes.map((axis) => {
    const [vx, vy] = vertex(axis.deg, R);
    const [x, y, anchor] = placeLabel(axis.deg, vx, vy);
    return `<text class="cc-radar-label" x="${coord(x)}" y="${coord(y)}" text-anchor="${anchor}">${esc(axis.label)}</text>`;
  });

  return `<g class="cc-radar">
      <g transform="translate(${cx} ${cy})">
        <g class="cc-radar-grid">
          ${rings.join("\n          ")}
          ${lines.join("\n          ")}
        </g>
        <g class="cc-radar-grow">
          <rect x="${-R}" y="${-R}" width="${R * 2}" height="${R * 2}" fill="none"/>
          ${shape}
        </g>
        <g class="cc-radar-ticks">
          ${ticks.join("\n          ")}
        </g>
        <g class="cc-radar-labels">
          ${labels.join("\n          ")}
        </g>
      </g>
    </g>`;
}

function animationCss() {
  if (IS_WEB) {
    return `.cc-bar, .cc-radar-grow { transform-box: fill-box; }
    .cc-bar { transform-origin: 50% 100%; }
    .cc-radar-grow { transform-origin: 50% 50%; }
    .cc-armed .cc-bar { transform: scale(1, 0); }
    .cc-armed .cc-radar-grow { transform: scale(0); }
    .cc-armed.cc-play .cc-bar { animation: ccRise 0.9s cubic-bezier(.2, .8, .2, 1) both; }
    .cc-armed.cc-play .cc-radar-grow { animation: ccGrow 1.1s cubic-bezier(.2, .8, .2, 1) 1s both; }
    @keyframes ccRise { from { transform: scale(1, 0); } to { transform: scale(1, 1); } }
    @keyframes ccGrow { from { transform: scale(0); } to { transform: scale(1); } }
    @media (prefers-reduced-motion: reduce) {
      .cc-armed .cc-bar, .cc-armed .cc-radar-grow { transform: none; animation: none !important; }
    }`;
  }
  return `.cc-bar { animation: ccRise ${CYCLE}s cubic-bezier(.2, .8, .2, 1) infinite; transform-box: fill-box; transform-origin: 50% 100%; }
    @keyframes ccRise {
      0% { transform: scale(1, 0); }
      14% { transform: scale(1, 1); }
      86% { transform: scale(1, 1); }
      93% { transform: scale(1, 0); }
      100% { transform: scale(1, 0); }
    }
    .cc-radar-grow { animation: ccGrow ${CYCLE}s cubic-bezier(.2, .8, .2, 1) infinite; transform-box: fill-box; transform-origin: 50% 50%; }
    @keyframes ccGrow {
      0% { transform: scale(0); }
      14% { transform: scale(1); }
      86% { transform: scale(1); }
      93% { transform: scale(0); }
      100% { transform: scale(0); }
    }
    @media (prefers-reduced-motion: reduce) {
      .cc-bar, .cc-radar-grow { animation: none; }
    }`;
}

function buildCard({ total, activeDays, busiest, mix, days }) {
  const date = formatDate(busiest.date);
  const mixText = AXES.map(([label, field]) => `${label} ${nf.format(mix[field])}`).join(", ");
  const title = `Contribution City \u2014 ${nf.format(total)} contributions in the last year`;
  const description =
    `${nf.format(total)} contributions, ${nf.format(activeDays)} active days, ` +
    `busiest day ${nf.format(busiest.count)}${busiest.date ? ` on ${date}` : ""}. ` +
    `Public contribution mix: ${mixText}. ` +
    "Animated 3D city where every building is a day.";
  const radar = buildRadar(mix);
  const city = buildCity(days);

  const dividerX = LAYOUT.textColW + LAYOUT.gutter / 2;
  const stat2X = LAYOUT.textX + LAYOUT.statColW;
  const ruleX2 = LAYOUT.textColW - 12;
  const glowX = LAYOUT.cityX + LAYOUT.cityW / 2;
  const glowY = LAYOUT.cityY + LAYOUT.cityH / 2;
  const glowRX = LAYOUT.cityW / 2;
  const glowRY = LAYOUT.cityH / 2;

  return `<svg class="cc-svg" xmlns="http://www.w3.org/2000/svg" width="${CARD.w}" height="${CARD.h}" viewBox="0 0 ${CARD.w} ${CARD.h}" role="img" aria-labelledby="cc-title cc-desc">
<title id="cc-title">${esc(title)}</title>
<desc id="cc-desc">${esc(description)}</desc>
<defs>
  <linearGradient id="cc-bg" x1="0" y1="0" x2="${CARD.w}" y2="${CARD.h}" gradientUnits="userSpaceOnUse">
    <stop offset="0" stop-color="#071B18"/>
    <stop offset="0.55" stop-color="#08241F"/>
    <stop offset="1" stop-color="#040E0D"/>
  </linearGradient>
  <radialGradient id="cc-glow" cx="50%" cy="50%" r="50%">
    <stop offset="0" stop-color="#2BC9B0" stop-opacity="0.2"/>
    <stop offset="1" stop-color="#2BC9B0" stop-opacity="0"/>
  </radialGradient>
  <clipPath id="cc-clip"><rect x="0.5" y="0.5" width="${CARD.w - 1}" height="${CARD.h - 1}" rx="22"/></clipPath>
  ${city.symbols}
  <style>
    .cc-card text { font-family: 'Segoe UI', -apple-system, Helvetica, Arial, sans-serif; }
    .cc-eyebrow { font-family: 'Cascadia Mono', 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace; font-size: ${FONT.eyebrow}px; letter-spacing: 4.2px; fill: #5FC9BC; }
    .cc-big { font-size: ${FONT.total}px; font-weight: 700; letter-spacing: -2px; fill: #7DE8D5; }
    .cc-label { font-size: ${FONT.totalLabel}px; fill: #2BC9B0; }
    .cc-stat { font-size: ${FONT.stat}px; font-weight: 600; fill: #E8FFFA; }
    .cc-stat-label { font-size: ${FONT.statLabel}px; fill: #2BC9B0; }
    .cc-date { font-size: ${FONT.statSub}px; letter-spacing: 0.3px; fill: #7FA9A0; }
    .cc-handle { font-size: ${FONT.footer}px; fill: #9BA8BD; }
    .cc-credit { font-size: ${FONT.footer}px; letter-spacing: 0.2px; fill: #5F7F7A; }
    .cc-radar-ring, .cc-radar-axis { fill: none; stroke: #5FC9BC; stroke-opacity: 0.3; stroke-width: 1; stroke-dasharray: 3 5; }
    .cc-radar-tick { font-size: ${FONT.radarTick}px; fill: #5FC9BC; fill-opacity: 0.85; }
    .cc-radar-label { font-size: ${FONT.radarLabel}px; fill: #E8FFFA; }
    .cc-radar-shape { fill: #2BC9B0; fill-opacity: 0.35; stroke: #7DE8D5; stroke-width: 2; stroke-linejoin: round; }
    .cc-radar-dot { fill-opacity: 1; stroke: none; }
    ${animationCss()}
  </style>
</defs>
<rect x="0.5" y="0.5" width="${CARD.w - 1}" height="${CARD.h - 1}" rx="22" fill="url(#cc-bg)" stroke="#2BC9B0" stroke-opacity="0.32"/>
<g class="cc-card" clip-path="url(#cc-clip)">
  <ellipse cx="${glowX}" cy="${glowY}" rx="${glowRX}" ry="${glowRY}" fill="url(#cc-glow)"/>
  ${city.body}
  <line x1="${dividerX}" y1="44" x2="${dividerX}" y2="356" stroke="#2BC9B0" stroke-opacity="0.14"/>
  <g>
    <text class="cc-eyebrow" x="${LAYOUT.textX}" y="${LAYOUT.eyebrowY}">CONTRIBUTION CITY</text>
    <text class="cc-big" x="${LAYOUT.textX - 2}" y="${LAYOUT.totalY}">${nf.format(total)}</text>
    <text class="cc-label" x="${LAYOUT.textX}" y="${LAYOUT.totalLabelY}">contributions in the last year</text>
    <line x1="${LAYOUT.textX}" y1="${LAYOUT.ruleY}" x2="${ruleX2}" y2="${LAYOUT.ruleY}" stroke="#2BC9B0" stroke-opacity="0.16"/>
    <text class="cc-stat" x="${LAYOUT.textX}" y="${LAYOUT.statsY}">${nf.format(activeDays)}</text>
    <text class="cc-stat-label" x="${LAYOUT.textX}" y="${LAYOUT.statLabelY}">active days</text>
    <text class="cc-stat" x="${stat2X}" y="${LAYOUT.statsY}">${nf.format(busiest.count)}</text>
    <text class="cc-stat-label" x="${stat2X}" y="${LAYOUT.statLabelY}">busiest day</text>
    <text class="cc-date" x="${stat2X}" y="${LAYOUT.statSubY}">${esc(date)}</text>
    <text class="cc-handle" x="${LAYOUT.textX}" y="${LAYOUT.handleY}">@${esc(USERNAME)}</text>
    <text class="cc-credit" x="${LAYOUT.textX}" y="${LAYOUT.creditY}">3D view: github-profile-3d-contrib (MIT)</text>
  </g>
  ${radar}
</g>
</svg>
`;
}

try {
  const stats = SAMPLE ? sampleStats() : await fetchCalendar();
  const card = buildCard(stats);
  mkdirSync(dirname(OUTPUT), { recursive: true });
  writeFileSync(OUTPUT, card);
  const date = formatDate(stats.busiest.date);
  console.log(
    `city card: contribution mix (public, last year): ` +
      AXES.map(([label, field]) => `${label} ${nf.format(stats.mix[field])}`).join(" \u00b7 "),
  );
  console.log(
    `city card: wrote ${OUTPUT} (${MODE} mode, ${nf.format(stats.total)} contributions, ` +
      `${nf.format(stats.activeDays)} active days, busiest ${nf.format(stats.busiest.count)}${stats.busiest.date ? ` on ${date}` : ""})`,
  );
} catch (error) {
  console.error(`city card: ${error.message}`);
  process.exitCode = 1;
}
