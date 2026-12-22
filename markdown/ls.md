Plan: A much better right side for Leadership & Community

The right side feels weak because of how I specified it. It was a fixed art zone from x=580 to x=736, only about 156 units wide, which fits a small spiral and one shooting star. The fix is to treat the right as a stage that is as large as the text allows, give it a clear focal point, and tie it to the roles on the left so it means something.

This is a rendering-only change in scripts/build-leadership.mjs, which regenerates assets/leadership.svg. The text, entries, spine, workflow and README stay as they are. I haven't run any of this.

What the new right side contains
Layer	What the viewer sees
Hero spiral galaxy	Large (up to about 340 units wide), with a warm bright core, two main arms, two faint secondary arms, dust lanes, and pink-violet star-forming knots
Role stars	One highlighted star per entry, in that row's hue, spread along the arms
Ringed planet	A partial planet in the bottom-right corner, with a rim light and a front-and-back ring, for depth
Lens glint	A long, faint cross spike through the core, like a telescope image
Sky	Stars, a Milky Way band, and a distant halo of tiny globular-cluster dots
Caption	Each highlighted star is one role. (14/500 #9BA8BD), under the galaxy

The role stars are what make it more than decoration. When the comet on the left spine reaches a role's star, a ring pings on that role's star in the galaxy at the same moment. The two sides light up together, one role at a time.

Step 0: Safety

Save the current assets/leadership.svg and the script as before copies. Nothing else needs a backup, because data/leadership.json, the workflow and the README aren't touched.

Step 1: Find the largest empty space (this is the key change)

Instead of a fixed zone, the script measures where the text actually is and fits the galaxy into the biggest free region.

Text boxes. For every row, compute the box of its org line, role line and description from the layout you already have, plus 20 units of padding.
Search. On an 8-unit grid of candidate centres, find the largest galaxy that fits: rx between 70 and 170, ry = 0.55·rx, tilted −20°. The test uses the ellipse's conservative bounding box. It must stay at least 16 units from the card edge and clear of every text box.
Tie-break. Prefer the centre closest to the upper-middle of the free area.
Fallback. If nothing larger than rx = 70 fits (very long names), the galaxy shrinks and the planet and caption are skipped. Nothing ever overlaps text.

With your current four entries, three rows have short names that end around x=250 and only the last one runs long, so the galaxy should come out roughly twice as big as before. That's my estimate from text widths, and the script measures the real boxes.

The galaxy is capped at rx = 170 so it never overpowers the text on the left.

Step 2: Build the galaxy

All points are generated from a seeded random generator (seeded from your username), so positions never jump between builds.

Geometry. A logarithmic spiral with a 12° pitch, drawn face-on and then tilted:

js
const FLAT = 0.55, TILT = -20 * Math.PI / 180;
const r = th => R0 * Math.exp(0.22 * th);                  // arm radius, R0 ≈ 6
const proj = (rad, th) => {
  const x = rad * Math.cos(th), y = rad * Math.sin(th) * FLAT;
  return [cx + x * Math.cos(TILT) - y * Math.sin(TILT),
          cy + x * Math.sin(TILT) + y * Math.cos(TILT)];
};
Element	Spec
Main arms	2 arms, 180° apart, about 150 dots each, perpendicular scatter growing with radius, colour shifting from warm white near the core to blue-white #8FB4FF to violet #B8A2FF at the rim
Secondary arms	2 fainter arms between them, about 50 dots each, at 45% opacity
Core	Radial-gradient bulge (#FFF3D6 to #FFD2A1 to transparent), about 0.18·rx across
Dust lanes	A dark stroke (#05070D at about 45%, 5 to 7 units wide) along the inner edge of each main arm, which gives the classic depth
Star-forming knots	About 14 tiny pink-violet dots (#D58BFF, 70%) on the arms
Halo	About 12 faint dots in a ring around the galaxy (globular clusters), and one small fuzzy satellite blob
Bundling	Dots go into a few <path> elements by colour tier (each dot is a tiny circle subpath), so a few hundred dots are only a handful of elements

Role stars. Entry i of n goes at radius ρ = rx·(0.35 + 0.5·i/(n−1)), alternating between the two arms. It has a 4-point spike, a halo, and the row's hue (the same one as its spine star). They are spread by index, not ranked, so no importance is implied, and the caption says only "one role".

Planet limb. A circle of about 90 units centred just past the bottom-right corner, clipped by the card's rounded rectangle. Banded gradient, a thin rim light on the side facing the galaxy, and a tilted ring (the back half is drawn before the planet and the front half after, so the planet occludes it correctly). It's skipped if it would touch any text box.

Lens glint. One horizontal and one vertical spike through the core, about 60 units long, at 30% opacity.

Budget: at most 260 elements and 70 KB, with no blur filters and no glow behind text.

Step 3: Animation (ambient, CSS only, text never moves)

The first frame is the finished image, and nothing fades in or out.

Effect	Motion	Cycle
Role-star ping	A ring expands from each role star, synced to the comet on the left	Same cycle as the spine comet
Arm pulse	A light dash flows inward along each main arm toward the core, then rests, with the two arms half a cycle apart	16 s
Core breathing	Brightness swells by at most 15%, with a 6% scale change	7 s
Lens glint	The spikes lengthen and shorten slightly (scale 0.85 to 1)	9 s
Ring glint	A short bright dash along the front arc of the planet's ring	18 s
Twinkles	Three groups, never below 50%	5, 7 and 11 s
Shooting stars	Two short streaks, inside the stage only	29 s and 47 s, visible about 1.2 s
css
.ls-gring { transform-box: fill-box; transform-origin: center; opacity: 0;
            animation: ls-ping var(--T) ease-out infinite }     /* same keyframes and delay as the spine rings */
.ls-arm { fill: none; stroke-dasharray: .1 2; stroke-dashoffset: .1; animation: ls-flow 16s linear infinite }
.ls-arm.b { animation-delay: -8s }
@keyframes ls-flow { 0% { stroke-dashoffset: .1 } 62%,100% { stroke-dashoffset: -1 } }
.ls-core { transform-box: fill-box; transform-origin: center; animation: ls-breathe 7s ease-in-out infinite }
@keyframes ls-breathe { 0%,100% { transform: scale(1); opacity: .85 } 50% { transform: scale(1.06); opacity: 1 } }
.ls-lens { transform-box: fill-box; transform-origin: center; animation: ls-lens 9s ease-in-out infinite }
@keyframes ls-lens { 0%,100% { transform: scale(.85) } 50% { transform: scale(1) } }
@media (prefers-reduced-motion: reduce) { [class*="ls-"] { animation: none } }
Ping sync: each galaxy ring uses the same animation-delay as the matching spine ring (travel × f ÷ 1.12). A guard compares the two numbers.
Arm pulse direction: each arm path is drawn from the rim to the core, with pathLength="1". It's an open path, so the dash starts hidden before the start and ends past the end, with the rest built into the keyframes.
Why no rotating galaxy: my earlier plan had the spiral turning slowly. Rotating a tilted galaxy would squash the star spikes and halos, so the life comes from light moving through the arms instead. It also removes a browser-compatibility risk.
No flashing: every effect is a soft brightening of something already visible. The core's change is under 15%, and its period is over 6 seconds.
Everything is CSS, so the reduced-motion setting stops it all, leaving a still image that's complete. I haven't tested these in a browser, so Step 6 has a visual check.
Step 4: Script changes
Replace drawArtZone() with findStage(), drawGalaxy(), drawRoleStars(), drawPlanetLimb(), drawLens() and drawCaption().
Keep every left-side function untouched: the layout, spine, stars, comet and text.
Add flags: ROLE_STARS, PLANET, LENS, CAPTION, SHOOTING, each default true. A flag that's false removes its layer, so you can strip it back if it feels like too much.
Optional (default off): STATS = false adds a small plate, such as 4 roles · 3 communities, derived from the data file. It's off because the left side already says everything, and it would only repeat it.
If the data file fails validation, the script exits without writing, so the last good SVG stays live.
Step 5: Guards
Check	Rule
Stage clearance	Every galaxy, dust, role-star, planet, caption and shooting-star element lies at least 16 units outside every text box. The script samples element bounding boxes and fails with the offender.
Role stars	The count equals the number of entries, each hue equals that row's hue, and each ring's delay matches its spine ring within 0.01 s
Animation allowlist	Only ls- classes animate, no <text> or ancestor of one animates, and there are no <animate> elements
Flicker safety	Core breathing at most 15% in brightness and at least 6 s per cycle, and no element blinks to 0 more than once per 20 s except shooting stars and rings
First frame	Every text, star, the spine and the galaxy are fully visible at time zero
Left side unchanged	Text, spine and left-side stars are byte-identical to the before copy once the right side is stripped out
Contrast	The caption and all text at 4.5:1 or better
Validity	xmllint --noout, and file under 70 KB
Case	Expected
Your four entries	A large galaxy upper right, four role stars, the planet at the bottom right, and the caption under the galaxy
Entry with a very long name	A smaller galaxy that avoids the text, and the planet is skipped if it would touch
8 entries	A taller canvas, with the galaxy centred in the free area and role stars spread along both arms
1 entry	One role star, no spine comet, and the galaxy still renders
All flags off	The image matches the earlier version's right side
Reduced motion on	A fully still image
Step 6: Ship and verify
Commit the script change. The existing path-filtered workflow runs and commits the new SVG, or run Leadership from the Actions tab.
Hard-refresh your profile (Ctrl+Shift+R). GitHub may cache the old image for a few minutes. If it does, add ?v=3 to the src once.
To roll back, restore the before copy or set the flags to false.
[ ] The right side is clearly the focal point without competing with the text
[ ] The galaxy looks like a real spiral: a warm core, curved arms, dust lanes, and pink knots
[ ] Each role star pings in time with the matching star on the left
[ ] The arm pulses flow inward, and nothing flashes
[ ] Record 60 seconds: text never moves or fades, and no effect crosses a line of text
[ ] The caption is readable and only says what's true
[ ] It looks right next to your stats and graph cards, on light and dark themes, and at phone width (the galaxy stays attractive when small)
[ ] The README diff is empty
Tuning
If you see	Change
Galaxy overpowers the text	Cap rx at 140 and lower arm opacity by 15%
Still not eye-catching	Raise the core brightness and add 40 more arm dots
Role stars are confusing	Turn the caption on if it's off, or turn ROLE_STARS off
Too busy	Remove the lens glint and the planet first, then the shooting stars
Phone view feels empty	Raise ry to 0.62 for a rounder, bolder galaxy
Risks
Crowded text: long names shrink the stage, so the galaxy might be modest. That's by design, and the left side always wins.
Meaning of role stars: viewers may read them as ranking. They're spread by index, and the caption says "one role" only.
Hand-writing not practical: hundreds of generated dots mean this needs Route B (the script). I can't give you a hand-written SVG for it.
Untested CSS details: the ping sync and the arm-pulse dashes need a real-browser check.
Caching: GitHub may show the old image for a few minutes.
Effort
Stage-finding and text boxes (30 min)
Spiral, dust lanes, dots and role stars (60 min)
Planet limb and lens glint (30 min)
Animation and sync (30 min)
Guards, tests and verification (35 min)