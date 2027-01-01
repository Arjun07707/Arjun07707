// Usage (from the repo root): node scripts/build-toolbox.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import * as icons from 'simple-icons';

const groups = JSON.parse(readFileSync('data/toolbox.json', 'utf8'));
const bySlug = new Map(Object.values(icons).filter(i => i && i.slug).map(i => [i.slug, i]));
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const luminance = hex => {
  const [r, g, b] = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const heading = {
  languages: 'M-4 -6L-9 0L-4 6M4 -6L9 0L4 6',
  frameworks: 'M0 -8L9 -3L0 2L-9 -3ZM-9 3L0 8L9 3',
  'data-cloud': 'M-7 -5C-7 -9 7 -9 7 -5C7 -1 -7 -1 -7 -5V5C-7 9 7 9 7 5V-5',
  design: 'M-7 7L-5 1L4 -8L8 -4L-1 5Z',
  devtools: 'M-8 -6L-2 0L-8 6M1 7H9',
};

// Layout: every tile is the same size and every row is centred
const W = 600, TW = 132, TH = 112, GAP = 12, TOP = 76, BOTTOM = 20;

const random = seed => () => {            // same seed, same sky, so rebuilds do not create new diffs
  seed = (seed + 0x6D2B79F5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const f = n => +n.toFixed(1);

const logo = (name, slug) => {            // drawn around 0,0 inside a 21px disc
  const disc = fill => `<circle r="21" fill="${fill}"/>`;
  if (slug.startsWith('devicon:')) {
    const n = slug.slice(8);
    const data = readFileSync(`node_modules/devicon/icons/${n}/${n}-original.svg`).toString('base64');
    return `${disc('#F5F7FF')}<image x="-13" y="-13" width="26" height="26" href="data:image/svg+xml;base64,${data}"/>`;
  }
  if (slug === 'sql') {                   // SQL has no official logo: a plain database symbol
    return `${disc('#F5F7FF')}<path d="M-9 -8C-9 -14 9 -14 9 -8C9 -2 -9 -2 -9 -8V9C-9 15 9 15 9 9V-8M-9 0C-9 6 9 6 9 0" fill="none" stroke="#2B5FB8" stroke-width="2.2"/>`;
  }
  const icon = bySlug.get(slug);
  if (!icon) throw new Error(`No logo for "${name}" (${slug})`);
  const back = luminance(icon.hex) > 0.45 ? '#161B27' : '#F5F7FF';
  return `${disc(back)}<path transform="translate(-13 -13) scale(1.0833)" fill="#${icon.hex}" d="${icon.path}"/>`;
};

const lines = name => {                   // long names wrap onto two lines instead of shrinking
  if (name.length <= 13) return [name];
  const i = name.lastIndexOf(' ');
  return [name.slice(0, i), name.slice(i + 1)];
};

const tile = ([name, slug], x, y, hue, n) => {
  const l = lines(name);
  const text = l.map((t, i) => `<text x="${TW / 2}" y="${l.length === 1 ? 94 : 86 + i * 17}">${esc(t)}</text>`).join('');
  return `<g transform="translate(${x} ${y})">
<rect width="${TW}" height="${TH}" rx="16" fill="#0D1322" fill-opacity=".88" stroke="${hue}" stroke-opacity=".45"/>
<rect class="run" style="animation-delay:-${f(n * 1.7)}s" width="${TW}" height="${TH}" rx="16" fill="none" stroke="${hue}" stroke-width="1.8" stroke-linecap="round" pathLength="100" stroke-dasharray="12 88"/>
<g transform="translate(${TW / 2} 40)"><circle r="29" fill="url(#halo)"/><circle r="27" fill="none" stroke="${hue}" stroke-opacity=".3"/>${logo(name, slug)}<g class="orb" style="animation-delay:-${f(n * 2.3)}s"><circle cy="-27" r="2.4" fill="#F5F7FF"/><circle cy="-27" r="5" fill="${hue}" opacity=".35"/></g></g>
<g font-size="15" font-weight="600" fill="#F5F7FF" text-anchor="middle">${text}</g>
</g>`;
};

const spiral = (rnd, hue) => {            // small two-arm galaxy beside the heading
  let dots = '';
  for (let arm = 0; arm < 2; arm++) {
    for (let i = 0; i < 46; i++) {
      const t = i / 46, a = arm * Math.PI + t * 3.6 + (rnd() - .5) * .35, r = 4 + t * 56 + (rnd() - .5) * 5;
      dots += `<circle cx="${f(Math.cos(a) * r)}" cy="${f(Math.sin(a) * r)}" r="${f(1.7 - t * 1.1)}" fill="${i % 3 ? hue : '#F5F7FF'}" opacity="${f(1 - t * .6)}"/>`;
    }
  }
  return `<g transform="translate(520 38) rotate(-12) scale(1 .44)"><g class="spin">${dots}</g><circle r="16" fill="url(#core)"/></g>`;
};

mkdirSync('assets', { recursive: true });
const readme = [];
for (const [index, g] of groups.filter(g => g.items.length).entries()) {
  const rnd = random(101 + index);
  const cols = g.cols ?? 4;
  const rows = Math.ceil(g.items.length / cols);
  const H = TOP + rows * TH + (rows - 1) * GAP + BOTTOM;
  const tiles = g.items.map((item, i) => {
    const row = Math.floor(i / cols);
    const inRow = Math.min(cols, g.items.length - row * cols);
    const left = (W - (inRow * TW + (inRow - 1) * GAP)) / 2;
    return tile(item, left + (i % cols) * (TW + GAP), TOP + row * (TH + GAP), g.hue, i);
  }).join('\n');
  const stars = Array.from({ length: Math.round(H / 2.4) }, (_, i) => {
    const big = i % 11 === 0;
    const tw = i % 4 === 0 ? ` class="tw" style="animation-delay:-${f(rnd() * 5)}s"` : '';
    return `<circle${tw} cx="${f(6 + rnd() * (W - 12))}" cy="${f(6 + rnd() * (H - 12))}" r="${f(big ? 1.4 : .4 + rnd() * .6)}" fill="${big ? '#B8D4FF' : '#F5F7FF'}" opacity="${f(.25 + rnd() * .55)}"/>`;
  }).join('');
  const label = `${g.title}: ${g.items.map(i => i[0]).join(', ')}`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}" font-family="'Segoe UI',-apple-system,Arial,sans-serif">
<defs>
<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#0B1020"/><stop offset=".55" stop-color="#070A14"/><stop offset="1" stop-color="#0C0A1C"/></linearGradient>
<radialGradient id="neb"><stop stop-color="${g.hue}" stop-opacity=".3"/><stop offset=".55" stop-color="${g.hue}" stop-opacity=".1"/><stop offset="1" stop-color="${g.hue}" stop-opacity="0"/></radialGradient>
<radialGradient id="neb2"><stop stop-color="#3984FF" stop-opacity=".24"/><stop offset="1" stop-color="#3984FF" stop-opacity="0"/></radialGradient>
<radialGradient id="core"><stop stop-color="#FFF4DD"/><stop offset=".35" stop-color="#FFC857" stop-opacity=".6"/><stop offset="1" stop-color="#FFC857" stop-opacity="0"/></radialGradient>
<radialGradient id="halo"><stop offset=".5" stop-color="${g.hue}" stop-opacity=".35"/><stop offset="1" stop-color="${g.hue}" stop-opacity="0"/></radialGradient>
<linearGradient id="rule"><stop stop-color="${g.hue}" stop-opacity=".9"/><stop offset="1" stop-color="${g.hue}" stop-opacity="0"/></linearGradient>
<linearGradient id="tail"><stop stop-color="#F5F7FF" stop-opacity="0"/><stop offset="1" stop-color="#F5F7FF"/></linearGradient>
<clipPath id="card"><rect width="${W}" height="${H}" rx="18"/></clipPath>
</defs>
<style>
.tw{animation:tw 5s ease-in-out infinite}
.orb{animation:turn 9s linear infinite}
.spin{animation:turn 40s linear infinite}
.run{animation:run 8s linear infinite}
.comet{animation:comet 11s linear -${index * 2.2}s infinite;opacity:0}
@keyframes tw{50%{opacity:.08}}
@keyframes turn{to{transform:rotate(360deg)}}
@keyframes run{to{stroke-dashoffset:-100}}
@keyframes comet{0%{transform:translateX(0);opacity:0}2%{opacity:1}14%{opacity:1}18%{transform:translateX(500px);opacity:0}100%{transform:translateX(500px);opacity:0}}
@media (prefers-reduced-motion:reduce){.tw,.orb,.spin,.run,.comet{animation:none}.run{display:none}}
</style>
<rect width="${W}" height="${H}" rx="18" fill="url(#bg)"/>
<g clip-path="url(#card)">
<ellipse cx="520" cy="30" rx="230" ry="130" fill="url(#neb)"/>
<ellipse cx="40" cy="${H}" rx="280" ry="150" fill="url(#neb)"/>
<ellipse cx="380" cy="${f(H * .72)}" rx="250" ry="110" fill="url(#neb2)"/>
${stars}
${spiral(rnd, g.hue)}
</g>
<rect x=".5" y=".5" width="${W - 1}" height="${H - 1}" rx="18" fill="none" stroke="${g.hue}" stroke-opacity=".45"/>
<path d="${heading[g.id] ?? 'M0 -8L2 -2L8 0L2 2L0 8L-2 2L-8 0L-2 -2Z'}" transform="translate(30 36)" fill="none" stroke="${g.hue}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
<text x="50" y="43" font-size="20" font-weight="700" fill="#F5F7FF">${esc(g.title)}</text>
<rect x="18" y="60" width="564" height="1.2" fill="url(#rule)"/>
<g transform="translate(18 60.6)"><g class="comet"><rect x="0" y="-1" width="48" height="2" rx="1" fill="url(#tail)"/><circle cx="48" r="2.4" fill="#F5F7FF"/></g></g>
${tiles}
</svg>
`;
  writeFileSync(`assets/toolbox-${g.id}.svg`, svg);
  readme.push(`<p align="center"><img src="./assets/toolbox-${g.id}.svg" width="600" alt="${esc(label)}"></p>`);
}
console.log(`\nPaste this under your Toolbox heading:\n\n${readme.join('\n')}`);
