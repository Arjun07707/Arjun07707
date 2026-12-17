Plan: Animated night-sky footer banner above the closing message

I'm treating this as a restyle of your existing banner, with the same scene: the name and Kolkata coordinates in the corners, the star over AD ASTRA, the planet horizon with its blue rim, and the shooting star. The two lines below it ("Thanks for exploring my corner of the universe." and "Keep building. Keep exploring. Stay curious.") stay as normal README text, unchanged and unanimated. Only the banner image is replaced.

Design principles
Text never animates. Following your feedback on the graph, the name, coordinates and AD ASTRA are fully static. Only the scene moves.
The first frame is the finished banner. There's no intro, fade-in or master loop, so a screenshot, a link preview or an app that doesn't run SVG animation all look right.
Ambient, not rhythmic. Each effect runs on its own slow cycle with different periods (5, 7, 11, 20 and 24 seconds), so it never looks like a repeating loop.
Step 0: Identify the current banner (5 min)

Find the footer image in README.md. If it's ./assets/cosmic-footer.svg, I'll overwrite that same file, and the README needs no edit. If it's a different file or a hosted URL, you change that one src once. Back up the README and the old SVG first.

Step 1: Canvas and layout

I'd redraw at viewBox 960×192 (5:1, the same shape as your banner). On a desktop-width page it displays at about 0.88× scale, so 15 units renders near 13px.

Element	Position	Spec
Frame	full canvas	14px corners, hairline border #202C40, transparent outside
Name label	x=61, baseline 40	SUBHAMITA ADHIKARI, 15 units, weight 600, letter-spacing 2.5, #9BA8BD
Location label	right edge x=900, baseline 40	KOLKATA · 22.57° N / 88.36° E in 14 units, end-anchored, same colour and spacing as the name
Hero star	centre (480, 52)	4-point star, cyan #42D9FF, about 36 units tall
AD ASTRA	centre x=480, baseline 92	20 units, weight 600, letter-spacing 5, #F5F7FF
Planet	centre (480, 321), r=208	Horizon top at y=113, meeting the frame bottom at x=317 and x=643
Kolkata beacon	(480, 113)	Cyan dot r=2.5 where the star's column meets the horizon

The planet numbers come from your banner's proportions: a horizon about 59% of the way down, and a chord about 34% of the width. Adjust them after the first render.

The first colour in a row is the brightest, so text colours stay at #9BA8BD or brighter. Never use #68758A for text.

Phone reality. The banner scales to about 0.4× on a 390px phone, so the 14 to 15 unit corner labels render near 6px. They're decorative, and the real message sits in README text underneath. If you'd rather have them readable on phones, drop the corner labels and keep AD ASTRA.

