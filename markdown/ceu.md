Plan: Classic-galaxy makeover of Currently Exploring (five-column strip)

You sent two requests: keep the alignment of the five-column strip and change only design and animation, and make it minimal but high-quality, not like generic AI output. This plan serves both. I worked from your latest screenshot: five tall cards, a coloured number tag top-left, a line-art icon in the middle, a title, a description, and two dots at the bottom.

Review of the attached plan

The attachment is the stats-cards animation plan, not an earlier Currently Exploring plan, so I treated it as the house conventions. What carries over:

The finished card is visible from the first frame, with no fades or redraw loops.
Text never moves or fades. Only graphics get ambient motion.
Motion is CSS only, so the reduced-motion setting stops all of it.
A flag for each effect, an animation allowlist guard, and a structure-invariance check.
The dash-offset technique and the clip-masked sweep.

I checked its comet maths: the three dashes' fronts do line up at 0.16 (offsets 0, −0.07, −0.13). One adaptation is needed here: its comets run on closed rings and wrap seamlessly, but the beams in this section run along open paths. They can't wrap, so each needs an invisible start and end state and a rest period (Step 6).

My earlier Currently Exploring plan (a 2+2+1 grid with planet orbs and numbered chips) is superseded. The five-column strip is the layout now, and generic orbs plus chips are what makes a card look templated.

Step 0: Freeze the alignment (15 min)
Back up the current SVG. If the file isn't assets/currently-exploring.svg, use its real name throughout.
Add a --layout mode that writes exploring.layout.json: the viewBox, every card rect, and every <text>'s x, y, font-size, text-anchor and font family, plus the number-tag positions, the icon bounding boxes and the bottom-dot positions.
Keep the current font setup exactly as it is. If the file embeds a font, keep that. Otherwise the system stack stays. I haven't seen the file, so check which one it is.

From your screenshot, the proportions the snapshot will confirm (as a fraction of card height): tag at about 7%, icon centre at about 31%, title block bottom-aligned at about 64%, description starting at about 72%, dots at about 91%. The build fails if any of that changes.

Step 1: Design direction: one night sky, five windows

The strongest way to look designed instead of generated is to have one continuous sky seen through five windows. Stars and a faint Milky Way band are generated once across the whole strip and clipped to each card, so the sky continues across the gaps. Five independent random star scatters are the generic look.

Rules that keep it minimal:

