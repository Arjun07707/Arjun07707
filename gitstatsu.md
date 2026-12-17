Plan: Remove the card fade-in and fade-out in GitHub Stats, keep every other animation
What changes and what doesn't

Your stats cards currently run one shared 14-second loop (from my earlier plan). Each pass fades the cards in, slides rows, draws the rings and language bar, holds, then fades everything out. I haven't seen your script's final version, so Step 1 inventories it. The loop is the only thing removed.

Remove (master loop)	Keep, byte-for-byte (ambient)
Card fade-in and fade-out	Satellites orbiting the rings
Row slide-in, legend fade, streak-column fade-up	Star twinkle (three groups)
Ring draw-on and the language bar fill, which retract at the end of each loop	Galaxy emblem rotation
The idle beat between loops	Shooting-star streaks

I treat the ring and bar draw-on as part of the loop. They only exist to be retracted and replayed, and without the fade-out, replaying them would leave the cards visibly emptying and refilling, which is the same distraction. If you'd like a single draw-on at load instead, see the optional switch in Step 3.

The star twinkle also fades, but it's tiny, ambient and not a card animation, so it stays. If you consider it a fade as well, it's one flag (TWINKLE).

Only scripts/build-stats-cards.mjs changes, and it regenerates assets/stats-overview.svg and assets/streak-card.svg. The workflow, README block, data, layout, colours, fonts and numbers stay exactly as they are.

Step 0: Safety

Save both current SVGs as before copies, and back up the script.

Step 1: Inventory every animation (15 min)

Add an --anims mode that lists, for each SVG, every <animate>, <animateTransform>, <animateMotion>, <set> and CSS @keyframes rule, with the element it targets, the attribute, dur, keyTimes and values. Then classify each:

Class	How to recognise it	Action
Master loop	dur="14s" (or the loop constant) with a shared keyTimes list that includes the hold and fade-out stops	Remove
Ambient	Its own period (about 20 s orbits, 5, 7 and 11 s twinkles, long emblem rotation, a shooting-star cycle), no shared keyTimes	Keep unchanged
Unclear	Anything you can't place	Flag, and decide before shipping

Save the ambient list as ambient.snapshot.json. Step 4 uses it as proof nothing else changed.

Step 2: Don't forget the base values

When the loop is removed, the elements it animated would stay in their first-frame state, which is invisible or empty. For example:

opacity="0" on cards, rows and legend entries
stroke-dashoffset="1" on the rings, which would leave them empty
scale(1 0) or an offset translate on the bars and rows

So every element touched by a removed animation must get its hold-frame value as its base attribute, which is the value at the hold stop in the old values list. For a ring, that's the fill fraction (for example 1 − 25/365 for your 25 active days).

js
// before: first-frame value plus the loop
`<g opacity="0">
   <animate attributeName="opacity" dur="14s" repeatCount="indefinite"
            values="0;1;1;0;0" keyTimes="0;.04;.90;.96;1"/>
   …</g>`

// after: hold value as the base, animation dropped
`<g opacity="1">…</g>`

The script already knows these hold values, because it writes them into the values lists. Reuse the same variables for the static attributes.

Step 3: Implement with one switch
js
const LOOP_FX = false;       // false = finished card from the first frame
const DRAW_ONCE = false;     // optional: draw rings and bar once at load, then hold (never retract)
Wrap each master-loop helper (the ones that emit loop <animate> elements) so LOOP_FX = false returns the static hold value and no animation.
Leave the ambient helpers (satellites, twinkle, emblem rotation, shooting star) completely untouched.
Delete the loop constant, the keyTimes tables and the stagger-delay code once you're happy, or leave them behind the flag until verified.

Optional DRAW_ONCE. The rings and language bar draw from empty to full over about 1.5 seconds at load, then hold forever, and the text stays static. I'd leave it off, because the cards are partly empty for that first second and a visitor who scrolls down later never sees it.

Step 4: Guards and tests

These make it impossible for a fade to sneak back:

Check	Rule
Animation allowlist	The SVG may contain only the ambient animations from ambient.snapshot.json, and the animation list must match it exactly
No loop	No element has dur equal to the old loop length, and no keyTimes list contains a hold-and-fade-out pattern
Visible at first frame	Every <text>, card group, ring, bar segment, row and legend entry has opacity 1 (or no opacity attribute), and no ancestor with opacity below 1
Base-state sanity	No ring has stroke-dashoffset="1", and none has an empty scale
No text animates	No <text> or its ancestors carry an animation (ambient elements live on separate layers)
Invisible-by-design allowlist	Only ambient things may start at opacity 0, such as the shooting star and pulse rings
Structure invariance	Normalise away the removed animation elements and the changed base attributes, and the rest of the file must equal the before file. Layout, colours, text and ambient animation must not change.

Then run xmllint --noout and check the files are slightly smaller than before. A useful sanity check is to open the old file, run document.documentElement.pauseAnimations(); document.documentElement.setCurrentTime(8) in the console (this affects only SMIL, so check that your loop was SMIL), and compare that frame to the new static one. They should look identical.

Case	Expected
Real data	Rings at 25 of 365 (stats), 24 of 24 (streaks), the language bar filled, and every row visible from the first frame
Zero values	Empty rings and "No active streak" still render, with nothing hidden
Reduced-motion setting	Ambient CSS animations turn off, and the card is completely still
Step 5: Ship
Commit the script change and run Stats Cards from the Actions tab. The existing steps commit the two SVGs.
Hard-refresh your profile (Ctrl+Shift+R). GitHub may cache the old images for a few minutes.
To roll back, revert the commit and rerun the workflow. Or set LOOP_FX = true for the old behavior.
Step 6: Verify
[ ] Open both SVGs directly and watch for 60 seconds: no card, row, ring, bar or text changes opacity, moves or redraws
[ ] The first frame is already the finished card, matching what you see now at the hold point
[ ] Satellites, twinkles, emblem rotation and shooting stars behave exactly as before (record the old and new files side by side)
[ ] All numbers, percentages, dates and colours are unchanged
[ ] The ring fills are right: 25 of 365 active days, and 24 of 24 for the streaks
[ ] Both light and dark GitHub page themes, and phone width, look correct
[ ] The README diff is empty
Tuning
If you see	Change
A ring looks empty	Its base stroke-dashoffset wasn't set to the hold value, so check 1 − fraction
A row or label is invisible	A base opacity="0" was left behind. The visibility guard names it.
You miss some life in the cards	Turn on DRAW_ONCE, or lengthen the satellite orbits slightly, since ambient motion is the fix, not a loop
Risks
Misclassifying an animation: the inventory and the ambient snapshot exist to prevent it.
Forgotten base attribute: the first-frame visibility guard catches the invisible-element case.
Caching: GitHub may show the old image for a few minutes.
Effort
Inventory and classification (15 min)
Static hold values and the flag (30 min)
Guards and tests (30 min)
Side-by-side check (15 min)