Plan: Fix the quiet-stretch count and the best-day star animation

I checked your new screenshot first. The data side now reconciles, so what's left is narrower:

Check	Result
Bars add up to the total	4 3 5 1 4 2 2 1 2 7 2 2 1 2 1 3 1 1 4 3 5 2 4 2 3 2 1 1 1 1 = 73 ✓
Daily average	73 ÷ 30 = 2.4 ✓
vs prior 30	(73 − 63) ÷ 63 = +16% ✓
Best day	7 on Dec 8, with the violet bar, number and date numeral all on the same column ✓
Best 7 days	Dec 17–23 = 4+3+5+2+4+2+3 = 23 ✓
Window	Nov 29 – Dec 28, 30 numerals, Data through Dec 28 ✓

The remaining problems are the quiet-stretch row, the star animation, and one extra bug I found: the weekday footnote.

Only scripts/build-activity-graph.mjs changes. The workflow, README and other cards stay as they are. I haven't run any of this.

Part A: Longest quiet stretch
Why the row looks wrong

The row reads None, active every day. For the last 30 days that's correct, since all 30 days have contributions. But the row is useless for a profile that is active daily right now, and it ignores the weeks before Nov 23 when you had long gaps. The weekday panel already uses 90 days, so the two panels disagree about what "recent" means. I read "fix the count" as "make this number meaningful and provably correct". If you meant something else, tell me.

Definition (one rule, written down in the code)
A quiet day has a count of 0.
A stretch is a maximal run of consecutive quiet days.
The longest is the one with the most days. On ties, the most recent wins.
It's computed on the same 90-day array as the weekday panel, and the row label says so.
js
function longestQuiet(days) {                         // 90 entries, ascending, contiguous
  let best = null, start = null;
  days.forEach((d, i) => {
    if (d.count === 0 && start === null) start = i;
    const last = i === days.length - 1;
    if (start !== null && (d.count !== 0 || last)) {
      const end = d.count === 0 ? i : i - 1;
      const run = { len: end - start + 1, from: days[start].date, to: days[end].date,
                    beganBeforeWindow: start === 0, ongoing: end === days.length - 1 };
      if (!best || run.len >= best.len) best = run;   // >= keeps the most recent on ties
      start = null;
    }
  });
  return best;                                        // null when there are no quiet days
}
What it displays

Two lines, like the "vs previous 30" row:

Situation	Row
Normal	Longest quiet stretch · 90 days then 37 days · Oct 4 – Nov 9
Began before the window	37+ days then up to Nov 9. The + means it started before the window, so the real length is at least this.
Still going	9 days so far then Dec 20 – Dec 28 · ongoing
None in 90 days	None in 90 days

The numbers above are examples, not your data. QUIET_SCOPE = 90 is the default, and 30 restores the old scope.

Checks
Check	Rule
Length	len = to − from + 1, and every day inside the range has count 0
Maximal	The day before from and the day after to, if they're in the data, have count above 0
Longest	No other run is longer
Flags	+ shows only if the run touches day 1 of the data, and ongoing only if it touches the last day
Case	Expected
All 90 days active	None in 90 days
All zero	90+ days · ongoing
One zero day in the middle	1 day
Two equal runs	The later one
Run touching the first day	N+
Run touching the last day	so far · ongoing
Part B: The best-day star animation
What I can and can't see

In your still, the star sits exactly on the top of the Dec 8 bar. So the misalignment appears only while it animates, which a screenshot can't show. The plan therefore reproduces it first and then fixes the cause, instead of guessing.

Most likely causes, in order
#	Cause	Symptom
1	A CSS transform animation on an element that also has a transform="translate(…)" attribute. The animation replaces the attribute.	The star or ring jumps toward the top-left corner while animating
2	transform-origin written in pixels inside a translated group, so the offset is applied twice	The ring grows around the wrong point and drifts away from the bar
3	transform-box: fill-box not honoured by some browser (Safari is the usual suspect)	The ring appears to fly out from the card's top-left
4	An animated shape that isn't centred on its own origin (a star path with uneven spikes, or a halo drawn off-centre)	The ring is concentric with the star in one browser and offset in another
Step B1: Reproduce deterministically (local, 20 min)

Playwright can drive Chromium, Firefox and WebKit. For each, pause every animation at several times and measure where the shapes are.

js
import { chromium, firefox, webkit } from 'playwright';
const times = [0, 0.5, 1, 2, 3.5, 5, 6.9];
for (const engine of [chromium, firefox, webkit]) {
  const browser = await engine.launch(), page = await browser.newPage();
  await page.goto('file://' + svgPath);
  for (const t of times) {
    const m = await page.evaluate(t => {
      document.getAnimations().forEach(a => { a.pause(); a.currentTime = t * 1000; });
      const c = s => { const r = document.querySelector(s).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; };
      return { bar: c('[data-best]'), star: c('.gr-best-star'), halo: c('.gr-best-halo'), ping: c('.gr-best-ping') };
    }, t);
    console.log(engine.name(), t, m);
  }
  await browser.close();
}

The pass condition is that star, halo and ping share one centre at every time (within 0.5 px), the star's x equals the bar's x, and none of them moves from its t=0 position. The first engine and time that disagrees tells you which cause it is. This is a developer check, so don't put it in the daily workflow. It downloads several hundred MB of browsers.

