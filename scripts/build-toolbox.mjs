// Usage (from the repo root): node scripts/build-toolbox.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import * as simpleIcons from 'simple-icons';

const categories = JSON.parse(readFileSync('data/toolbox.json', 'utf8'));
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const bySlug = new Map(
  Object.values(simpleIcons)
    .filter(icon => icon && typeof icon === 'object' && icon.slug && icon.path)
    .map(icon => [icon.slug, icon]),
);

const BW = 184;
const BH = 44;
const GAP = 10;
const MARGIN = 12;
const COLS = 3;

const luminance = hex => {
  const channels = hex.replace('#', '').match(/../g).map(h => parseInt(h, 16) / 255);
  const [r, g, b] = channels.map(c => (c <= .03928 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4));
  return .2126 * r + .7152 * g + .0722 * b;
};

const badge = (name, slug, x, y, hue) => {
  const light = '<rect x="7" y="7" width="30" height="30" rx="7" fill="#F5F7FF"/>';
  let mark;
  if (slug.startsWith('devicon:')) {
    const n = slug.slice(8);
    const logo = readFileSync(`node_modules/devicon/icons/${n}/${n}-original.svg`).toString('base64');
    mark = `${light}<image x="11" y="11" width="22" height="22" href="data:image/svg+xml;base64,${logo}"/>`;
  } else if (slug === 'sql') {          // SQL has no official logo, so this is a plain database symbol
    mark = `${light}<path d="M15 15C15 11 29 11 29 15C29 19 15 19 15 15V29C15 33 29 33 29 29V15M15 22C15 26 29 26 29 22" fill="none" stroke="#2B5FB8" stroke-width="2"/>`;
  } else {
    const icon = bySlug.get(slug);
    if (!icon) throw new Error(`No logo for "${name}" (${slug})`);
    const tile = luminance(icon.hex) > 0.45 ? '#161B27' : '#F5F7FF';
    mark = `<rect x="7" y="7" width="30" height="30" rx="7" fill="${tile}"/><path transform="translate(12 12) scale(.8333)" fill="#${icon.hex}" d="${icon.path}"/>`;
  }
  return `<g transform="translate(${x} ${y})"><rect width="${BW}" height="${BH}" rx="12" fill="#101827" stroke="${hue}" stroke-opacity=".5"/>${mark}<text x="45" y="28" font-size="${name.length > 14 ? 14 : 16}" font-weight="600" fill="#F5F7FF">${esc(name)}</text></g>`;
};

const headingIcon = {
  languages: '💻',
  frameworks: '🧰',
  'data-cloud': '🗄️',
  design: '🎨',
  devtools: '🧰',
};

mkdirSync('assets', { recursive: true });

const block = [];

categories.forEach((category, index) => {
  const rows = Math.ceil(category.items.length / COLS);
  const W = COLS * BW + (COLS - 1) * GAP + 2 * MARGIN;
  const H = rows * BH + (rows - 1) * GAP + 2 * MARGIN;

  const stars = Array.from({ length: 16 }, (_, i) => {
    const a = Math.sin((index + 1) * 12.9898 + i * 78.233) * 43758.5453;
    const b = Math.sin((index + 1) * 39.346 + i * 11.135) * 24634.6345;
    const x = Math.abs(a - Math.floor(a)) * W;
    const y = Math.abs(b - Math.floor(b)) * H;
    const r = .6 + (i % 3) * .38;
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(2)}" fill="#F5F7FF" opacity="${(.12 + (i % 4) * .06).toFixed(2)}"/>`;
  }).join('');

  const badges = category.items.map(([name, slug], i) => {
    const col = i % COLS;
    const row = Math.floor(i / COLS);
    return badge(name, slug, MARGIN + col * (BW + GAP), MARGIN + row * (BH + GAP), category.hue);
  }).join('');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(category.title)} badges" font-family="'Segoe UI',-apple-system,Arial,sans-serif">
<defs>
<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#0A1020"/><stop offset="1" stop-color="#05070D"/></linearGradient>
<radialGradient id="neb"><stop stop-color="${category.hue}" stop-opacity=".22"/><stop offset="1" stop-color="${category.hue}" stop-opacity="0"/></radialGradient>
</defs>
<rect width="${W}" height="${H}" rx="18" fill="url(#bg)" stroke="${category.hue}" stroke-opacity=".35"/>
<ellipse cx="${(W * .72).toFixed(1)}" cy="0" rx="${(W * .6).toFixed(1)}" ry="${H}" fill="url(#neb)"/>
${stars}
${badges}
</svg>
`;
  writeFileSync(`assets/toolbox-${category.id}.svg`, svg);
  console.log(`assets/toolbox-${category.id}.svg  ${Buffer.byteLength(svg)} bytes`);

  const icon = headingIcon[category.id] || '';
  block.push(`  <br/>`);
  block.push('');
  block.push(`  <h3>${icon ? `${icon} ` : ''}${esc(category.title)}</h3>`);
  block.push('  <br/>');
  block.push('  <p align="center">');
  block.push(`    <img src="assets/toolbox-${category.id}.svg" width="100%" alt="${esc(category.title)} badges" />`);
  block.push('  </p>');
});

console.log(`\n${block.join('\n')}\n`);
