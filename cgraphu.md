Plan: Make the best-day marker shine and spin, with everything else still

I read "static animate" as: the best-day stem and the atom on top come alive, while the text, tiles, bars, axes and trend line behave exactly as they do now. Only that one marker group moves. It's a small, slow effect, about 40 units across and well clear of every text box, so it won't pull attention from reading.

Everything changes in scripts/build-activity-graph.mjs, which regenerates assets/activity-graph.svg. The workflow, README and other cards stay as they are.

Step 1: Design

Two pieces sharing one story: energy climbs the stem, and the atom flares when it arrives.

Piece	Motion	Cycle
Energy pulse	A short bright dash travels up the best-day bar from the baseline to the atom, then rests	7 s (about 4 s climbing, 3 s resting)
Nucleus halo	Soft violet glow breathes, then swells as the pulse arrives	7 s, synced to the pulse
Star flare	A four-point glint at the nucleus grows about 1.7× and brightens as the pulse arrives, then settles	7 s, synced
Orbit rings	Three tilted rings (0°, 60°, 120°) narrow and widen in turn, like a slowly turning gyroscope	9 s, phases 3 s apart
Electrons	Two small bright dots circle the nucleus on opposite sides	8 s

Nothing blinks or goes fully dark. The nucleus never drops below about 55% brightness, and the flare is a smooth 1.5-second swell, so it's well inside safe flicker limits.

Alternative look. Set BEST_STYLE = 'star' for a bright eight-ray star instead of the atom. Its rays rotate once per 30 seconds, the halo breathes, and it uses the same stem pulse and flare. The default is 'atom', since your current marker is an atom.

Step 2: Geometry

All of this is relative to the marker centre (the top of the best-day bar), so the script just translates one group:

