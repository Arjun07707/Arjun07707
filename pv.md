Plan: Galaxy "Profile Strip" under the hero (followers, profile views, status)

I'm reading your request as three tiles directly below the hero block (after the buttons and the orbit divider, before About):

Followers: your live follower count.
Profile views: a visit counter.
Status: your GitHub profile status message.

If you meant the strip to sit between the banner image and the intro text, it's the same block moved up. Everything else stays unchanged. New files only: scripts/build-profile-strip.mjs, .github/workflows/profile-strip.yml, assets/profile-strip.svg, and one README block.

The catch: profile views

GitHub gives a README no view count, and a workflow can't see who visits. Every "views" badge works by counting requests to an image on someone's server. A common hosted choice is komarev's ghpvc badge, which takes your username in the URL. Three things to know before choosing:

The number is approximate. GitHub proxies and caches images, bots and link previews can inflate it, and it counts image loads, not unique people.
Hosted counters go down like the stats widgets did.
Repo traffic statistics don't substitute. As far as I know they report visits to a repository page, not to your profile page, and I haven't verified that for a profile repo.
	Route A: hosted badge	Route B: your own counter (recommended)
Look	Generic badge, restyled with its options	Fully galaxy-themed tile
Setup	2 minutes	About 1 hour (free Cloudflare account)
Dependency	Third-party service	Your own tiny Worker
Data	Their service	A single integer you own

Followers and status need neither route, because they come from the GitHub API.

Step 1: Choose your status

The status tile shows the status you set on GitHub (your profile, then Edit status). Set it now, and pick something true. If no status is set (or it has expired), the tile shows a quiet placeholder, and a STATUS_TEXT fallback constant lets you supply one instead. The script never invents a status.

Step 2: Design (one SVG, viewBox 760×112)
Tile	Width	Content
Followers	200	Orbit medallion where each follower is a star (up to 12, then a +), label FOLLOWERS, big number
Profile views	200	Radar medallion with a slow sweeping arm, label PROFILE VIEWS, big number
Status	320	Pulsing dot (a pulsar), label STATUS, message on up to two lines

Tiles are 20 units apart. Each is a 12px-rounded card with the same #0A0F1C to #101827 gradient and #202C40 border as your stats cards, a faint blue/violet nebula in one corner, and about 15 seeded stars kept clear of the text.

Type scale, matching your stats pass so everything reads clearly:

Role	Size	Weight	Colour
Tile label	14, letter-spaced	600	#9BA8BD
Number	30	700	#F5F7FF
Status message	15	500	#F5F7FF
Status footnote (for example "Limited availability")	14	500	#9BA8BD

Nothing goes below 14 units, no text uses #68758A, and fonts are system fonts only. At 760 units across, the strip renders slightly larger than 1:1 on desktop. On a 390px phone it scales to about 0.5, so labels render near 7px and numbers near 15px. The numbers stay readable, and the status tile is the part to check.

Number formatting: 1,234 below 10,000, then 12.3K.

Status text: about 25 characters per line, two lines, truncated with an ellipsis. The full text goes in the image's alt text.

Step 3: Data (followers and status)

scripts/build-profile-strip.mjs (Node 20, no dependencies) calls GraphQL with the workflow token:

graphql
query($login: String!) {
  user(login: $login) {
    followers { totalCount }
    status { message emoji indicatesLimitedAvailability expiresAt }
  }
}
A null status, or one whose expiresAt has passed, uses the placeholder (or STATUS_TEXT).
Skip the status emoji: it arrives as a shortcode or HTML, and emoji fonts vary inside an SVG image. The pulsing dot replaces it. Cyan means set, and amber means indicatesLimitedAvailability.
If the API call fails, the script exits without writing, so the last good SVG stays live.
Step 4: Views (choose a route)
Route A: hosted badge (quick)

Skip the views tile and make the strip two tiles (set SHOW_VIEWS = false; the script re-centres them). Add the badge next to the strip in the README, styled through its URL options, and test that it loads. It won't match the galaxy theme.

Route B: your own counter
Worker + KV (free tier). Create a Cloudflare Worker with one KV key, views.
GET /hit increments the key and returns a 1×1 transparent SVG, with Cache-Control: no-store.
GET /count returns { "count": n }, read-only.
Store only the integer. No IP addresses, no logs.
Tracking pixel. Add <img src="https://YOUR-WORKER/hit" width="1" height="1" alt=""> inside the README block.
Bake the count in. The script reads /count (set COUNTER_URL as a repository variable) and draws it into the tile. The number updates each time the workflow runs, so it lags by up to 6 hours.
Test that it counts. Load your profile in a private window two or three times and see whether /count goes up. I haven't verified how GitHub's image proxy treats no-store. If it doesn't increment per visit, the counter is only a rough trend, and you should say so or drop the tile.

