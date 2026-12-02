What stays untouched

Everything you called perfect is locked, and I'll prove it with a regression check before and after:

The ship enters from the left, shoots in strict date order (24, then 25, then 26), exits right, and the loop restarts.
There is one shot per active day, with a LOCKED readout for every date.
The weekday-based data layer is unchanged.

Before changing anything, I'll print the current schedule (date, lock time, impact time) to a golden file. The new build must reproduce the same shot order and the same per-date timing. Only the tail of the loop (finale and exit) changes.

Part A: "SIGNAL CLEAR" only after the final hit

Right now the line appears at outroStart + 0.1, a loose offset from the last shot. I'll tie it to the last cell clearing instead:

js
const last = steps[steps.length - 1];
const lastClear = last.impactStart + 0.24;                // the cell's clear keyframe
const finaleStart = Math.max(last.impactEnd, lastClear) + 0.15;
if (finaleStart <= lastClear) throw new Error("finale would show before the last cell clears");
const exitStart = finaleStart + 0.5;                      // ship leaves after the text pops

The finale moves from the small top-right line to a centered panel over the grid. At that moment every lit cell is already cleared, so the grid is dark and the text reads cleanly.

Panel: a dark translucent backing, SIGNAL CLEAR in 22px letter-spaced green, and a stats line below it.
Stats line: 120 DAYS · 760 CONTRIBUTIONS · BEST STREAK 14.
Animation: it scales in from 0.7x to 1x with a quick fade-in, holds while the ship exits, and fades out just before the loop restarts. Everything is keyed with the existing keyTimes() helper.
Top HUD: it shows LOCKED readouts only, and goes blank after the last one.
Part B: Gaming layer

I grouped the ideas by effort and risk. Each has a toggle in one config object:

js
const FX = { scanlines: true, stars: true, hud: true, muzzle: true, combo: true,
             popups: true, crit: true, shake: true, boss: false, rank: false };
Tier 1: Arcade look (cheap, big vibe)
Feature	What you see	How
CRT scanlines and vignette	Retro monitor feel	A static pattern at 5–6% opacity plus a radial vignette. No animation cost.
Starfield	Twinkling space background	About 24 seeded dots, so the output is stable across runs, with about 8 twinkling. Mostly in the side margins and bottom strip.
Stage label	STAGE 2026 under the header	Year taken from the calendar's last date, kept short so it clears the month labels.
READY / GO!	The glide-in feels like a game start	Uses the top-right readout slot before the first lock, so it never covers the grid.
Progress bar	Thin bar along the bottom that fills as days are cleared	One rect whose width animates with one keyframe per target.
Muzzle flash and recoil	The ship flashes and kicks back on every shot	One flash element with a blink keyframe at every bolt launch, placed at (0,-7) in ship coordinates. Recoil goes on a wrapper group, so it can't fight the bank animation.
Bolts by level	Level 1–2 small and cyan, level 3 mint, level 4 big and white-green	Still round dots, with no vertical stick.
Tier 2: Combat feel
Feature	What you see	How
Combo	COMBO x5 counts consecutive calendar days, and resets after a gap	See the snippet below. The counter flashes at every 5th.
Score popups	A +8 floats up from big days	Per-target text that rises about 14px and fades. Only for level 3 and above, to limit size.
Crit hits	Level 4 days get a charged shot, a double ring and a CRIT! popup	The same hit pipeline with larger parameters.
Screen shake	Grid jolts 1.5px for 0.12s on a crit	Capped at one every 0.5s and 12 per loop.

Combo calculation (a gap of exactly one day extends the streak):

js
const dayDiff = (a, b) => (Date.parse(b) - Date.parse(a)) / 86400000;
let streak = 0, best = 0;
targets.forEach((t, i) => {
  streak = i > 0 && dayDiff(targets[i - 1].date, t.date) === 1 ? streak + 1 : 1;
  t.combo = streak;
  best = Math.max(best, streak);
});
Tier 3: Optional extras (off by default)
Boss day: the highest-count day takes 3 hits with a 3-segment HP bar and a BOSS tag. It stays in date order and adds about 0.5s.
Final rank: S, A, B or C based on the share of days that were active. The thresholds are editable constants. It's playful, so it's easy to turn off.
Guardrails
Flash safety: no full-card flashes. The only card-wide moment is the single soft finale pop.
Legibility: scanlines stay under 6% opacity, and I'll check the text at 1x and 2x.
GitHub-safe: SMIL and CSS only. No JS, external fonts, images, foreignObject, filters or blend modes.
Size budget: target under about 500 KB. If a busy year goes over, the build automatically drops popups and shake first, then combo text. The core game and the finale always stay.
Timeline safety: every new keyframe goes through keyTimes(), which already rejects out-of-order values.
Order of work
Save the golden schedule from the current build.
Add the finale gating and the centered panel.
Add Tier 1 (look, HUD, muzzle flash, level-based bolts).
Add Tier 2 (combo, popups, crit, shake).
Add the size guard and automatic degrading.
Optionally add Tier 3.
Test.
Test checklist
The golden comparison shows identical shot order and per-date lock times.
The finale group's opacity is 0 at every sampled time before finaleStart, and visible after it.
The ship is off-screen at t = 0 and at loop − 0.05, and all cells are lit again at the loop end.
No HUD text overlaps the month labels (check with getBBox).
All fixtures pass: typical, one-day, empty, fully lit, and a year with many level-4 days to stress shake and crit.
Loop length and file size are printed, and the XML parses.