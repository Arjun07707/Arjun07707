Plan: Animation for every element of the contribution graph card

I extended my tested prototype until every element on your SVG has some motion, then ran it in Chromium. Firefox and Safari are untested, and the prototype lives only in my scratch space, not in your repo.

One rule still decides what "every element" can mean. Text characters never move or fade. Each text element gets a graphic beside it or behind it, so it feels part of the motion. There's also an optional text shine, described below.

Tested results
Test	Result
Motion visible per second	1.72% of the card, against 0.03% in your current SVG (about 57×)
Seconds with almost nothing moving	0 of 23 (yours: 7 of 23)
Reduced-motion render vs your original	0 differing pixels, so the still card is unchanged
Best-day star	Rotating, with halo, ring and flare, and 0.00 px drift over 24 s. The star stays on the Dec 8 bar.
Text position	Identical at every time I checked
Glyph pixels (letters and 1 px around them)	At most 26/255 change at the worst instant, from light passing behind labels

That 26/255 is the one cost of "light behind the text". The letters' colour and position don't change, but the background behind their edges brightens briefly. It happens while the scan column crosses the numerals and day labels, so if you'd rather have 0, drop the scan column.

Every element, with its animation
Element	Animation
Nebula, 3 clouds	Each drifts in its own direction (38, 46, 52 s) with a slow brightness breath
24 background dots	All twinkle, with periods from 4.7 to 9.7 s
3 cross-sparkles	Pulse from .5 to 1 opacity over 6 s
Header text	The text stays still. A glint runs along a hairline under it at 19 s.
4 stat tiles	A light runs round each border (2, 5, 8, 11 s) and each tile breathes a faint colour wash (5% peak, staggered)
Tile text	Text stays still. The Best Day tile has a sparkle beside it. Optional shine below.
Weekend columns	Breathe from 6% to 12%
Grid lines	Dotted lines drift slowly
Month divider	A glint runs down it as the wave passes
Baseline (y = 350)	A bright glint travels with the wave, locked to the same keyframes
Area under the line	A cyan light sweep clipped to the area
30 bars	Each lights up fully as the wave passes
Trend line	Streak with two echoes, 3.2 px wide, with a glow
Dashed ends	Marching dashes, so the "estimated" parts visibly differ from the solid line
Best-day star	Rotates 90° per 9 s with a scale pulse. Halo and ring are stronger than before, plus a light-cross flare when the wave arrives.
Best-7-days band	Violet band behind Dec 17–23 at 6 s
Y ticks, numerals, day labels, month labels	Text stays still. A soft scan column of light moves behind them with the wave.
Weekday mini-bars	Full-bar light wave, Mon to Sun. Thursday also has a breathing violet glow.
Weekday baseline, divider, 2 row lines	A glint on each (13, 15, 16, 17 s)
Legend, footnote, caption, highlight text	Text stays still. These sit in empty margins with no room for a companion graphic, so they have none, and I'd rather say so than clutter them.
Card background and outer border	Deliberately still. Animating them would be card-level, which you don't want.
Optional: text shine (Tier C)

A cyan light band crosses the four big tile numbers (73, 30 / 30, 7, 2.4), 0.7 s after each tile's ring starts. The letters stay in place and change colour while the band passes. I measured up to 34/255 colour change on those glyphs at the sampled instant. It's off by default because it's the one thing that touches the letters themselves. If you want literally every element alive, turn it on. It needs a <clipPath> containing a copy of each number, which adds about 1.2 KB. It must carry class="ag-text …" so it has the right font, or the clip shape falls back to serif.

Clock (one 24 s cycle)
Time (s)	What moves
0–5.5	Streak, echoes, sweep, scan column, baseline glint, bar wave, star flare, month-line glint
2, 5, 8, 11	Tile rings (3 s each)
6–9.5	Best-7-days band
12–15	Weekday bar wave, weekday baseline glint
15–19	Divider glint, then the two row glints
19	Header hairline glint
Always	Nebula, dots, sparkles, tile breathing, Thursday glow, dashed ends, star spin, grid drift

Wave timing uses head_time(f) = 0.8 + 4 × (f + 0.03) / 1.22, with f the point's fraction along the trend path. Bar i lights up at that time minus 0.384 s. The sweep, scan column and baseline glint share one set of 28 keyframes generated from the trend points, so they stay locked to the streak.

Script changes (only scripts/build-activity-graph.mjs)
Write the timing helpers and the 28-keyframe generator.
Emit the new elements in z-order. Scan column, area sweep and Thursday glow go behind the bars. Overlays, streak, flare, rings and glints go above. Text stays last.
Add the gradients and the area clipPath to <defs>.
Add the animation classes to the existing nebula, dots, sparkles, grid lines, weekend rects, dashed polylines and star path.
Add .gr-best-star to the reduced-motion rule, because its class doesn't start with gr-a-.
Fix the month-label collision and set font-family on the root.
Guards
No animated element is <text> or contains one, except the optional shine clip text.
The root, background and card border have no animation.
Every overlay matches its bar's x, y, width and height.
Sweep keyframes strictly increase.
Band dates equal the printed "Best 7 days" row.
Only opacity, scale, rotate, translate and stroke-dashoffset are animated.
Thursday glow doesn't overlap the "3.2" label. I caught this in testing: my first version overlapped it by 1 px and changed that label's pixels by 74/255, so the glow now starts at y = 526.5.
Ship and verify
Commit the script change and run Activity Graph from the Actions tab.
Open the raw SVG in its own tab first. If it moves there, hard-refresh your profile.
Watch one full 24 s cycle:
[ ] The text never moves or fades
[ ] Every element in the table above visibly does something
[ ] The star stays on the Dec 8 bar while it rotates
[ ] With reduced motion on, the card is still
Risks
Busy look: this is the most motion of any version. Drop the dot twinkle, grid drift and tile breathing first. The streak, bar wave and rings carry most of the effect.
Scan column: it's the only element that changes pixels around letters. Remove it for strict zero.
Reduced motion: if your OS has animations off, you'll still see a still card even after this ships.
Browsers: Safari and Firefox are untested here.
Effort
Timing helpers and keyframe generator (60 min)
All new elements and classes (90 min)
Guards and month-label fix (45 min)
Run, verify in 3 browsers (45 min)