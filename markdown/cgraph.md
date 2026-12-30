Plan: Galaxy animations for the contribution graph elements

This changes only the animation of individual graphic elements. The card itself never fades, moves or pulses. I haven't seen your current SVG or script and haven't run any of this, so the plan replaces whatever animation CSS exists with one set. If the card still has a card-level animation, step 1 finds and removes it.

Your screenshot reconciles with the numbers, so nothing in the data needs to change:

The bars add up to 73.
73 vs 67 is +9%.
The average is 2.4.
Dec 8 is the best day.

Only scripts/build-activity-graph.mjs changes. The layout, text, colours, numbers, weekday panel, highlights, workflow and README stay as they are.

1. Ground rules
No text ever animates. No animation on <text>, or on any group that contains <text>.
No card-level animation. The root <svg>, background rect and card border rect have none.
The first frame is the finished card. Anything that appears during animation has an invisible base state, so a still image looks the same as today.
Only a few things move at once. Opacity swings are at most 0.5, and no cycle is shorter than 3 s, so nothing flashes.
Reduced motion gives a still card. All animation is CSS, so prefers-reduced-motion switches it off.
2. The animation set
Element	Motion	Cycle	Default
Trend line	A short bright streak travels along the line, with the line itself always visible. It runs over the solid part only, not the dashed end points, so it doesn't imply certainty there.	12 s, 4 s travel, then rest	On
Bar tops	As the streak passes each bar, that bar's top edge lights up briefly. It's a thin lit edge, not a dot, so it can't be mistaken for a data point.	Synced to the streak	On
Best-day star	Slow twinkle (scale 1 to 1.08), a breathing halo, and one ping ring each time the streak reaches Dec 8	5 s / 7 s / 12 s	On
Best-day bar	A soft violet glow behind the bar breathes in phase with the halo	7 s	On
Background stars	The existing small sparkles twinkle with different periods, between 50% and 100% opacity	5 to 11 s	On
Weekend columns	The 4 shaded bands (Dec 6–7 style) breathe slightly, alternating	16 s	On
Nebula glow	Drifts about 10 units, very slowly	40 s	On
Thursday bar (weekday panel)	Faint glow, no movement	7 s	On
Stat tile borders	A thin light travels once around each tile's border, one tile at a time	4 s each, 16 s loop	Optional, off by default
3. Choreography (12 s master cycle)
0 to 4 s: the streak crosses the line, and bar tops light up as it passes.
About 1 s: it reaches Dec 8 and the star pings.
4 to 12 s: the line is still. Only the star, the glows and the background stars keep going slowly.

Because everything keys off one cycle, there are never more than three moving things at once.

4. Data-driven timing

The delays come from the real chart, so the streak and the bar highlights stay locked together.

Take the solid trend points (indices 3 to 26 of 30).
Compute the cumulative path length s[i] of that subpath.
Bar i gets animation-delay = 4.0 × (s[i] − s[3]) / (s[26] − s[3]) − 0.15 seconds, written inline.
The best-day ping uses the same formula for its bar.

Bars 0 to 2 and 27 to 29 get no highlight, matching the dashed line ends.

5. Markup and CSS

Streak. Duplicate the solid subpath with pathLength="1":

css
.gr-a-comet, .gr-a-comet-glow { fill:none; stroke-linecap:round;
  stroke-dasharray:.09 1.2; stroke-dashoffset:.12 }