Element	Spec
Halo	r=22 circle, violet radial gradient (#9270FF fading to transparent)
Rings	Ellipses rx=16, ry=6, stroke #B8A2FF at 1px, 75% opacity, rotated 0°, 60°, 120°
Electrons	r=1.8, #EAF8FF, on a circle of radius 15
Flare	Four-point glint, 28 units tall, white
Nucleus	r=5.5 #9270FF with a r=2 highlight #E6DCFF
Stem pulse	A 3px line along the bar's centre, #BFE9FF, from the baseline to the marker
Footprint	Radius 22, which the clearance rules below use
Step 3: Markup and CSS

CSS animations are the right tool here: they let prefers-reduced-motion turn the marker static (Step 6 checks it works on your phone and PC). Illustrative numbers below are made up, and the script computes the real ones:

xml
<g id="gr-best" transform="translate(425,312)">
  <circle class="gr-best-halo" r="22" fill="url(#gr-halo)"/>
  <g transform="rotate(0)"><ellipse class="gr-best-ring" rx="16" ry="6" fill="none" stroke="#B8A2FF" stroke-opacity=".75"/></g>
  <g transform="rotate(60)"><ellipse class="gr-best-ring r2" rx="16" ry="6" fill="none" stroke="#B8A2FF" stroke-opacity=".75"/></g>
  <g transform="rotate(120)"><ellipse class="gr-best-ring r3" rx="16" ry="6" fill="none" stroke="#B8A2FF" stroke-opacity=".75"/></g>
  <g class="gr-best-orbit"><circle r="18" fill="none"/><circle cx="15" r="1.8" fill="#EAF8FF"/><circle cx="-15" r="1.8" fill="#EAF8FF"/></g>
  <path class="gr-best-flare" fill="#fff" d="M0,-14 Q1,-1 14,0 Q1,1 0,14 Q-1,1 -14,0 Q-1,-1 0,-14Z"/>
  <circle r="5.5" fill="#9270FF"/><circle r="2" fill="#E6DCFF"/>
</g>
css
.gr-best-halo, .gr-best-flare, .gr-best-ring, .gr-best-orbit { transform-box: fill-box; transform-origin: center; }
.gr-best-halo  { animation: gr-best-halo 7s ease-in-out infinite; }
.gr-best-flare { animation: gr-best-flare 7s ease-in-out infinite; }
.gr-best-climb { animation: gr-best-climb 7s linear infinite; }
.gr-best-ring  { animation: gr-best-ring 9s ease-in-out infinite; }
.gr-best-ring.r2 { animation-delay: -3s; }
.gr-best-ring.r3 { animation-delay: -6s; }
.gr-best-orbit { animation: gr-best-spin 8s linear infinite; }
@keyframes gr-best-halo  { 0%,38%,70%,100% { opacity: .45; transform: scale(1) } 46% { opacity: .9;  transform: scale(1.35) } }
@keyframes gr-best-flare { 0%,40%,64%,100% { opacity: .75; transform: scale(1) } 46% { opacity: 1;   transform: scale(1.7) } }
@keyframes gr-best-climb { 0% { stroke-dashoffset: .2 } 55% { stroke-dashoffset: -1 } 100% { stroke-dashoffset: -1 } }
@keyframes gr-best-ring  { 0%,100% { transform: scaleX(1) } 50% { transform: scaleX(.35) } }
@keyframes gr-best-spin  { to { transform: rotate(360deg) } }
@media (prefers-reduced-motion: reduce) {
  .gr-best-halo, .gr-best-flare, .gr-best-climb, .gr-best-ring, .gr-best-orbit { animation: none; }
}
xml
<!-- the pulse: drawn from the baseline up to the marker, so offset 0.2 to -1 sweeps it upward -->
<line class="gr-best-climb" x1="425" y1="420" x2="425" y2="312" pathLength="1"
      stroke="#BFE9FF" stroke-width="3" stroke-linecap="butt"
      stroke-dasharray=".2 2" stroke-dashoffset=".2"/>

Two gotchas I'd design around:

A CSS transform replaces a transform="" attribute on the same element. That's why the ring tilts live on wrapper groups, and only the inner ellipse animates.
The flare timing. The pulse's front reaches the top at about 46% of the cycle with these numbers, which is where the halo and flare peak. The script derives that fraction from the stem height, so it stays synced if the height changes.

The base styles (full-width rings, nucleus, glint at rest) are the complete static marker. With reduced motion on, or in an app that doesn't run CSS animation, viewers see a finished atom, as in your screenshot.

Step 4: Keep it from interfering with reading
Clearance. The marker's footprint circle (r=22) must not touch any text box (the Best · Nov 26 · 29 label, tiles, ticks), the card edge, or the legend. Keep at least 8 units of space.
Peak label. Keep the existing rule (move beside the marker if it would collide), now using the 22-unit footprint.
Edges. Clamp the marker's x position so the footprint stays inside the plot (x from 94 to 714).
Static things. Text, tiles, ticks, legend, bars (except the pulse), trend line colour, nebula and stars are untouched. The comet stays as it is.
Kill switch. BEST_FX = false leaves the marker fully static.
Step 5: Script changes
Add drawBestMarker(cx, cy, style), which returns the group, defs (halo gradient) and CSS, and a bestPulse(baseY, cy) for the stem line.
Update the guards from the last plan:
Animation guard. The comet's two SMIL elements stay. CSS @keyframes are allowed only if their names start with gr-best-, and only the classes listed above may carry an animation.
Footprint guard. The marker footprint must not intersect any text box, the tiles, the card edge, or another bar's label.
Contrast and size. Contrast at 4.5:1 minimum for all text, xmllint --noout, and file size under 80 KB.
Keep --sample and --test, with these cases:
Case	Expected
Best day at the far left or right	Marker stays inside the plot
Best day at the top of the scale	Label moves beside the marker, with no overlap
Best day with 1 contribution (all else 0)	Marker sits low, and the stem pulse is short but still reads
All zeros	No best marker is drawn
Tied best days	Marker on the most recent, as before
Step 6: Ship and verify
Commit the script change and run Activity Graph from the Actions tab. The existing steps commit the new SVG.
Hard-refresh your profile (Ctrl+Shift+R). GitHub may cache the old image for a few minutes.
To roll back, revert the commit and rerun the workflow.

Checklist:

[ ] Screen-record 30 seconds: only the comet and the best-day marker move, and text and tiles never change
[ ] The pulse climbs the stem, and the halo and flare peak just as it arrives
[ ] The rings narrow and widen in turn, and the electrons circle smoothly
[ ] Turn on your OS's reduced-motion setting and reload: the marker is a still, complete atom
[ ] Nothing flashes, and the effect doesn't draw your eye away from the text while you read
[ ] The peak label stays clear of the marker, and the marker stays inside the plot
[ ] It looks right on GitHub's light and dark page themes and at phone width
[ ] The README diff is empty
Tuning
If you see	Change
Still too attention-grabbing	Lengthen the cycle to 10s, or reduce flare scale to 1.4
Too subtle	Increase the halo's peak opacity to 1
Atom looks busy at phone size	Set BEST_STYLE = 'star'
Rings look odd mid-flip	Raise the minimum width to scaleX(.5)
Optional: one setting for all motion

The comet currently uses SMIL, which ignores the reduced-motion setting, so reduced-motion users would still see the comet while the marker stays still. I'd recommend converting it to the same CSS technique (dash offset animated with @keyframes, plus the media query), so one setting covers everything. It's a small change, but it touches the comet, so I haven't included it unless you want it.

Effort
Marker markup and CSS (30 min)
Stem pulse and sync (20 min)
Guards, edge cases and tests (30 min)
Browser, phone and reduced-motion checks (20 min)