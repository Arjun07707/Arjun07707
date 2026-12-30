Plan: Realistic spiral galaxy and alignment fixes for the Leadership & Community card

This is plan only, and I generated no files. I also haven't seen your Leadership SVG, because it was never attached in this chat. That means I can't give you exact coordinates yet. Below are the method, the rules and the checks. If you attach the SVG, I'll turn them into exact before/after numbers.

I'm matching the look of your reference picture, not embedding or tracing it. The galaxy is drawn procedurally in the same style.

1. What your reference shows, and how each part is built
Feature in your picture	How it's built	Baked or vector
Bright warm core with a faint bar	Layered radial gradients (cream #FFF8E0 to gold #FFE7B0 to amber to transparent) plus a rotated, softer ellipse for the bar	Baked
Two spiral arms in blue and violet, mottled	Two log-spiral strokes with tapering width, blurred, then multiplied by fractal noise. Colour runs from warm at the core, through lavender, to deep blue at the rim.	Baked
Dark dust lanes along the inner edge of the arms	The same spiral offset inward, dark navy at about 55%, broken up with noise	Baked
Pink and cyan star clusters on the arms	About 70 seeded points on the arms: 60% pink #FF9ACB, 40% cyan #7FE6FF, each with a soft halo	Baked
Faint outer halo and wisps	A large low-opacity ellipse plus noise wisps	Baked
Small companion galaxy, bottom left	One tilted elliptical glow, kept below 4% of the stage so it doesn't read as a data mark	Baked
Dotted ring of tiny stars	An ellipse of about 64 dots at 1.15× the arm extent, tilted like the disc, with dot sizes .6 to 1.4	Vector
Bright stars with spikes	5 or 6 stars in white, pink and pale blue, with thin 4-point spikes	Vector
Constellation lines at right	A 7-node polyline at 35% opacity with node dots. It's decorative unless you want each node to be one real role, which I'd do only if you ask.	Vector
Deep navy backdrop	Your existing card background, plus a gentle vignette	Baked
2. Why bake the galaxy

On the contribution card I measured live noise filters at about 4.5× the render cost, 432 ms against 94 ms per frame, in headless software rendering. Baking the static art into one embedded image brought it back to 94 ms. The same applies here, because your galaxy animates and any repaint would recompute the filters. The bake also looks identical in every browser, since feTurbulence output varies between engines.

Bake a face-on disc, circular, about 640 × 640 at 2×, as a transparent WebP. I'd expect 25 to 45 KB.
Apply tilt and flatten at render time with the values you already use: translate(cx cy) rotate(−20) scale(1, .55) scale(k). This makes one baked image fit any stage size, which matters because your stage is computed from the text widths.
The galaxy's size is the stage ellipse. Scale it so the dotted ring reaches about 92% of the ellipse. Put its centre at the ellipse centre.
Spinning in the disc plane needs the spin inside the flattened group. If your current animation rotates an already-flattened shape instead, tell me and I'll keep that structure.
3. Keeping every animation as it is

I won't touch any @keyframes, duration, delay, easing, class name or prefers-reduced-motion rule. These are the steps that make that safe:

Inventory first. List every animated selector in the SVG and the element it targets (galaxy spin, star twinkle, orbit dots, comets, and so on).
Map each one to its new counterpart.
The rotating group keeps its class, and the baked image goes inside it.
The twinkling stars keep their classes. The new bright stars take the same classes, so they twinkle with the same CSS.
The orbit dots keep their class and their timing.
Keep transform origins valid. Any element drawn around (0,0) inside a translated group keeps its origin wherever the group moves. If your CSS uses a pixel transform-origin, the only permitted edit is that one number, recomputed from the new centre. I'd list it explicitly.
Guard. Extract all animation* declarations and @keyframes before and after. They must be byte-identical apart from any recomputed origin value. The count, names and durations from document.getAnimations() must also match.
4. Alignment fixes: rules and checks

I can't list your specific defects without the file, so these are the rules I'd apply and test:

Area	Rule
Outer margins	All content sits inside the same side padding as your other cards. On the contribution card that's 24 px, with the eyebrow at x = 24, y = 36.
Left column	One x for the eyebrow, heading and every role row. Bullets hang in a gutter. Wrapped lines align with the first line's text, not with the bullet.
Vertical rhythm	One constant row pitch, a fixed gap above each section heading, and top padding equal to bottom padding
Baselines	Every y is a multiple of 2. Bullet and icon centres are computed from the baseline, roughly cy = y − 0.32 × font size, so they sit on the x-height. No dominant-baseline, because Safari treats it differently.
Right-aligned items	Dates, chips and counts all use text-anchor="end" at the same x
Chips	Width equals measured text plus equal padding. The text is centred on the chip, with its baseline at the chip's vertical centre plus about 0.35 × font size.
Dividers	Same x range and opacity as the other cards
Stage	Still the largest empty ellipse, but with a 24 px minimum gutter from any text, vertically centred on the text block, and clipped to the card's rounded rectangle so nothing spills past the corners
Balance	The galaxy's centre sits at the vertical midpoint of the first heading and the last row, so the two halves feel evenly weighted
Font	font-family on the root <svg>, so no text falls back to serif. The contribution card's footnote has had exactly this problem.
Long lines	If a line is wider than its column budget, it wraps by measured width, never truncates
5. Build checks (Playwright, developer-only)
Left edges of all text in each column match within 0.5 px.
Row pitch is equal within 0.5 px.
Right edges match.
No text box overlaps the stage ellipse.
No text box passes the card padding.
The galaxy centre equals the stage centre.
The galaxy sits inside the card's rounded rectangle.
Contrast of every text element against the 95th-percentile background behind it is at least 4.5:1.
The animation guard from section 3 passes.
The rendered still matches the plan's positions in Chromium, Firefox and WebKit.
6. Script changes
One-off bake script (scripts/bake-galaxy.mjs), run locally: draws the face-on disc with the arms, dust, knots, core, halo and companion, renders it at 2× with a local Chromium or @resvg/resvg-js, and stores the WebP as a base64 constant. You only rerun it if you change the design.
scripts/build-leadership.mjs:
Keep the stage computation, but constrain it as in section 4.
Insert the stored image inside the existing spin group.
Emit the dotted ring, the spiked stars and the constellation as vector, with the existing classes.
Apply the alignment rules to every text and shape, computed from one set of layout constants.
Guards in the same script for everything in section 5, and a size limit of 120 KB.
7. Ship and verify
Run the bake once and commit the result.
Change the script, commit, and run the Leadership workflow from the Actions tab.
Open the raw SVG in a tab, then hard-refresh the profile.
[ ] Core, arms, dust lanes, pink and cyan clusters, ring, spiked stars and companion are all visible
[ ] Every animation behaves as before
[ ] Text edges line up in each column
[ ] Nothing touches the card's rounded corners
[ ] The README diff is empty
Risks
Unseen file: the alignment section is generic until I see your SVG. I could be wrong about which elements are misaligned.
GitHub and embedded images: I haven't confirmed that GitHub's image proxy passes a data-URI image inside an SVG, so test on a draft commit first.
Bright stars near text: I'd keep spiked stars out of every text box plus a 24 px margin.
Too busy: the picture has a lot going on. If the card feels crowded, drop the constellation first, then the companion galaxy.
Effort
Bake script and galaxy art (90 min)
Integration into the spin group with animation guard (60 min)
Alignment rules and constants (75 min)
Tests and browser checks (60 min)