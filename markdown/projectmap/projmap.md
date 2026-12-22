Plan: Galaxy Project Map between "Currently Exploring" and "Featured Projects"

I haven't run any of this. The zip held only a text transcription of the reference screenshot, so there was nothing else to extract.

What your pasted GitSkins markdown contains
Block	What it is	Use it?
map-graph	The node graph with your avatar at the centre	Rebuild, in galaxy style
map-legend	The language count row under the graph	Rebuild, as a static legend
map-card ×4 (Up close)	Four repo cards	Skip. Featured Projects follows right after and says the same thing.
atlas-log	26-week contribution strip	Skip. Your graph and streak cards already cover it.
atlas-about	An about banner whose alt text says "Open Source Contributor	Cybersecurity | Designer…" | Skip. Those claims aren't on your profile, and your master prompt forbids invented ones.
Route: build it yourself

GitSkins renders these as hosted images with only a light or dark mode, so the reference's dark-green look can't be recoloured. I couldn't verify the price of this template either. Your other cards are self-hosted for the same reasons, so I'd build this the same way. Only a new script, workflow, SVG and one README block are added. Every other section stays as it is.

The honest-data problem, and a better design

You have 3 real projects with 0 stars. In the reference, "size is stars" and lines join 15 repos. Copied literally, you'd get three identical circles in a triangle. Your hero already shows repos as stars, so the map should add something the hero doesn't: how projects connect.

Element	Meaning
Avatar at the centre	You
Planet	A project. Radius is code size (22 + 18·√(KB ÷ maxKB)), with its language logo inside, as in the reference.
Small star hub	A technology shared by two or more projects, labelled
Line	"This project lists this technology as a dependency"
Tiny moon	A technology used by only one project

The caption says "Size is code size", not stars. A ★ n appears in a node's sub-line only when n is above 0, so it never shows ★ 0. SIZE_BY = 'stars' is a one-line switch for later.

From your Stack lines, I'd expect Next.js, TypeScript and Tailwind CSS to link all three projects, and Firebase to link AI Claims Ace and InsurEase. That's a prediction from your README, so Step 8 checks it against the real files.

Step 0: Safety

Back up README.md. Check how the divider between sections is written today (probably assets/cosmic-divider.svg), so the new block matches.

Step 1: Data (scripts/build-project-map.mjs, Node 20, no dependencies)

Everything uses the workflow's built-in token on public data.

GET /users/Arjun07707/repos: name, fork, archived, stargazers_count, topics, pushed_at. Exclude forks and the Arjun07707 profile repo, which receives bot commits and isn't a project. The cap is the 8 largest.
GET /repos/{repo}/languages: the main language (largest bytes) and code size (sum of bytes). This is the same calculation as your hero, so each project's TypeScript · 475 KB should match the hero's numbers. Use that as a cross-check.
GET /repos/{repo}/contents/package.json: the dependency names, which become technologies.
Allowlist map: only known packages become hubs, so eslint and similar never show up.
js
const TECH = {
  next: 'Next.js', react: 'React', typescript: 'TypeScript', tailwindcss: 'Tailwind CSS',
  firebase: 'Firebase', mongoose: 'Mongoose', mongodb: 'MongoDB', zod: 'Zod',
  jsonwebtoken: 'JWT', jose: 'JWT', genkit: 'Genkit', recharts: 'Recharts',
  '@genkit-ai/googleai': 'Google AI', '@radix-ui/*': 'Radix UI',
};
Fallback: if there's no package.json, use the repo's topics and languages. If a repo has neither, it appears as a lone planet.
Hubs: technologies used by 2 or more projects, at most 6, most-shared first. Technologies used by one project become moons (at most 4 per project, +n beyond that).
Avatar: fetch https://github.com/Arjun07707.png?size=160 and embed it as base64, since an SVG shown as an image can't load external pictures.
If any API call fails, exit without writing, so the last good SVG stays live.

Language logos come from Simple Icons paths copied into scripts/lang-icons.mjs. I haven't copied any path data. Check the license file when you do (my understanding is CC0), and fall back to a TS-style text badge for any language not in the map.

