Two things are going on: the current design is built to skip most days, and there are some real data-handling gaps worth fixing. Your animation stays as it is.

What the code is doing now
It only shoots the 8 busiest days. chooseTargets keeps the top MAX_TARGETS = 8 by count, then drops more until the loop fits MAX_LOOP = 12. Each target costs about 1.3–2s (move, lock, shots, a 0.45s impact wait), so fewer than 8 usually survive.
Every other lit day is drawn as a static cell. The levelCells bundles are never animated, so low-count days stay lit and untouched. The two cells at the top right of your screenshot are very likely 1-contribution days that missed the cut.
Nothing in the code can invent a lit cell. A cell is drawn only if the API returned count > 0 for that date. So if those two cells aren't on your real profile, either the data differs (token, date range, timezone) or you're looking at a stale committed SVG. Phase 0 settles which.
The first week is misaligned if it's partial. Rows come from array position (days.forEach((day, row)), not from the actual weekday. A first week that starts mid-week shifts cells into the wrong rows.
The login fallback is fragile. process.env.USERNAME is the Windows account name on Windows, and the hard-coded "Arjun07707" fallback hides misconfiguration.
Phase 0: Prove where the bad cells come from
Add a DEBUG=1 mode that prints every lit day: date, weekday, count, level, col, row, isTarget. Also print totalContributions, the sum of day counts, and restrictedContributionsCount.
Run it and look up the last 2 weeks and the two phantom cells.
Compare against your real profile, hovering the cells there. Then:
Result	Meaning	Go to
In API output and on profile	Targeting problem only	Phase 2
In API output, not on profile	Data problem (token, timezone, private/UTC bucketing)	Phase 1
Not in API output	Stale or cached SVG, or a failed workflow commit	Phase 3

Dates from the API are bucketed in UTC. A commit made after midnight IST can land on the previous UTC day, which can look like a "wrong" day.

Phase 1: Fix the data layer
Pin the date range so the window is deterministic:
graphql
query($login: String!, $from: DateTime!, $to: DateTime!) {
  user(login: $login) {
    contributionsCollection(from: $from, to: $to) {
      restrictedContributionsCount
      contributionCalendar {
        totalContributions
        weeks { firstDay contributionDays { date weekday contributionCount contributionLevel } }
      }
    }
  }
}

Use to = now and from = now − 364 days. The API rejects ranges over one year.

Place cells by weekday, not array index:
js
const rows = Array(7).fill(null);
for (const d of week.contributionDays) rows[d.weekday] = { date: d.date, count: d.contributionCount, level: ... };
return rows;

Then every loop skips null cells. Month labels and first/last should use the first non-null day.

Fix the token. GITHUB_TOKEN in Actions won't include your private contributions. For parity with your profile, create a PAT with read:user, store it as GH_PAT, and pass secrets.GH_PAT || secrets.GITHUB_TOKEN. Your profile setting "Include private contributions" must also be on.
Fix the login. Read only GITHUB_LOGIN and throw if it's missing. In the workflow, set GITHUB_LOGIN: ${{ github.repository_owner }}.
Fail loudly on bad data. Assert that there are 52–54 weeks, each with at most 7 days, dates in increasing order, and that the sum of counts matches totalContributions (warn on a mismatch). A non-zero exit stops the workflow from committing a bad SVG.
Phase 2: Shoot every contribution

Target all lit cells and compress time instead of dropping targets.

Targets are every lit cell, grouped by column so same-column cells don't make the ship move again (the existing move = 0 check already covers this).
Shorten the per-target cost:
js
const TIMING = { intro:.4, move:.18, lock:.08, shotFlight:.12, shotGap:.03,
                 impact:.3, outro:1.2, minLoop:8, maxLoop:18 };
Don't wait for the impact. Advance cursor to the last shot's end, not impactEnd. The impact ring and spark animate on their own, so the ship is already moving on. Change the ship hold stop (shipStops.push({ t: step.impactEnd ... })) to match.
Add an auto-fit scale. Compute the raw schedule length. If it exceeds maxLoop, multiply move, lock and shot timings by k = maxLoop / total, with a floor of about 0.4. Keep the 0.02s keyTimes beats from collapsing, because the helper throws if values aren't strictly increasing.
Keep your current look for a few "hero" days. The top 3 by count keep the full lock-on and readout timing, and the rest use the fast timing. Budget check: 40 lit cells over 25 columns is about 4.5s of moves, 2s of locks and 6s of shots, so roughly 14s with intro and outro.
Shots per cell: use 1 for fast targets and keep shotsFor(level) for heroes.
Readout and score: keep LOCKED · date · n for heroes. For fast targets, update only the score, per column, not per cell. That avoids hundreds of text animations.
Reset wave: replace outroStart + index * 0.05 with a per-column stagger (col * 0.03), so 40+ cells don't take 2–3s to return.
Size guard: after building, warn if the SVG exceeds about 400 KB. To trim it, drop the redundant opacity animation on target cells (fill alone is enough).
Phase 3: Workflow and caching
Run the workflow on a daily schedule and on workflow_dispatch, with permissions: contents: write.
Commit only when the file changed (git diff --quiet || git commit ...).
Check the workflow's last commit time against the SVG your README shows. GitHub caches images for a few minutes, so hard refresh before judging.
Phase 4: Test matrix
Empty year: the ship should patrol, with no crash.
One lit day, and all 365 days lit (check loop length and file size).
First week partial, so rows stay aligned by weekday.
Today is Sunday, so the last week has one day.
54-column years, to confirm the grid still fits the 960px card.
Spot-check 5 random days against profile tooltips.
Run xmllint --noout assets/playable-signal.svg, then open it in a browser.

Done when: every lit cell is shot once and cleared, no cell is lit that isn't on your profile, the loop is ≤ 18s, the file is < 400 KB, and a failed fetch never overwrites the committed SVG.