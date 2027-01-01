// Adds the Engineering Impact panel and galaxy animations on top of the city card.
// Runs after build-city-card.mjs.  Local preview with made-up numbers: node scripts/add-city-impact.mjs --sample
import { readFileSync, writeFileSync } from 'node:fs';

const FILE = 'assets/contribution-city.svg';
const LOGIN = process.env.GITHUB_REPOSITORY_OWNER || 'Arjun07707';
const SAMPLE = process.argv.includes('--sample');
const { projects } = JSON.parse(readFileSync('data/impact.json', 'utf8'));

async function githubNumbers() {
  if (SAMPLE) return { prs: 0, issues: 0, repos: 12, languages: 5 };
  const query = `query($login:String!,$issues:String!){
    user(login:$login){
      pullRequests(states:MERGED){totalCount}
      repositories(first:100,ownerAffiliations:OWNER,isFork:false,privacy:PUBLIC){nodes{isArchived primaryLanguage{name}}}
    }
    search(type:ISSUE,query:$issues){issueCount}
  }`;
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `bearer ${process.env.GITHUB_TOKEN}`, 'User-Agent': 'city-impact' },
    body: JSON.stringify({ query, variables: { login: LOGIN, issues: `assignee:${LOGIN} type:issue is:closed reason:completed` } }),
  });
  const body = await res.json();
  if (!res.ok || body.errors) throw new Error(`GitHub query failed: ${JSON.stringify(body.errors ?? body)}`);
  const repos = body.data.user.repositories.nodes.filter(r => !r.isArchived);
  return {
    prs: body.data.user.pullRequests.totalCount,
    issues: body.data.search.issueCount,
    repos: repos.length,
    languages: new Set(repos.map(r => r.primaryLanguage?.name).filter(Boolean)).size,
  };
}

const n = await githubNumbers();
// Priority order. The first four above zero are shown, so a metric never appears as 0.
const metrics = [
  { value: projects.length, label: ['Featured', 'projects'], hue: '#42D9FF' },
  { value: n.prs, label: ['PRs', 'merged'], hue: '#9270FF' },
  { value: n.issues, label: ['Issues', 'resolved'], hue: '#5B9BFF' },
  { value: n.repos, label: ['Repos', 'maintained'], hue: '#5B9BFF' },
  { value: projects.filter(p => p.demo).length, label: ['Live', 'demos'], hue: '#9270FF' },
  { value: n.languages, label: ['Main', 'languages'], hue: '#B8A2FF' },
].filter(m => m.value > 0).slice(0, 4);

const f = v => +v.toFixed(1);
const tower = (m, i) => {
  const x = 364 + i * 96, y = 282;
  const windows = [0, 1, 2, 3, 4].map(k =>
    `<rect class="ci-win" style="animation-delay:-${f((i * 5 + k) * .7)}s" x="${x + 20 + k * 11}" y="${y + 91}" width="6" height="5" rx="1" fill="${m.hue}"/>`).join('');
  return `<line x1="${x + 44}" y1="${y - 7}" x2="${x + 44}" y2="${y}" stroke="${m.hue}"/>
<circle class="ci-lamp" style="animation-delay:-${f(i * .8)}s" cx="${x + 44}" cy="${y - 9}" r="2.5" fill="${m.hue}"/>
<line x1="${x + 44}" y1="${y + 102}" x2="${x + 44}" y2="392" stroke="#42D9FF" stroke-opacity=".6"/>
<rect x="${x}" y="${y}" width="88" height="102" rx="10" fill="#0D1426" stroke="${m.hue}" stroke-opacity=".55"/>
<rect class="ci-run" style="animation-delay:-${f(i * 2)}s" x="${x}" y="${y}" width="88" height="102" rx="10" fill="none" stroke="${m.hue}" stroke-width="2" pathLength="100" stroke-dasharray="14 86"/>
<g text-anchor="middle" font-family="'Segoe UI',-apple-system,Arial,sans-serif"><text x="${x + 44}" y="${y + 37}" font-size="32" font-weight="700" fill="#F5F7FF">${m.value}</text>
<text x="${x + 44}" y="${y + 60}" font-size="14" fill="#C9D4EA">${m.label[0]}</text><text x="${x + 44}" y="${y + 77}" font-size="14" fill="#C9D4EA">${m.label[1]}</text></g>
${windows}`;
};