Step 2: Layout (viewBox 760×450, centre (380, 190))
Item	Rule
Eyebrow	PROJECT MAP at (24, 34), 14 units, letter-spaced, #9BA8BD. The title and intro stay as README text (Step 6).
Avatar	r=34, #FFC857 ring (the same gold as your Solar System sun), with a faint dashed orbit ellipse around it
Projects	Evenly spaced on an ellipse (rx=210, ry=120), starting at the upper left. Three projects land at about (198,130), (562,130) and (380,310).
Shared hubs	Used by every project: on an inner ellipse (rx 120, ry 66), in the gaps between planets. Used by only some: on an outer ellipse at the mean angle of their projects.
Edges	A curved line from each hub to each project it serves
Moons	Radius 4 to 5, on a ring of r + 14 around their planet, unlabelled
Labels	Project name 16/700 #F5F7FF, then TypeScript · 475 KB 14/500 #9BA8BD, placed on the side facing away from the centre. Hub labels 14/600.
Legend	A bottom row at y=432: ● project · size = code size, ✦ shared technology, · moon = one project only, — uses (14 units)

Edges bow outward: the control point is the midpoint plus the unit normal pointing away from the centre, scaled by 0.18 × length. That keeps a line from a top hub to the far project from slicing through your avatar.

Nothing goes below 14 units, no text uses #68758A, and fonts are system fonts only. At 760 units wide the image shows slightly above 1:1 on desktop. On a 390px phone it scales to about 0.5, so labels render near 7px. That's the same trade-off as your other cards, and the real text for each project sits below in Featured Projects.

