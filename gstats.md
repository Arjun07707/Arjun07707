Plan: Galaxy makeover of GitHub Stats, Top Languages and Streak

Your screenshot has three cards: a stats list with an "active days" ring, a most-used-languages card, and a wide streak card with total contributions, current streak and longest streak. I'll rebuild each in your cosmic style as self-generated SVGs, so they no longer depend on hosted widgets. Only the numbers shown in your screenshot belong to someone else, so every value will come from your own data.

Why "fix" means self-host

The public stats instances are known to fail intermittently. One maintainer reply attributes broken images to public-deployment downtime caused by GitHub API rate limits, and another thread traces a streak widget's 504 errors to the image server, not to GitHub. I haven't tested your exact URLs, so Step 1 confirms it. Hosting your own copy of those projects on Vercel is the other fix, but it limits theming and needs a token, so I'd draw the cards myself, as with your other sections. 
github
github

Scope
New: scripts/build-stats-cards.mjs, .github/workflows/stats-cards.yml, assets/stats-overview.svg and assets/streak-card.svg.
README: replace only the old stats, top-languages and streak images with one marked block. The section heading stays.
Unchanged: trophies (if you have them), the new contribution graph block, snake, city, and every other section and workflow.
Step 1: Confirm and record (5 min)

Open each old widget URL in a browser tab and note which fail. Copy the old lines into a note, and back up the README. Check whether they sit inside a table, because that affects Step 8.

Step 2: Data layer

One script, using the workflow token. Public data only, unless you add a personal access token and enable private contributions on your profile.

Card item	Source	Rule
Total stars	Sum of stargazerCount across your public, non-fork repos	Profile repo excluded
Commits (last year)	contributionsCollection.totalCommitContributions	Label says "last year"
Pull requests, Issues	pullRequests { totalCount } and issues { totalCount }	All-time totals
Followers	followers { totalCount }	
Active days (ring)	Days with at least 1 contribution in the last year	Ring fill = active days ÷ 365
Languages	Per-repo languages(first:10, orderBy:{field:SIZE, direction:DESC})	Sum bytes, top 6 plus "Other", forks and the profile repo excluded
Total contributions	Sum of yearly totalContributions from account creation	Range label <created date> – Present
Streaks	Daily calendar across all years	See below

Percentages. Round to one decimal with the largest-remainder method so the legend sums to exactly 100.

All-time totals. To my knowledge, each contributions query covers at most one year, so the script loops year by year from your account's creation year. With an account from 2024, that's only a few calls.

Streak rules

A day is active if its count is above 0, using GitHub's calendar dates (UTC, so contributions between midnight and 5:30 am IST count toward the previous day).
Longest: the longest run of consecutive active days. On ties, use the most recent.
Current: the run ending today, or ending yesterday if today has no contributions yet. If neither day is active it's 0, and the card says "No active streak".
Each streak shows its date range, formatted like Sep 13, 2026 – Sep 18, 2026.

If an API call fails, the script exits without writing, so the last good SVGs stay live.

Step 3: Design system (galaxy theme)
Card: #0A0F1C to #101827 gradient, thin #202C40 border, 12px corners.
Background: about 25 tiny stars per card, positions seeded from your username so they don't jump between runs, plus an optional faint blue and violet nebula in one corner (NEBULA = false removes it).
Titles: blue #3984FF, bold, matching your reference.
Text: primary #F5F7FF, labels #9BA8BD, dates #68758A.
Gauges: cyan to violet gradient arcs on dashed orbit rings, each with a small orbiting satellite dot.
Fonts: system only, no outlines. Prefix classes and ids with st-.
Step 4: Cards
Card 1: Stats (left of the top row)

Title Subhamita Adhikari · GitHub statistics. Rows: Total stars, Commits (last year), Pull requests, Issues, Followers, with values right-aligned. On the right, the "active days" ring: number in the centre, active days beneath, and a satellite dot orbiting the ring.

Card 2: Most used languages (right of the top row)