If you attach assets/activity-graph.svg, I can run this check here and tell you which engine misbehaves.

Step B2: The fix pattern

Static position on an outer group, animation on inner shapes that are drawn around (0,0):

xml
<g class="gr-best" transform="translate(299.4,257.2)">           <!-- position only, never animated -->
  <circle class="gr-best-halo" r="13" fill="url(#gr-halo)"/>
  <circle class="gr-best-ping" r="8" fill="none" stroke="#B8A2FF" stroke-width="1.5"/>
  <path class="gr-best-star" fill="#B8A2FF"
        d="M0,-9 L2,-2 L9,0 L2,2 L0,9 L-2,2 L-9,0 L-2,-2Z"/>    <!-- symmetric about the origin -->
</g>
css
.gr-best-halo, .gr-best-ping, .gr-best-star { transform-box: fill-box; transform-origin: 50% 50%; }
.gr-best-halo { animation: gr-breathe 7s ease-in-out infinite }
.gr-best-ping { animation: gr-ping 6s ease-out infinite }
@keyframes gr-breathe { 0%,100% { transform: scale(1); opacity: .45 } 50% { transform: scale(1.12); opacity: .7 } }
@keyframes gr-ping { 0% { transform: scale(.8); opacity: .7 } 40%,100% { transform: scale(2.4); opacity: 0 } }
@media (prefers-reduced-motion: reduce) { [class*="gr-best-"] { animation: none } }

Rules the script follows:

Keyframes use scale and opacity only, never translate or rotate.
No transform attribute on any animated element. Only the outer group has one.
Every animated shape is symmetric about its own origin, so the bounding-box centre is always (0,0).
No pixel transform-origin values, only 50% 50% with fill-box.
The star's centre is (barX, barTop), both read from the same bar object used to draw the bar, so they can't drift apart.
Step B3: Fallback if WebKit still misbehaves

Animate the ring's r and opacity with SMIL (<animate>), which needs no transform origin at all. The cost is that SMIL ignores the reduced-motion setting for that one ring, so only do this if the CSS version still fails in Safari. I haven't tested either path in a browser.

Step B4: Build-time guards
Check	Rule
No attribute clash	No element whose class starts gr-best- has a transform= attribute
Origin rule	The only transform-origin value used is 50% 50%, and every one comes with fill-box
Centred shapes	Each animated shape's geometric centre is (0,0) in its group
Anchor	The group's translate equals the best bar's (cx, top) to within 0.01
Keyframes	@keyframes gr-* contain only transform: scale(...) and opacity
Part C: A bug I found in your screenshot

The footnote under the weekday heading, Includes Nov 26 (29) +4 more, appears to be drawn in a serif font and smaller than the rest. The text element is missing the font family. The wording is also unclear: "+4 more" doesn't say what is being counted.

Fix	Detail
Font	Set font-family once on the root <svg> so every <text> inherits it, and remove the per-element copies
Size	Every text is at least 14 units
Wording	Nov 26 alone is 29 of 42 (69%) of Thursday's total. The numbers come from the data. Show it only when one day is at least 35% of that weekday's total and at least 5 contributions.
Guard	After building, every <text> must have an effective font family from the stack and a size of at least 14, or the build fails

My arithmetic for the example: with 13 Thursdays in your 90-day window and an average of 3.2, Thursday's total is about 42, and 29 of 42 is 69%. The script uses the real totals.

Part D: Extra audit rows

Add these to the self-audit you already have:

Check	Rule
Quiet stretch	Recomputed independently from the SVG's own data-count attributes and compared with the displayed value
Star anchor	The star's translate equals the best bar's centre-x and top-y
Fonts	Every <text> inherits the root font family and is at least 14 units
Footnote	The outlier note's numbers equal maxDay and weekdayTotal
Part E: Ship and verify
Commit the script change and run Activity Graph from the Actions tab. The existing steps commit the new SVG.
Hard-refresh your profile (Ctrl+Shift+R). GitHub may cache the old image for a few minutes.
To roll back, revert the commit and rerun the workflow.
[ ] The quiet-stretch row shows a length, a date range and the right flag, and the 90-day label is visible
[ ] You can find that stretch in your own profile's contribution graph: the days inside it are all empty, and the days on either side are not
[ ] Record 30 seconds of the star: the halo, ring and star stay centred on the bar top, in Chrome, Firefox and Safari
[ ] The Playwright check passes at all seven times in all three engines
[ ] The weekday footnote is in the same font as everything else, and its wording is clear
[ ] Reduced motion on gives a still graph, with the star in place
[ ] The README diff is empty
Risks
Quiet stretch scope: if you wanted it for the 30-day window, set QUIET_SCOPE = 30, but the row will keep saying "None" while you're active daily.
Safari: it's the browser most likely to differ, so test it on a real device if you can.
Unseen code: I haven't seen how the star is built, so Step B1 finds the real cause before any change.
Effort
Quiet-stretch function, tests and layout (35 min)
Reproduce with Playwright (20 min)
Restructure the star markup and CSS (30 min)
Font fix and footnote wording (15 min)
Guards, run and verify (30 min)