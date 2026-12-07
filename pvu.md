Plan: add an animated Profile Views badge beside Followers and Status

Your screenshot shows the target look: dark label pill with an icon and a few tiny stars, a bright gradient value pill, and a thin border. The plan below adds a third badge in the same style and animates all three. The earlier plan's design (three separate SVGs, data layer reused, drawing code replaced) still holds, so this one only adds what's new.

1. Decide where the view count comes from

This is the only real decision. A view count has to be counted somewhere, and GitHub doesn't give you one.

Option	Matches galaxy style?	Effort	Notes
A. Your own counter (Cloudflare Worker + KV)	Yes, fully	~30 min	Best choice. The script reads the count and bakes it into your SVG.
B. Hosted counter badge (e.g. a "profile views" image service)	Partly	~5 min	Sits in the same row, but the number is drawn inside someone else's image, so you can't restyle it or animate it.
C. Skip views	n/a	0	The row has two badges, centred.

Recommendation: A. The Worker has two endpoints:

/hit returns a 1×1 transparent GIF and increments the count.
/count returns the number as JSON, and the build script reads it.

Caveats to accept: the count includes bots and link previews, your own visits count, and the number on the badge is only as fresh as the last workflow run (for example, hourly). If you want the live number, the badge itself would have to be served by the Worker, which is a bigger build, so I'd skip that.

2. Badge spec (all three share one design)

Each badge is 32px tall, with a dark label pill on the left and a gradient value pill on the right, matching your screenshot.

Badge	Label	Icon	Value gradient
Profile views	PROFILE VIEWS	Small orbit with a dot	Cyan #42D9FF to blue #3984FF
Followers	FOLLOWERS	Three-star constellation	Violet #9270FF to blue #3984FF
Status	STATUS	Pulsing dot	Blue #3984FF to violet #9270FF
Label pill: #0A0F1C fill, #202C40 border, #9BA8BD text, uppercase, weight 600, letter-spaced.
Value pill: dark #05070D text, weight 700. White on these gradients is only about 3.3:1 contrast, so dark text is the safer choice (run it through a contrast checker).
Tiny stars: about 6 per label pill, placed in the margins and never behind text.
Widths come from the text: use textLength with lengthAdjust="spacing" so nothing clips regardless of the viewer's fonts.
Numbers: 1,802 below 10,000, then 12.3K.
Prefix all ids and classes with pb- to avoid clashes.
3. Animation (galaxy feel, text always readable)

Text never fades or moves. Only decoration animates, so every badge looks finished on its first frame. Use CSS keyframes inside each SVG (they work in <img> on GitHub).

Element	Motion	Timing
Label-pill stars	Slow twinkle, 3 groups out of phase	3–5 s loops
Views icon	Dot orbits the ring	6 s, linear
Followers icon	Three stars twinkle in sequence	4 s
Status dot	Soft ring expands and fades	3 s
Value pill	Faint diagonal shimmer (about 8% white), clipped to the pill	One pass every 8 s
Gap between badges	Not animated; optionally one faint star	n/a

Keep everything slow and low-contrast, with no flashing. SVG animation ignores the reduced-motion setting, so gentleness is the safeguard. Stagger each badge's animation delays so they don't pulse in sync, which looks more like a night sky.

4. Script changes (scripts/build-profile-strip.mjs)
Back up the file or work on a branch.
Keep the data code (followers, status). Add a getViews() that calls your Worker's /count with a short timeout.
Add a BADGES config (key, label, icon, gradient) and one drawBadge(cfg, value) function that outputs the SVG, animation included.
Write three files: assets/badge-views.svg, assets/badge-followers.svg, assets/badge-status.svg.
Edge cases:
Counter unreachable: skip views and delete any stale file.
No status, or an expired one: skip the status badge (the script never invents one).
GitHub API failure: exit without writing, so the last good files stay live.
Status text over about 26 characters: truncate with an ellipsis and put the full text in aria-label.
Add --sample and --test modes covering 0 followers, 12,345 followers, a long status, an amber "limited availability" status, and missing views. Run xmllint --noout on each output and check that each file is only a few KB.
5. Workflow (.github/workflows/profile-strip.yml)
Change the commit step to git add assets/badge-views.svg assets/badge-followers.svg assets/badge-status.svg.
Run git rm assets/profile-strip.svg once to clear the old file.
Pass the Worker URL as a repo variable or secret, for example VIEWS_COUNT_URL.
Schedule and permissions stay as they are.
6. README edit

Run the workflow once first so the SVGs exist. Then:

Remove the old Followers and Status block between <!-- PROFILE-STRIP:START --> and END.
Insert this directly under the ⭐ repo-links line and above the typing heading:
html
<!-- PROFILE-BADGES:START -->
<p align="center">
  <img src="./assets/badge-views.svg" alt="Profile views" height="32">
  <a href="https://github.com/Arjun07707?tab=followers"><img src="./assets/badge-followers.svg" alt="Followers" height="32"></a>
  <img src="./assets/badge-status.svg" alt="Status" height="32">
  <img src="https://YOUR-WORKER/hit" width="1" height="1" alt="">
</p>
<!-- PROFILE-BADGES:END -->

Use height only so each badge keeps its own aspect ratio. If the star line and typing heading share one centred <div>, put this block inside the same div. The tracking pixel is the counting mechanism for option A, so delete it if you pick B or C.

7. Verification checklist
[ ] The workflow runs green and commits only the three SVGs.
[ ] The row is centred, directly under the star line, with the typing heading right after it.
[ ] The old cards are gone, and the hero, buttons, divider and later sections are unchanged.
[ ] Followers matches your profile, and status matches what you set on GitHub.
[ ] Views rises when you reload in a private window.
[ ] All text is legible and nothing is clipped.
[ ] The row wraps cleanly at 390px width (device emulation).
[ ] It looks right on both light and dark GitHub themes.
[ ] Animations are smooth and calm, with no flicker.
[ ] Hard-refresh (Ctrl+Shift+R) to get past GitHub's image caching.
Order and effort
Choose the views route and set up the Worker if you pick A (30 min)
Static three-badge design with sample values (40 min)
Wire in real data and run the edge-case tests (30 min)
Add the animations (25 min)
Workflow edit and README swap (15 min)