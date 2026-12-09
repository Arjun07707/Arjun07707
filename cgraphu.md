Plan: Static text, only the trend line animates, with cleaner alignment and larger type

You're right. In my last plan a single 12-second loop faded and replayed the whole card, text included. The fix is to make everything static and animate only the curved trend line.

Better approach: a comet on a line that never disappears

Your idea (animate only the curve) is the core of the plan. I'd change one detail: the line shouldn't redraw from nothing. Drawing it on and retracting it makes the chart blank for part of every loop, which is its own distraction. Instead:

The full trend line is always visible, static, from the first frame.
A short bright comet glides along it, then rests, on a 12-second loop.
Text, tiles, bars, peak marker, axes, nebula and stars are fully static, with no fades, slides or twinkle.

The first frame is the finished card, so screenshots, link previews and apps that don't run SVG animation all look right.

Step 1: What your screenshot shows

Besides the animation, I found these alignment and legibility problems:

Issue	Where
X-axis dates are unevenly spaced (Nov 10, 17, 25, Dec 2, Today: gaps of 7, 8, 7 and 7 days), and Today runs to within about 5px of the card edge	Chart
A star glint sits on top of the 30 tick label, and others float inside the plot	Chart
The legend, WEEKDAY PATTERN heading and bars are packed together, and Most active: Thursday sits right on the card's bottom edge	Insights
Weekday letters M T W T F S S are ambiguous (two T's, two S's)	Weekday panel
Highlights are sentences with mixed colours and a ragged right edge	Highlights
CONTRIBUTIONS nearly touches its tile edge, and small text is about 14 units	Tiles
Step 2: Animation spec

Delete the master loop (keyTimes, reach(), per-bar transforms, fades, twinkle CSS). Keep only this:

xml
<path id="gr-line" d="…" pathLength="1" fill="none" stroke="#42D9FF"
      stroke-width="2.5" stroke-linecap="round"/>

<g id="gr-comet">
  <!-- tail -->
  <path d="…" pathLength="1" fill="none" stroke="#9FEBFF" stroke-opacity=".55"
        stroke-width="3.5" stroke-linecap="round" stroke-dasharray="0.16 2">
    <animate attributeName="stroke-dashoffset" dur="12s" repeatCount="indefinite"
      values="0.16;-1.02;-1.02" keyTimes="0;.58;1"/>
  </path>
  <!-- head -->
  <path d="…" pathLength="1" fill="none" stroke="#FFFFFF" stroke-width="4.5"
        stroke-linecap="round" stroke-dasharray="0.004 2">
    <animate attributeName="stroke-dashoffset" dur="12s" repeatCount="indefinite"
      values="0.004;-1.176;-1.176" keyTimes="0;.58;1"/>
  </path>
</g>
Timing: about 7 seconds of travel, then 5 seconds of rest.
Alignment of head and tail: the head's offset is the tail's minus 0.156 (the tail length minus the head length), so the head leads the tail at every moment. The d is the same trend path in all three.
No flashing: the comet is a gentle brightening over a line that's already visible.
Kill switch: a COMET constant. Set it to false and the card is fully static.

Reduced motion: SVG animation ignores that setting, so the comet stays slow and subtle.

Step 3: Layout grid (canvas 760×560, 4px grid, 24px padding)
Zone	y range	Spec
Header	0 to 56	Eyebrow at x=24, baseline 36. Date range right-aligned at x=736, baseline 36
Tiles	56 to 144	Four tiles, 169 wide, 12 gap, at x = 24, 205, 386, 567. Label baseline 80, value 114, sub-text 136
Chart headroom	168 to 200	Peak label at baseline about 192, centred on the marker and clamped inside x 72 to 736
Plot	x 72 to 736, y 200 to 336	Gridlines, bars, trend
Y ticks	x=60, right-aligned	Baseline at gridline + 5
X labels	baseline 364	Placed every 7 days counting back from today: Nov 11, Nov 18, Nov 25, Dec 2, Today. The last label is end-anchored at x=736
Legend	baseline 396, x=24	One line, 15 units
Divider	y=412	Hairline #202C40
Insights	412 to 560	Both headings at baseline 438, last rows share baseline 536

Weekday panel (x 24 to 348)

Heading WEEKDAY PATTERN · 90 DAYS at baseline 438.
Caption Most active: Thursday at baseline 464 (16 units, white), directly under the heading, not at the bottom.
Bars on a baseline at y=514, maximum height 36, in seven equal columns. Labels are Mon Tue Wed Thu Fri Sat Sun at baseline 536, and the top day is violet.

