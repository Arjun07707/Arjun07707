Plan: Galaxy colour makeover of the Contribution City, with calm ambient motion

Your card is teal on dark green, while your stats and graph cards use a navy base with blue, cyan and violet. This pass recolours the city card to match them. It follows your last rule: text, tiles and numbers never move, and only graphics get slow ambient animation. The changes live in scripts/build-city-card.mjs, which regenerates assets/contribution-city.svg. The workflow, README, heading, caption and every other section stay as they are.

I haven't seen your script or the SVG's colour values, so Step 1 inventories them before anything is mapped.

What your screenshot shows
Item	Now	Galaxy version
Card	Teal-green radial gradient	#05070D to #0A0F1C, blue and violet nebula, blue-to-violet border
101 and 21, 29	Mint and white	White #F5F7FF
Labels (contributions in the last year, active days, busiest day)	Teal	Blue #5B9BFF, matching your stats card titles
Date, handle, credit line	Dim teal-grey, low contrast	#9BA8BD
City tiles and buildings	Teal shades	Navy tiles, blue to cyan to violet buildings
Radar	Mint polygon, white labels, teal ticks	Cyan polygon, white labels, #9BA8BD ticks
Step 1: Inventory the colours (10 min)
Save the current assets/contribution-city.svg as a before copy.
Add a --colors mode to the script that prints every distinct fill and stroke hex in the output, with a count and a brightness value.
Group them by role. If the city scene comes from the 3D action, each building is painted in three shades (top, left face, right face), so within a family the lightest is the top, the middle is the left, and the darkest is the right. I haven't confirmed how the action structures its output, so check this on your file.
Check how the scene animates. If it contains its own growing animation, use a static variant for this card. The action writes static files such as profile-green.svg alongside the animated ones (for example profile-green-animate.svg), so the static scene is already available, and a settings-file option may control the growth too.
Step 2: Palette

Card

Part	Value
Base	#05070D to #0A0F1C
Border	Gradient blue #3984FF to violet #9270FF, about 50% opacity
Divider	#202C40
Nebula	Blue ellipse behind the city (about 16%), violet near the radar (about 14%). Keep the left text column at 8% or less.

Text

Item	Colour
CONTRIBUTION CITY eyebrow	#9BA8BD
101, 21, 29	#F5F7FF
Labels	#5B9BFF
Date, @Arjun07707, credit line	#9BA8BD

Keep the credit line 3D view: github-profile-3d-contrib (MIT). That's attribution for MIT-licensed work. Only its colour changes, because the current dim grey is hard to read. No text uses #68758A or goes below 14 units.

City ramp (five levels, like star temperatures)

Level	Top	Left	Right
0 (empty tile)	#18284A	#12203C	#0D182E
1	#3984FF	#2C67C7	#214D94
2	#42D9FF	#34ADCC	#267F94
3	#9270FF	#7459CC	#554299
4 (busiest)	#E6DCFF	#B8B0CC	#8A8499

Shading rule. Compute left and right from the top with shade(top, 0.78) and shade(top, 0.58), then tune by eye. The values in the table are those results, rounded. Keeping the relative brightness is what preserves the 3D look. Empty tiles should read clearly against the card without competing with buildings.

Radar: polygon fill #42D9FF at 30%, stroke #9FEBFF, grid #2A3A5C dashed, axis names #F5F7FF, ticks #9BA8BD.

Step 3: Recolour method
Build a COLOR_MAP from the Step 1 inventory (each old hex mapped to its new hex by role and face).
Apply it to the scene SVG text before nesting it in the card, replacing exact hex strings and leaving everything else untouched.
Draw the card frame, text and radar from the new constants.
No-leftover-teal guard. After building, parse every fill and stroke, compute its hue, and fail the build if anything has a hue between about 150° and 185° with noticeable saturation. That catches any colour you forgot to map.
If a building level has no mapping (for example, the engine used more shades than expected), the script prints the unmapped hex and fails.
Step 4: Layout stays put

Keep the current positions, since they already align. Only apply these:

Recolour the text (Step 2).
Ensure no text falls below 14 units (the date and credit lines are close to it).
Keep clearance of at least 10 units between the radar's labels and the tiles' edge. In your screenshot PullReq sits close to the strip, so the script measures it.
The README heading and caption stay outside the SVG and don't change.
Step 5: Animation (ambient only, text never moves)

No master loop. The first frame is the finished card. Each effect runs on its own cycle, so nothing replays together. Buildings stay put and never disappear.

Effect	Motion	Cycle
Tile shimmer	A faint diagonal light band (cyan, about 15%) glides along the strip, clipped to the grid outline, then rests	14 s (10 s travel, 4 s rest)
Busiest-day beacon	The tallest building gets a small four-point glint, with one soft ring expanding and fading	6 s
Radar sweep	A faint wedge rotates around the radar centre, clipped to the pentagon	9 s
Radar vertices	The five vertex dots brighten and dim gently, never fully off	5 s, staggered
Stars	A few in the margins twinkle in three groups	5, 7 and 11 s

