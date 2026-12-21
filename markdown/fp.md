Plan: Galaxy makeover of Featured Projects
The key constraint: links and text

A README image can't contain working links, and its text isn't selectable. Your project descriptions are long and include honest caveats (for example, that InsurEase's data layer is mocked and its login isn't connected to real authentication). They need to stay readable, so I'd split each project in two:

Part	Where it lives
Number, category tag, title, hero art	A galaxy banner SVG, wrapped in a link to the repository
Description, Stack line, Repository and Live demo links	Real README text, unchanged

That keeps the galaxy design where it carries the most impact. The long text still reflows on a phone, stays selectable, and keeps its working links. The alternative is a full-image card with everything inside, which looks more uniform but shrinks the paragraphs to about 8px on a phone and loses selectable text. I'd only choose that if you prefer it, and the changes are small (move the text into the SVG, keep the links below as real text).

Scope
Changes: the three tables become three blocks of banner image plus the same text.
Unchanged: the heading, the intro line ("Selected work across product engineering, applied AI, and insurance workflows."), every word of the descriptions, the Stack lines, the Repository and Live demo links, and every other section.
Tag, title and stack text: copied byte for byte from your current README. I'm not rewriting claims, and the build fails if any text differs (Step 7).
Step 0: Snapshot (10 min)
Back up README.md.
Save the current section as featured.snapshot.md, so Step 7 can compare against it.
Note each project's exact tag, title, repo URL, and whether it has a Live demo (only Employee Management System does in your screenshot).
Step 1: Banner layout (viewBox 760×168, left-aligned like now)
Zone	Spec
Art zone	x 0 to 168, with a hairline divider at x=168 (a vertical gradient from the hue at 35% to transparent), echoing the number cell's divider in your current table
Number chip	40×24 rounded rectangle at (20, 20), #101827 fill, #202C40 border, 01 in 15-unit monospace, in the card's hue
Tag	x=192, baseline 44, 14 units, weight 600, caps, 1.6 letter-spacing, #9BA8BD
Title	x=192, baseline 96, 28 units, weight 700, #F5F7FF
Accent rule	A 36×2 line in the hue at (192, 116)

The longest title (27 characters at 28 units) comes to about 440 units, in a 544-unit space. The tag is about 330. On desktop the banner shows slightly above 1:1. On a 390px phone it scales to about 0.5, so the title lands near 14px, which is fine. The tag shrinks to about 7px, but it's a decorative repeat of the alt text.

The text floor is 14 units, and no text uses #68758A. Use system fonts only, with no outlines.

Step 2: One design system, three worlds

Common to all three, so it reads as one set:

Surface: #0B1328 to #05070D, a 1px #1A2744 border, and a top rim light in the hue.
Sky: a seeded star field (about 22 stars, mostly tiny and dim, with one or two spiked ones, coloured by star temperature), and a faint diagonal Milky Way band across the art zone only.
Nebula: a radial gradient in the hue at about 20%, behind the art, fading out before it reaches the title text. It sits at 8% or less behind any text.
Rules: no blur filters and no glow behind text. Each card has 70 elements at most.
Project	Hue	Hero art (the idea behind it)
01 Employee Management	Blue #3984FF	Org constellation. One root star branching to three children and two grandchildren, joined by hairline lines. It reads as a team hierarchy, and nods to role-based access.
02 AI Claims Ace	Violet #9270FF	Observatory scope. Dashed concentric rings around a central star, with a scan wedge and three blip stars on the rings: claim intake and fraud signals being scanned.
03 InsurEase	Cyan #42D9FF	Shielded planet. A small ringed planet inside two protective dome arcs, with three satellites: protection and policies orbiting.

The art stays inside about a 52-unit radius of the zone's centre (84, 84), and stars stay out of the art's bounding box and every text box, each with 6 units of padding.

I'm not adding status badges such as "Live" or "Prototype", because the section's text already says what's true, and a badge would be a claim of my own. Likewise the banner only repeats what's in your README.

Step 3: Animation (ambient, CSS only, text never moves)

The first frame is the finished banner. Nothing fades, loops back to empty or moves the text.

Banner	Motion	Cycle
01	A pulse ring on the root star, and a light beam that travels down each branch in turn, like permissions propagating, then rests	6 s, 8 s
02	The scan wedge rotates, and each blip brightens as the wedge passes it	9 s
03	Satellites orbit at three speeds, a glint travels along the dome arc, and a soft ring expands from the planet and meets the shield	14, 18 and 23 s, and 10 s
All	Star twinkle in three groups, never below 50% opacity	5, 7 and 11 s

All of it is CSS, so the reduced-motion setting stops every effect:

