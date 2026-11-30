Plan: Self-hosted animated Contribution Activity graph
Why it's missing

The hosted activity-graph service has a known problem: an open issue on the project reports it stopped working, with commenters saying the site it relied on was no longer reachable. I haven't tested your exact URL, so confirm it in Step 1. The fix is the same as for your galaxy, city and aquarium: draw the graph yourself in a workflow and commit the SVG, so it doesn't depend on a third-party server.

This also explains why your other stats widgets may flicker. The public stats instances are known to hit API rate limits and downtime, which shows up as broken images. You asked for everything else to stay unchanged, so I'm not touching them, but it's worth knowing.

Scope
New: scripts/build-activity-graph.mjs, .github/workflows/activity-graph.yml, assets/activity-graph.svg, and one README block placed right after your GitHub Stats section.
One exception: the dead activity-graph image in the stats section gets removed, since this replaces it. If you'd rather leave it, skip Step 7.
Unchanged: every other widget, section, workflow and asset.
Step 1: Confirm the cause (3 min)

Open the old activity-graph image URL from your README in a browser tab. A 404, 5xx, timeout or error page confirms the service is the problem. Note whether that image sits inside a table cell next to other widgets, because that affects Step 7.

Step 2: What the graph shows

One wide card (viewBox 960×320):

Element	Design
Header	CONTRIBUTION ACTIVITY · LAST 90 DAYS (left), and 20 contributions · 5 active days · best day 13 (right), computed from the window, with example numbers
Daily bars	Thin bars of raw daily counts, in muted blue #3984FF at about 35% opacity
Trend line	A 7-day rolling average, smoothed, in cyan #42D9FF with a soft blue gradient fill below it
Peak marker	A violet #9270FF dot on the best day, with a small label like Best · Nov 5 · 13
Axes	4 to 5 dashed horizontal gridlines with labels, and date ticks every 2 weeks
Frame	Card #101827, border #202C40, text #F5F7FF and #9BA8BD

I chose 90 days over the original 31 because your calendar is sparse. A short window would be mostly flat. The range is one constant (WINDOW_DAYS), so you can switch to 30 or 365.

Axis scaling. Set the y-axis maximum to a round number (1, 2, 5 steps), with a floor of 5, so a single contribution doesn't fill the whole chart. The trend line uses monotone smoothing, so it never dips below zero.

Empty window. If there are no contributions, draw a flat baseline and the note No contributions in this window instead of a blank card.

Step 3: Data script

scripts/build-activity-graph.mjs (Node 20, no dependencies):

Query the calendar via GraphQL with the workflow token:
graphql
query($login: String!) {
  user(login: $login) {
    contributionsCollection {
      contributionCalendar {
        weeks { contributionDays { date contributionCount } }
      }
    }
  }
}
Flatten the days, keep the last WINDOW_DAYS, and compute the 7-day average, total, active days, and best day.
Write assets/activity-graph.svg. If the API call fails, exit without writing, so the last good file stays live.

Public contributions only, unless you add a personal access token. Dates follow GitHub's calendar (UTC).

Step 4: Animation

Everything shares one master cycle (about 10 seconds) so the pieces stay in sync, using SMIL with matching dur and repeatCount="indefinite".

Phase	Share of cycle	Look
Intro	0 to 6%	Gridlines and labels fade in
Bars rise	2 to 22%	Each bar grows up from the baseline, rippling left to right
Line draws	8 to 30%	The trend line draws left to right, with a glowing head dot following it, and the area fades in
Peak	30 to 36%	The violet marker pops with one soft ring, and the label fades in
Hold	to 88%	The full resting graph
Fade out	88 to 96%	Bars and line recede
Idle	96 to 100%	A short empty beat
xml
<path id="ag-line" d="…" pathLength="1" fill="none" stroke="#42D9FF" stroke-width="2.5"
      stroke-dasharray="1" stroke-dashoffset="1">
  <animate attributeName="stroke-dashoffset" dur="10s" repeatCount="indefinite"
    values="1;1;0;0;1;1" keyTimes="0;.08;.30;.88;.96;1"/>
</path>
<g transform="translate(x,BASE)">   <!-- one per bar, origin on the baseline -->
  <animateTransform attributeName="transform" additive="sum" type="scale"
    dur="10s" repeatCount="indefinite"
    values="1 0;1 0;1 1;1 1;1 0;1 0" keyTimes="0;.02;.12;.88;.96;1"/>
  <rect x="-3" y="-H" width="6" height="H" rx="2"/>