All five are CSS animations, so the reduced-motion setting turns every one of them off. The numbers below are made up, and the script computes the real ones.

css
.cc-shimmer { animation: cc-shimmer 14s linear infinite; opacity: 0; }
@keyframes cc-shimmer {
  0%      { transform: translate(0px,0px);      opacity: 0 }
  6%      { opacity: .15 }
  66%     { opacity: .15 }
  72%,100%{ transform: translate(540px,214px);  opacity: 0 }
}
.cc-beacon-ring { transform-box: fill-box; transform-origin: center; animation: cc-beacon 6s ease-out infinite; }
@keyframes cc-beacon { 0% { transform: scale(.4); opacity: .7 } 100% { transform: scale(2.6); opacity: 0 } }
.cc-sweep { transform-origin: 790px 130px; animation: cc-sweep 9s linear infinite; }
@keyframes cc-sweep { to { transform: rotate(360deg) } }
@media (prefers-reduced-motion: reduce) {
  .cc-shimmer, .cc-beacon-ring, .cc-sweep, .cc-vtx, .cc-tw1, .cc-tw2, .cc-tw3 { animation: none }
}
Shimmer direction. The band follows the strip's long axis, so the script derives the translate from the strip's corner points. Its edges are parallel to the iso short axis, so it looks like light passing across the tiles.
Beacon placement. Find the tallest building from the scene (the top face with the smallest y), and put the glint above it. A glint at rest is a complete static marker.
Radar sweep. Put the rotation's transform-origin at the radar centre in user units, ${cx}px ${cy}px. I haven't tested it in a browser, so Step 7 includes a visual check.
Optional: RISE_ONCE plays the original building-rise animation a single time at load, then holds. Buildings would be absent for about 1.5 seconds at the start and never again. It's off by default, because it conflicts with "the first frame is finished", and it can't wait for scrolling anyway.

Nothing flashes, and every effect is a soft brightening of something already visible.

Step 6: Script changes
Add the THEME and RAMP constants and the colour-mapping step.
Add --colors (inventory) and --sample modes.
Add the new groups: shimmer, beacon, sweep, vertex dots and stars (stars only in the margins, never behind text).
Guards, built on the ones you already have:
No leftover teal (Step 3).
Animation guard: CSS @keyframes are allowed only with the cc- names above, and only on those classes. No <text>, tile or building element may carry an animation, and the SVG may contain no <animate> elements.
Fit and overlap: text stays inside the card with no text-box overlaps.
Clearance: radar labels stay at least 10 units clear of the strip.
Contrast: every text and background pair at 4.5:1 or better.
xmllint --noout, and file size under 80 KB.
Step 7: Tests
Case	Expected
Real data	Everything recoloured, no teal, buildings keep their 3D shading
All zeros	Tiles only, no beacon, radar shows a dot
One contribution	Single level-1 building, beacon on it
Best day at the strip's far edge	Beacon stays inside the card
Tied best days	Most recent gets the beacon
Reduced motion on (OS setting)	Fully still card

Compare before and after at 1000px, 700px and 390px, on GitHub's light and dark page themes.

Step 8: Ship and verify
Commit the script change and run GitHub-Profile-3D-Contrib from the Actions tab. The existing steps rebuild and commit the card.
Hard-refresh your profile (Ctrl+Shift+R). GitHub may cache the old image for a few minutes.
To roll back, revert the commit and rerun the workflow.
[ ] The card matches your stats and graph cards at a glance, with no teal left
[ ] All text is static and clearly readable, with credit and dates visibly brighter
[ ] Screen-record 30 seconds: only the shimmer, beacon, radar sweep, vertex dots and stars move
[ ] Buildings never change, and the strip's 3D shading still reads
[ ] The radar sits clear of the strip and labels, with its polygon still centred
[ ] The numbers (101, 21, 29, Nov 26) match your calendar
[ ] The README diff is empty
Tuning
If you see	Change
Shimmer too noticeable	Lower its opacity to 10%, or lengthen the cycle to 20s
Buildings too saturated against the grid	Reduce level brightness by 10%
Violet level looks too similar to blue	Shift level 3 toward #A78BFF
Tiles too dim	Raise empty-tile top to #1D2F55
Risks
Unknown structure: the engine's SVG may paint buildings differently than I assume. The inventory and the unmapped-colour guard exist for that.
Sparse data: with about 100 contributions a year, most buildings sit at levels 1 and 2, so violet and lavender appear only on your busiest days.
Caching: GitHub may show old images for a few minutes.
Effort
Colour inventory (10 min)
Palette map and recolour (40 min)
Ambient effects (40 min)
Guards and tests (30 min)
Cross-width check (15 min)