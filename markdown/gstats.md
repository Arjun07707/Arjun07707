Plan: Make the GitHub Stats galaxy theme prominent, aligned and clearly readable

Your cards already work. This pass changes presentation only, in scripts/build-stats-cards.mjs and the two SVGs it writes (stats-overview.svg, streak-card.svg). The data logic, workflow, file names and README block stay as they are. I haven't seen the script's constants, so measurements below are estimates from your screenshot, and Step 1 replaces them with real values.

What the screenshot shows
Problem	Where	Fix
Text is small. Estimated effective sizes: legend about 11px, dates about 10px, "active days" about 9px	All cards	New type scale with a hard floor (Step 3)
Date text is dim. #68758A on the card background is only about 4.1:1 contrast, below the 4.5:1 guideline for small text	Streak dates, ring caption	Use #9BA8BD (about 8:1) for all readable text
Streak columns don't share baselines: "Total contributions" and "Longest streak" labels sit about 28px higher than "Current streak", and the date rows differ too	Streak card	One shared grid, equal-size medallions (Step 5)
The active-days arc looks like a stray dash, because the ring track is almost invisible	Stats card	Visible track, month ticks, glowing head (Step 5)
The languages card has empty space in its lower half, and the two-column legend is uneven	Languages card	Single aligned column plus a galaxy emblem (Step 5)
The galaxy theme is faint: scattered dots and a soft glow only	All cards	Layered nebula, spiral emblems, bright stars, constellation lines (Step 4)
Step 1: Audit the current script (10 min)

Find the font sizes, colours, card sizes and positions. Move them into three constant blocks so every later tweak is one line:

js
const CANVAS = { w: 760, gap: 16, pad: 24 };
const TYPE = { eyebrow: 14, title: 20, label: 15, value: 17, legend: 15, ringNum: 34,
               ringCap: 14, bigNum: 32, colLabel: 18, date: 14, floor: 14 };
const THEME = { bg1: '#05070D', bg2: '#0A0F1C', border: '#202C40', text: '#F5F7FF',
                sub: '#9BA8BD', blue: '#5B9BFF', cyan: '#42D9FF', violet: '#9270FF' };

Save the current SVGs as before copies.

Step 2: Alignment system

Canvas width 760, down from 960. This is the biggest legibility lever. The image stretches to the page width (width="100%", about 845px on desktop), so a narrower canvas enlarges everything: scale goes from about 0.88 to about 1.11, roughly 26% larger text before any size change. On a 390px phone it goes from about 0.37 to about 0.47. The section becomes about 50px taller.

Item	Spec
Top row	Two cards of 372×276 with a 16px gap (stats-overview.svg, 760×276)
Streak card	760×208 (streak-card.svg)
Padding	24px on every card
Vertical rhythm	Everything snaps to a 4px grid
Corners	12px radius, transparent outside, so it works on GitHub's light and dark pages

Stats card (372×276)

Header: eyebrow SUBHAMITA ADHIKARI (14px, letter-spaced) at y=34, title GitHub statistics (20px bold) at y=60. The old one-line title would overflow at the new size (about 38 characters, roughly 425 units against 324 available).
Rows: five rows at baselines 108, 144, 180, 216, 252 (36px pitch). Labels left at x=24. Values right-aligned at x=216 with text-anchor="end". Hairline dividers between rows.
Ring: centre (292, 176), r=44, stroke 8, vertically centred on the row block.

Languages card (372×276)

Header: eyebrow BY CODE SIZE, title Most used languages, same positions as the stats card.
Bar: y=82 to 94, spanning x 24 to 348, 3px minimum segment width.
Legend: top 4 languages plus Other if there are more than 5, one column at baselines 128, 158, 188, 218, 248. Dot at x=30, name at x=44, percentage right-aligned at x=200 with tabular numerals. Percentages use one decimal and sum to 100.
Emblem: galaxy at centre (292, 180), r about 52, mirroring the ring in the stats card.

Streak card (760×208)

Eyebrow CONTRIBUTION STREAK at (24, 34).
Three equal columns centred at x=143, 380, 617, with fading vertical dividers at x=262 and x=499.
Shared rows in every column: medallion centre y=96 (r=40), label baseline y=168, date baseline y=192.
Step 3: Type scale and contrast

Units are for the 760 canvas. At about 1.11× on desktop, 14 units renders near 15.5px.

Role	Size	Weight	Colour
Eyebrow	14, letter-spaced	600	#9BA8BD
Card title	20	700	#5B9BFF
Row label	15	500	#9BA8BD
Row value	17	700	#F5F7FF
Legend name / percent	15 / 15	500 / 700	#F5F7FF
Ring number	34	700	#F5F7FF
Ring caption	14	500	#9BA8BD
Streak numbers (in medallions)	32	700	#F5F7FF
Streak labels	18	600	#5B9BFF
Dates	14	500	#9BA8BD
Floor: nothing below 14 units, and nothing lighter than weight 500.
Small blue text: use the lighter #5B9BFF (about 7:1), because the current #3984FF is about 5.4:1.
#68758A: keep it for decoration only, never for text.
Fonts: system stack only (-apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif), no outlines on text.
Phone reality: about 14 units renders near 6.6px on a 390px screen. The numbers (32+ units) stay clear, and the small text gets tight. Step 7 covers the options.
Step 4: Make the galaxy theme prominent, without hurting legibility