Highlights panel (x 388 to 736)
Turn the sentences into an aligned table, with labels left in #9BA8BD and values right-aligned at x=736 in white bold:

Label	Value
Best week	65 · Nov 24–30
Longest quiet stretch	9 days
Last 30 vs previous 30	96 vs 0

Rows sit at baselines 472, 504, 536, with hairlines between them. Numbers use font-variant-numeric: tabular-nums.

Tile text: rename the first tile label from CONTRIBUTIONS to TOTAL, which fits comfortably at the new size. Shorten sub-texts so they fit: 5.3 / active day, 60% consistency, New activity.

Step 4: Type scale

Nothing is below 14 units, and every text colour is #9BA8BD or brighter, never #68758A.

Role	Now	New	Weight	Colour
Eyebrow and date range	14	15	600	#9BA8BD
Tile label	14	14, caps, 0.8 spacing	600	#9BA8BD
Tile value	30	32	700	#F5F7FF
Tile sub-text	14	15	500	#9BA8BD
Axis ticks and dates	14	15	500	#9BA8BD
Legend	14	15	500	#9BA8BD
Peak label	14	15	600	#B8A2FF
Insight headings	14	14, caps	600	#9BA8BD
Insight rows	15	15 label / 16 value	500 / 700	#9BA8BD / #F5F7FF

System fonts only, no outlines on text. At 760 units wide, the card renders about 9% larger than 1:1 on desktop. On a 390px phone it scales to about 0.5, so the 32-unit numbers stay clear and the 14 to 15 unit text is small but present.

Step 5: Galaxy theme, calmer
Keep the base gradient, border gradient, nebula and bar and area gradients.
Remove star dots and glints from inside the plot, and from behind any text box. Stars may appear only in the card margins and the band between sections, and the script's exclusion list enforces it.
Keep the peak's violet marker with its two rings, now static.
Nebula opacity directly behind text stays at 20% or lower.
Step 6: Script changes
Remove: all fades, the master loop and its timing code, per-bar animation, and any twinkle @keyframes.
Add: the comet group and COMET flag.
Rebuild layout from the grid above as constants. Compute x labels backward from today.
Add guards that fail the build:
Animation guard: the SVG may contain exactly two <animate elements (tail and head), both inside #gr-comet, and no @keyframes. This stops any future change from animating text.
Fit and overlap: estimate text widths (chars × size × 0.55), and fail if any text overflows its container, leaves the 24 to 736 range, or overlaps another text box.
Decor guard: no star or glint inside any text box or the plot.
Alignment: tile baselines match across tiles, and the last rows in both insight panels share baseline 536.
Contrast at 4.5:1 minimum, xmllint --noout, and file size under 80 KB.
Keep --sample and --test modes.
Step 7: Tests
Case	Expected
All zeros	Flat baseline, 0 tiles, comet runs along the flat line or is skipped
Single active day	Layout holds, with the peak label clamped inside the plot
Best day at the right edge	Peak label stays within x 72 to 736
Long previous-window text (New activity)	Fits its tile
Top weekday tie	Tied days highlighted, or Even across the week if all are equal
Dates	X labels are exactly 7 days apart, ending in Today

Then compare before and after in a browser at 1000px, 700px and 390px, on GitHub's light and dark page themes.

Step 8: Ship and verify
Commit the script change and run Activity Graph from the Actions tab. The existing steps commit the new SVG.
Hard-refresh your profile (Ctrl+Shift+R). GitHub may cache the old image for a few minutes.
To roll back, revert the commit and rerun the workflow. The README doesn't change.

Checklist:

[ ] Screen-record 30 seconds: text, tiles, bars, axes and the peak never change opacity or position, and only the comet moves
[ ] The trend line is visible in full at every moment
[ ] Text is aligned as specified: tile baselines, right-aligned numbers, and Today fully inside the card
[ ] Weekday labels read Mon to Sun, and the caption sits under its heading
[ ] Numbers match your calendar (spot-check three dates)
[ ] The card reads correctly on light and dark GitHub pages
[ ] The README diff is empty
Tuning
If you see	Change
Comet still draws attention	Lengthen the loop to 20s, or set COMET false
Text still too small on desktop	Canvas width 700 (about 9% larger), and shorten tile sub-texts further
Chart feels bare without the stars	Add a few more in the margins only
Effort
Remove animation, add comet (20 min)
Layout grid and highlights table (50 min)
Type scale and guards (40 min)
Tests and cross-width check (30 min)