</g>

The script computes each bar's start so the ripple spreads across the first 10% of the cycle. I haven't run this code in browsers, so Step 8 checks it. Use a single keyTimes list per element rather than separate begin delays, so nothing drifts.

Scroll behavior. Same limit as the city card: GitHub strips JavaScript, so a README image can't wait until you scroll to it. This graph replays on a loop, so you'll catch a rise within seconds of arriving. The "hold" frame is the finished graph, so it's complete even without animation.

Reduced motion. SVG animation ignores that setting, so the speeds stay gentle and nothing flashes.

Step 5: Text and size

System fonts only. Header 14px, summary numbers 16px, ticks 12px, annotation 13px. On a 390px phone the card scales to about 40%, so the ticks get small. The headline numbers stay readable. Target file size is under 40 KB.

Step 6: Workflow

Create .github/workflows/activity-graph.yml:

yaml
name: Activity Graph
on:
  schedule:
    - cron: "0 20 * * *"   # 01:30 IST, after your other jobs
  workflow_dispatch:
permissions:
  contents: write
concurrency:
  group: activity-graph
  cancel-in-progress: true
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - name: Build activity graph
        run: node scripts/build-activity-graph.mjs
        env:
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
          USERNAME: Arjun07707
      - name: Commit
        run: |
          git config user.name github-actions
          git config user.email github-actions@github.com
          git add assets/activity-graph.svg
          git diff --cached --quiet || git commit -m "chore: update activity graph [skip ci]"
          git pull --rebase
          git push

The staggered time and git pull --rebase avoid collisions with your other jobs. [skip ci] keeps these commits from retriggering the snake workflow.

Step 7: README changes
Run the workflow once first so assets/activity-graph.svg exists.
Remove the old activity-graph <img>. If it was in a table cell, remove or merge that cell so no blank gap is left.
Add this block immediately after the GitHub Stats section, before whatever follows it:
html
<!-- ACTIVITY-GRAPH:START -->
<div align="center">

### Contribution Activity

<img src="./assets/activity-graph.svg" alt="Animated chart of Arjun07707's daily contributions and 7-day trend over the last 90 days" width="100%">

</div>
<!-- ACTIVITY-GRAPH:END -->

Match the heading style of your other sections. Back up the README first.

Step 8: Verify
[ ] The workflow runs green and commits only assets/activity-graph.svg
[ ] Opening the SVG directly shows the bars rising, the line drawing, the peak popping, then holding and replaying
[ ] Bar heights and the best day match your real calendar (check one or two dates against your profile)
[ ] The summary numbers match the window, and the label says "last 90 days"
[ ] The empty-window message renders correctly (test by temporarily setting WINDOW_DAYS to 1)
[ ] Nothing flickers, and the hold frame looks complete
[ ] It's readable at phone width, and loads after a hard refresh (Ctrl+Shift+R)
[ ] The README diff shows only the new block and the removed dead image
Risks
Sparse data: with about 20 contributions a year, a 90-day chart will have a few short bars and a mostly flat trend line. That's accurate, and it fills in as you commit.
Window labels: this card covers 90 days, while your other cards use the last year. The label states the window so the numbers aren't confusing.
SMIL support: some mobile apps may show a still frame, so the hold frame needs to look right on its own.
Caching: GitHub may show the old image for a few minutes.
Rollback: revert the commit and the README block.
Order and effort
Confirm the dead widget (3 min)
Static chart with real numbers, no animation (45 min)
Add the data script and smoothing (40 min)
Master-cycle animation (45 min)
Workflow and README (15 min)

If you paste the activity-graph line from your README, and say whether it sits inside a table, I'll give you the exact removal edit.

contribution graph and contribution city is totally different things i need the detailed plan for animated contribution graph

Plan: Animated Contribution Graph (separate from the city)

Agreed, they're separate things. This graph is its own card with its own script, workflow and SVG. It never reads or edits build-city-card.mjs, the radar or the city workflow. It's the line/area chart that your old activity-graph widget used to draw, rebuilt so it can't break. This is a fuller version of my last plan, with exact geometry, timing and a local preview step.

