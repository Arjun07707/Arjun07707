Plan: Galaxy makeover of "Currently Exploring"

The heading, the intro line ("A living list of fields… interests, not a claim of active projects.") and the divider below stay as normal README text, unchanged. Only the five-cell table is replaced by one galaxy-themed card image. The copy is yours, word for word, so the section still makes no claims about specific projects.

Decisions to make first
Decision	Options	My recommendation
How the SVG is made	A: I write it by hand, with no workflow. B: a small generator reads data/exploring.json and a workflow rebuilds it when you edit the list.	A if the five topics are stable, B if you edit the list often ("living list")
Text accessibility	The table is real, selectable text. An image isn't, so the alt text carries all five entries, and an optional collapsed text list under the image can too.	Alt text for sure, collapsed list optional

Everything below works for both. Route B adds Step 7.

Step 1: Layout (viewBox 760×420, matching your current grid)

Same structure as now: two columns, with the fifth card full-width.

Card	Size	Position
01 and 02	372×136	x=0 and x=388, y=0
03 and 04	372×136	x=0 and x=388, y=152
05	760×116	x=0, y=304

Inside each half card (relative to its top-left corner):

Element	Spec
Number chip	34×22 rounded rectangle at (24, 20), in #101827 with a #202C40 border. 01 in 14 units, monospace, weight 600, #9BA8BD
Title	x=24, baseline 76, 21 units, weight 700, #F5F7FF
Description	x=24, baselines 102 and 122, 16 units, weight 500, #9BA8BD, wrapped to at most 2 lines
Orb	Centre at (card width − 44, 44), with its ring reaching about 24 units out. It stays above the description lines.

Card 05 uses the same layout with a single description line at baseline 100.

Text fits. I estimate the longest title (Full-Stack Development, 22 characters at 21 units) at about 254 units. The space beside the orb is about 268, so it fits with little to spare, and the script checks it (Step 6). Never go below 14 units, and don't use #68758A for text.

Phone size. The canvas is 760 wide, so on a 390px phone it scales to about 0.51×. Titles render near 11px and descriptions near 8px. I tried a narrower canvas for bigger phone text, but the longest title no longer fits beside the orb. The table you have now reflows on small screens, and an image can only shrink. That's the cost of this design.

Step 2: Galaxy styling
Layer	Spec
Card	#0A0F1C to #101827 gradient, 12px corners, 1px border in the card's accent colour at about 55%
Nebula	A radial gradient in the accent colour (about 18% at the centre) behind the orb corner, fading out by about 150 units, and 8% or less behind any text
Stars	About 10 per card, seeded so positions don't jump, never inside a text box or the orb zone
Orb	A planet of the accent colour, with a radial-gradient highlight, a halo, a thin tilted ring and one small orbiting satellite

Accent colours: 01 blue #3984FF, 02 cyan #42D9FF, 03 violet #9270FF, 04 lavender #B8A2FF, 05 gold #FFC857. Gold matches the sun in your Solar System card and is the one warm colour.

Each planet gets a simple motif, drawn once in <defs> and stamped with <use>:

01 AI / ML: a sphere with three small nodes linked by lines across its face
02 Full-Stack: a sphere with two stacked horizontal bands
03 Data Science: a sphere with a scatter of four dots
04 Software Engineering: a sphere with a meridian line and one latitude line
05 Astronomy: a gold star with a four-point glint and a ring

Use system fonts only, no outlines on text, and prefix every class and id with ex-.

Step 3: Animation (ambient only, text never moves)

Following your graph feedback, the first frame is the finished card and no text, chip or card ever fades or slides.

Effect	Motion	Cycle
Satellites	Each orbits its planet at radius 24, with a different period per card (14, 17, 20, 23 and 26 s) and negative delays	Per card
Halo	Slow breathing, opacity .35 to .6	8 s
Stars	Three twinkle groups, never below 40%	5, 7 and 11 s

All of it is CSS, so the reduced-motion setting turns it all off:

css
.ex-sat1 { transform-origin: 328px 44px; animation: ex-orbit 14s linear infinite; }
@keyframes ex-orbit { to { transform: rotate(360deg) } }
.ex-halo { animation: ex-breathe 8s ease-in-out infinite; }
@keyframes ex-breathe { 0%,100% { opacity: .35 } 50% { opacity: .6 } }
.ex-tw1 { animation: ex-tw 5s ease-in-out infinite; }
.ex-tw2 { animation: ex-tw 7s ease-in-out -2s infinite; }
.ex-tw3 { animation: ex-tw 11s ease-in-out -5s infinite; }
@keyframes ex-tw { 0%,100% { opacity: .4 } 50% { opacity: 1 } }
@media (prefers-reduced-motion: reduce) {
  [class*="ex-sat"], .ex-halo, .ex-tw1, .ex-tw2, .ex-tw3 { animation: none }
}

