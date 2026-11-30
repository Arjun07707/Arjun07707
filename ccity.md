Implementation plan: contribution city fix and scroll-triggered animation
1. Root cause of the black bases

The generator only draws ground tiles for empty days (cell.count <= 0), and bars are drawn on top of nothing:

js
const ground = cells.filter((cell) => cell.count <= 0).map(...)

Your bars animate scale(1, 0) to scale(1, 1). While a bar is collapsed (and at the start of every loop), there is no tile under it, so the dark card background shows through. That is the black diamond in your screenshot.

Fix: draw a ground tile for every day, then draw the bars on top.

js
const ground = cells
  .map(({ x, y }) => `M${coord(x)} ${coord(y)}L...Z`)   // same path, no filter
  .join("");

The tile geometry already matches the bar's base diamond (same halfW and halfH), so the bars sit flush on the tile. This is still one <path>, so the file size barely changes.

2. A hosting constraint to settle first

"Animate only when visible on screen" needs JavaScript (IntersectionObserver). CSS alone cannot detect scroll position.

Where the SVG is shown	Scroll-triggered possible?
GitHub README (<img> or camo-proxied)	No. No JS runs, and CSS animations start at image load.
Your own website or portfolio, with the SVG inlined in the HTML	Yes
<object> or <iframe>	Not reliably. The observer sees only its own frame, so it always reports "visible".

So the plan produces two modes from the same generator, controlled by MODE=web|readme:

web is scroll-triggered and starts hidden when JS arms it.
readme keeps your current infinite loop as the best available fallback. Optionally, it can instead play once on load.
3. Redesign the animation as armed, play and reset

The key principle is progressive enhancement. The default state is the fully built city, so nothing breaks without JS. JS adds two classes to the root <svg>:

cc-armed puts everything in its collapsed starting state.
cc-play runs the rise animation. It is added when the card is in view and removed when it leaves.
css
/* Armed = hidden start state (only applied when JS is present) */
.cc-armed .cc-bar        { transform: scale(1, 0); }
.cc-armed .cc-radar-grow { transform: scale(0); }

/* Play = one-shot rise, staggered, holds the final state */
.cc-armed.cc-play .cc-bar {
  animation: ccRise 0.9s cubic-bezier(.2,.8,.2,1) both;
}
.cc-armed.cc-play .cc-radar-grow {
  animation: ccGrow 1.1s cubic-bezier(.2,.8,.2,1) 0.5s both;
}

@keyframes ccRise { from { transform: scale(1,0) } to { transform: scale(1,1) } }
@keyframes ccGrow { from { transform: scale(0) }   to { transform: scale(1) } }

@media (prefers-reduced-motion: reduce) {
  .cc-armed .cc-bar, .cc-armed .cc-radar-grow { transform: none; animation: none !important; }
}

Changes to the generator:

Stagger: change the delay from negative loop-phase to a positive one. Replace -(CITY.wave * (1 - phase)) with CITY.wave * phase. The city then rises as a wave from left to right. You can add a small per-row term (for example + row * 0.01) for a more organic look.
Radar: the 0.5s delay makes the graph grow in alongside the city instead of before it. You can tune this so both finish together (wave + 0.9s is the city's end time).
Root element: add class="cc-svg" to the <svg> so the page script can find it.
Keep transform-box: fill-box and transform-origin: 50% 100% (bars) and 50% 50% (radar). They keep buildings growing from their base and the radar from its center.
Readme mode: emit the existing @keyframes loop and the animation: ... infinite rules, and don't add the cc-armed logic.
4. Host-page script (web mode)

The SVG is inlined (for example via an HTML include, or fetched and inserted), then:

js
const svg = document.querySelector('.cc-svg');
if (svg && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  svg.classList.add('cc-armed');

  new IntersectionObserver(
    ([entry]) => {
      if (entry.intersectionRatio >= 0.6) svg.classList.add('cc-play');      // visible enough, so animate
      else if (entry.intersectionRatio === 0) svg.classList.remove('cc-play'); // fully gone, so reset
    },
    { threshold: [0, 0.6] }
  ).observe(svg);
}

Why this works:

City and graph trigger together. They live in the same SVG, so one observer covers both, which is what you asked for. Each only needs the other's animation timing offset, not a second observer.
Scrolling up or down both work. The observer fires on any entry.
Replay on re-entry. Removing cc-play only at ratio 0 avoids flicker while the card is partially visible. Because the class is removed, the bars snap back to collapsed off-screen and rise again next time. If you prefer play once only, call observer.disconnect() after the first trigger.
Mobile: the card is wide and short, so 0.6 is fine. Lower it to about 0.4 if it feels late on small screens.
5. "Live tracking" clarification

The SVG is a snapshot. It is as fresh as the last time the generator ran. For up-to-date numbers, schedule the script with a GitHub Actions cron (for example every 6 or 12 hours) and commit the new SVG. True real-time would require fetching GitHub data at runtime, which needs a token and therefore a small proxy or serverless function. That is probably overkill here. If you meant something different by "live tracking", tell me.

6. Order of work
Draw ground tiles for all days (fixes the black bases). Verify with --sample.
Add MODE, the cc-svg class, and the armed/play CSS.
Switch delays to positive, left-to-right.
Add the observer snippet to the host page.
Keep the readme/loop output for GitHub.
7. Test checklist
No black diamonds at any point during the animation, including the first frame.
Open the SVG directly and in an <img>: it should show the full city (no JS means fully built).
On the page, scroll the card into view: the city rises, then the radar grows. Scroll away and back: it replays.
Partially scrolled (about 30% visible): nothing triggers or resets.
Reduced-motion on: static, fully built card.
A year with only a few active days (--sample) and a year with very busy days: height cap of 30 still looks right.