.gr-a-comet      { stroke:#CFF6FF; stroke-width:2.5; animation:gr-comet 12s linear infinite }
.gr-a-comet-glow { stroke:#42D9FF; stroke-width:7; opacity:.28; animation:gr-comet 12s linear infinite }
@keyframes gr-comet { 0%{stroke-dashoffset:.12} 33%{stroke-dashoffset:-1.1} 100%{stroke-dashoffset:-1.1} }

The gap (1.2) is longer than the path, so no second dash ever appears. The start and end offsets keep the round caps off the path when it's resting.

Bar tops.

xml
<rect class="gr-a-cap" x="…" y="barTop" width="barW" height="3" rx="1.5" fill="#CFF6FF" style="animation-delay:1.84s"/>
css
.gr-a-cap { opacity:0; animation:gr-cap 12s linear infinite }
@keyframes gr-cap { 0%{opacity:0} 2%{opacity:.75} 9%{opacity:0} 100%{opacity:0} }

Best-day star. Everything is drawn around (0,0) inside one translated group. The default transform origin is then already the star's centre in every browser, so no fill-box is needed. That's more robust than my earlier plan.

css
.gr-a-halo { opacity:.45; animation:gr-breathe 7s ease-in-out infinite }
.gr-a-ping { opacity:0;   animation:gr-ping 12s ease-out infinite }   /* delay inline */
.gr-a-star { animation:gr-twinkle 5s ease-in-out infinite }
@keyframes gr-breathe { 0%,100%{transform:scale(1);opacity:.45} 50%{transform:scale(1.12);opacity:.7} }
@keyframes gr-ping    { 0%{transform:scale(.8);opacity:.7} 20%,100%{transform:scale(2.4);opacity:0} }
@keyframes gr-twinkle { 0%,100%{transform:scale(1);opacity:1} 50%{transform:scale(1.08);opacity:.85} }

The keyframes use scale and opacity only. No animated element has a transform= attribute.

Background stars. Each is a shape drawn at (0,0) inside a translated group. They get one scale .8 to 1.1 and opacity .5 to 1 keyframe, with periods from {5.3, 6.7, 7.9, 9.1, 11.3} s and negative delays so they don't pulse together.

Weekend columns, nebula, Thursday glow. Opacity-only breathing. The nebula group contains only the gradient ellipse and drifts with a small translate, back to its start at 0% and 100%.

Reduced motion:

css
@media (prefers-reduced-motion: reduce) { [class*="gr-a-"] { animation:none !important } }

The streak, bar tops and ping have an invisible base state, so the still card matches today's.

6. Guards (build fails if any breaks)
Check	Rule
No text animation	No animated element is a <text> or has a <text> descendant
No card animation	The root <svg> and the background and border rects have none
Allowed properties	Keyframes use only opacity, scale, stroke-dashoffset and the nebula's translate
Anchors	The star group's translate equals the best bar's (cx, top) to within 0.01
Timing	Bar delays are monotonic and sit inside 0 to 4 s
Data untouched	The existing audit still passes: bars carry data-date and data-count, and the totals and stats are unchanged
Size	Under 150 KB
7. Tests (developer-only, not in the daily workflow)
Frame-0 equality: render the new SVG and the current SVG at t=0 with Playwright and compare pixels. The result should be identical.
Text stays still: pause all animations at t = 0, 1, 2.5, 6, 9 s. For every <text> bounding box, the pixels must be identical at all times.
Alignment: at those times, the centres of the star, halo and ping must be equal. The star's x must equal the best bar's x, in Chromium, Firefox and WebKit.
Sync: at t = 2 s, the highlighted bar tops must sit under the streak's head.
8. Ship and verify
Commit the script change and run Activity Graph from the Actions tab.
Hard-refresh your profile (Ctrl+Shift+R), since GitHub caches images.
Watch for 30 seconds:
[ ] The text never moves or fades
[ ] The streak travels once per 12 s and bar tops light up as it passes
[ ] The star stays on top of the Dec 8 bar the whole time
[ ] Nothing looks like a flashing light
[ ] Reduced motion gives a still card
[ ] The README diff is empty
To roll back, revert the commit and rerun the workflow.
Risks
Busy look: if it feels like too much, set the weekend, nebula and Thursday items to off. The streak, star and background stars are the core.
Safari: it's the browser most likely to differ, so check it on a real device.
Unseen code: I haven't seen your current animation code, so step 1 is to list every existing animation rule and remove any that targets text or a whole group.
One thing I noticed but did not touch

The x-axis month labels Nov and Dec overlap at the bottom left and read "NovDec". It's a label collision, not an animation issue, so I left it out of scope. I can write a separate plan for it if you want.

Effort
Audit and remove old animation rules (20 min)
Streak and bar-top timing from the data (40 min)
Star, glows and background stars (30 min)
Guards and Playwright tests (40 min)
Run and verify (20 min)