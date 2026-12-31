Final plan: Galaxy divider

This replaces your orbital divider at the same 1200 × 64 size, with the same file name, so spacing and README stay as they are. I built the script below and rendered it in Chromium, in a scratch copy only.

1. What you get
Part	Look	Motion
Spiral galaxy	Two blue-violet arms, about 140 star dots, pink and cyan clusters	Turns once every 180 s
Core	Warm cream and gold glow	Breathes every 7 s
Light trails	Fading blue-to-violet lines on both sides	Still
Stars	60 small stars, fainter toward the ends	A third twinkle
Spiked stars	White, blue and pink	Pulse every 6 s
Comet	Small streak at the upper left	Crosses in about 3 s, every 16 s
Nebula haze	Soft violet-blue glow behind everything	Still
2. The script

Save this as scripts/build-divider.mjs. It needs no packages.

js
// Usage: node scripts/build-divider.mjs [output.svg]
import { writeFileSync } from 'node:fs';

let seed = 20261231;
const rnd = () => {
  seed = (seed + 0x6D2B79F5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const n = v => +v.toFixed(1);

// spiral arms, drawn around (0,0); the parent group tilts and flattens them
const armColour = f => (f < 0.22 ? '#FFE7B0' : f < 0.6 ? '#B8A2FF' : '#5B9BFF');
let arms = '';
// soft glowing arm strokes under the dots
for (const turn of [0, Math.PI]) {
  let d = '';
  for (let i = 0; i <= 48; i++) {
    const th = 7.0 * i / 48, r = 8 * Math.exp(0.32 * th), a = th + turn;
    d += `${i ? 'L' : 'M'}${n(r * Math.cos(a))} ${n(r * Math.sin(a))}`;
  }
  arms += `<path d="${d}" stroke="url(#arm)" stroke-width="16" stroke-linecap="round" opacity=".22"/>`
        + `<path d="${d}" stroke="url(#arm)" stroke-width="3.5" stroke-linecap="round" opacity=".5"/>`;
}
for (const turn of [0, Math.PI]) {
  for (let i = 0; i < 70; i++) {
    const f = i / 69;
    const th = 7.0 * f;
    const r = Math.min(8 * Math.exp(0.32 * th) + (rnd() - 0.5) * 8, 82);
    const a = th + turn + (rnd() - 0.5) * 0.22;
    const size = 2.4 - 1.2 * f;
    arms += `<circle cx="${n(r * Math.cos(a))}" cy="${n(r * Math.sin(a))}" r="${n(size)}" fill="${i % 9 === 4 ? '#F5F7FF' : armColour(f)}" opacity="${n(1 - 0.35 * f)}"/>`;
  }
}
// two clusters riding on the arms
for (const [turn, th, colour] of [[0, 5.2, '#42D9FF'], [Math.PI, 4.4, '#FF9ACB']]) {
  const r = 8 * Math.exp(0.32 * th), a = th + turn;
  arms += `<circle cx="${n(r * Math.cos(a))}" cy="${n(r * Math.sin(a))}" r="6" fill="${colour}" opacity=".25"/>`
        + `<circle cx="${n(r * Math.cos(a))}" cy="${n(r * Math.sin(a))}" r="2.6" fill="${colour}"/>`;
}

// background stars, kept off the galaxy and the edges
const tints = ['#F5F7FF', '#F5F7FF', '#9BB8FF', '#B8A2FF', '#FFE9C7'];
let stars = '', count = 0;
while (count < 60) {
  const x = 24 + rnd() * 1152, y = 4 + rnd() * 56;
  if (x > 490 && x < 710) continue;
  const edge = Math.min(1, Math.min(x, 1200 - x) / 220);        // fade toward the ends
  const r = 0.6 + 1.1 * rnd() ** 3;
  const tw = count % 3 === 0 ? ` class="tw" style="animation-delay:-${n(rnd() * 6)}s"` : '';
  stars += `<g opacity="${n(0.3 + 0.65 * edge)}"><circle${tw} cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="${tints[count % 5]}"/></g>`;
  count++;
}
const spike = (x, y, s, colour, delay) =>
  `<g transform="translate(${x} ${y})"><path class="tw" style="animation-delay:-${delay}s" fill="${colour}" d="M0,-${s} L.9,-.9 L${s},0 L.9,.9 L0,${s} L-.9,.9 L-${s},0 L-.9,-.9Z"/></g>`;

const svg = `<svg width="1200" height="64" viewBox="0 0 1200 64" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Decorative galaxy divider">
<title>Galaxy divider</title>
<desc>A small spiral galaxy between two fading light trails, with scattered stars.</desc>
<defs>
<linearGradient id="l" x1="72" y1="0" x2="500" y2="0" gradientUnits="userSpaceOnUse"><stop stop-color="#5B9BFF" stop-opacity="0"/><stop offset="1" stop-color="#9270FF" stop-opacity=".85"/></linearGradient>
<linearGradient id="r" x1="700" y1="0" x2="1128" y2="0" gradientUnits="userSpaceOnUse"><stop stop-color="#9270FF" stop-opacity=".85"/><stop offset="1" stop-color="#5B9BFF" stop-opacity="0"/></linearGradient>
<radialGradient id="haze"><stop stop-color="#9270FF" stop-opacity=".22"/><stop offset=".6" stop-color="#3984FF" stop-opacity=".09"/><stop offset="1" stop-color="#3984FF" stop-opacity="0"/></radialGradient>
<radialGradient id="halo"><stop stop-color="#B8A2FF" stop-opacity=".55"/><stop offset=".45" stop-color="#3984FF" stop-opacity=".2"/><stop offset="1" stop-color="#3984FF" stop-opacity="0"/></radialGradient>
<radialGradient id="core"><stop stop-color="#FFFDF5"/><stop offset=".3" stop-color="#FFE7B0" stop-opacity=".95"/><stop offset="1" stop-color="#FFC857" stop-opacity="0"/></radialGradient>
<radialGradient id="arm" cx="0" cy="0" r="82" gradientUnits="userSpaceOnUse"><stop offset=".08" stop-color="#FFE7B0"/><stop offset=".42" stop-color="#B8A2FF"/><stop offset=".8" stop-color="#5B9BFF"/><stop offset="1" stop-color="#5B9BFF" stop-opacity="0"/></radialGradient>
<linearGradient id="tail" x1="-46" y1="0" x2="0" y2="0" gradientUnits="userSpaceOnUse"><stop stop-color="#42D9FF" stop-opacity="0"/><stop offset="1" stop-color="#EAFBFF"/></linearGradient>
</defs>
<style>
.spin{animation:spin 180s linear infinite}
.core{animation:glow 7s ease-in-out infinite}
.tw{animation:tw 6s ease-in-out infinite}
.comet{opacity:0;animation:comet 16s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}
@keyframes glow{50%{opacity:.7}}
@keyframes tw{50%{opacity:.25}}
@keyframes comet{0%{transform:translateX(0);opacity:0}4%{opacity:.9}14%{opacity:.9}18%{transform:translateX(370px);opacity:0}100%{transform:translateX(370px);opacity:0}}
@media (prefers-reduced-motion:reduce){.spin,.core,.tw,.comet{animation:none}}
</style>
<ellipse cx="600" cy="32" rx="330" ry="30" fill="url(#haze)"/>
<path d="M72 32H500" stroke="url(#l)" stroke-width="5" opacity=".18"/><path d="M72 32H500" stroke="url(#l)" stroke-width="1"/>
<path d="M700 32H1128" stroke="url(#r)" stroke-width="5" opacity=".18"/><path d="M700 32H1128" stroke="url(#r)" stroke-width="1"/>
${stars}
${spike(236, 17, 7, '#F5F7FF', 0)}${spike(842, 47, 6, '#9BB8FF', 2)}${spike(978, 15, 8, '#FF9ACB', 4)}
<g transform="translate(90 13)"><g class="comet"><path d="M-46 0L0-1.3V1.3Z" fill="url(#tail)"/><circle r="1.8" fill="#FFFFFF"/></g></g>
<g transform="translate(600 32) rotate(-6) scale(1 .34)"><circle r="84" fill="url(#halo)"/><g class="spin">${arms}</g></g>
<circle class="core" cx="600" cy="32" r="13" fill="url(#core)"/>
</svg>
`;
writeFileSync(process.argv[2] ?? 'assets/divider.svg', svg);
console.log(`divider written, ${Buffer.byteLength(svg)} bytes`);
3. Steps
Find your current divider's path in the README.
Create a branch and add the script.
Run node scripts/build-divider.mjs <that path>.
Commit both files. No workflow is needed, since the art uses no data.
View the branch on GitHub, then merge.

To roll back, revert the commit.

4. Test results
Check	Result
Valid XML	Passed
Same output on every run	Passed
File size	About 20 KB
Galaxy dots over a full turn	Stay between y = 4.8 and 59.2 of 64, so no clipping
Phone width (360 px)	Still reads as a galaxy
GitHub, Safari, Firefox, reduced motion	Not tested
5. Before you merge
[ ] It animates on the branch page
[ ] It looks right on your phone
[ ] With reduced motion on, the divider is still and the comet is hidden
[ ] Repeated dividers don't feel too busy