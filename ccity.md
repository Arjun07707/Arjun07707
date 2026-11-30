Plan: City and radar animate when you reach them
The limit

A profile README can't do true scroll-triggered animation. GitHub strips JavaScript, so nothing can detect scrolling or "this is on screen", and an image has no idea where the viewport is. Any SVG animation starts when the image loads, which is usually well before you scroll down to it.

Here are the options, from most practical to most faithful:

Option	What the visitor sees	Feasibility
A. Replaying loop (recommended)	City and radar rise together, hold, drop, and replay every ~9s. Reaching the card shows a rise within seconds, from either scroll direction.	Reliable on GitHub
B. Lazy-load test	Image only loads near the viewport	Unverified, probably too early to help
C. Real scroll trigger on a web page	Rise plays exactly when both enter the screen, and replays on re-entry	Works, but off the profile page, on a GitHub Pages page your README links to

Only the contribution city card changes: scripts/build-city-card.mjs and the regenerated assets/contribution-city.svg. The README, your other sections and the other workflows stay as they are.

Option A: Synchronized replaying loop
A1. Inspect how the scene animates now (10 min)

Open assets/contribution-city.svg and note how the buildings grow: CSS @keyframes or SMIL <animate>, and whether it plays once or repeats. I haven't seen your file, so this decides the path:

Path 1 (patch the engine's scene) only if the animation is a simple, uniform grow that you can safely edit into a loop.
Path 2 (draw the city yourself) otherwise. This is the dependable path, because it gives you full control of timing and sync.
A2. Loop timing

One shared cycle for both elements, so they always move together:

Phase	Share of 9s cycle	Look
Rise	0 to 14% (about 1.3s)	Buildings grow up and the radar polygon grows out
Hold	14 to 86% (about 6.5s)	Full city, the resting frame
Drop	86 to 93% (about 0.6s)	Quick retract
Idle	93 to 100%	Brief empty beat before the next rise

The hold state is your full, finished card. If animation is blocked, or a viewer lands mid-hold, they see a complete city, not a blank one.

A3. Path 2: draw the city yourself
Use your existing GraphQL calendar data (date, count) to compute isometric positions. Give each day a block with a left face, a right face and a top face, in the same teal colours you have now (top mint #7DE8D5, sides teal #2BC9B0, empty tiles dark teal #0F5C54; adjust them to match your screenshot).
Draw empty tiles as one merged <path>, and give only days with contributions their own animated group. That keeps the file small with your sparse data. Cap or simplify if you later have a very dense calendar, with a target under 80 KB.
Each lit block is a group with its base point as the transform origin, so it grows up from the ground:
css
@keyframes cc-rise {
  0%   { transform: scale(1, 0); }
  14%  { transform: scale(1, 1); }
  86%  { transform: scale(1, 1); }
  93%  { transform: scale(1, 0); }
  100% { transform: scale(1, 0); }
}
.cc-bar {
  animation: cc-rise 9s cubic-bezier(.2, .8, .2, 1) infinite;
}
xml
<g class="cc-bar" style="transform-origin:412px 188px; animation-delay:-8.7s"> … </g>
Wave: give each block a small phase shift, so the rise ripples from left to right (about 1.2s across the whole grid). Do it with a negative animation-delay, which repeats the wave every loop. Only the very first cycle after load can look slightly different, which is harmless.
A4. Sync the radar graph

Give the radar polygon the same 9s cycle and timing, with its origin at the radar centre (824, 124), and no phase shift:

css
@keyframes cc-grow {
  0%   { transform: scale(0); }
  14%  { transform: scale(1); }
  86%  { transform: scale(1); }
  93%  { transform: scale(0); }
  100% { transform: scale(0); }
}
.cc-radar { animation: cc-grow 9s cubic-bezier(.2, .8, .2, 1) infinite; transform-origin: 824px 124px; }

Only the polygon animates. The grid rings, labels and ticks stay static, so the chart's frame never disappears. The big stats text also stays static.

A5. Reduced motion
css
@media (prefers-reduced-motion: reduce) {
  .cc-bar, .cc-radar { animation: none; }
}

This should show the full resting frame, but verify it in a browser.

A6. Ship it
Commit the script change and run GitHub-Profile-3D-Contrib from the Actions tab. The existing steps rebuild and commit the card.
Under Path 2 the 3D action's own SVG is no longer used for the card. Leave the workflow as is for now so nothing else changes, and tidy it later if you want.
Hard-refresh your profile (Ctrl+Shift+R).
A7. Verify
[ ] Open the SVG directly: buildings and radar rise together, hold, drop and replay
[ ] The hold frame matches your current card (colours, big stats, legend)
[ ] Scroll away from the card and back (up and down): you catch a rise within a few seconds
[ ] Radar and city start their rise at the same moment
[ ] No flicker, and the empty beat before each rise is brief
[ ] Reduced-motion setting shows the full frame
[ ] File is under about 80 KB, and phone width looks fine
[ ] The README diff is empty
A8. Tuning
If you see	Change
Replay feels busy	Lengthen the cycle to 14s, so the rise happens less often
You miss the rise when you arrive	Shorten the cycle to 7s
Drop looks abrupt	Widen the drop window from 7% to 10%
Wave feels too slow	Shrink the left-to-right phase spread to 0.8s
Option B: Lazy-load test (optional, low odds)

Add loading="lazy" to the city's <img> and watch the browser's Network tab while you scroll.

I haven't verified that GitHub keeps that attribute.
Even if it does, browsers start lazy loads well before an image is on screen (Chrome uses a distance of over a thousand pixels), so the rise would still likely play before you see it.
Treat it as a quick experiment, and don't rely on it.
Option C: True scroll-trigger on a GitHub Pages page

This is the only way to get the exact behavior you described.

Enable GitHub Pages for a repo, for example Arjun07707.github.io.
Build a small index.html that inlines the same card SVG. A script uses IntersectionObserver to add an in-view class when about 60% of the card is visible and remove it when it leaves, so the rise replays on every scroll in or out, from either direction.
In your README, wrap the existing card image in a link to that page, with a short "Open live version" text link. The README image keeps looping as in Option A.
Let the existing workflow also copy the generated SVG into the Pages repo, or serve it from the same repo's docs/ folder.

It adds a web page to maintain and takes roughly one to two hours.

Risks
GitHub caching: it may show the old image for a few minutes after an update.
Scene sync: if you stay on the engine's own scene (Path 1), its timing may not match the radar's loop exactly.
Sparse data: with about 20 contributions the rise is brief, since few blocks move. That's accurate.
Rollback: revert the script commit and rerun the workflow.
Order and effort
Inspect the scene's animation (10 min)
Loop and radar sync in the script (60 to 90 min on Path 2)
Verify and tune (20 min)
Option C only if you want the true effect (1 to 2 hours)