In SVG, transform-origin pixel values refer to the viewBox coordinates, so the satellite rotates around the planet's centre. The script computes each card's centre, and the number above is a made-up example. I haven't run this in a browser, so Step 8 checks it. Nothing flashes.

Step 4: Optional constellation lines

LINKS = false by default. When true, thin dashed lines (#3984FF at 25%) connect the cards through the 16-unit gutters only, never across a card, with a tiny star at each junction. It's decorative, so it's off unless you want the extra look.

Step 5: README change

Replace only the old table with this:

html
<div align="center">
  <img src="./assets/currently-exploring.svg" alt="Currently exploring: 01 AI / ML, model building, evaluation, and applied experiments. 02 Full-Stack Development, product flows, APIs, and interfaces that hold together. 03 Data Science, EDA, feature work, and the stories hidden in datasets. 04 Software Engineering, architecture, clean boundaries, and maintainable systems. 05 Astronomy and Space Science, astrophysics, exoplanets, and the search for life beyond Earth." width="100%">
</div>

Back up the README first. Keep the heading, the intro line and the divider exactly as they are. If your table sits inside another wrapper, keep that wrapper's alignment so spacing doesn't shift. For Route A, create assets/currently-exploring.svg in GitHub's browser editor (Add file, Create new file).

Step 6: Guards and tests (Route B script, or run by hand for Route A)
Check	Rule
Text fit	chars × size × 0.55 (0.58 for bold titles) must fit its box with 6% spare, and descriptions wrap to at most 2 lines (1 on card 05)
Overlap	No text box overlaps another, the orb zone or a card edge
Decor	No star inside a text box or the orb zone
Animation	Only classes starting ex-sat, ex-halo or ex-tw animate, no <text> animates, and there are no <animate> elements
Contrast	Every text and background pair at 4.5:1 or better
Validity	xmllint --noout, file under about 40 KB
Case	Expected
Your five entries	Matches the layout above, with & in "Astronomy & Space Science" correctly escaped (&amp;)
4 entries	Four half cards, no full-width row
6 entries	Three rows of two
Over-long description	The build fails with the item named, instead of overflowing
Reduced motion on	Fully still card
Step 7: Route B only: make it editable
data/exploring.json: an array of items (n, title, desc, accent, motif) plus the LINKS flag. Editing the list becomes a one-line change.
scripts/build-exploring.mjs (Node 20, no dependencies): reads the JSON, wraps text, applies the guards and writes assets/currently-exploring.svg.
.github/workflows/exploring.yml:
yaml
name: Currently Exploring
on:
  push:
    branches: [main]
    paths:
      - data/exploring.json
      - scripts/build-exploring.mjs
  workflow_dispatch:
permissions:
  contents: write
concurrency:
  group: exploring
  cancel-in-progress: true
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - run: node scripts/build-exploring.mjs
      - name: Commit
        run: |
          git config user.name github-actions
          git config user.email github-actions@github.com
          git add assets/currently-exploring.svg
          git diff --cached --quiet || git commit -m "chore: update currently exploring [skip ci]"
          git pull --rebase
          git push

This runs only when the list or the script changes, so it needs no schedule. The commit touches only the SVG, which isn't in the path filter, so it can't retrigger itself.

Step 8: Verify
[ ] Open the SVG directly: five cards, every title and description matches your wording
[ ] No text, chip or card ever moves or fades, and only satellites, halos and stars do
[ ] Each satellite circles its own planet, with no drifting
[ ] Turn on your OS reduced-motion setting and reload: the card is completely still
[ ] Nothing is clipped, and all text sits inside its card
[ ] It looks right next to your stats cards, on GitHub's light and dark page themes, and at phone width
[ ] Hard-refresh your profile (Ctrl+Shift+R), because GitHub may cache the old image for a few minutes
[ ] The README diff is only the table swap
Tuning
If you see	Change
Text too small on desktop	Raise descriptions to 17 and check wrapping still fits in 2 lines
Orb crowds a title	Shrink the orb by 15%, or move it to y=36
Card feels flat	Raise nebula opacity to 22%, never behind text
Satellites distract	Lengthen the periods by 50%
Risks
Reflow: the table adapts to narrow screens, and an image can only shrink. See Step 1.
Searchability: the text is no longer selectable, so the alt text and the optional collapsed list carry it.
Untested CSS origin: if a satellite orbits the wrong point in some browser, switch that card's satellite to <animateMotion>.
Caching: GitHub may show the old image for a few minutes.
Rollback: restore the old table block from your backup.
Effort
Static cards and planet motifs (60 min)
Nebula, stars and exclusion zones (30 min)
Ambient animation (25 min)
Guards and cross-width check (30 min)
README swap (10 min)
Route B only: JSON, script and workflow (+45 min)