One hue per card (below), with at most one faint secondary hue.
One hero icon and one motion idea per card.
Realistic stars. Many tiny dim ones, a few brighter, only one or two per card with diffraction spikes, coloured by temperature (blue-white #CFE0FF, white #FFFFFF, warm #FFF3D6, amber #FFD2A1).
No blur filters, no glassmorphism, and nothing glowing behind text.
Budget per card: at most 28 stars, 2 spiked stars, 80 elements. The file stays under 60 KB.
Card	Hue	Secondary (8%)
01 AI / ML	Blue #3984FF	Violet
02 Full-Stack	Cyan #42D9FF	Blue
03 Data Science	Violet #9270FF	Blue
04 Software Eng.	Lavender #B8A2FF	Indigo #5B6CFF
05 Astronomy	Gold #FFC857	Violet
Step 2: Card surface and sky
Surface: #0B1328 at the top down to #05070D at the bottom, a 1px #1A2744 border, and a 1px rim light along the top edge (a horizontal gradient from the card hue at 45% in the centre to 0% at the corners).
Nebula: two overlapping radial-gradient ellipses behind the icon zone only (hue at 20%, secondary at 8%), faded out by about 60% of the card width, and 8% or less behind any text.
Milky Way band: one soft diagonal band across the strip (a linear gradient in #8FA8FF at about 9% peak, tilted about −16°), plus a sprinkle of tiny dust stars along it. It's drawn once and clipped into each card.
Astronomy card only: a very faint distant spiral galaxy (about 60 dots along two arms at about 12% opacity) behind the planet. That's the one "classic galaxy" flourish.
Text colours: titles #F5F7FF, descriptions #9BA8BD, number tags in each card's hue. Sizes don't change, and the contrast guard runs.
Step 3: Star system

Generate with a seeded generator (seed from your username), so positions never jump between builds.

Tier	Share	Radius	Opacity
Far	70%	0.5 to 0.7	0.35 to 0.55
Mid	22%	0.8 to 1.1	0.6 to 0.8
Near	8%	1.3 to 1.7	0.9, and the spiked ones get a 4-point cross 6 to 9 units long, stroke 0.6

Exclusion zones: every text box and number tag plus 6 units, and each icon's bounding box plus 6. Stars are generated in strip coordinates and filtered to each card.

Step 4: Icons (same positions and bounding boxes, redrawn)

Copy the node, line and shape coordinates from your current icons (the layout snapshot extracts them) and restyle only. Line weights are consistent: 1.25 for icons and 0.8 for constellation lines, with round joins and half-unit coordinates so 1px lines stay crisp.

Card	Restyle
01 AI / ML	Nodes become stars (white core, soft halo, one 4-point spike on the hub node), and the connections become hairline constellation lines in the hue at 45%
02 Full-Stack	The three stacked layers become orbital planes. The top plane is brightest, and small stars sit at the vertices
03 Data Science	Points become a star cluster of varied sizes, and the trend line becomes a dashed arc
04 Software Eng.	Keep the window frame, thinned to a hairline, and draw </> as a constellation polyline with a star at each vertex
05 Astronomy	A planet with subtle banding, a ring drawn in two halves (the back half before the planet, the front half after, so the planet occludes it correctly), one small moon, a dashed orbit and a four-point sparkle

Each icon is a group drawn once, so nothing here needs animation to look complete.

Step 5: Bottom dots become a binary star

Keep the same two positions. Turn them into two stars of slightly different size (the card hue and white) joined by a barely visible orbit ellipse. At rest they sit exactly where your dots are now.

Step 6: Animation (ambient, CSS only, text never moves)
Card	Motion	Cycle
01	Three light beams travel the constellation edges (input, hidden, output), staggered, and the hub's ring pulses once	7 s
02	A light beam runs down the stack's central axis, and each layer's rim brightens briefly as it passes	8 s
03	A beam runs along the trend arc, and the scatter stars twinkle independently	9 s
04	A beam traces <, then /, then > in sequence, like typing	9 s
05	A bead orbits the planet along the dashed ellipse, and the sparkle breathes (scale 0.9 to 1.1)	16 s, 6 s
All	Binary stars rotate around their midpoint	14 s
All	Twinkle in three groups, never below 50% opacity	5, 7, 11 s
01, 03, 05	One short shooting star in the top 45% of the card, never over text	29, 37, 47 s

Different periods mean nothing pulses in unison. The first frame is the finished design.

css
.ex-beam { fill: none; stroke-linecap: butt; stroke-dasharray: .14 2; stroke-dashoffset: .14;
           animation: ex-run 8s linear infinite; }
@keyframes ex-run { 0% { stroke-dashoffset: .14 } 55%,100% { stroke-dashoffset: -1 } }
.ex-b2 { animation-delay: 1.3s } .ex-b3 { animation-delay: 2.6s }

.ex-tw1 { animation: ex-tw 5s ease-in-out infinite }
.ex-tw2 { animation: ex-tw 7s ease-in-out -2s infinite }
.ex-tw3 { animation: ex-tw 11s ease-in-out -5s infinite }
@keyframes ex-tw { 0%,100% { opacity: .5 } 50% { opacity: 1 } }

.ex-binary { transform-origin: 80px 340px; animation: ex-spin 14s linear infinite }
@keyframes ex-spin { to { transform: rotate(360deg) } }

@media (prefers-reduced-motion: reduce) { [class*="ex-"] { animation: none } }
Beam mechanics: each beam is a copy of an icon path with pathLength="1". Starting at offset .14 hides the dash just before the path's start, and ending at −1 pushes it past the end. Butt caps mean nothing shows at rest, and the 45% rest period is built into the keyframes.
Binary origin: 80px 340px is a made-up example. The script sets it to each card's real midpoint in viewBox units, and I haven't tested it in a browser.
Orbiting bead: a short dash on the ellipse path with a round cap, so it stays a round dot however flat the ellipse is.
Shooting stars: the one place an opacity change is allowed (appear, cross 60 units, vanish within about 1.2 seconds), because a streak that never disappears would be a static line.
Optional flag (off): NEBULA_BREATH lets the nebula opacity drift ±15% over 12 s. It's off because you said fades interrupt reading, and the nebula never sits behind text anyway.
Step 7: Script and guards
Split the build into scripts/exploring-art.mjs (the five icon drawers) and scripts/build-exploring.mjs (layout, sky, stars, CSS, guards). The content stays in data/exploring.json, with the same five entries and your wording, as in the earlier plan. If you don't need regeneration, run the script once locally and commit the SVG.
Guards that fail the build:
Check	Rule
Alignment	Every card rect, text position, font size, tag, dot anchor and icon bounding box equals exploring.layout.json
Text untouched	The text strings are identical to the current file's (including & escaped as &amp;)
Animation allowlist	Only ex- classes animate, no <text> or ancestor of one animates, no <animate> or <animateTransform> elements exist, and no @keyframes outside the names above
First frame	Every text, icon, card and tag has full opacity at time zero. Only shooting stars may start hidden
Decor	No star inside a text box, tag or icon zone (with the padding above)
Contrast	Every text and background pair at 4.5:1 or better
Budget	At most 80 elements per card, file under 60 KB, xmllint --noout
Step 8: Tests
Case	Expected
Current five entries	Layout snapshot matches, sky is continuous across gaps
Layout snapshot altered by one pixel	Build fails and names the element
Reduced-motion setting on	Fully still strip with every icon complete
Light and dark GitHub page themes	Identical, since cards have their own backgrounds
390px phone width	Readable at the same scale as now, since nothing moved
Step 9: Ship and verify
Run the build, open the SVG directly, and compare side by side with the before copy.
Commit the SVG (and the scripts if you use them). The README <img> needs no change if the file name is the same. Add ?v=2 to the src once if the old image is cached.
Hard-refresh your profile (Ctrl+Shift+R).
To roll back, restore the backup SVG.
[ ] The strip looks like one sky seen through five windows, with the band and stars continuing across gaps
[ ] Alignment is identical: titles, descriptions, tags and dots sit exactly where they did
[ ] Each card has a distinct hue, a clear hero icon and exactly one kind of motion
[ ] Record 60 seconds: text and cards never move or fade, and only beams, orbiting bead, binary stars, twinkles and the occasional shooting star move
[ ] No effect passes over a title or description
[ ] The strip sits comfortably next to your stats and graph cards
[ ] The README diff is empty (or a single ?v=2)
Tuning
If you see	Change
Looks busy	Remove the Milky Way dust stars first, then the shooting stars
Too plain	Raise nebula opacity to 24% (never behind text)
Beams too bright	Lower beam stroke opacity to 0.7
Binary stars distract	Lengthen the period to 24 s
Risks
Unseen file: I haven't seen the current SVG, so the layout snapshot and font check come first.
Phone view: text stays the same small size as now. The strip shrinks to about half width on a phone, and this plan doesn't change that because alignment is frozen.
Caching: GitHub may show the old image for a few minutes.
Effort
Layout snapshot and font check (15 min)
Surface, sky and stars (45 min)
Five icons (75 min)
Animation (35 min)
Guards and tests (30 min)