Scope
New: scripts/build-activity-graph.mjs, .github/workflows/activity-graph.yml, assets/activity-graph.svg, and one README block after your GitHub Stats section.
One removal: the dead activity-graph image in the stats section (skip this if you want to keep it).
Unchanged: the city, snake, every other widget and section.
Step 1: Confirm the old widget is dead (3 min)

Open its URL from your README in a browser tab. A 404, 5xx or timeout confirms it. Note whether it sits in a table cell, because that affects the removal in Step 8.

Step 2: Design spec (viewBox 960×340)
Zone	Coordinates	Content
Header	y=34	CONTRIBUTION GRAPH · LAST 30 DAYS left (14px, letter-spaced), summary right: total · active days · best day (16px)
Plot	x 56 to 936, y 76 to 292	Gridlines, bars, line, area, points
X axis	y=316	A date tick every 7 days, Today at the right end
Y axis	x=48, right-aligned	4 to 5 round tick labels

Colours use your cosmic tokens: card #101827, border #202C40, text #F5F7FF and #9BA8BD, daily bars #3984FF at about 35%, trend line and head dot #42D9FF, area gradient #3984FF fading to transparent, peak marker #9270FF.

Window. The old widget showed 31 days, so I'd default to WINDOW_DAYS = 30. With about 20 contributions in a year, 30 days will be mostly flat with a few points. Set it to 90 for a fuller shape. The window is stated in the header either way.

Geometry:

js
const P = { x0: 56, x1: 936, y0: 76, y1: 292 };
const X = i => P.x0 + (i / (n - 1)) * (P.x1 - P.x0);
const Y = v => P.y1 - (v / yMax) * (P.y1 - P.y0);
Step 3: Data and maths

Query the calendar with the workflow token:

graphql
query($login: String!) {
  user(login: $login) {
    contributionsCollection {
      contributionCalendar {
        weeks { contributionDays { date contributionCount } }
      }
    }
  }
}
Piece	Rule
Window	Flatten the days, keep the last WINDOW_DAYS
Bars	Raw daily counts
Trend line	7-day rolling average, smoothed with a monotone cubic (Fritsch–Carlson) so it never dips below zero
yMax	Next round number (1, 2, 5, 10…) above the max, with a floor of 5, so one contribution doesn't fill the chart
Summary	Total, active days (count above 0), best day with its date
Empty window	Flat baseline plus the note No contributions in this window

If the API call fails, the script exits without writing, so the last good SVG stays live. Public contributions only, unless you add a personal access token. Days follow GitHub's calendar (UTC).

Step 4: Script structure

Keep it one file of small functions: fetchCalendar(), windowDays(), rolling7(), niceScale(), monotonePath(), buildSvg(), and writeIfChanged(). Use only system fonts. Prefix every class and id with ag-.

Step 5: Animation (10-second master loop)

All elements use the same dur="10s" and repeatCount="indefinite", each with its own keyTimes, so nothing drifts.

Phase	Share of cycle	Look
Grid in	0 to 6%	Gridlines and labels fade in
Bars rise	2 to 22%	Bars grow from the baseline, rippling left to right
Line draws	8 to 34%	Trend line draws left to right, with a glowing head dot at the tip
Points	as the line passes	Each active day's dot pops when the line reaches it
Area	20 to 38%	Gradient fill fades in under the line
Peak	36 to 44%	A violet marker with one soft ring, then a label like Best · Nov 5 · 13
Hold	to 88%	The finished graph
Fade out	88 to 96%	Everything recedes
Idle	96 to 100%	A short empty beat before the next draw
js
const T = 10, DRAW = [0.08, 0.34];
const reach = i => DRAW[0] + (DRAW[1] - DRAW[0]) * i / (n - 1);   // when the line reaches day i
xml
<!-- line: draws on, holds, retracts -->
<path id="ag-line" d="…" pathLength="1" fill="none" stroke="#42D9FF" stroke-width="2.5"
      stroke-dasharray="1" stroke-dashoffset="1">
  <animate attributeName="stroke-dashoffset" dur="10s" repeatCount="indefinite"
    values="1;1;0;0;1;1" keyTimes="0;.08;.34;.88;.96;1"/>
</path>

