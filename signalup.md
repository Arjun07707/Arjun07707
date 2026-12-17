Plan: Recolour Playable Signal to the galaxy palette, with everything else unchanged

This is a colour-only change in scripts/build-playable-signal.mjs, which regenerates assets/playable-signal.svg. Layout, text, font sizes, the ship, shots, impacts, the combo and score counters and every timing stay exactly as they are. The workflow, README and other cards aren't touched. I haven't seen your script's colour constants, so Step 1 inventories them first.

What your screenshot shows

Almost everything is green or green-tinted:

Element	Now	Galaxy version
Card background	Dark green-black with scanlines	#05070D, scanlines kept at the same spacing and opacity, now neutral
Header and STAGE 2026	Grey, the second line dim	#9BA8BD for both
COMBO x20	White	#F5F7FF
LOCKED · Dec 12 · 2 contributions	Mint	Cyan #42D9FF
SCORE 0101	Green	Lavender #B8A2FF
Empty grid cells	Dark green-grey	Navy #111A2E
Lit cell (Dec column)	Green	Level ramp: blue, cyan, violet, lavender
Reticle and impact rings	Grey-white and green	Cyan ring, white centre
Ship	Green	Cyan body with a violet thruster
Laser baseline	Green	Blue-to-cyan-to-violet gradient
Stars	White	Cool white #EAF1FF
Step 0: Safety
Save the current assets/playable-signal.svg as a before copy, and back up the script.
Don't touch playable-signal.yml, the README block, the timeline, font sizes or positions.
Step 1: Colour inventory (10 min)

Add a --colors mode that prints every distinct fill, stroke, stop-color and colour keyframe value in the output, with a count, brightness and role. This includes colours that appear only inside <animate values="…"> (for example, cells fading from lit to empty). Group them by role as in the table above. Any colour you can't place gets flagged and added to the map before shipping.

Step 2: Palette
Token	Value	Used for
bg1, bg2	#05070D, #0A0F1C	Card, in a gradient only if your current one has one
border	#202C40	Hairline frame
empty	#111A2E	Empty cells. They must read against the card without competing with lit ones.
L1, L2, L3, L4	#3984FF, #42D9FF, #9270FF, #E6DCFF	Lit cell levels, the same ramp as your city and snake
text, sub	#F5F7FF, #9BA8BD	Text
accent	#42D9FF	LOCKED text, reticle, laser core
score	#B8A2FF	SCORE text
ship, shipHi, shipLo	#42D9FF, #BFE9FF, #3984FF	Ship body, highlight, shaded side
thruster	#9270FF	Exhaust
impact	#9270FF (ring), #F5F7FF (sparks)	Hit effects
star	#EAF1FF	Stars

All text colours are #9BA8BD or brighter, which keeps contrast at about 8:1 or better on the card. No text uses #68758A.

Step 3: Element map
Lit cells: map by contribution level, so Dec 12 (2 contributions) gets the level it should. The reticle's and impact's colours don't depend on level.
Cell fade-out: the values inside the fill animation follow the same map, from the level colour to empty. Only the colour strings change, never the keyTimes or dur.
Ship: body, highlight and shadow come from the three ship tokens, and the exhaust glow from thruster. Keep the glow opacity as it is.
Laser: core #BFE9FF, glow #42D9FF, with unchanged width and length.
Baseline track: a horizontal gradient #3984FF to #42D9FF to #9270FF, with the same stroke width and position.
Scanlines: same pitch and opacity, with the colour changed from green-tinted to white at the existing alpha. If the lines currently look green because of their stroke colour, replace it with #FFFFFF at the same opacity.
Background tint: replace any green radial tint with nothing (flat). An optional NEBULA flag (default false) adds one faint blue ellipse behind the grid (about 10% opacity), for a stronger galaxy feel. It's off because you asked for everything else to stay fixed, and it's a decorative addition, not a recolour.
Step 4: How to recolour safely
Replace the hard-coded hex strings in the script with PALETTE constants.
Produce a before file by running the unchanged script, and an after file with the new palette.
Structure-invariance test (--test). Normalise both files by replacing every #hex with # and run a diff. It must be empty. If anything other than colour differs, the build fails. That's your guarantee that layout, text, timing, and keyframes didn't move.
No-leftover-green guard. Parse every colour and compute its hue. Fail the build if any has a hue between about 85° and 170° with noticeable saturation, and print the offending value.
Unmapped colour guard. Any colour in the output that isn't one of the palette tokens fails the build.
js
const norm = s => s.replace(/#[0-9a-fA-F]{3,8}\b/g, '#');
if (norm(before) !== norm(after)) { console.error('structure changed'); process.exit(1); }
Step 5: Readability guards

All of these are checks on colour, so they don't change any sizes:

Contrast: every text and background pair at 4.5:1 or better.
Empty versus lit cells: the contrast ratio between empty and the card must be at least 1.2:1 (visible), and between empty and L1 at least 2:1.
Animation guard (existing): the same set of animated elements and the same count as before.
xmllint --noout, and file size within about 10% of the before file.
Step 6: Tests
Case	Expected
Real data	Dec 12 cell in its level colour, ship and shots recoloured, text legible
All zeros	Empty grid only, ship patrols, no lit colours appear
All four levels present	Distinct blue, cyan, violet, lavender, with L4 readable against the card
Cell fade	Lit colour fades to empty with the same timing as before
Reduced-motion setting	Same behavior as before, since only colours changed

Then compare before and after at 1000px, 700px and 390px, on GitHub's light and dark page themes.

Step 7: Ship
Commit the script change and run Playable Signal from the Actions tab. The existing steps commit the new SVG.
Hard-refresh your profile (Ctrl+Shift+R). GitHub may cache the old image for a few minutes.
To roll back, revert the commit and rerun the workflow.
Step 8: Verify
[ ] No green anywhere, including the baseline and cell fades
[ ] Layout, text, font sizes and positions are identical to the before file
[ ] Ship, shots, impacts, combo and score behave exactly as before (record 30 seconds beside the old version)
[ ] The Dec 12 cell shows its level colour, and fades correctly when shot
[ ] Every text is clearly readable, and the empty grid is visible but quiet
[ ] The card sits comfortably next to your stats and graph cards
[ ] The README diff is empty
Tuning
If you see	Change
Empty cells vanish on your monitor	Raise empty to #16213A
Cyan laser glows too hard	Lower its glow opacity by 20%
Lavender score looks pale	Use #A48BFF
Ship blends into the baseline	Make the baseline gradient 15% dimmer
Risks
Hidden colours: some colours may only appear inside keyframe values or gradients. The inventory and the unmapped-colour guard catch them.
Level mapping: if the script doesn't track the level per cell (for example, it uses merged paths per level), the mapping happens at the path level. The inventory shows which.
Caching: GitHub may show the old image for a few minutes.
Effort
Inventory (10 min)
Palette constants and recolour (35 min)
Guards and structure-invariance test (25 min)
Cross-width and theme check (15 min)