css
.fp-sweep { transform-origin: 84px 84px; animation: fp-rot 9s linear infinite }
@keyframes fp-rot { to { transform: rotate(360deg) } }
.fp-blip  { animation: fp-blip 9s ease-out infinite }              /* delay = angle/360 × 9s, set per blip */
@keyframes fp-blip { 0%,100% { opacity: .45 } 6% { opacity: 1 } 30% { opacity: .45 } }
.fp-beam  { fill: none; stroke-dasharray: .14 2; stroke-dashoffset: .14; animation: fp-run 8s linear infinite }
@keyframes fp-run { 0% { stroke-dashoffset: .14 } 50%,100% { stroke-dashoffset: -1 } }
.fp-tw1 { animation: fp-tw 5s ease-in-out infinite }
.fp-tw2 { animation: fp-tw 7s ease-in-out -2s infinite }
.fp-tw3 { animation: fp-tw 11s ease-in-out -5s infinite }
@keyframes fp-tw { 0%,100% { opacity: .5 } 50% { opacity: 1 } }
@media (prefers-reduced-motion: reduce) { [class*="fp-"] { animation: none } }
Blip sync: the script computes each blip's animation-delay from its angle relative to the sweep's start, so a blip brightens when the wedge reaches it. The delay numbers depend on the real geometry. I haven't tested this in a browser.
Beams: each is a copy of a branch path with pathLength="1". They're open paths, so the dash starts hidden just before the start and ends past the end, with a rest built into the keyframes. A closed-ring wrap trick doesn't apply here.
Nothing flashes. Every effect is a soft brightening of something already visible, and the three banners use different periods, so they never pulse together.
Optional (off): SHOOTING = false adds one short shooting star per banner, inside the art zone only, so it can never cross text.
Step 4: README block (left-aligned, same as now)

Replace each table with this structure, keeping your own text lines exactly as they are (the first block shows the pattern):

markdown
<a href="https://github.com/Arjun07707/employee_management">
  <img src="./assets/featured-01.svg" alt="01 · FULL-STACK · PRODUCT ENGINEERING · Employee Management System" width="100%">
</a>

A full-stack employee operations platform with JWT authentication, … (your existing paragraph, unchanged)

**Stack** Next.js 16 · TypeScript · MongoDB · Mongoose · Tailwind CSS · Zod · JWT

[Repository](https://github.com/Arjun07707/employee_management) · [Live demo](YOUR-EXISTING-LIVE-DEMO-URL)

Repeat for featured-02.svg (AI Claims Ace, Repository link only) and featured-03.svg (InsurEase, Repository link only), using the repo URLs from your current section. Keep the Live demo URL exactly as it is in your README. Leave one blank line between blocks so the spacing matches today's. Keep the alt text in sync with the tag and title.

If you prefer a faint separator, add a horizontal rule between projects. Otherwise the banner's own border already marks each one.

Step 5: Producing the three SVGs

Route A (static, no workflow, recommended): I write the three SVGs here in chat, and you create assets/featured-01.svg to -03.svg through GitHub's browser editor (Add file, then Create new file). No scripts, secrets or workflows. Re-edit only when a project changes.

Route B (generated): data/featured.json (number, tag, title, hue, art, repo URL) plus scripts/build-featured.mjs (Node 20, no dependencies), run by a path-filtered workflow:

yaml
name: Featured Projects
on:
  push:
    branches: [main]
    paths: [data/featured.json, scripts/build-featured.mjs]
  workflow_dispatch:
permissions:
  contents: write
concurrency:
  group: featured
  cancel-in-progress: true
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - run: node scripts/build-featured.mjs
      - name: Commit
        run: |
          git config user.name github-actions
          git config user.email github-actions@github.com
          git add assets/featured-0*.svg
          git diff --cached --quiet || git commit -m "chore: update featured banners [skip ci]"
          git pull --rebase
          git push

The generated SVGs aren't in the path filter, so the commit can't retrigger itself. Route B only pays off if you'll add or edit projects often.

Step 6: Guards (Route B script, or run by hand for Route A)
Check	Rule
Text identical	The tag, title and alt text equal featured.snapshot.md byte for byte (including & escaped as &amp; and the · separators)
Fit	chars × size × 0.58 stays inside its box, with 6% spare
Animation allowlist	Only fp- classes animate, no <text> or ancestor of one animates, and there are no <animate> elements
First frame	Every text, art element and chip is fully visible at time zero
Decor	No star inside a text box, chip or art bounding box (with 6 units of padding)
Contrast	Every text and background pair at 4.5:1 or better
Budget	At most 70 elements per banner, under 30 KB each, xmllint --noout
Step 7: Verify
Commit the SVGs and the README change. If a banner looks stale, add ?v=2 to its src once.
Hard-refresh your profile (Ctrl+Shift+R). GitHub may cache old images for a few minutes.
To roll back, restore the README backup (and delete the SVGs if you like).
[ ] Each banner shows the right number, tag and title, and clicking it opens the right repository
[ ] Descriptions, Stack lines, Repository and Live demo links are exactly what they are now
[ ] Record 60 seconds: text, chips and the banner never move or fade, and only the beams, scan wedge, satellites, glints and twinkles do
[ ] Each blip brightens when the wedge reaches it
[ ] Your reduced-motion setting turns everything off, leaving three finished banners
[ ] The three banners look like one family, each with its own hue and hero art
[ ] Check GitHub's light and dark page themes, and phone width (the text below the banners should reflow normally)
[ ] The README diff is only the table-to-block swap
Tuning
If you see	Change
Looks busy	Remove the Milky Way band, then the blips' brightening
Banner feels too plain	Raise nebula opacity to 24% (never behind text)
Title feels cramped	Reduce it to 26 units
Wedge looks too strong	Lower its opacity to 0.12
Risks
Text isn't selectable in the banner: the alt text carries the number, tag and title, and everything else is real text.
Phone view: the banner scales to about 0.5, so the tag gets small, while the title and everything below stay clear.
Untested CSS details: the wedge's rotation origin and the blip delays need a real-browser check.
Caching: GitHub may show the old images for a few minutes.
Effort
Snapshot and layout (15 min)
Surface, sky and stars (30 min)
Three hero arts (75 min)
Animation (30 min)
Guards, README and checks (30 min)