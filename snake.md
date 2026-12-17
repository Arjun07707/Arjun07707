Plan: 2D Planet Harvest, an asteroid that devours named planets

This replaces the 3D board with a flat star map. Each day with contributions becomes a named planet. An asteroid, in place of the snake, flies across the map and absorbs them one by one. Nothing is extruded or tilted, so there are no towers and no perspective.

I'd keep your existing file names (scripts/build-contribution-snake.mjs, .github/workflows/contribution-snake.yml, assets/contribution-snake.svg), so the workflow and the README image path need no edits. The file names no longer match the idea, so rename them later if it bothers you. The script keeps its data fetch, calendar parsing, galaxy card background and guards. The 3D projection, towers and snake-body code get replaced. The old snake.yml stays untouched until you've verified the new card.

Step 0: Back up

Back up README.md and the current script and SVG. Work on a branch if you like.

Step 1: Layout (canvas 760×300, flat top-down map)
Zone	Spec
Month labels	Baseline y=36, 14 units, #9BA8BD, at the first week of each month
Weekday labels	Mon Wed Fri at x=24 (14 units), rows 1, 3, 5
Grid	53 columns by 7 rows. Column pitch 12.4, row pitch 16, origin (70, 56), so it ends at x=727 and y=152
Divider	Hairline #202C40 at y=178
Registry header	Baseline y=204: PLANET REGISTRY · BUSIEST DAYS (14 units, caps, letter-spaced) on the left, and the legend Fewer ● ● ● ● More on the right
Registry entries	Five columns, 142 wide, starting at x=24. Planet icon at y=238, name at baseline 242 (16 units, 700, #F5F7FF), Nov 26 · 29 at baseline 262 (14 units, #9BA8BD)

Everything the viewer reads is static. The asteroid and planets are the only moving parts. Floor of 14 units, and no text uses #68758A. On a 390px phone the card scales to about 0.5, so the 16-unit names render near 8px. That's the same trade-off as your other cards.

Step 2: Planets (the contributions)
One planet per active day. Empty days become tiny dim star dots (r=1.3, #1D2F55), so the grid shape stays visible without competing.
Level and look. GitHub's four levels set the size and style:
Level	Radius	Style	Colour
1	3.0	Small rocky world	#3984FF
2	4.0	Ocean world	#42D9FF
3	5.2	Gas giant with one band	#9270FF
4	6.2	Ringed giant	#E6DCFF
Each is a 2D disc with a radial-gradient highlight, defined once in <defs> and stamped with <use>. This keeps the file small.
Fit. A radius of 6.2 is a 12.4-unit diameter, which fits inside the 12.4 column pitch without overlap.
Step 3: Unique planet names

Names are invented, deterministic and never repeat, so Nov 26 always gets the same planet.

js
const A = [/* 32 openers: Ve, Ka, Or, Zy, … */];
const B = [/* 32 middles: la, ri, tho, … */];
const C = [/* 26 closers: x, n, ra, … */];
const N = A.length * B.length * C.length;                      // 26,624
const K = 7919;                                                  // coprime with N
const dayNo = Math.floor(Date.UTC(y, m - 1, d) / 86400000);
const idx = (dayNo * K + 1013) % N;
const name = A[idx % 32] + B[Math.floor(idx / 32) % 32] + C[Math.floor(idx / 1024)];
dayNo * K mod N is a bijection, so any two days less than about 72 years apart can't get the same name, and a name doesn't change as the 52-week window slides.
Aim for 6 to 10 letters, one word, so every name fits the registry column. --test fails if any name is over 11 characters.
Blocklist. --test runs the entire namespace (about 26,000 names) through a short blocklist of unfortunate substrings. If one turns up, remove the syllable that causes it.
They are not real astronomical names. Illustrative style: Veloxa, Orindel, Kaelithor.

Where names appear. Planets are 12 units wide, so labels beside them would collide, because your recent days cluster in the last few columns. Names therefore appear in the static registry strip (top five busiest days, ties going to the most recent), plus an optional full list: the script can also write assets/planet-registry.md, a table of every planet with its date and contribution count, linked from the README. Nothing floats or fades over the map, so nothing interrupts reading.

Step 4: The asteroid
Body: an irregular nine-point rock about 14 units across, dark grey-blue gradient (#5A6478 to #2A3142) with two small craters and a faint #9BA8BD edge.
Glow: a soft cyan halo (r=14, 20% opacity) that breathes slowly.
Trail: about 12 pale cyan-white dust specks (#BFE9FF), with radii shrinking from 2.6 to 0.8 and opacity from .8 to .1.
Growth (ASTEROID_GROWS = true): the asteroid gains about 2% size per planet eaten, up to 1.4×, and resets each loop.
Spin: a slow tumble, 6 seconds a turn.
Layer: it draws above the planets but stays on the grid, so it never covers text.
Step 5: Flight path
Order: chronological, which sweeps left to right (the history of your year). Within one column, top to bottom.
Curve: a smooth Catmull-Rom path through the planet positions, converted to cubic Béziers, then clamped to the grid rectangle expanded by 6 units. So it can never wander off the map.
Speed: SPEED = 320 units per second.
Feeding: it pauses FEED = 0.28 seconds at each planet.
Loop length: about 0.6 + length ÷ 320 + planets × 0.28 + 2.2 seconds. With your 21 active days, roughly 11 to 12 seconds.
Start and end: it appears at the left edge (column 0, row 3), eats everything, and dissolves into sparks at the last planet.
Step 6: Animation

All motion is on one master loop. Every animated element uses the same dur and repeatCount="indefinite".

xml
<g id="ga-rock-move">
  <animateMotion dur="11.5s" repeatCount="indefinite" calcMode="linear"
    path="M58,104 C 120,100 … "
    keyPoints="0;0;.06;.06;.13;.13;…;1;1"
    keyTimes="0;.05;.11;.135;.20;.225;…;.80;1"/>
  <g class="ga-spin"><use href="#ga-rock"/></g>
</g>

Repeated keyPoints values with different keyTimes produce the feeding pauses. The script derives keyPoints from cumulative arc length (sampled from the Bézier), so the numbers above are placeholders.

Eating a planet. When the asteroid reaches planet i at time te (as a fraction of the loop):

The planet shrinks from 1 to 0 over 0.18 seconds (scale on an inner group, translate on the outer one).
A ring expands from r=4 to r=16 while fading from 80% to 0.
Four tiny fragments are drawn into the asteroid.
xml
<g transform="translate(412,104)">
  <g>
    <animateTransform attributeName="transform" type="scale" dur="11.5s" repeatCount="indefinite"
      values="1;1;0;0;1;1" keyTimes="0;.31;.325;.93;.96;1"/>
    <use href="#ga-p3"/>
  </g>
</g>

Trail. Each dust speck copies the head's motion with keyTimes shifted later by k × 0.06 seconds. A leading 0;0 pair keeps it parked at the start until its turn, and the outro pause (2.2 s) is longer than the largest shift, so it fits inside the loop. Before its turn, a speck's opacity is 0, so nothing shows at the corner.

End of loop. The asteroid fades into sparks, then all planets regrow together over about 0.6 seconds, and the asteroid reappears at the start.

Ambient: a few margin stars twinkle slowly (CSS, three groups, 5, 7 and 11 seconds). The asteroid's spin, glow breathing and twinkle are CSS, so the reduced-motion setting turns them off. The flight, eating and trail use SMIL, which ignores that setting, so keep the speed and bursts soft. Nothing flashes.

The still frame is complete. The first frame shows every planet, the asteroid parked at the start, and the full registry. An app that doesn't run SVG animation shows a finished picture.

Step 7: Script changes
Remove: the projection, tower and face-shading code, the perspective rows, and the snake-body planner.
Add: planetName(date), drawPlanets(), drawRegistry(), planFlight() (order, Catmull-Rom, clamp, arc-length, keyTimes), drawAsteroid() and drawTrail(), drawEatEffects(), and writePlanetRegistry() (optional).
Animation budget: the expensive part is per-planet animation. Cap MAX_ANIMATED = 150 planets. If you ever have more than 150 active days, the busiest 150 are eaten individually and the rest vanish in groups of ten on a shared animation. Target file size under 120 KB.
Prefix every id and class with ga-. If the API call fails, exit without writing.

Guards (reuse your existing ones):

Animation: only ga- elements animate, no <text> animates, and no keyframes outside ga- names.
Path: every point inside the clamped grid, and each planet visited exactly once, in order.
Names: unique, 6 to 11 characters, and none blocked.
Text: fits, stays on the canvas, contrast at 4.5:1 or better, no decorative stars behind it.
xmllint --noout, and file size under budget.
Step 8: Tests
Case	Expected
Real data	21 planets, correct levels, Nov 26 (29) shown as the top registry entry
No contributions	Empty map, the asteroid cruises across with nothing to eat, registry says No planets discovered yet
One active day	Short loop, one name
Fewer than 5 active days	Registry shows only that many entries
All 365 days active	The 150 cap kicks in, and the file stays within budget
Two planets in one column	The path stays smooth, with no loops
Ties for busiest	The most recent day wins

Compare in a browser at 1000px, 700px and 390px, on GitHub's light and dark page themes.

Step 9: README

Run the workflow once first. Then replace only the old snake image block with:

html
<div align="center">
  <img src="./assets/contribution-snake.svg" alt="Animated galaxy map: an asteroid flies across a star field and devours a named planet for every day with contributions" width="100%">
</div>

Suggested edits (your call):

Change the heading from Contribution Snake to Planet Harvest (the old name would be misleading).
Change the description line to: Every planet is a day with contributions. The asteroid devours them one by one.
Delete the note "If the graphic is missing, the workflow has not produced the output branch yet…", since the new file lives on main.
Optional link below the image: <sub><a href="./assets/planet-registry.md">Full planet registry</a></sub>. If you use it, add assets/planet-registry.md to the workflow's git add line.
Step 10: Verify
[ ] The workflow runs green and commits only the new SVG (plus the registry file, if used)
[ ] The asteroid flies the full loop inside the grid and eats every planet once
[ ] Planet count and levels match your calendar (spot-check three dates, including Nov 26)
[ ] The registry shows the five busiest days, with unique names that fit
[ ] Text never moves or fades, and the first frame looks finished
[ ] The trail follows the asteroid without a stray speck at the corner
[ ] The look is flat, with no 3D shading left, and the galaxy theme holds
[ ] Hard-refresh the live profile (Ctrl+Shift+R), because GitHub may cache the old image for a few minutes
[ ] The README diff is the image swap plus whichever optional text edits you chose
Tuning
If you see	Change
Too fast	SPEED to 240, FEED to 0.4
Loop too long	Cap flight at 8 seconds by raising SPEED automatically
Planets too small	Raise level radii by 10% and check the 12.4 pitch
Trail too busy	Reduce to 8 specks
Risks
Sparse data: about 21 active days means a mostly empty map with a short feast. It's accurate, and it fills in as you commit.
Untested SMIL details: the pause-and-trail timing needs a real browser check. If a trail speck misbehaves, drop the trail rather than the flight.
Caching: GitHub may show the old image for a few minutes.
Rollback: restore the old image block and revert the commit.
Effort
Static map with planets and registry (50 min)
Name generator and tests (30 min)
Flight path and asteroid (50 min)
Eating effects and trail (40 min)
Guards, tests and cross-width check (30 min)
README (10 min)