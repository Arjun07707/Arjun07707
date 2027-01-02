// The Repo Aquarium: every fish is a repository. Recent commits make it bigger, brighter and surrounded by particles.
// Preview with made-up numbers: node scripts/build-aquarium.mjs --sample
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const W = 960, H = 520, FLOOR = 464;
const MAX_FISH = 3;                       // one swimming lane each, so labels cannot collide
const EXCLUDE = ["Arjun07707"];           // the profile repo: bot commits would always make it the brightest
const STEPS = 120;
const LOGIN = process.env.GITHUB_REPOSITORY_OWNER || "Arjun07707";
const TOKEN = process.env.GITHUB_TOKEN;
const SAMPLE = process.argv.includes("--sample");
const OUTPUT = fileURLToPath(new URL("../assets/aquarium.svg", import.meta.url));
const FONTS = fileURLToPath(new URL("../assets-src/fonts/", import.meta.url));

const nf = new Intl.NumberFormat("en-US");
const esc = (v) => String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const f = (n) => +n.toFixed(1);
function hash(value) {
  let h = 2166136261;
  for (const ch of String(value)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
const rand = (key) => (hash(key) % 100000) / 100000;

/* ---------------------------------------------------------------- data */

async function api(url, options = {}) {
  const res = await fetch(`https://api.github.com${url}`, {
    ...options,
    headers: { Authorization: `bearer ${TOKEN}`, Accept: "application/vnd.github+json", "User-Agent": "repo-aquarium" },
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body || body.errors) throw new Error(`${url} failed: ${body?.message ?? JSON.stringify(body?.errors) ?? res.status}`);
  return { body, link: res.headers.get("link") };
}

async function fetchRepos() {
  const { body } = await api(`/users/${LOGIN}/repos?per_page=100&sort=pushed&type=owner`);
  const picked = body
    .filter((r) => !r.fork && !r.private && !r.archived && !EXCLUDE.includes(r.name) && r.size > 0)
    .sort((a, b) => b.stargazers_count - a.stargazers_count || String(b.pushed_at).localeCompare(a.pushed_at))
    .slice(0, MAX_FISH);
  if (!picked.length) throw new Error("no public repositories to show");
  const since = new Date(Date.now() - 30 * 864e5).toISOString();
  return Promise.all(picked.map(async (r) => {
    const recent = await api(`/repos/${LOGIN}/${r.name}/commits?per_page=1&since=${since}`);
    const last = recent.link?.match(/[?&]page=(\d+)[^>]*>;\s*rel="last"/);
    return { name: r.name, language: r.language || "Code", stars: r.stargazers_count, commits: last ? +last[1] : recent.body.length };
  }));
}

async function fetchCalendar() {
  const query = `query($login:String!){user(login:$login){contributionsCollection{contributionCalendar{weeks{contributionDays{date contributionCount}}}}}}`;
  const { body } = await api("/graphql", { method: "POST", body: JSON.stringify({ query, variables: { login: LOGIN } }) });
  return body.data.user.contributionsCollection.contributionCalendar.weeks.map((w) => w.contributionDays);
}

function sample() {
  const repos = [["employee_management", 18, 0], ["AI-Claims-Ace", 6, 0], ["InsurEase", 0, 0]]
    .map(([name, commits, stars]) => ({ name, language: "TypeScript", commits, stars }));
  const weeks = Array.from({ length: 53 }, (_, w) => Array.from({ length: 7 }, (_, d) => ({
    date: new Date(Date.UTC(2026, 0, 4 + w * 7 + d)).toISOString().slice(0, 10),
    contributionCount: w > 44 ? hash(`s${w}-${d}`) % 5 : 0,
  })));
  return { repos, weeks };
}

/* ---------------------------------------------------------------- scenery */

const font = (weight) =>
  `@font-face{font-family:"Inter";font-weight:${weight};src:url(data:font/woff2;base64,${readFileSync(`${FONTS}Inter-${weight}.woff2`).toString("base64")}) format("woff2")}`;

function reef(seed, base, height, fill, opacity) {            // distant rocks, lighter = farther
  let d = `M0 ${H}L0 ${base}`;
  for (let x = 0; x < W; x += 80) d += `Q${x + 40} ${f(base - rand(`${seed}${x}`) * height)} ${x + 80} ${f(base - rand(`${seed}b${x}`) * height * 0.4)}`;
  return `<path d="${d}L${W} ${H}Z" fill="${fill}" opacity="${opacity}"/>`;
}

function blade(x, root, height, width, fill, key, opacity = 1) {
  const bend = (rand(`${key}bend`) - 0.5) * 26;
  const d = `M${f(x - width)} ${root}C${f(x - width - bend)} ${f(root - height * 0.35)} ${f(x + bend - width / 2)} ${f(root - height * 0.65)} ${f(x + bend * 0.4)} ${f(root - height)}C${f(x + bend + width)} ${f(root - height * 0.65)} ${f(x - bend + width)} ${f(root - height * 0.35)} ${f(x + width)} ${root}Z`;
  const time = 5 + rand(`${key}t`) * 4;
  return `<path class="weed" style="animation-duration:${f(time)}s;animation-delay:-${f(rand(`${key}d`) * time)}s" d="${d}" fill="${fill}" opacity="${opacity}"/>`;
}

function weeds(weeks) {
  const totals = weeks.map((days) => days.reduce((s, d) => s + d.contributionCount, 0));
  const max = Math.max(1, ...totals);
  const data = totals.map((t, i) =>
    blade(22 + i * ((W - 44) / Math.max(1, totals.length - 1)), FLOOR + 12 + (hash(`r${i}`) % 8), 14 + Math.sqrt(t / max) * 58, 3.2, "url(#weed)", `w${i}`)).join("");
  const kelp = [30, 52, 78, 884, 912, 938].map((x, i) =>
    blade(x, FLOOR + 20, 130 + rand(`k${i}`) * 110, 7, "url(#weed)", `k${i}`, 0.45)).join("");
  return kelp + data;
}

function caustics(key, y, spread, opacity) {                  // wavy web of light
  let paths = "";
  for (let i = 0; i < 16; i++) {
    let x = -80 + rand(`${key}x${i}`) * (W + 100);
    const yy = y + rand(`${key}y${i}`) * spread;
    let d = `M${f(x)} ${f(yy)}`;
    for (let k = 0; k < 4; k++) d += `q${f(14 + rand(`${key}${i}${k}`) * 10)} ${k % 2 ? 7 : -7} ${f(30 + rand(`${key}w${i}${k}`) * 16)} ${f((rand(`${key}v${i}${k}`) - 0.5) * 6)}`;
    paths += `<path d="${d}"/>`;
  }
  return `<g fill="none" stroke="#8FF5E8" stroke-width="1.3" stroke-linecap="round" opacity="${opacity}">${paths}</g>`;
}

function snow() {
  return Array.from({ length: 70 }, (_, i) =>
    `<circle class="snow" style="animation-delay:-${f(rand(`sd${i}`) * 22)}s" cx="${f(rand(`sx${i}`) * W)}" cy="${f(20 + rand(`sy${i}`) * 390)}" r="${f(0.5 + rand(`sr${i}`) * 1.2)}" fill="#BDF3EE" opacity="${f(0.15 + rand(`so${i}`) * 0.35)}"/>`).join("");
}

function bubbles(weeks) {
  const today = new Date().toISOString().slice(0, 10);
  return weeks.flat().filter((d) => d.date <= today).slice(-30).map((d, i) => {
    const r = Math.min(6, 2 + Math.sqrt(d.contributionCount));
    const time = 10 + (hash(`${d.date}t`) % 8);
    return `<g transform="translate(${40 + (hash(d.date) % 880)} ${300 + (hash(`${d.date}y`) % 120)})"><g class="bubble" style="animation-duration:${time}s;animation-delay:-${f(rand(`${d.date}${i}`) * time)}s"><circle r="${f(r)}" fill="#9FF3E8" fill-opacity=".08" stroke="#9FF3E8" stroke-opacity=".5"/><circle cx="${f(-r * 0.35)}" cy="${f(-r * 0.35)}" r="${f(r * 0.22)}" fill="#fff" opacity=".7"/></g></g>`;
  }).join("");
}

/* ---------------------------------------------------------------- fish */

// Three body shapes (head points right, about 100 units long)
const SHAPES = [
  { body: "M48 2C38 -18 12 -27 -8 -22C-22 -18 -30 -9 -36 -5L-36 5C-28 13 -14 24 6 22C26 21 42 12 48 2Z", top: "M22 -22C8 -40 -18 -36 -28 -14L-8 -21Z", low: "M10 21C-2 35 -20 30 -26 12L-6 22Z" },
  { body: "M52 1C40 -13 18 -19 -4 -17C-20 -15 -30 -7 -38 -4L-38 4C-28 9 -14 18 6 18C28 18 44 11 52 1Z", top: "M18 -17C8 -31 -14 -29 -24 -11L-6 -16Z", low: "M6 18C-4 29 -18 26 -22 10L-8 17Z" },
  { body: "M44 2C34 -16 18 -30 0 -30C-16 -28 -26 -12 -34 -5L-34 5C-26 13 -14 29 2 29C20 28 36 16 44 2Z", top: "M12 -28C-4 -44 -24 -44 -34 -36C-18 -34 -14 -24 -12 -25Z", low: "M10 27C-2 42 -22 42 -32 34C-18 34 -14 24 -10 26Z" },
];
const PALETTES = {
  TypeScript: [["#1B4FD1", "#45A0FF", "#FFD66B"], ["#0E7C8C", "#43E0D4", "#B7F36B"], ["#4632B8", "#9B8CFF", "#6FF0FF"]],
  JavaScript: [["#C99100", "#FFE45C", "#2A6DB0"]],
  Python: [["#157A9C", "#5BE3FF", "#FFD343"]],
  Other: [["#A34A5E", "#FF9DA8", "#FFE3B0"]],
};
const mix = (a, b, t) => "#" + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, "0")).join("");

function fishArt(repo, i, level) {
  const shape = SHAPES[i % SHAPES.length];
  const set = PALETTES[repo.language] ?? PALETTES.Other;
  const [back, side, accent] = set[i % set.length].map((c) => mix(c, "#4F7385", 0.32 * (1 - level)));
  const fin = (d) => `<path d="${d}" fill="url(#fin${i})" stroke="${accent}" stroke-opacity=".55" stroke-width=".8"/>`;
  const rays = (x0, y0, x1, y1, y2, n) => Array.from({ length: n }, (_, k) => `M${x0} ${y0}L${x1} ${f(y1 + (k * (y2 - y1)) / (n - 1))}`).join("");
  const stripes = i % 3 === 2
    ? `<path d="M20 -30Q10 0 20 30M-4 -32Q-14 0 -4 32" fill="none" stroke="${accent}" stroke-width="5" opacity=".65"/>`
    : i % 3 === 1
      ? `<path d="M30 -8Q0 -2 -36 -3" fill="none" stroke="${accent}" stroke-width="3.5" opacity=".7"/>`
      : `<path d="M24 -20C0 -14 -12 2 -36 0" fill="none" stroke="#0A1B3F" stroke-width="7" opacity=".45"/>`;
  const defs = `<linearGradient id="skin${i}" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${back}"/><stop offset=".5" stop-color="${side}"/><stop offset="1" stop-color="${mix(side, "#F2FFFC", 0.55)}"/></linearGradient>
<linearGradient id="fin${i}" x1="1" y1="0" x2="0" y2="0"><stop stop-color="${side}" stop-opacity=".85"/><stop offset="1" stop-color="${accent}" stop-opacity=".3"/></linearGradient>
<clipPath id="body${i}"><path d="${shape.body}"/></clipPath>`;
  const art = `<g class="tail" style="animation-delay:-${f(i * 0.37)}s"><path d="M-33 -4C-44 -8 -54 -22 -66 -24C-60 -10 -60 10 -66 24C-54 22 -44 8 -33 4Z" fill="url(#fin${i})"/><path d="${rays(-36, 0, -62, -19, 19, 7)}" stroke="${accent}" stroke-opacity=".4" stroke-width=".7"/></g>
${fin(shape.top)}${fin(shape.low)}
<path d="${shape.body}" fill="url(#skin${i})"/>
<g clip-path="url(#body${i})">${stripes}<rect x="-40" y="-32" width="66" height="64" fill="url(#scales)"/><ellipse cx="6" cy="-13" rx="30" ry="6" fill="#fff" opacity=".22" transform="rotate(-6)"/></g>
<path d="M21 -13Q13 2 21 15" fill="none" stroke="#04141D" stroke-opacity=".35" stroke-width="1.6"/>
<g class="flap" style="animation-delay:-${f(i * 0.6)}s"><path d="M14 5C4 4 -8 12 -10 20C2 20 12 14 14 5Z" fill="url(#fin${i})" stroke="${accent}" stroke-opacity=".6" stroke-width=".7"/></g>
<circle cx="33" cy="-4" r="5.2" fill="#F5FBFF"/><circle cx="34" cy="-4" r="3.4" fill="#04101A"/><circle cx="35.4" cy="-5.6" r="1.2" fill="#fff"/>
<path d="M49 5Q45 7 42 6" fill="none" stroke="#04141D" stroke-opacity=".5" stroke-width="1.2" stroke-linecap="round"/>`;
  return { defs, art, accent, side };
}

// A closed, curving route: the fish speeds up, slows down and turns, with no jump at the loop point
function route(repo, i, lane) {
  const p = rand(`${repo.name}p`) * Math.PI * 2 + i * 2.1;
  const cx = 480 + (rand(`${repo.name}c`) - 0.5) * 60;
  const ax = 250 + rand(`${repo.name}a`) * 70;
  const pos = (u) => {
    const a = u * Math.PI * 2;
    return [cx + ax * Math.sin(a + p) + 28 * Math.sin(2 * a + p * 2), lane + 7 * Math.sin(3 * a + p) + 3 * Math.sin(5 * a)];
  };
  return Array.from({ length: STEPS + 1 }, (_, k) => {
    const u = k / STEPS;
    const [x, y] = pos(u);
    const [x2, y2] = pos(u + 0.004), [x1, y1] = pos(u - 0.004);
    const vx = (x2 - x1) / 0.008, vy = (y2 - y1) / 0.008;
    let face = Math.tanh(vx / (ax * 1.2));                       // narrows smoothly while turning
    if (Math.abs(face) < 0.12) face = face < 0 ? -0.12 : 0.12;
    const pitch = Math.max(-12, Math.min(12, (Math.atan2(vy, Math.abs(vx) + 300) * 180) / Math.PI));
    return { x, y, face, pitch };
  });
}

function fishMarkup(repo, i, count) {
  const level = Math.min(1, repo.commits / 20);              // 20 commits in 30 days = full strength
  const size = 0.9 + 0.22 * level + Math.min(0.15, 0.06 * Math.log2(1 + repo.stars));
  const lane = count === 1 ? 230 : 78 + i * (300 / (count - 1));
  const pts = route(repo, i, lane);
  const look = fishArt(repo, i, level);
  const time = 44 + i * 10;
  const frames = (name, fn) => `@keyframes ${name}{${pts.map((s, k) => `${f((k * 100) / STEPS)}%{transform:${fn(s)}}`).join("")}}`;
  const css = frames(`path${i}`, (s) => `translate(${f(s.x)}px,${f(s.y)}px)`) +
    frames(`turn${i}`, (s) => `scale(${s.face.toFixed(2)},1) rotate(${f(s.face > 0 ? s.pitch : -s.pitch)}deg)`) +
    `.path${i}{animation:path${i} ${time}s linear infinite}.turn${i}{animation:turn${i} ${time}s linear infinite}`;
  const dots = Array.from({ length: Math.round(level * 12) }, (_, k) => {
    const a = rand(`${repo.name}g${k}`) * Math.PI * 2, r = 44 + rand(`${repo.name}r${k}`) * 24;
    return `<circle class="spark" style="animation-delay:-${f(k * 0.43)}s" cx="${f(Math.cos(a) * r * 1.25)}" cy="${f(Math.sin(a) * r * 0.55)}" r="${f(1 + rand(`${repo.name}s${k}`) * 1.2)}" fill="${look.accent}"/>`;
  }).join("");
  const detail = `${repo.language} · ★ ${nf.format(repo.stars)}`;
  const width = Math.round(Math.max(repo.name.length * 8.4, detail.length * 6.6) + 22);
  const label = esc(repo.name.length > 24 ? `${repo.name.slice(0, 23)}…` : repo.name);
  const s0 = pts[0];
  const svg = `<g class="path${i}" transform="translate(${f(s0.x)} ${f(s0.y)})">
<g transform="scale(${size.toFixed(2)})"><ellipse rx="78" ry="44" fill="url(#glow${i})" opacity="${f(0.15 + 0.6 * level)}"/>${dots}
<g class="turn${i}" transform="scale(${s0.face.toFixed(2)} 1)">${look.art}</g></g>
<g transform="translate(0 ${f(29 * size + 5)})"><rect x="${-width / 2}" width="${width}" height="37" rx="9" fill="#031219" fill-opacity=".68" stroke="${look.side}" stroke-opacity=".4"/>
<text class="name" y="16" text-anchor="middle">${label}</text><text class="meta" y="31" text-anchor="middle">${esc(detail)}</text></g></g>`;
  const defs = `${look.defs}<radialGradient id="glow${i}"><stop stop-color="${look.side}" stop-opacity=".55"/><stop offset="1" stop-color="${look.side}" stop-opacity="0"/></radialGradient>`;
  return { svg, css, defs };
}

/* ---------------------------------------------------------------- card */

function buildSvg({ repos, weeks }) {
  const fish = repos.map((r, i) => fishMarkup(r, i, repos.length));
  const summary = repos.map((r) => `${r.name} (${r.language}, ${r.stars} stars, ${r.commits} commits in 30 days)`).join("; ");
  const pebbles = Array.from({ length: 90 }, (_, i) =>
    `<ellipse cx="${f(rand(`px${i}`) * W)}" cy="${f(FLOOR + 8 + rand(`py${i}`) * 26)}" rx="${f(1 + rand(`pr${i}`) * 4)}" ry="${f(0.8 + rand(`pq${i}`) * 1.6)}" fill="${i % 3 ? "#2B5A5C" : "#0B2428"}" opacity=".7"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="t d">
<title id="t">The Repo Aquarium</title>
<desc id="d">${esc(summary)}</desc>
<defs>
<linearGradient id="water" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#0F4C66"/><stop offset=".35" stop-color="#0A2E49"/><stop offset=".7" stop-color="#071A30"/><stop offset="1" stop-color="#040D1C"/></linearGradient>
<linearGradient id="ray" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#B9FFF4" stop-opacity=".5"/><stop offset="1" stop-color="#B9FFF4" stop-opacity="0"/></linearGradient>
<linearGradient id="sand" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#1E4A4C"/><stop offset="1" stop-color="#08191D"/></linearGradient>
<linearGradient id="weed" x1="0" y1="1" x2="0" y2="0"><stop stop-color="#0B3D36"/><stop offset=".6" stop-color="#12806C"/><stop offset="1" stop-color="#4FE3C1"/></linearGradient>
<pattern id="scales" width="7" height="8" patternUnits="userSpaceOnUse"><path d="M0 0Q5 4 0 8M3.5 -4Q8.5 0 3.5 4M3.5 4Q8.5 8 3.5 12" fill="none" stroke="#02121C" stroke-opacity=".22" stroke-width=".9"/></pattern>
<clipPath id="tank"><rect width="${W}" height="${H}" rx="22"/></clipPath>
${fish.map((x) => x.defs).join("")}
</defs>
<style>
${font(400)}${font(600)}
text{font-family:Inter,'Segoe UI',Arial,sans-serif}
.name{font-size:14px;font-weight:600;fill:#fff}
.meta{font-size:12px;fill:#B9E6E4}
.legend{font-size:13px;fill:#BFE3E6}
${fish.map((x) => x.css).join("")}
.ray{animation:ray 11s ease-in-out infinite alternate;transform-box:fill-box;transform-origin:50% 0}
.weed{animation:sway 6s ease-in-out infinite;transform-box:fill-box;transform-origin:50% 100%}
.tail{animation:tail .9s ease-in-out infinite;transform-origin:-34px 0}
.flap{animation:flap 1.4s ease-in-out infinite;transform-origin:14px 6px}
.drift{animation:drift 14s ease-in-out infinite alternate}
.snow{animation:snow 22s ease-in-out infinite}
.bubble{animation:rise 12s linear infinite}
.spark{animation:spark 3.2s ease-in-out infinite}
@keyframes ray{from{transform:skewX(-4deg);opacity:.25}to{transform:skewX(5deg);opacity:.6}}
@keyframes sway{0%,100%{transform:skewX(-7deg)}50%{transform:skewX(7deg)}}
@keyframes tail{0%,100%{transform:scaleX(1) skewY(-7deg)}50%{transform:scaleX(.8) skewY(7deg)}}
@keyframes flap{50%{transform:rotate(22deg)}}
@keyframes drift{from{transform:translate(-26px,0)}to{transform:translate(26px,5px)}}
@keyframes snow{50%{transform:translate(22px,14px)}}
@keyframes rise{0%{transform:translate(0,0);opacity:0}10%{opacity:1}50%{transform:translate(12px,-170px)}90%{opacity:.6}100%{transform:translate(-4px,-330px);opacity:0}}
@keyframes spark{50%{opacity:.15;transform:translateY(-5px)}}
@media (prefers-reduced-motion:reduce){*{animation:none!important}}
</style>
<g clip-path="url(#tank)">
<rect width="${W}" height="${H}" fill="url(#water)"/>
<g fill="url(#ray)">${[[90, 70], [270, 40], [430, 90], [640, 50], [800, 75]].map(([x, w], i) =>
    `<path class="ray" style="animation-delay:-${i * 2.4}s" d="M${x} -10h${w * 0.6}L${x + 150 + w} 440h-${w * 1.5}Z" opacity=".35"/>`).join("")}</g>
<g class="drift">${caustics("top", 8, 40, 0.12)}</g>
${reef("far", 432, 110, "#0F3A52", 0.55)}
${reef("near", 460, 70, "#092638", 0.85)}
<path d="M0 ${FLOOR}C120 ${FLOOR - 14} 220 ${FLOOR + 12} 360 ${FLOOR}S600 ${FLOOR - 12} 720 ${FLOOR + 2}S900 ${FLOOR - 10} ${W} ${FLOOR - 4}V${H}H0Z" fill="url(#sand)"/>
${pebbles}
<g class="drift">${caustics("floor", FLOOR + 6, 24, 0.18)}</g>
${weeds(weeks)}
${snow()}
${bubbles(weeks)}
${fish.map((x) => x.svg).join("\n")}
<rect y="${H - 30}" width="${W}" height="30" fill="#020B12" fill-opacity=".75"/>
<text class="legend" x="${W / 2}" y="${H - 10}" text-anchor="middle">Each fish is a repository · Bigger and brighter = more commits in 30 days · Seaweed = weekly contributions</text>
</g>
<rect x=".5" y=".5" width="${W - 1}" height="${H - 1}" rx="22" fill="none" stroke="#1D5A66"/>
</svg>
`;
}

try {
  if (!SAMPLE && !TOKEN) throw new Error("GITHUB_TOKEN is empty");
  const data = SAMPLE ? sample() : { repos: await fetchRepos(), weeks: await fetchCalendar() };
  const svg = buildSvg(data);
  writeFileSync(OUTPUT, svg);
  console.log(`aquarium: ${data.repos.length} fish, ${(Buffer.byteLength(svg) / 1024).toFixed(0)} KB`);
} catch (error) {
  console.error(`aquarium: ${error.message}`);
  process.exitCode = 1;                   // keep the previous SVG
}