Step 2: Static layers (back to front)
Base: #05070D fill, plus a radial haze of blue #3984FF at about 16% behind the planet and star, fading to transparent.
Stars: about 60 seeded tiny stars in three sizes, and two or three small four-point silver sparkles. The positions are hard-coded, so they never jump. Keep stars outside every text box (with 6 units of padding) and outside the planet disc.
Planet body: a dark radial gradient (#0E1A33 to #060912).
Atmosphere: several strokes on the same rim path, with no blur filter, so it stays light:
xml
<defs>
  <path id="ft-rim" d="M317,192 A208,208 0 0 1 643,192" fill="none" pathLength="1"/>
</defs>
<use href="#ft-rim" stroke="#3984FF" stroke-width="34" stroke-opacity=".05"/>
<use href="#ft-rim" stroke="#3984FF" stroke-width="16" stroke-opacity=".10"/>
<use href="#ft-rim" stroke="#3984FF" stroke-width="6"  stroke-opacity=".25"/>
<use href="#ft-rim" stroke="#5B9BFF" stroke-width="1.5" stroke-opacity=".9"/>
Guide line: a thin dotted line from the beacon (y=108) up toward AD ASTRA (y=96), at low opacity, tying "Kolkata" to the star.
Step 3: Animation spec
Effect	Motion	Cycle
Star twinkle	3 groups, opacity .35 to 1, never to zero	5, 7, 11 s with negative delays
Hero star pulse	Scale 1 to 1.12 and back, with a soft halo ring expanding and fading	6 s
Beacon pulse	A ring grows from r=2.5 to 16 as its opacity falls from .7 to 0	5 s
Atmosphere breathing	The wide glow strokes drift between 5% and 9% opacity	9 s
Limb sparkle	A short bright dash glides along the rim, then rests	20 s (14 s travel, 6 s rest)
Shooting star 1	Upper right, burning out at the planet's rim	24 s, visible about 1.5 s
Shooting star 2	Upper left, fading mid-sky	37 s, visible about 1.5 s
css
.ft-t1 { animation: ft-tw 5s  ease-in-out infinite; }
.ft-t2 { animation: ft-tw 7s  ease-in-out -2s infinite; }
.ft-t3 { animation: ft-tw 11s ease-in-out -5s infinite; }
@keyframes ft-tw { 0%,100% { opacity: .35 } 50% { opacity: 1 } }
@media (prefers-reduced-motion: reduce) { .ft-t1,.ft-t2,.ft-t3 { animation: none } }
xml
<!-- hero star: translate on the outer group so the scale animates around the star -->
<g transform="translate(480,52)">
  <g>
    <animateTransform attributeName="transform" type="scale" dur="6s"
      repeatCount="indefinite" values="1;1.12;1" keyTimes="0;.5;1"
      calcMode="spline" keySplines=".4 0 .6 1;.4 0 .6 1"/>
    <path d="M0,-18 Q2,-2 18,0 Q2,2 0,18 Q-2,2 -18,0 Q-2,-2 0,-18Z" fill="#42D9FF"/>
  </g>
</g>

<!-- limb sparkle riding the same rim path -->
<use href="#ft-rim" stroke="#BFE9FF" stroke-width="3" stroke-linecap="round"
     stroke-dasharray=".14 2" stroke-dashoffset=".14">
  <animate attributeName="stroke-dashoffset" dur="20s" repeatCount="indefinite"
    values=".14;-1;-1" keyTimes="0;.7;1"/>
</use>

<!-- shooting star 1: path ends at the planet's right limb, tail trails behind -->
<defs>
  <linearGradient id="ft-tail" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="66" y2="-24">
    <stop offset="0" stop-color="#fff" stop-opacity=".9"/>
    <stop offset="1" stop-color="#fff" stop-opacity="0"/>
  </linearGradient>
</defs>
<g transform="translate(840,78)">
  <g opacity="0">
    <animateMotion dur="24s" repeatCount="indefinite" path="M0,0 L-215,80"
      keyPoints="0;0;1;1" keyTimes="0;.06;.12;1" calcMode="linear"/>
    <animate attributeName="opacity" dur="24s" repeatCount="indefinite"
      values="0;0;1;1;0;0" keyTimes="0;.06;.07;.11;.12;1"/>
    <line x1="0" y1="0" x2="66" y2="-24" stroke="url(#ft-tail)" stroke-width="2" stroke-linecap="round"/>
    <circle r="2.2" fill="#fff"/>
  </g>
</g>

Shooting star 2 reuses the pattern: start (90,70), path M0,0 L170,70, a mirrored tail, a 37 s cycle, and opacity that fades out mid-sky. The tail's direction is the reverse of the travel direction, and I haven't run any of this in a browser, so Step 6 tests it.

Nothing flashes. Every effect is a soft brightening of something already visible.

Step 4: How to produce the file

The banner contains no live data, so it needs no workflow and no script:

Option A (recommended, no tooling): I write the complete SVG here with the star positions hard-coded. You create assets/cosmic-footer.svg through GitHub's browser editor (Add file, then Create new file) and commit.
Option B: a one-off generator script for the seeded stars. It only helps if you want to regenerate different star layouts, and it needs Node installed locally.
Step 5: README change

Replace only the banner image reference, and keep the two closing lines exactly as they are:

html
<div align="center">
  <img src="./assets/cosmic-footer.svg" alt="Night-sky banner over Kolkata, 22.57° N 88.36° E: Ad astra" width="100%">
</div>

Keep it inside the same centered wrapper as the closing text if there is one. If the file name stayed the same and the old version is still cached, add ?v=2 to the src once.

Step 6: Verify

Open the SVG directly in a browser tab first. Without scripts, you can still check these:

[ ] The first frame looks finished, with the frame, star, planet, rim and labels all present
[ ] The name, coordinates and AD ASTRA never change opacity or position (watch 60 seconds)
[ ] The shooting stars appear only briefly, burn out near the rim or in open sky, and never cross a text label
[ ] The limb sparkle travels along the rim and then rests, without jumping
[ ] No star sits behind text or on top of the planet
[ ] Text is fully inside the frame on both sides (right-aligned label ends at x=900)
[ ] The file is under about 40 KB, and it's valid (any browser opens it, or run xmllint --noout)
[ ] It looks right on GitHub's light and dark page themes, and at phone width
[ ] After a hard refresh (Ctrl+Shift+R), the live profile shows the new banner with the two closing lines unchanged below it
[ ] The README diff is one image reference
Risks
Untested constructs: the dashed-rim trick and pathLength on a referenced path need a real browser check. If the limb sparkle misbehaves, replace it with a soft static highlight and keep the other effects.
SMIL support: some mobile apps may show a still frame, which is why the first frame is complete.
Reduced motion: only the CSS twinkles respect it. The SMIL effects don't, so keep them slow.
Caching: GitHub may show the old image for a few minutes.
Rollback: restore the old SVG from your backup.
Effort
Identify the current banner and back up (5 min)
Static scene (planet, rim, stars, labels) (40 min)
Animations (35 min)
Test in a browser and on a phone (20 min)
Commit and README check (10 min)