<!-- head dot rides the same path, using the same fractions -->
<circle r="4" fill="#42D9FF">
  <animateMotion dur="10s" repeatCount="indefinite" calcMode="linear"
    path="…same d…" keyPoints="0;0;1;1;0;0" keyTimes="0;.08;.34;.88;.96;1"/>
  <animate attributeName="opacity" dur="10s" repeatCount="indefinite"
    values="0;0;1;1;0;0" keyTimes="0;.08;.10;.34;.36;1"/>
</circle>

<!-- one bar: origin sits on the baseline so it grows upward -->
<g transform="translate(x,292)">
  <animateTransform attributeName="transform" additive="sum" type="scale"
    dur="10s" repeatCount="indefinite"
    values="1 0;1 0;1 1;1 1;1 0;1 0" keyTimes="0;.02;.12;.88;.96;1"/>
  <rect x="-3" y="-h" width="6" height="h" rx="2" fill="#3984FF" fill-opacity=".35"/>
</g>

The script fills in per-bar and per-dot keyTimes from reach(i). I haven't run this in browsers, so Step 7 tests it. The hold frame is the complete graph, so a viewer whose app doesn't run SVG animation still sees it finished.

Scroll behavior. A README image can't wait until you scroll to it, because GitHub strips JavaScript. The loop replays, so you catch a draw within seconds of arriving. Hover tooltips aren't possible either, so the best day is a fixed label. SVG animation ignores the reduced-motion setting, so speeds stay gentle and nothing flashes.

Step 6: Workflow

Create .github/workflows/activity-graph.yml:

yaml
name: Activity Graph
on:
  schedule:
    - cron: "0 20 * * *"   # 01:30 IST, after your other jobs
  workflow_dispatch:
permissions:
  contents: write
concurrency:
  group: activity-graph
  cancel-in-progress: true
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - name: Build contribution graph
        run: node scripts/build-activity-graph.mjs
        env:
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
          USERNAME: Arjun07707
      - name: Commit
        run: |
          git config user.name github-actions
          git config user.email github-actions@github.com
          git add assets/activity-graph.svg
          git diff --cached --quiet || git commit -m "chore: update contribution graph [skip ci]"
          git pull --rebase
          git push

The staggered time and git pull --rebase avoid collisions with your other jobs. [skip ci] keeps these commits from retriggering the snake workflow.

Step 7: Preview locally first

Add a --sample flag that renders with fake daily data (for example, 30 days with a few spikes) and writes the SVG to the same path. Then:

Open the SVG in a browser tab and tune the look and timing before you involve Actions.
Run xmllint --noout assets/activity-graph.svg to confirm it's valid.
Check the file size is under about 40 KB.
Test the edge cases: all zeros, a single non-zero day, and a very large spike.
Step 8: README changes
Run the workflow once so the SVG exists.
Remove the old activity-graph <img>. If it was in a table cell, remove or merge that cell so no gap is left.
Add this block right after the GitHub Stats section:
html
<!-- CONTRIBUTION-GRAPH:START -->
<div align="center">

### Contribution Graph

<img src="./assets/activity-graph.svg" alt="Animated line and bar chart of Arjun07707's daily contributions over the last 30 days" width="100%">

</div>
<!-- CONTRIBUTION-GRAPH:END -->

Match the heading style of your other sections, and back up the README first.

Step 9: Verify
[ ] The workflow runs green and commits only assets/activity-graph.svg
[ ] The animation plays in order: bars rise, line draws, points pop as the line reaches them, peak marker, hold, fade, replay
[ ] The head dot stays on the line the whole way
[ ] Two or three bar heights and the best day match your real calendar
[ ] The header window and summary numbers are correct
[ ] The empty-window case shows the note, not a blank card
[ ] Nothing flickers, and the hold frame looks complete
[ ] It loads on your live profile after a hard refresh (Ctrl+Shift+R) and is readable on a phone
[ ] The README diff shows only the new block and the removed dead image
Risks
Sparse data: a 30-day window will look quiet. That's accurate, and 90 days gives it more shape.
Window labels: this card covers a short window, while other cards cover the last year. The header states the window so the numbers aren't confusing.
SMIL support: some mobile apps may show a still frame, which is why the hold frame is the finished graph.
Caching: GitHub may show the old image for a few minutes.
Rollback: revert the commit and the README block.
Order and effort
Confirm the dead widget (3 min)
Static chart with sample data (45 min)
Real data, smoothing and edge cases (40 min)
Animation timeline (45 min)
Workflow and README (15 min)