Known weaknesses: KV read-modify-write isn't atomic, so simultaneous hits can be undercounted (fine at your traffic). Your own visits count too. Treat the number as "approximate views", and label the tile that way if you like.

Step 5: Animation

Everything is slow, with no flashing, and the first frame is already complete.

Piece	Motion
Strip	Tiles fade in one after another over about 1.2s
Follower stars	Gentle twinkle, and the orbit ring turns once per minute
Views radar	Sweep arm rotating once per 8 seconds
Status dot	A soft pulse ring every 3 seconds
Stars	Slow twinkle, three groups
xml
<circle cx="44" cy="56" r="6" fill="#42D9FF"/>
<circle cx="44" cy="56" r="6" fill="none" stroke="#42D9FF">
  <animate attributeName="r" values="6;22" dur="3s" repeatCount="indefinite"/>
  <animate attributeName="opacity" values=".6;0" dur="3s" repeatCount="indefinite"/>
</circle>

SVG animation ignores the reduced-motion setting, so keep the motion subtle. A viewer that can't run SVG animation still sees a finished strip.

Step 6: Workflow

Create .github/workflows/profile-strip.yml:

yaml
name: Profile Strip
on:
  schedule:
    - cron: "15 */6 * * *"
  workflow_dispatch:
permissions:
  contents: write
concurrency:
  group: profile-strip
  cancel-in-progress: true
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - name: Build profile strip
        run: node scripts/build-profile-strip.mjs
        env:
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
          USERNAME: Arjun07707
          COUNTER_URL: ${{ vars.COUNTER_URL }}   # Route B only
      - name: Commit
        run: |
          git config user.name github-actions
          git config user.email github-actions@github.com
          git add assets/profile-strip.svg
          git diff --cached --quiet || git commit -m "chore: update profile strip [skip ci]"
          git pull --rebase
          git push

Every 6 hours keeps status changes fresh, and the unchanged-file check avoids commit noise. git pull --rebase handles collisions with your other jobs, and [skip ci] keeps these commits from retriggering the snake workflow.

Step 7: README block

Run the workflow once first so the SVG exists, then paste this after the hero's divider and before About. Back up the README first.

html
<!-- PROFILE-STRIP:START -->
<div align="center">
  <img src="./assets/profile-strip.svg" alt="Profile strip: followers, profile views and current GitHub status" width="100%">
  <!-- Route B only: <img src="https://YOUR-WORKER/hit" width="1" height="1" alt=""> -->
</div>
<!-- PROFILE-STRIP:END -->
Step 8: Test before shipping

Add --sample and --test modes to the script.

Case	Expected
0 followers	Empty orbit, 0, and no crash
1 follower	One star
15 followers	12 stars plus +
12,345 followers	12.3K
Status null	Placeholder or STATUS_TEXT
Status over 50 characters	Two lines, ellipsis
Limited-availability status	Amber dot and footnote
Counter unreachable	Views tile hidden, strip still builds

Also run xmllint --noout, keep the file under about 40 KB, and check a contrast pass on every text pair (4.5:1 or better).

Step 9: Verify
[ ] The workflow runs green and commits only assets/profile-strip.svg
[ ] The follower count matches your profile, and the status matches what you set on GitHub
[ ] Alignment is clean: labels and numbers share baselines across tiles, with equal gaps
[ ] Route B: the count rises when you reload your profile, or you've labelled it as approximate
[ ] The strip loads on your live profile after a hard refresh (Ctrl+Shift+R), looks right on both GitHub light and dark pages, and holds up at phone width
[ ] Hero, About and every other section are unchanged, and the README diff is only the new block
Risks
Views accuracy (see above). If the counter doesn't hold up in testing, keep followers and status only.
Small numbers: 1 follower and a short history are accurate, and they grow.
Worker upkeep: Route B adds one external piece you now own. If it fails, the tile hides and the rest keeps working.
Caching: GitHub may show the old image for a few minutes.
Rollback: delete the README block and revert the commit.
Order and effort
Set your GitHub status (2 min)
Static strip with sample data (45 min)
Data script, edge cases and tests (40 min)
Animation (25 min)
Workflow and README (15 min)
Route B only: Worker and testing (60 min)

One more thing from your screenshot: the heading reads "Full-Stack Develope". That's very likely the typing animation caught mid-word, so it needs no action unless it stays that way on a later look.