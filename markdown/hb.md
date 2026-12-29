Plan: Leadership & Community galaxy design in the headline banner

I haven't seen your current banner file or the final Leadership SVG, so this plan assumes the following:

"Headline banner" is the hero SVG at the top of the README, where your repos are the stars.
You want the Leadership card's visual language there: the same palette, the log-spiral galaxy stage on the right, and fixed text on the left.
Everything below the banner stays unchanged. I haven't run any of this.
1. What carries over from Leadership
Leadership element	In the banner
Fixed text on the left, graphics only on the right	Name and headline on the left, never animated. The galaxy stage on the right.
Dynamic "largest empty ellipse" stage	Computed from the text blocks' real widths, so the galaxy fills the free space instead of a fixed zone.
Log-spiral galaxy (r = R0·e^(0.22θ), tilt −20°, flatten 0.55)	Same geometry, same seeded star positions, so the two cards feel related.
Palette	#05070D background, #F5F7FF text, #9BA8BD secondary, blue #3984FF, cyan #42D9FF, violet #9270FF, gold #FFC857.
Rules	Text never moves or fades. The first frame is the finished card. Only graphics animate, slowly, with no flashing. Animation is CSS-based so reduced-motion turns it off.
2. Layout (1280×360 as an example, matching your current banner size)
Left, about 55%:
Small label line, such as the "Leadership & Community" style eyebrow. Use your real role line only.
Name: Subhamita Adhikari, large.
One tagline from your own wording. Candidates from what you've told me: "B.Tech CSE · Minor in Astronomy, Astrophysics & Astrobiology · Kolkata".
Minimum text size is 14 units, secondary text uses #9BA8BD.
Right, about 45%: the galaxy stage, with the tilted spiral and a soft core glow.
Repo stars: your repos stay as the stars, placed on the spiral arms and in the empty areas of the stage. This keeps the original "repos as stars" idea.
Content rule: nothing invented. No role, award, count or date unless it comes from your data or from something you've told me. If a field is empty, the line is omitted.
3. Repo stars on the spiral
Source: the repo list the hero script already fetches.
Placement: each repo gets a fixed angle along the arm from a hash of its name, so positions don't jump between daily runs.
Size: by real data only. You have 0 stars, so don't scale by stars. Use a fixed size, with a slightly larger one for recently pushed repos.
Labels: only the few most recently pushed repos get a name, in 14-unit text on empty space. The rest stay as unlabeled stars, to avoid clutter.
4. Animation (graphics only)
Element	Motion
Galaxy	Very slow rotation, one turn per 120 s or more
Core	Gentle breathing glow, scale and opacity only
Background dust stars	A few twinkle at different phases, opacity between 0.6 and 1, no full off
Repo stars	Slow, small pulses with staggered delays
One comet	Crosses the empty top-right area, then rests for a long time

Rules for the animation:

Use nested groups. The outer group has the transform for position, and the inner element carries the CSS animation.
Use transform-box: fill-box; transform-origin: 50% 50% on animated shapes.
Keep every animated shape symmetric about its own origin. This is the lesson from the best-day star drift.
Add @media (prefers-reduced-motion: reduce) { * { animation: none } }.
5. Build approach
Extend your existing hero script, scripts/build-hero.mjs or whatever it's called, and reuse the galaxy function from scripts/build-leadership.mjs. Move it into scripts/lib/galaxy.mjs so both cards import it.
The root <svg> sets font-family once, to avoid the serif fallback bug from your graph.
--sample mode uses fake repos so you can preview without the API.
If the API call fails, the script exits without writing, so the last good banner stays live.
6. Guards (build fails if any breaks)
Check	Rule
XML	xmllint --noout passes
Text	Every <text> is at least 14 units, with no animation on it and no overlap with the stage
Contrast	Text against background is at least 4.5:1
Stars	Every star is inside the canvas and not behind a text block
Determinism	Two runs with the same data give byte-identical SVG
Size	Under 150 KB
Animation	Keyframes contain only scale, rotate (galaxy only) and opacity
7. Ship and verify
Commit the script change and run the hero workflow from the Actions tab.
Hard-refresh (Ctrl+Shift+R), since GitHub caches images.
Check on a phone width, where the banner scales down, and confirm the name and tagline are still readable.
Check dark and light GitHub themes. The banner has its own dark background, so it should look the same in both.
[ ] The galaxy fills the right side with no empty gap
[ ] The text is crisp and still, with no fading
[ ] Repo stars are in the same places after a second run
[ ] Reduced motion gives a still banner
[ ] The README diff is empty, and the sections below are untouched
Risks
Crowding: a long name or tagline shrinks the stage. The ellipse calculation handles this, but a very long tagline may need two lines.
Rotation cost: a rotating galaxy with many stars can feel heavy on old phones. Cap it at about 150 shapes.
Duplicate look: the Leadership and banner galaxies could look identical. Use a different seed, tilt and scale for the banner.
Effort
Move the galaxy function into a shared file (30 min)
Banner layout and text (40 min)
Place repo stars on the arms (30 min)
Animation and guards (40 min)
Run, verify, adjust (30 min)