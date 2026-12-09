Plan: Galaxy makeover of the Contribution Graph, with detailed statistics

Your current card works: bars, smoothed trend, peak label and one summary line. This pass restyles it in your galaxy theme, adds a statistics panel, and enlarges the small text. All changes are in scripts/build-activity-graph.mjs, and the output stays assets/activity-graph.svg. The workflow, README block, streak card and every other section stay as they are. The graph's canvas gets taller, but the README image is width="100%", so nothing needs editing.

What your screenshot shows
Observation	Fix
The legend, axis ticks and date labels are small (about 11 to 12px) and dim	New type scale with a 14-unit floor, and brighter label colour (Step 3)
The only statistics are one line: 94 contributions, 17 active days, best day 29	Four stat tiles plus an insights row (Step 2)
The galaxy theme is faint: a few stars and a soft corner glow	Nebula area, glowing star-tipped bars, comet-trail head, supernova peak (Step 4)
The y-axis tops out at 40 for a best day of 29, wasting space	Tighter headroom rule (Step 2)
The legend says "Bars… Line…", which says nothing about meaning	Galaxy-worded legend (Step 4)
Step 1: Audit and constants (10 min)

Open the script and move layout, type and colour values into constants. Save the current SVG as a before copy.

js
const CANVAS = { w: 760, pad: 24 };
const WINDOW_DAYS = 30;          // main chart and tiles
const WEEKDAY_DAYS = 90;         // weekday pattern uses a longer window
const SIGMA = 1.5;               // Gaussian trend, unchanged
const TYPE = { eyebrow: 14, tileLabel: 14, tileValue: 30, tileSub: 14, tick: 14,
               legend: 14, insight: 15, floor: 14 };
const THEME = { bg1: '#05070D', bg2: '#0A0F1C', border: '#202C40', text: '#F5F7FF',
                sub: '#9BA8BD', blue: '#5B9BFF', cyan: '#42D9FF', violet: '#9270FF' };
Step 2: Layout (760×500, 4px grid)
Zone	y range	Content
Header	0 to 56	Eyebrow CONTRIBUTION GRAPH · LAST 30 DAYS left, date range Nov 10 – Dec 9 right
Stat tiles	60 to 140	Four tiles, 166 wide, 12 gap
Chart	156 to 372	Plot x 64 to 736, y 180 to 332, tick labels at y 358
Legend	380	One line under the chart
Insights	396 to 488	Weekday pattern (left) and highlights (right)

Stat tiles

Contributions: total for the window, with a small triangle (drawn as a path) and % vs previous 30 days.
Active days: 17 / 30, with 57% consistency beneath.
Best day: the count, with its date beneath.
Daily average: 3.1 per day, with 5.5 per active day beneath.

The streak card already shows streaks and the all-time total, so none of that is repeated here.

Insights row

Weekday pattern (over WEEKDAY_DAYS): seven mini bars, Monday to Sunday, with the top day highlighted and a caption like Most active: Thursday. The label says 90 DAYS, because four of each weekday in 30 days is too small a sample to mean much.
Highlights: best week (the highest 7-day sum with its dates), longest quiet stretch (the longest run of zero days inside the window), and last 30 vs previous 30 with both numbers.

Chart rules

yMax = round ceiling (1, 2, 5, 10 steps) of max(best × 1.2, 5), so the peak label fits without wasted space.
Weekend columns get a barely-there lighter band, which makes the weekday panel readable at a glance.
Zero-contribution days get a tiny dim dot on the baseline, so all 30 columns are visible.
Trend line: Gaussian σ = 1.5 over the whole year, then sliced to the window. This is the fix you already have, and it doesn't change.
Step 3: Statistics definitions

All computed from the calendar you already fetch. Days follow GitHub's calendar dates (UTC), so contributions between midnight and 5:30 am IST count toward the previous day.

Stat	Rule
Total / active days	Sum of counts, and days with count above 0, in the last 30 days (today included)
Consistency	active ÷ 30, rounded to a whole percent
Best day	The max count, ties going to the most recent day
Averages	total ÷ 30, and total ÷ active days
Previous window	Days 31 to 60 back. Delta = (current − previous) ÷ previous. If previous is 0, show New activity instead of a percentage. If both are 0, show a dash.
Best week	Max sum over any 7 consecutive days inside the window
Quiet stretch	Longest run of consecutive zero days inside the window
Weekday totals	Sum by Monday to Sunday over the last 90 days. If all are equal, caption reads Even across the week and nothing is highlighted.

Honesty. Percentage swings are volatile with small counts, so tiles show absolute numbers first. Add a footnote if the previous window total is under 10.

Step 4: Galaxy theme (prominent, text-safe)

Layers, back to front:

Base: #05070D to #0A0F1C gradient, border gradient from blue to violet at about 50% opacity.
Nebula: large radial-gradient ellipses (blue, violet, cyan at 12 to 22%), placed behind the chart's lower area and the top corners. Nebula opacity directly behind text stays at 20% or lower.
Stars: about 45 tiny seeded stars, plus 4 brighter ones with small glints, placed only outside text boxes (the script keeps an exclusion list).
Constellation lines: a few faint lines near the card edges.
Area under the trend: nebula gradient, blue at the line fading to violet-transparent at the baseline.
Daily bars: thin columns in a blue-to-cyan gradient, each topped by a small glowing star dot. The best day gets a larger four-point glint.
Trend line: the comet trail in cyan, with a bright head dot that travels along it.
Peak: violet supernova marker with two orbit rings, one soft pulse, and the label Best · Nov 26 · 29. The label is clamped inside the plot, and it moves beside the marker if the peak is at the top.
Weekday panel: bars as small stars on a baseline, with the top weekday in violet.

