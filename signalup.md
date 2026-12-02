Target behavior

Each loop plays out like this:

Phase	What happens
1. Entry	The ship starts off-screen left and glides in to the first lit day.
2. Sweep	It shoots every lit day one at a time in calendar order (Nov 24, then 25, then 26, and so on). The ship moves along only when the next day is in a new week column.
3. Exit	After the last hit, "SIGNAL CLEAR" appears and the ship flies on to the right and off the card.
4. Restart	The cells relight left to right while the ship is gone, then the loop restarts and the ship enters from the left again.

Two rules:

Days with 0 contributions are skipped, because there's nothing to shoot. If the 25th is empty, the order goes 24, 26.
The ship is fully off-screen at both the end and the start of the loop, so the restart can't visibly pop.
Step 1: Shoot in strict date order

The current sort is by column, then row bottom-to-top, which breaks date order inside a week. Sort by the date string instead:

js
const targets = collectLit(weeks).sort((a, b) => a.date.localeCompare(b.date));

// guard: fail the build if order is ever wrong
targets.forEach((t, i) => {
  if (i > 0 && t.date <= targets[i - 1].date) throw new Error("targets are not in date order");
});

GitHub's grid runs Sunday at the top to Saturday at the bottom, then on to the next column. So date order is the same as column, then row top-to-bottom. The ship therefore shoots down each column and moves right to the next one.

Step 2: One shot per day

shotsFor(level) currently fires 2 bolts at busy days. For a clean one-by-one rhythm, change it to:

js
const shotsFor = () => 1;

The readout already shows the day's contribution count, so no information is lost. This also shortens the loop.

Step 3: Entry from the left and exit to the right

Add a constant:

js
const SHIP_OFF = 100; // nose x when fully off-screen (body trails ~76px behind)

In TIMING, replace intro, outro, returnDelay and returnTime with:

js
intro: 1.2,      // glide-in time from off-screen to the first target
exitDelay: 0.15, // pause after "SIGNAL CLEAR" appears
exitTime: 1.4,   // fly to the right edge and off the card
tail: 0.5,       // empty beat before the loop restarts

In scheduleFor, make three changes:

js
let cursor = 0;
let previousX = -SHIP_OFF;
// first target: the move is the intro glide, from t = 0
const move = index === 0 ? TIMING.intro
           : dist < 0.01 ? 0
           : s(Math.min(TIMING.moveMax, TIMING.moveBase + (dist / PITCH) * TIMING.movePerCol));

At the end of the function, build the outro from the new timings:

js
const outroLen = TIMING.exitDelay + TIMING.exitTime + TIMING.tail;
let outroStart = Math.max(cursor, lastImpactEnd) + TIMING.settle;
if (outroStart + outroLen < TIMING.minLoop) outroStart = TIMING.minLoop - outroLen;
const exitStart = outroStart + TIMING.exitDelay;
const exitEnd = exitStart + TIMING.exitTime;
return { steps, outroStart, exitStart, exitEnd, total: exitEnd + TIMING.tail, k };

Then replace the ship-path block in buildSvg (the part that returned the ship home):

js
const stops = [{ t: 0, x: -SHIP_OFF }];
// goTo() stays as it is
steps.forEach((step) => { if (step.move > 0) goTo(step.moveStart, step.arrive, step.x); });
goTo(plan.exitStart, plan.exitEnd, CARD.w + SHIP_OFF);
if (loop > stops[stops.length - 1].t + 1e-6) stops.push({ t: loop, x: CARD.w + SHIP_OFF });

The ship's value jumps from the right edge to the left edge when the loop restarts, but both positions are outside the clipped card, so nobody sees it.

Step 4: Relight cells after the ship leaves

Tie the reset to the exit instead of the old outro, so the grid refills as the ship goes:

js
const resetStart = plan.exitStart + 0.2 + (target.col / cols) * 0.7;
const resetEnd = resetStart + 0.3;

That ends at about exitStart + 1.2, before the loop's end at exitStart + 1.9, so the keyframes stay valid.

Step 5: Draw bolts above the grid

Inside a column the ship now shoots top-down, so a bolt travels past cells that haven't been shot yet. As written, each bolt sits in its own target group, and later groups would paint over it. Fix this by building two strings in the target loop and emitting them in this order:

A cells layer with the rects, reticles, rings and sparks.
A bolts layer.
The HUD texts.

The bolt then draws on top of the cells it passes through.

Step 6: Edge cases to handle
Case	Expected result
No activity	The ship crosses once left to right in an 8s loop, with no shots.
One active day	The ship enters, shoots once and exits.
Two lit days in one week	The ship doesn't move between them, and it fires on a fixed beat.
Gaps (the 25th empty)	The ship goes straight from the 24th to the 26th.
Partial first or last week	The weekday-based row placement from the last fix already handles it.
Busy year	k auto-scales shot timing down to 0.5x, and the loop stretches past that if needed.
Step 7: Test
Run on the fixtures (typical, one-day, empty, fully lit) and parse the SVG as XML.
Render frames with Playwright at t = 0, entry end, mid-sweep, exitStart, exitEnd and loop − 0.05, then check:
the ship is off-screen at t = 0 and at loop − 0.05;
the ship is at the first lit column at the end of the intro;
the readout dates only ever increase;
all cells are lit again right before the loop ends.
Run on your real data with DEBUG=1 and confirm the first and last printed dates match your profile.
Loop length

Rough estimate: one shot per day on a year with about 120 active days gives a loop of about 20–25 seconds. That's an estimate from the timing constants, not a measurement. The exact number is printed in the SVG's dur, and I'd confirm it on the real run.