Plan: Stop the snake from going out of bounds

I haven't seen your snake image, and "out of the boundary" can mean a few different things. So the plan starts with a 5-minute diagnosis, then applies the matching fix. As I understand snk's output, the snake enters and leaves through the empty margin around the contribution grid. I haven't verified that against the code, so Step 1 confirms it on your own file.

I also found no option in the docs that confines the snake to the grid. The documented per-file options are only palette, snake colour and dot colours, and snk/svg-only is the faster SVG-only action. So the fix is to crop the finished SVG and check the README markup, not to tweak snk settings.

Step 0: Safety

Back up README.md and snake.yml, or work on a branch. Nothing else in your README or workflows changes.

Step 1: Diagnose (5 min)

Open the generated SVG directly in a browser tab (from your output branch), then compare it with how it looks on your profile.

What you see	Likely cause	Go to
The snake leaves the grid even when the SVG is opened alone	Normal snk behavior (it starts and ends in the margin)	Step 2
The SVG looks fine alone, but on your profile the snake leaves a card or frame	Your README wrapper or layout	Step 3
The snake is cut off at an edge	The image box is the wrong size, or the viewBox is too tight	Step 3
Old behavior still appears after changes	Caching, or a stale file on the output branch	Step 4

While you're in the SVG source, note three things for Step 2: the root viewBox, the width and height, and the class name on the contribution-cell <rect> elements (versus the snake's own rects). Check both the light and dark files.

Step 2: Crop the SVG to the grid

This is the main fix. If the viewBox shows only the grid, anything the snake does outside it is clipped by the image edge, so it enters and leaves at the border instead of wandering through empty space.

Add scripts/crop-snake.mjs (Node 20, no dependencies):
Read each SVG file.
Collect the contribution-cell rects and compute the grid's bounding box (minX, minY, maxX, maxY, using each rect's x, y, width, height).
Rewrite the root viewBox to that box plus a small padding (about 4px), and set the root width and height to the same dimensions so the aspect ratio stays consistent.
Leave everything else in the file alone.
Add two steps to snake.yml, after the snk step and before the publish step:
yaml
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - name: Crop snake to the grid
        run: node scripts/crop-snake.mjs dist/github-contribution-grid-snake.svg dist/github-contribution-grid-snake-dark.svg
Run the workflow from the Actions tab.

I haven't seen your SVG's structure, so I'm not writing the cell-matching pattern from memory. That's why Step 1 asks you to note the class names. I'll write the exact script once I see them.

Step 3: Check the README markup

Your snake block should be as simple as this, with no fixed height:

html
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Arjun07707/Arjun07707/output/github-contribution-grid-snake-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/Arjun07707/Arjun07707/output/github-contribution-grid-snake.svg">
  <img alt="Contribution snake" src="https://raw.githubusercontent.com/Arjun07707/Arjun07707/output/github-contribution-grid-snake-dark.svg" width="100%">
</picture>
Use width only, because a fixed height can distort or letterbox the image.
Keep the snake out of any card or frame you built. Place it as its own block between sections.
If you wrapped it in a custom SVG, nested images clip differently, so tell me and I'll adjust.
Step 4: Rule out stale files
Confirm both SVGs on the output branch were updated by the latest run.
Make sure the dark and light URLs point to the right files and the right branch.
GitHub caches images, so hard-refresh (Ctrl+Shift+R), or temporarily add ?v=2 to the URLs to bypass the cache.
Step 5: Optional polish

Cropping makes the snake appear and vanish at the frame edge. To make that softer, add a short horizontal fade mask at the left and right edges in the crop script, so the snake eases in and out. Only add this if the hard edge bothers you.

Step 6: Verify
[ ] Open both generated SVGs directly: nothing is drawn beyond the grid edges
[ ] The grid isn't clipped, with all 53 columns and 7 rows fully visible
[ ] Dark and light versions both look right
[ ] On your live profile (hard refresh), the snake stays inside the image area
[ ] Palette, snake colour and animation timing are unchanged
[ ] The README diff shows no changes outside the snake block, and no workflow other than snake.yml changed
Limits
Cropping hides the excursion but doesn't remove it. The snake still starts and finishes off-grid, so it will seem to slide in from the edge. If you want it to stay inside the grid the whole time, that would need a custom path generator or a different animation. I'd only go that way if the cropped result still bothers you.
Roll back by reverting the snake.yml change and rerunning the workflow.
Order and effort
Diagnose (5 min)
Crop script and workflow step (30 min)
README check and cache (10 min)