Legend: Stars: contributions per day · Comet trail: smoothed trend.

Cap: under about 150 decorative elements and under 80 KB total.

Step 5: Type scale and contrast
Role	Size	Weight	Colour
Eyebrow	14, letter-spaced	600	#9BA8BD
Tile label	14	600	#9BA8BD
Tile value	30	700	#F5F7FF
Tile sub-text	14	500	#9BA8BD
Axis ticks	14	500	#9BA8BD
Legend	14	500	#9BA8BD
Insight text	15	500	#F5F7FF
Peak label	14	600	violet-tinted #B8A2FF

No text below 14 units or lighter than weight 500, and #68758A is never used for text. System fonts only, and no outlines. Delta colours are decorative (cyan up, soft amber down), and the triangle's direction carries the meaning. At 760 units wide the card renders slightly above 1:1 on desktop. On a 390px phone it scales to about 0.5, so the 30-unit numbers stay clear, and the 14-unit text is small but present.

Step 6: Animation (12-second master loop)

Everything shares one dur and repeatCount="indefinite", with keyTimes for each element. Text fades in, never slides, so it's readable the instant it appears.

Phase	Share	Look
Frame	0 to 5%	Card and nebula fade in
Tiles	3 to 14%	Tiles fade up one after another
Stars rise	6 to 26%	Bars grow from the baseline in a ripple, each igniting its star at the tip
Comet draws	12 to 38%	Trend line draws left to right, with the head dot riding it, and the nebula fills in below
Supernova	38 to 46%	Peak marker appears with one pulse
Insights	30 to 48%	Weekday stars rise, highlight text fades in
Hold	to 90%	Finished card (about 40% of the cycle shows the finished frame while it replays)
Fade out	90 to 96%	Recede
Idle	96 to 100%	A short beat

Ambient motion: slow twinkle (three star groups), peak rings expanding once every 4 seconds, and a faint shimmer along the best day's glint.

xml
<g transform="translate(px,py)">
  <circle r="6" fill="#9270FF"/>
  <circle r="6" fill="none" stroke="#9270FF">
    <animate attributeName="r" values="6;26" dur="4s" repeatCount="indefinite"/>
    <animate attributeName="opacity" values=".6;0" dur="4s" repeatCount="indefinite"/>
  </circle>
</g>

Numbers fade in and can't count up without scripting. A README image can't wait until you scroll to it, so the loop replays and you'll catch the rise within seconds of arriving. SVG animation ignores the reduced-motion setting, so speeds stay gentle, and the hold frame is a complete card for viewers that don't run the animation. I haven't tested this in browsers, so Step 8 covers it.

Step 7: Script changes
Data: reuse the existing GraphQL calendar. It covers the last year, so the previous window and 90-day weekday data are already there, with no extra calls.
Functions: add windowStats(), previousWindow(), bestWeek(), quietStretch() and weekdayTotals(), and replace drawChart() with the layered drawing above.
Failure: if the API call fails, exit without writing, so the last good SVG stays live.
Checks (reuse what you built for the stats cards):
A fit check that fails the run if any text overflows its box or overlaps another.
A contrast check (4.5:1 for small text).
xmllint --noout, and a size check under 80 KB.
Step 8: Tests

Add --sample and --test modes with fixtures.

Case	Expected
All zeros	0 tiles, flat baseline, No contributions in this window, no weekday highlight
One active day	Best day = that day, quiet stretch counted correctly
Tie for best day	The most recent is shown
Previous window is 0	New activity, no division by zero
Every day active	Quiet stretch 0, consistency 100%
Best day at yMax	Peak label moves beside the marker
Equal weekday totals	Even across the week
Cross-check	Window total is at most the all-time total on the streak card (yours: 94 against 100)

Then compare before and after in a browser at 1000px, 700px and 390px, on GitHub's light and dark page themes.

Step 9: Ship and verify
Commit the script change.
Run Activity Graph from the Actions tab (workflow_dispatch). The existing steps commit the new SVG.
Hard-refresh your profile (Ctrl+Shift+R). GitHub may cache the old image for a few minutes.
To roll back, revert the commit and rerun the workflow.
[ ] Tiles, chart and insights are aligned, with equal gaps and shared baselines
[ ] Every number matches your calendar (spot-check three dates)
[ ] The galaxy theme is clearly visible, and nothing decorative sits behind text
[ ] Peak label is inside the plot, and the trend still has no shelf or lag
[ ] The animation plays and then holds, with nothing flashing
[ ] Phone width is readable
[ ] README diff is empty
Risks
Small sample: 30 days of data is thin, so percentage changes jump. Absolute numbers lead, and the weekday panel uses 90 days.
Height: the card grows from about 320 to 500 units. If you'd rather keep it shorter, drop the highlights panel and keep the tiles and weekday strip.
SMIL support: some mobile apps may show a still frame, so the hold frame has to look complete.
Window labels: this card covers 30 days, while the streak card covers all time. Each card labels its window.
Effort
Audit and constants (10 min)
Statistics functions and tests (45 min)
Layout and type scale (45 min)
Galaxy layers (60 min)
Animation (40 min)
Checks and cross-width testing (30 min)