Title Most used languages. A segmented bar of language colours with a 3px minimum segment width so small shares stay visible, then a two-column legend (dot, name, percentage), ordered by rank in rows like your reference. Use your palette for known languages (TypeScript #3984FF, Python #42D9FF, CSS #9270FF) and a cosmic ramp for the rest, so it matches your Solar System. Cards 1 and 2 share one file, stats-overview.svg, so they scale together (viewBox 960×290).

Card 3: Streak (full width, streak-card.svg, viewBox 960×210)

Three columns with thin vertical dividers:

Total contributions: big number, blue label, Dec 2024 – Present style date range beneath.
Current streak: ring with the number in the centre. Ring fill is current ÷ longest, empty if 0 (with the little dot at the top, as in your reference), and the label Current streak with its range or No active streak.
Longest streak: big number, label, and its date range.
Step 5: Animation

Everything shares one 14-second SMIL loop, with the same dur on every element so nothing drifts. Ambient motion runs separately.

Phase	Share of cycle	Look
Cards in	0 to 4%	Fade in
Stat rows	4 to 14%	Rows slide in from the left, staggered
Rings	6 to 24%	Arcs draw on
Language bar	8 to 26%	Segments fill left to right, one after another
Legend	14 to 28%	Rows fade in, staggered
Streak columns	10 to 28%	Numbers fade up, dividers appear
Hold	to 90%	The finished cards
Fade out	90 to 96%	Recede
Idle	96 to 100%	A short beat

Continuous ambient motion: slow star twinkle (CSS, three groups) and the satellite dots (about 20 seconds per orbit).

xml
<circle cx="120" cy="140" r="46" pathLength="1" fill="none" stroke="url(#st-grad)"
        stroke-width="7" stroke-linecap="round" stroke-dasharray="1" stroke-dashoffset="1"
        transform="rotate(-90 120 140)">
  <animate attributeName="stroke-dashoffset" dur="14s" repeatCount="indefinite"
    values="1;1;0.844;0.844;1;1" keyTimes="0;.06;.24;.90;.96;1"/>
</circle>
<circle r="3.5" fill="#42D9FF">
  <animateMotion dur="20s" repeatCount="indefinite"
    path="M120,94 a46,46 0 1,1 0,92 a46,46 0 1,1 0,-92"/>
</circle>

0.844 is a made-up example (1 − 57/365). The script computes the real fraction per ring. I haven't run any of this in a browser, so Step 7 tests it.

Limits. A README can't animate on scroll, so the draw-on replays on a loop and you'll catch it within seconds of arriving. The hold frame is the finished card. SVG animation ignores the reduced-motion setting, so speeds stay gentle. Numbers fade in but can't count up without scripting.

Phone view. The cards scale with the page width, so on a 390px phone the 16px text renders at roughly 6 or 7px. Your reference has the same property. If that bothers you, the alternative is to split each card into its own full-width, narrower image so text stays larger, at the cost of a taller section.

Step 6: Workflow

Create .github/workflows/stats-cards.yml:

yaml
name: Stats Cards
on:
  schedule:
    - cron: "30 20 * * *"   # 02:00 IST, after the activity graph job
  workflow_dispatch:
permissions:
  contents: write
concurrency:
  group: stats-cards
  cancel-in-progress: true
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - name: Build stats cards
        run: node scripts/build-stats-cards.mjs
        env:
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
          USERNAME: Arjun07707
      - name: Commit
        run: |
          git config user.name github-actions
          git config user.email github-actions@github.com
          git add assets/stats-overview.svg assets/streak-card.svg
          git diff --cached --quiet || git commit -m "chore: update stats cards [skip ci]"
          git pull --rebase
          git push

The staggered schedule and git pull --rebase avoid collisions with your other jobs, and [skip ci] keeps these commits from retriggering the snake workflow.

Step 7: Test before shipping

Add a --test mode and a --sample mode (fake data). Run xmllint --noout on both SVGs and keep each under about 60 KB.

Test	Expected
No contributions at all	Streaks 0, No active streak, empty rings, and no crash
Active today	Current streak includes today
Active yesterday only	Current streak still counts
Gap of 2 days	Streak resets
Two equal longest streaks	The most recent is shown
Percentages	Sum to exactly 100.0
One language	One full segment and a single legend row
Long repo-heavy account	Stays under the file limit

Then compare the active-days count, total contributions and streak against your profile's own contribution view.

Step 8: README change
Run the workflow once so both SVGs exist.
Replace the old stats, top-languages and streak images with this block. If they were in a table, remove the table so no blank cells remain:
html
<!-- GITHUB-STATS:START -->
<div align="center">
  <img src="./assets/stats-overview.svg" alt="Animated cards with Arjun07707's GitHub statistics and most used languages" width="100%">
  <img src="./assets/streak-card.svg" alt="Animated card with total contributions, current streak and longest streak" width="100%">
</div>
<!-- GITHUB-STATS:END -->

Keep the section heading, any trophies line, and the contribution graph block exactly as they are.

Step 9: Verify
[ ] The workflow runs green and commits only the two SVGs
[ ] Opening each SVG directly shows rings drawing, the bar filling, then holding and replaying
[ ] Stars, commits, PRs, issues and followers match your profile
[ ] Language percentages match your repos and sum to 100
[ ] Total contributions, current streak and longest streak (with dates) match your profile
[ ] Zero-value states look intentional, not broken
[ ] No overlap between text and rings, and nothing flickers
[ ] The cards load on your live profile after a hard refresh (Ctrl+Shift+R), and are readable on a phone
[ ] The README diff shows only the replaced widgets
Risks
Sparse data: you have 4 repos, 0 stars and a short history, so many values are small or zero. They'll be accurate and will grow with your work.
Numbers differ by window: these cards use all-time and last-year windows, while your graph uses 30 days. Each card labels its window.
SMIL support: some mobile apps may show a still frame, so the hold frame must look complete.
Caching: GitHub may show old images for a few minutes.
Rollback: revert the commit and the README block.
Order and effort
Confirm the broken widgets (5 min)
Data layer, streak logic and tests (60 min)
Stats and languages SVG (60 min)
Streak SVG (45 min)
Animation (45 min)
Workflow and README (20 min)