Layers, back to front, in every card:

Base: #05070D to #0A0F1C gradient, with a thin border gradient from blue to violet at about 50% opacity.
Nebula: 3 large radial-gradient ellipses (blue #3984FF at 22%, violet #9270FF at 18%, cyan #42D9FF at 12%), placed behind the emblems and card corners and away from text. Radial gradients, not blur filters, so it stays light.
Spiral galaxy dust: in the languages emblem, about 220 tiny dots along 2 or 3 log-spiral arms, coloured by language share, rotating once per 180 seconds.
Star field: about 40 stars per card in 3 sizes, seeded from your username so they stay put between runs, plus 4 brighter anchor stars with small 4-point glints.
Constellation lines: a few faint lines joining stars along card edges.
Orbit rings: concentric dashed rings around every gauge, each with a small orbiting satellite.
Shooting star: one thin, short streak per card, roughly every 25 seconds, never flashing.

Text-safe rule. The script keeps an exclusion list of text bounding boxes (known from the layout constants). It never places stars inside them, and nebula opacity directly behind text stays at 20% or less. Keep each card under about 120 decorative elements and 70 KB.

Step 5: Card-by-card changes
Stats card
Ring: a full visible track (#202C40, stroke 8), 12 small month ticks, and the active arc in a cyan-to-violet gradient with a glowing round head. Your 14 of 365 days is about 4%, a short arc, so the visible track and head are what make it read as a gauge. Fill stays honest (active days ÷ 365).
The satellite dot rides the orbit ring concentric with the gauge, not floating beside it.
Number centred in the ring, active days beneath it at 14 units.
Languages card
Bar and legend as in Step 2, with right-aligned percentages.
The galaxy emblem fills the empty right half, with arms coloured by language, so TypeScript dominates the picture just as it dominates your code.
Streak card

Three equal medallions turn the columns into three planets:

Total contributions: a planet with a Saturn-like ring, number inside, label Total contributions, date Nov 2025 – Present.
Current streak: progress ring (current ÷ longest), number inside, label, and its range.
Longest streak: a full ring with a small star at the top, number inside, label, and its range.

Because all three sit in the same zone, labels and dates share baselines. When the current streak ends yesterday, as yours does now, it keeps the existing rule (today still open), and the date text shows the true end day.

Step 6: Animation

The 14-second master loop stays: cards fade in, rows slide in, rings and the language bar draw on, then the finished card holds until about 90% of the cycle. Changes:

Text only fades in. It doesn't slide or blur, so it's readable the moment it appears.
Keep the hold frame at 70% or more of the cycle, so the card is legible almost all the time.
Ambient motion (twinkle, satellites, emblem rotation, shooting star) stays slow and subtle, with no flashing.
SVG animation ignores the reduced-motion setting, so speeds stay gentle, and the hold frame looks complete on its own.
Step 7: Phone legibility

The canvas change gets you about 26% on desktop and 27% on phone. Beyond that, an image shrinks as a whole, so the options are limited:

Option 1 (default): accept the current phone result. Big numbers stay clear. Small text is tight but present.
Option 2 (experiment): add narrower stacked mobile versions of the cards and serve them with <source media="(max-width: 600px)"> inside <picture>. I haven't verified that GitHub honours width-based media queries there, only that it honours color-scheme ones, so test on a real phone before building it. If it fails, the dark fallback image still shows.
Step 8: Build and verify

Add three checks to the script, so mistakes fail the run before they ship:

Fit check: estimate each text's width (chars × fontSize × 0.56) and fail if any text overflows its container or overlaps another text box. The script prints which one.
Contrast check: compute the ratio for every text and background pair, and fail below 4.5:1 for small text.
Size check: keep each SVG under about 70 KB, and run xmllint --noout on both.

Then compare before and after in a browser at 1000px, 700px and 390px (device emulation), and on both GitHub's light and dark page themes.

[ ] Stats card: label and value rows aligned, ring centred on the rows, and the arc visible against its track
[ ] Languages card: single aligned legend, no empty half, and percentages summing to 100
[ ] Streak card: all three numbers, labels and dates on shared baselines
[ ] No text under 14 units, and all dim text is #9BA8BD or brighter
[ ] Galaxy theme clearly visible at a glance, with nothing sitting behind text
[ ] Animation plays, then holds, with nothing flickering
[ ] Numbers still match your profile
[ ] README diff is empty
Ship and roll back
Commit the script change and run Stats Cards from the Actions tab. The existing steps commit the new SVGs.
Hard-refresh your profile (Ctrl+Shift+R). GitHub may cache old images for a few minutes.
To roll back, revert the commit and rerun the workflow.
Effort
Audit and constants refactor (20 min)
Layout grid and type scale (45 min)
Galaxy layers and exclusion zones (60 min)
Medallions, ring and emblem (60 min)
Checks and cross-width testing (30 min)