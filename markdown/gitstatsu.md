Plan: Animate the language bar and the ring circles, with nothing fading or emptying

I'm reading your request as two things:

The horizontal line is the segmented language bar at the top of the "Most used languages" card. If you meant the thin dividers between the stat rows, there's an optional switch for those in Step 3.
The circles are the active-days ring, the Current streak and Longest streak rings, and the Total contributions planet with its tilted ring.

Your last request removed the fade in and out, so these new effects follow one rule: something moves across a shape that is always fully visible. The bar is never empty, the rings never retract, and all numbers, labels and dates stay still. The existing ambient animations (satellites, star twinkle, emblem rotation, shooting stars) stay exactly as they are.

The only change is in scripts/build-stats-cards.mjs, which regenerates assets/stats-overview.svg and assets/streak-card.svg. The workflow, README, data, layout, colours and fonts stay as they are. I haven't seen your script, so the coordinates in the snippets are estimates from your screenshot, and the script uses its real layout constants.

Step 0: Safety

Save both current SVGs as before copies and back up the script. Run your --anims inventory and save it, because Step 6 compares against it.

Step 1: Effects
Target	Effect	Cycle
Language bar	A soft light band sweeps left to right across the bar, clipped to its rounded shape, then rests	9 s (about 5.6 s travel, 3.4 s rest)
Active-days ring	A comet (bright head, short fading tail) circles the full track, and the arc's head dot gets a slow pulse ring	9 s, and 4 s for the pulse
Current streak ring	A comet circles the ring	10 s, offset phase
Longest streak ring	A comet circles the ring	11 s, offset phase
Total contributions planet	A bright glint glides along the tilted ring, then rests	13 s

Different periods and negative delays mean the effects drift apart and never pulse in unison. The comets stay on the ring tracks, so they never pass over the centre numbers or the labels below the rings.

Step 2: Mechanics (CSS, so the reduced-motion setting turns everything off)
The bar's light band

The band starts left of the bar and ends right of it. The clip hides it while it's outside, so it needs no opacity animation and nothing fades.

xml
<clipPath id="st-bar-clip"><rect x="473" y="141" width="360" height="12" rx="6"/></clipPath>
<linearGradient id="st-sweep-g">
  <stop offset="0"  stop-color="#fff" stop-opacity="0"/>
  <stop offset=".5" stop-color="#fff" stop-opacity=".5"/>
  <stop offset="1"  stop-color="#fff" stop-opacity="0"/>
</linearGradient>
<g clip-path="url(#st-bar-clip)">
  <rect class="st-sweep" x="383" y="141" width="90" height="12" fill="url(#st-sweep-g)"/>
</g>
css
.st-sweep { animation: st-sweep 9s cubic-bezier(.4,0,.2,1) infinite; }
@keyframes st-sweep { 0% { transform: translateX(0) } 62%,100% { transform: translateX(540px) } }

The script computes the travel distance as barWidth + bandWidth + 90 from the real bar size.

The ring comets

Draw each comet on its own <path>, not a <circle>. As far as I know, pathLength is more reliable on paths in browsers. Three stacked dashes share one front edge and give a tail that tapers in steps:

xml
<path class="st-comet c1" d="M338,196 a49,49 0 1,1 0,98 a49,49 0 1,1 0,-98" pathLength="1"
      fill="none" stroke="#9FEBFF" stroke-width="8" stroke-linecap="round" stroke-opacity=".25"/>
<path class="st-comet c2" d="…same d…" pathLength="1" fill="none" stroke="#9FEBFF" stroke-width="8" stroke-linecap="round" stroke-opacity=".45"/>
<path class="st-comet c3" d="…same d…" pathLength="1" fill="none" stroke="#FFFFFF" stroke-width="8" stroke-linecap="round" stroke-opacity=".85"/>
css
.st-comet.c1 { stroke-dasharray: .16 .84; stroke-dashoffset: 0;     animation: st-run1 9s linear infinite; }
.st-comet.c2 { stroke-dasharray: .09 .91; stroke-dashoffset: -.07;  animation: st-run2 9s linear infinite; }
.st-comet.c3 { stroke-dasharray: .03 .97; stroke-dashoffset: -.13;  animation: st-run3 9s linear infinite; }
@keyframes st-run1 { to { stroke-dashoffset: -1 } }
@keyframes st-run2 { to { stroke-dashoffset: -1.07 } }
@keyframes st-run3 { to { stroke-dashoffset: -1.13 } }
On a closed circle, moving the dash offset by one full path length is a seamless loop.
The three dashes' fronts line up at offsets 0, −0.07 and −0.13. The offset differences are the length difference between each dash and the longest one (0.16 − 0.09 and 0.16 − 0.03).
Set the path to start at 12 o'clock (as in the example) so the loop begins at the top.
Each ring gets its own period and phase (for example, animation-duration: 10s; animation-delay: -4s).
The comet's brightest layer is 85% white on a ring that's already bright. That's a gentle glint, not a flash.
The active-days head pulse
xml
<g transform="translate(hx,hy)">
  <circle class="st-pulse" r="6" fill="none" stroke="#42D9FF" stroke-width="1.5"/>