Step 3: Galaxy styling (consistent with your other cards)
Card: #05070D to #0A0F1C, with a blue-to-violet border at about 50% opacity.
Nebula: a blue ellipse behind the centre (16%) and a violet one lower right (14%), never above 8% behind any text.
Stars: about 40 seeded stars that stay put between runs, in the three-tier set from your Currently Exploring plan. They stay out of text boxes, node footprints and the avatar zone, each with 6 units of padding.
Planets: the same radial-gradient sphere look you liked in the Solar System, with each project keeping the hue it has in Featured Projects (Employee Management blue #3984FF, AI Claims Ace violet #9270FF, InsurEase cyan #42D9FF). Tying hue to project across the page is the detail that makes the sections read as one set.
Hubs: small 4-point stars in #CFE0FF, with a faint halo.
Edges: 1px, a gradient from the hub colour to the project hue at about 40% opacity.
No blur filters and no glow behind text.
Step 4: Animation (ambient only, text never moves)

Following your feedback on the stats cards, the first frame is the finished map. Nothing fades in or out, and no label moves.

Effect	Motion	Cycle
Edge beams	A short light dash travels hub to project along each edge, one edge at a time, then rests	10 s
Moons	Orbit their planet	12 to 24 s, different per planet
Hub pulse	A soft ring expands from each hub	6 s, staggered
Avatar	Halo breathes between 35% and 60%, and the dashed orbit ring turns	8 s, 90 s
Stars	Twinkle in three groups, never below 50%	5, 7 and 11 s

All CSS, so the reduced-motion setting stops everything:

css
.pm-beam { fill: none; stroke-dasharray: .12 2; stroke-dashoffset: .12; animation: pm-run 10s linear infinite }
@keyframes pm-run { 0% { stroke-dashoffset: .12 } 40%,100% { stroke-dashoffset: -1 } }
.pm-moon { animation: pm-orbit 16s linear infinite }
@keyframes pm-orbit { to { transform: rotate(360deg) } }
.pm-halo { animation: pm-breathe 8s ease-in-out infinite }
@keyframes pm-breathe { 0%,100% { opacity: .35 } 50% { opacity: .6 } }
@media (prefers-reduced-motion: reduce) { [class*="pm-"] { animation: none } }
Beams: each is a copy of the edge path with pathLength="1". They're open paths, so the dash starts hidden just before the start and ends past the end, with the rest built into the keyframes. The delay is edgeIndex × 10 s ÷ edgeCount, so only one beam is on screen at a time.
Moons: the script sets each transform-origin to its planet's centre in viewBox units. I haven't tested this in a browser, so Step 8 checks it.
Optional (off): SHOOTING = false adds one short shooting star, limited to the sky margin.
Step 5: Workflow (new file, others untouched)

.github/workflows/project-map.yml:

yaml
name: Project Map
on:
  schedule:
    - cron: "30 21 * * *"   # 03:00 IST, after your other jobs
  workflow_dispatch:
permissions:
  contents: write
concurrency:
  group: project-map
  cancel-in-progress: true
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - name: Build project map
        run: node scripts/build-project-map.mjs
        env:
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
          USERNAME: Arjun07707
      - name: Commit
        run: |
          git config user.name github-actions
          git config user.email github-actions@github.com
          git add assets/project-map.svg
          git diff --cached --quiet || git commit -m "chore: update project map [skip ci]"
          git pull --rebase
          git push

git pull --rebase and the staggered time avoid collisions with your other jobs, and [skip ci] keeps the commit from retriggering your snake workflow.

Step 6: README block

Run the workflow once first so the SVG exists. Then insert this after the end of Currently Exploring and before the Featured Projects heading. Match your existing heading style, and reuse your divider so the rhythm stays the same.

markdown
## Project Map

How my projects connect through the technologies they share.

<div align="center">
  <img src="./assets/project-map.svg" alt="Project map: my repositories linked by the technologies they share" width="100%">
</div>

The heading and intro line are suggestions, so adjust the wording. I kept a short static alt text on purpose, because anything detailed would go stale. The accessible equivalent is the Featured Projects text right below, which already lists each stack.

Step 7: Guards
Check	Rule
Animation allowlist	Only pm- classes animate, no <text> or its ancestors animate, and there are no <animate> elements
First frame	Every node, label, edge and the avatar is fully visible at time zero
Label fit and overlap	Text widths (chars × size × 0.58) fit, labels don't overlap each other, any node or the legend, and all stay inside x 24 to 736
Avatar clearance	Every sampled point on every edge stays at least avatarR + 10 from the centre
Decor	No star inside a text box, node or the avatar zone
Honesty	The caption never says "stars" unless SIZE_BY = 'stars', ★ shows only when above 0, and every hub is a technology found in at least two repos' dependencies
Contrast	Every text and background pair at 4.5:1 or better
Validity	xmllint --noout, and file under about 60 KB
Step 8: Tests

Add --sample and --test modes.

Case	Expected
Your real repos	3 planets, hubs for Next.js, TypeScript, Tailwind CSS and Firebase (if your package.json files confirm it), and sizes matching your hero's KB figures
1 project	A lone planet with moons, no hubs, no beams
0 projects	The avatar alone, with the note No public projects yet
8 projects	The layout stays clear of overlaps, and the cap applies
A fork and an archived repo	The fork is excluded, and the archived one is dimmed
No package.json	It falls back to topics and languages
One project with 12 unique dependencies	4 moons plus +8
Reduced motion on	A fully still map
Step 9: Ship and verify
Commit the script, the icons file and the workflow, run Project Map from the Actions tab, then add the README block.
Hard-refresh your profile (Ctrl+Shift+R). GitHub may cache old images for a few minutes.
To roll back, delete the README block and revert the commit.
[ ] The map sits between Currently Exploring and Featured Projects, with spacing and dividers matching the neighbours
[ ] Each hub's lines go only to projects that really list that technology, and they match the Stack lines in Featured Projects
[ ] Sizes match the hero's code-size figures
[ ] No line passes through the avatar, and no label collides
[ ] Record 60 seconds: text never moves or fades, and only beams, moons, halos and twinkles do
[ ] Looks right on GitHub's light and dark themes and at phone width
[ ] The README diff is only the new block
Risks
Sparse graph: with 3 projects the map is small and fairly symmetrical. Hubs make it meaningful, and it grows as you add repos.
Edge meaning: a line means a declared dependency, not how deeply a project uses it. The legend says so.
Untested details: the orbit origins and beam dashes need a real-browser check.
Caching: GitHub may show the old image for a few minutes.
Effort
Data layer and allowlist (45 min)
Layout and edge routing (50 min)
Galaxy styling (40 min)
Animation (25 min)
Guards, tests and cross-width check (35 min)
Workflow and README (15 min)