let galaxy = '';
for (let arm = 0; arm < 2; arm++) for (let i = 0; i < 40; i++) {
  const t = i / 40, a = arm * Math.PI + t * 3.6, r = 4 + t * 46;
  galaxy += `<circle cx="${f(Math.cos(a) * r)}" cy="${f(Math.sin(a) * r)}" r="${f(1.6 - t)}" fill="${i % 3 ? '#9270FF' : '#F5F7FF'}" opacity="${f(1 - t * .6)}"/>`;
}
const meteors = [[640, 24, 0], [720, 118, 3.5], [560, 60, 7]].map(([x, y, d]) =>
  `<g transform="translate(${x} ${y}) rotate(150)"><g class="ci-meteor" style="animation-delay:${d}s"><rect x="-52" y="-1" width="52" height="2" rx="1" fill="url(#ci-tail)"/><circle r="2.2" fill="#F5F7FF"/></g></g>`).join('');
const sparks = [[468, 228, .8], [592, 118, .6], [756, 246, .9], [932, 190, .7], [520, 222, .5]].map(([x, y, k], i) =>
  `<g transform="translate(${x} ${y}) scale(${k})"><path class="ci-spark" style="animation-delay:-${f(i * 1.1)}s" d="M0 -8Q1 -1 8 0Q1 1 0 8Q-1 1 -8 0Q-1 -1 0 -8Z" fill="${i % 2 ? '#FFC857' : '#BFE9FF'}"/></g>`).join('');
const PATH = 'M408 392H736C800 392 840 384 862 352';

const panel = `<!--impact-start-->
<g class="ci">
<defs><linearGradient id="ci-tail"><stop stop-color="#F5F7FF" stop-opacity="0"/><stop offset="1" stop-color="#F5F7FF"/></linearGradient></defs>
<style>
.ci-spin{animation:ci-turn 36s linear infinite}
.ci-orbit{animation:ci-turn 12s linear infinite}
.ci-flow{animation:ci-flow 3s linear infinite}
.ci-run{animation:ci-run 7s linear infinite}
.ci-win{animation:ci-win 5s ease-in-out infinite}
.ci-lamp{animation:ci-win 3s ease-in-out infinite}
.ci-spark{animation:ci-spark 6s ease-in-out infinite}
.ci-meteor{animation:ci-meteor 11s ease-in infinite;opacity:0}
@keyframes ci-turn{to{transform:rotate(360deg)}}
@keyframes ci-flow{to{stroke-dashoffset:-36}}
@keyframes ci-run{to{stroke-dashoffset:-100}}
@keyframes ci-win{50%{opacity:.2}}
@keyframes ci-spark{50%{transform:scale(.3);opacity:.25}}
@keyframes ci-meteor{0%{transform:translateX(0);opacity:0}2%{opacity:1}10%{opacity:1}14%{transform:translateX(120px);opacity:0}100%{transform:translateX(120px);opacity:0}}
@media (prefers-reduced-motion:reduce){.ci-spin,.ci-orbit,.ci-flow,.ci-run,.ci-win,.ci-lamp,.ci-spark,.ci-meteor{animation:none}.ci-run{display:none}}
</style>
<g transform="translate(628 66) rotate(-14) scale(1 .45)"><g class="ci-spin">${galaxy}</g><circle r="7" fill="#FFC857" opacity=".8"/></g>
${meteors}${sparks}
<g transform="translate(866 318) scale(1 .38)"><circle r="86" fill="none" stroke="#9270FF" stroke-opacity=".4" stroke-width="1.5"/><g class="ci-orbit"><circle cy="-86" r="5" fill="#42D9FF"/><circle cy="86" r="3" fill="#FFC857"/></g></g>
<path d="${PATH}" fill="none" stroke="#3984FF" stroke-opacity=".3" stroke-width="5"/>
<path d="${PATH}" fill="none" stroke="#42D9FF" stroke-opacity=".7" stroke-width="1.5"/>
<path class="ci-flow" d="${PATH}" fill="none" stroke="#F5F7FF" stroke-width="3" stroke-linecap="round" stroke-dasharray="2 34"/>
<text x="364" y="262" font-family="'Segoe UI',-apple-system,Arial,sans-serif" font-size="14" letter-spacing="3" fill="#9BA8BD">ENGINEERING IMPACT</text>
${metrics.map(tower).join('\n')}
</g>
<!--impact-end-->
`;

let svg = readFileSync(FILE, 'utf8').replace(/<!--impact-start-->[\s\S]*?<!--impact-end-->\n/, '');
const end = svg.lastIndexOf('</g>\n</svg>');
if (end < 0) throw new Error('City card layout changed: closing tags not found');
svg = svg.slice(0, end) + panel + svg.slice(end);
writeFileSync(FILE, svg);
console.log('impact panel:', metrics.map(m => `${m.value} ${m.label.join(' ')}`).join(' | '));
