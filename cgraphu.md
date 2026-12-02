Plan: Fix the statistical method of the trend line
Step 1: What your screenshot shows

The line comes from a 7-day trailing average (rolling7() in my earlier plan). It produces three visible artifacts, and all of them are visible in your chart:

What you see	Why it happens
A flat shelf from about Nov 13 to Nov 19, after a single bar of about 4	A trailing 7-day average spreads one active day over the next 7 days at 4/7 (about 0.57), then drops. That's a box-filter artifact, not real activity.
The line peaks around Nov 30, three days after the 29-spike on Nov 27	A trailing window of 7 days lags the data by about 3 days
The line stays high (about 8 to 9) while the daily bars after the spike are only 3 to 8	The 29 stays inside the window for a week, so the line implies sustained activity that the bars don't show

Two smaller issues add to it:

The newest point ("Today") is a partial day, so it drags the average.
There's no legend, so the line (a smoothed rate) and the bars (raw daily counts) share one axis without saying so.

Open scripts/build-activity-graph.mjs and confirm it uses a trailing 7-day mean. I haven't seen the code, but the shelf length and the lag match it exactly.

Step 2: Replace the smoother

Use a Gaussian kernel (a centred weighted average). It has no shelf and no lag: an isolated spike becomes a symmetric hump centred on the day it happened.

js
const SIGMA = 1.5;   // days

function gaussSmooth(series, sigma = SIGMA) {
  const R = Math.ceil(3 * sigma);
  const w = Array.from({ length: 2 * R + 1 }, (_, k) => Math.exp(-0.5 * ((k - R) / sigma) ** 2));
  return series.map((_, i) => {
    let num = 0, den = 0;
    for (let k = -R; k <= R; k++) {
      const j = i + k;
      if (j < 0 || j >= series.length) continue;   // skip days outside the data
      num += w[k + R] * series[j];
      den += w[k + R];
    }
    return num / den;                               // renormalise at the edges
  });
}

Smooth the whole year, then slice the last 30 days. The left edge of the window then uses real earlier data instead of an artificial boundary.

How the width choice changes an isolated spike of 29 (the peak of the line, roughly):

σ (days)	Peak height	Look
1	about 11.6	Closest to the bars, but slightly jagged
1.5 (default)	about 7.7	Smooth, still clearly follows the spikes
2	about 5.8	Very smooth, spikes flatten out

The line is a trend, so it will always sit below the tallest bar. That's expected.

An alternative is an exponentially weighted average with a half-life of 2 days. It only looks backward, so it has no edge problem at "Today", but it rises sharply and decays slowly, giving an asymmetric shape. I recommend the Gaussian, and the exponential average is a one-function swap if you prefer it.

Step 3: Handle today and the edges
Today is a partial day. Add EXCLUDE_TODAY_FROM_TREND = true. The trend line then ends at yesterday, while today's bar is still drawn (slightly lighter). This avoids an artificial dip at the right end.
Right edge. The last 2 to 3 days of the line have fewer neighbours, so they lean on the past. That's the normal cost of smoothing near the present, and a legend note covers it.
Heavy spikes. Keep the y-axis linear. A square-root or log axis would make the small days visible, but it distorts the picture, so I'd only add it if you ask.
Step 4: Keep the line honest
Add a one-line legend under the header, 12px: Bars: contributions per day · Line: smoothed trend.
Clamp smoothed values at 0.
Keep the monotone curve between the daily points. With a Gaussian-smoothed series it adds no overshoot.
Keep the animation as is. The line still draws left to right along the same kind of path, the head dot still rides it, and keyTimes still come from reach(i). Only the path's shape changes. If the line now ends one day early (Step 3), the draw ends at the last trend point, and the head dot and the end of the animation follow it.
Step 5: Test the maths

Add a --test mode with fixtures. It prints each result and exits non-zero on failure:

Test	Expected
All zeros	The line is all zeros
Constant series of 3	The line is 3 everywhere, including the edges
Single spike of 29 in the middle	The peak lands on the spike day, about 7.7, and values fall off symmetrically both sides
Total mass in the interior	sum(smoothed) matches sum(raw) within a small tolerance
Your real data	The Nov 13 shelf is gone, and the peak is on Nov 27, not Nov 30

Also run xmllint --noout assets/activity-graph.svg, and check the file is still under about 40 KB.

Step 6: Compare before and after
Save the current assets/activity-graph.svg as a before copy.
Regenerate with --sample (or real data), and put the two files side by side in a browser.
Confirm the hump sits on the spike day and the early shelf has become a small hump around Nov 13.
Step 7: Ship
Commit the script change.
Run Activity Graph from the Actions tab (workflow_dispatch). The existing steps commit the new SVG.
Hard-refresh your profile (Ctrl+Shift+R). GitHub may cache the old image for a few minutes.
To roll back, revert the commit and rerun the workflow. The README doesn't change.
Step 8: Verify
[ ] No flat shelf after the Nov 13 bar. It's now a small hump.
[ ] The line's peak is on Nov 27, the day of the 29-spike
[ ] The line no longer stays high for a week after the spike
[ ] Bars, dots, peak marker, header numbers (75 contributions, 10 active days, best day 29), colours and animation are unchanged
[ ] The legend is visible and doesn't overlap anything
[ ] Today's bar is drawn lighter, and the trend line ends at yesterday
[ ] Tests pass, the SVG is valid, and the README diff is empty
Tuning
If you see	Change
The line still looks too jagged	SIGMA to 2
The line hugs the bars too closely to read as a trend	SIGMA to 2
The line is too flat and hides spikes	SIGMA to 1
You want today included in the line	EXCLUDE_TODAY_FROM_TREND to false
Effort
Check the current smoother (5 min)
Gaussian smoother and edge handling (20 min)
Legend and today handling (15 min)
Tests and before/after check (20 min)
Run the workflow and verify (10 min)