</g>
css
.st-pulse { transform-box: fill-box; transform-origin: center; animation: st-pulse 4s ease-out infinite; }
@keyframes st-pulse { 0% { transform: scale(.7); opacity: .7 } 100% { transform: scale(2.6); opacity: 0 } }

The script puts (hx, hy) at the end of the filled arc. This is the one effect that uses opacity, and it's a small ring around a dot, not a card element.

The planet ring glint

Use the same dash technique as the comets, on a path that traces the tilted ellipse. One short dash (.08 .92) travels once per 13 seconds, with the planet's ring colour at lower opacity beneath it. I haven't tested it in browsers, so Step 6 includes a visual check.

Reduced motion
css
@media (prefers-reduced-motion: reduce) {
  .st-sweep, .st-comet, .st-pulse, .st-glint { animation: none }
}

The comet layers stop wherever their base offsets leave them, which is still a tidy still frame (the rings are full and bright). The sweep's base position is outside the bar, which is invisible. The existing ambient classes need to be in the same rule, if they aren't already.

Step 3: Optional extras (off by default)
Flag	Effect
ROW_SCAN	A faint light glides along each hairline between the stat rows, one row at a time, 12 s cycle. This is the other reading of "horizontal line".
HALO_SPIN	The dotted outer ring around each gauge rotates very slowly (60 s), counter to the comet's direction
Step 4: Script changes
Add flags near your other constants:
js
const BAR_FX = true, RING_FX = true, PLANET_FX = true, ROW_SCAN = false, HALO_SPIN = false;
Add helpers drawBarSweep(barRect), drawRingComet(cx, cy, r, {period, phase}), drawHeadPulse(x, y) and drawPlanetGlint(planet), using the layout constants you already have for positions.
Insert their output into the card groups, under all text and above the ring tracks, so nothing animated is ever on top of a number.
Leave every existing helper alone.
Prefix classes and ids with st-. If the API call fails, exit without writing, as before.
Step 5: Guards

Extend your existing guards:

Check	Rule
Allowlist	The animation list must equal the saved ambient list plus the new st-sweep, st-comet, st-pulse and st-glint classes, and nothing else
No text animates	No <text> or ancestor of one carries an animation
Annulus clearance	Every text box is either entirely inside r − 10 or entirely outside r + 10 of each comet ring's centre, so the comet never crosses a number or label
Bar clipping	The sweep rect is inside a group whose clip path matches the bar's bounds exactly
First-frame visible	Every text, ring, bar segment and row still has full opacity at time zero, with no new hidden elements
Structure invariance	After stripping the new animated elements and their CSS, the file equals the previous version (layout, colours and text unchanged)
Validity	xmllint --noout, and file size under about 10 KB more than before
Step 6: Tests
Case	Expected
Real data	Sweep crosses the bar, three ring comets circle, planet glint glides, and all numbers still match your profile
Zero streak (empty ring)	The comet still circles the dim track, with a note in the script that this is intentional, or skip it when the ring is empty (COMET_ON_EMPTY, default skip)
One language	Sweep covers the full bar
Reduced-motion setting on	Fully still cards
Light and dark GitHub page themes	Same appearance, since the cards have their own backgrounds

Compare before and after at 1000px, 700px and 390px. Also record 60 seconds of each SVG opened directly and check that text, rows and numbers never move, and that the comets and sweep are calm.

Step 7: Ship and verify
Commit the script change and run Stats Cards from the Actions tab. The existing steps commit the two SVGs.
Hard-refresh your profile (Ctrl+Shift+R). GitHub may cache the old images for a few minutes.
To roll back, set the flags to false (or revert the commit) and rerun the workflow.
[ ] A light band sweeps the language bar, then it rests, and the bar's colours are never hidden
[ ] A comet circles each ring and never touches the centre number or the labels
[ ] The planet's ring glints, and the active-days head pulses gently
[ ] Nothing fades in or out, and no card, number, label or date moves
[ ] Satellites, twinkles, emblem rotation and shooting stars behave exactly as before
[ ] The cards look finished in the first frame
[ ] The README diff is empty
Tuning
If you see	Change
Effects feel too busy	Lengthen the periods by 50%, or set PLANET_FX = false
Comet is hard to see	Raise the head layer's opacity to .95
Sweep looks too strong	Reduce its peak opacity to .35
Comets look synchronized	Change the phases and periods (try 9, 11.5 and 13 s)
Risks
Unseen code: the snippets use estimated coordinates and may need adjustment once real layout constants are in. The annulus guard catches any collision with text.
Browser quirks: pathLength on paths and the pulse's transform-box are the two things I'd check first in Safari and on a phone.
Phone view: the cards shrink to about half size there, so the rings' comets get small. They stay decorative and unobtrusive.
Caching: GitHub may show the old image for a few minutes.
Effort
Inventory and flags (15 min)
Bar sweep (20 min)
Ring comets and pulse (35 min)
Planet glint (15 min)
Guards and tests (30 min)