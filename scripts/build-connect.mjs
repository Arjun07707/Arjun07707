// Usage (from the repo root): node scripts/build-connect.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const links = JSON.parse(readFileSync('data/links.json', 'utf8'));
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const icons = {
  code:  '<path d="M-5 -6L-11 0L-5 6M5 -6L11 0L5 6" fill="none" stroke="#F5F7FF" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>',
  orbit: '<circle r="4" fill="#F5F7FF"/><ellipse rx="12" ry="5" fill="none" stroke="#F5F7FF" stroke-width="1.5" transform="rotate(-25)"/>',
  mail:  '<path d="M-10 -7H10V7H-10ZM-10 -6L0 2L10 -6" fill="none" stroke="#F5F7FF" stroke-width="1.8" stroke-linejoin="round"/>',
};
const stars = [[196, 14, 1.1], [232, 58, .9], [214, 40, 1.4], [178, 62, .8], [246, 22, 1], [160, 12, .7]];

mkdirSync('assets', { recursive: true });
links.forEach((l, k) => {
  const dots = stars.map(([x, y, r], i) =>
    `<circle class="tw" style="animation-delay:-${(i * 1.1 + k).toFixed(1)}s" cx="${x}" cy="${y}" r="${r}" fill="#F5F7FF"/>`).join('');
  const frame = 'M17 1H243A16 16 0 0 1 259 17V55A16 16 0 0 1 243 71H17A16 16 0 0 1 1 55V17A16 16 0 0 1 17 1Z';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="260" height="72" viewBox="0 0 260 72" role="img" aria-label="${esc(l.title + ': ' + l.sub)}" font-family="'Segoe UI',-apple-system,Arial,sans-serif">
<defs>
<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#101827"/><stop offset="1" stop-color="#05070D"/></linearGradient>
<radialGradient id="neb"><stop stop-color="${l.hue}" stop-opacity=".34"/><stop offset="1" stop-color="${l.hue}" stop-opacity="0"/></radialGradient>
<radialGradient id="ball" cx=".34" cy=".3" r=".8"><stop stop-color="#FFFFFF"/><stop offset=".25" stop-color="${l.hue}"/><stop offset="1" stop-color="#0A0F1C"/></radialGradient>
</defs>
<style>
.tw{animation:tw 5s ease-in-out infinite}
.run{stroke-dasharray:.16 1.2;stroke-dashoffset:.18;animation:run 8s linear ${k * 2}s infinite}
.moon{animation:turn 9s linear infinite}
@keyframes tw{50%{opacity:.3}}
@keyframes run{0%{stroke-dashoffset:.18}35%,100%{stroke-dashoffset:-1.1}}
@keyframes turn{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.tw,.run,.moon{animation:none}}
</style>
<path d="${frame}" fill="url(#bg)" stroke="${l.hue}" stroke-opacity=".45"/>
<ellipse cx="44" cy="36" rx="70" ry="34" fill="url(#neb)"/>
${dots}
<path class="run" d="${frame}" pathLength="1" fill="none" stroke="${l.hue}" stroke-width="2" stroke-linecap="round"/>
<g transform="translate(40 36)"><circle r="19" fill="url(#ball)"/>${icons[l.icon]}<g class="moon"><circle cx="26" r="2.6" fill="${l.hue}"/></g></g>
<text x="80" y="32" font-size="18" font-weight="700" fill="#F5F7FF">${esc(l.title)}</text>
<text x="80" y="53" font-size="14" fill="#9BA8BD">${esc(l.sub)}</text>
</svg>
`;
  writeFileSync(`assets/connect-${l.id}.svg`, svg);
  console.log(`assets/connect-${l.id}.svg  ${Buffer.byteLength(svg)} bytes`);
});
