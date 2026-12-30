#!/usr/bin/env node
/**
 * scripts/bake-galaxy.mjs
 *
 * One-off bake for the Leadership & Community card (markdown/lcu.md).
 *
 * Draws the face-on spiral galaxy disc procedurally on a transparent 640x640
 * canvas in a local headless Chromium/Chrome/Edge, encodes it as lossy WebP and
 * writes the base64 constant used by scripts/build-leadership.mjs to
 * scripts/lib/galaxy-bake.mjs.
 *
 * The SVG itself never runs filters; all blur and fractal-noise mottling is
 * baked into this one embedded raster. Rerun this only when the art design
 * changes:
 *
 *   node scripts/bake-galaxy.mjs
 *
 * Optional:
 *   --preview <file.webp>   also write the raw WebP beside the module
 *   --quality <0..1>        WebP quality (default 0.72)
 */

import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT_MODULE = resolve(ROOT, "scripts", "lib", "galaxy-bake.mjs");

const ART_SIZE = 640;
const HALF = ART_SIZE / 2;
const SEED = "Arjun07707";
const ARM_EXTENT = 0.8;
const RING_FACTOR = 1.15;
const RING_SCALE = ARM_EXTENT * RING_FACTOR;
const GALAXY_FLAT = 0.55;
const COMPANION = { cx: 118, cy: 486, a: 56, squash: 0.58, rotDeg: -26 };
// Share of the rendered stage ellipse (semi-axes 320 and 320 * GALAXY_FLAT).
const COMPANION_AREA_RATIO = (COMPANION.a * COMPANION.a * COMPANION.squash) / (HALF * HALF * GALAXY_FLAT);

function readArgs(argv) {
  let preview = null;
  let quality = 0.72;
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--preview") { preview = argv[i + 1] || null; i += 1; }
    else if (a.startsWith("--preview=")) preview = a.slice("--preview=".length);
    else if (a === "--quality") { quality = Number(argv[i + 1]); i += 1; }
    else if (a.startsWith("--quality=")) quality = Number(a.slice("--quality=".length));
  }
  if (!Number.isFinite(quality) || quality <= 0 || quality > 1) throw new Error("--quality must be in (0, 1]");
  return { preview, quality };
}

function findBrowser() {
  const env = [process.env.CHROME_PATH, process.env.CHROMIUM_PATH, process.env.EDGE_PATH].filter(Boolean);
  const winRoots = [process.env.PROGRAMFILES, process.env["PROGRAMFILES(X86)"], process.env.LOCALAPPDATA].filter(Boolean);
  const candidates = [
    ...env,
    ...winRoots.flatMap((root) => [
      join(root, "Google", "Chrome", "Application", "chrome.exe"),
      join(root, "Microsoft", "Edge", "Application", "msedge.exe"),
      join(root, "Chromium", "Application", "chrome.exe"),
    ]),
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/microsoft-edge",
  ];
  for (const bin of candidates) if (bin && existsSync(bin)) return bin;
  for (const name of ["google-chrome", "chromium", "chromium-browser", "microsoft-edge"]) {
    const probe = spawnSync(name, ["--version"], { encoding: "utf8" });
    if (!probe.error && probe.status === 0) return name;
  }
  throw new Error("No local Chromium/Chrome/Edge found. Set CHROME_PATH to a Chromium executable.");
}

function makeHtml(quality) {
  const config = JSON.stringify({
    size: ART_SIZE,
    seed: SEED,
    armExtent: ARM_EXTENT,
    ringFactor: RING_FACTOR,
    ringScale: RING_SCALE,
    companion: COMPANION,
  });
  return `<!doctype html>
<html><head><meta charset="utf-8"><title>bake galaxy</title></head>
<body><pre id="out"></pre>
<script>
(async function () {
  const CFG = ${config};
  const SIZE = CFG.size;
  const HALF = SIZE / 2;
  const SEED = CFG.seed;

  function hashSeed(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i += 1) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
  }
  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hash2(ix, iy, seed) {
    let h = Math.imul(ix | 0, 374761393) ^ Math.imul(iy | 0, 668265263) ^ Math.imul(seed | 0, 144665);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function smooth(t) { return t * t * (3 - 2 * t); }
  function valueNoise(x, y, seed) {
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const fx = smooth(x - x0), fy = smooth(y - y0);
    const a = hash2(x0, y0, seed), b = hash2(x0 + 1, y0, seed);
    const c = hash2(x0, y0 + 1, seed), d = hash2(x0 + 1, y0 + 1, seed);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  }
  function fbm(x, y, seed) {
    let sum = 0, amp = 0.5, norm = 0;
    for (let o = 0; o < 5; o += 1) {
      sum += valueNoise(x, y, seed + o * 97) * amp;
      norm += amp;
      x *= 2.03; y *= 2.03; amp *= 0.52;
    }
    return sum / norm;
  }
  function hexRgb(hex) {
    const h = hex.slice(1);
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  function mix(a, b, t) {
    const A = hexRgb(a), B = hexRgb(b);
    return [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t];
  }
  function rgba(c, a) { return "rgba(" + Math.round(c[0]) + "," + Math.round(c[1]) + "," + Math.round(c[2]) + "," + a + ")"; }
  const ARM_STOPS = [
    [0.00, [255, 240, 204]],
    [0.18, [255, 231, 176]],
    [0.38, [216, 198, 255]],
    [0.62, [158, 139, 255]],
    [0.82, [91, 107, 255]],
    [1.00, [43, 63, 166]],
  ];
  function armColor(t) {
    const tt = Math.max(0, Math.min(1, t));
    for (let i = 1; i < ARM_STOPS.length; i += 1) {
      if (tt <= ARM_STOPS[i][0]) {
        const a = ARM_STOPS[i - 1], b = ARM_STOPS[i];
        const k = (tt - a[0]) / (b[0] - a[0]);
        return [a[1][0] + (b[1][0] - a[1][0]) * k, a[1][1] + (b[1][1] - a[1][1]) * k, a[1][2] + (b[1][2] - a[1][2]) * k];
      }
    }
    return ARM_STOPS[ARM_STOPS.length - 1][1];
  }
  function makeCanvas() {
    const c = document.createElement("canvas");
    c.width = SIZE; c.height = SIZE;
    return c;
  }
  function radialDisc(ctx, x, y, r, stops) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    for (const s of stops) g.addColorStop(s[0], s[1]);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const R0 = 8;
  const B = 0.24;
  const RMAX = HALF * CFG.armExtent;
  const THETA_MAX = Math.log(RMAX / R0) / B;
  const T_START = 0.12;

  const canvas = makeCanvas();
  const ctx = canvas.getContext("2d");

  // 1. Faint outer halo: large low-opacity blue-violet disc.
  radialDisc(ctx, HALF, HALF, 314, [
    [0.00, "rgba(176,190,255,0.11)"],
    [0.48, "rgba(132,152,255,0.085)"],
    [0.74, "rgba(116,126,238,0.05)"],
    [0.92, "rgba(92,102,210,0.02)"],
    [1.00, "rgba(80,90,200,0)"],
  ]);

  // 2. Noise-mottled outer wisps.
  {
    const wisp = makeCanvas();
    const wc = wisp.getContext("2d");
    const rand = rng(hashSeed(SEED + "-wisps"));
    for (let arm = 0; arm < 2; arm += 1) {
      for (let k = 0; k < 3; k += 1) {
        wc.beginPath();
        for (let i = 0; i <= 140; i += 1) {
          const t = i / 140;
          const theta = T_START + t * THETA_MAX * (0.9 + k * 0.04);
          const r = R0 * Math.exp(B * theta) * (1.08 + k * 0.045 + (rand() - 0.5) * 0.012);
          const ang = theta + arm * Math.PI + 0.18;
          const x = HALF + r * Math.cos(ang);
          const y = HALF + r * Math.sin(ang);
          if (i === 0) wc.moveTo(x, y); else wc.lineTo(x, y);
        }
        wc.strokeStyle = k === 0 ? "rgba(160,180,255,0.42)" : "rgba(184,162,255,0.3)";
        wc.lineWidth = 4 + k * 3;
        wc.lineCap = "round";
        wc.filter = "blur(7px)";
        wc.stroke();
        wc.filter = "none";
      }
    }
    ctx.drawImage(wisp, 0, 0);
  }

  // 3. Two log-spiral arms: tapered strokes, blurred, then multiplied by fractal noise.
  {
    const raw = makeCanvas();
    const rc = raw.getContext("2d");
    const rand = rng(hashSeed(SEED + "-arms"));
    for (let arm = 0; arm < 2; arm += 1) {
      const steps = 280;
      for (let i = 0; i <= steps; i += 1) {
        const t = i / steps;
        const theta = T_START + t * THETA_MAX;
        const r = R0 * Math.exp(B * theta);
        const ang = theta + arm * Math.PI;
        const x = HALF + r * Math.cos(ang);
        const y = HALF + r * Math.sin(ang);
        const color = armColor(t);
        const width = 3 + 36 * Math.pow(1 - t, 0.7);
        const g = rc.createRadialGradient(x, y, 0, x, y, width);
        g.addColorStop(0, rgba(color, 0.17));
        g.addColorStop(0.55, rgba(color, 0.08));
        g.addColorStop(1, rgba(color, 0));
        rc.fillStyle = g;
        rc.beginPath();
        rc.arc(x, y, width, 0, Math.PI * 2);
        rc.fill();
        // Mottled cloud clumps scattered around the arm spine.
        for (let k = 0; k < 2; k += 1) {
          const off = (rand() + rand() - 1) * (3 + 9 * (1 - t));
          const tx = B * Math.cos(ang) - Math.sin(ang);
          const ty = B * Math.sin(ang) + Math.cos(ang);
          const len = Math.hypot(tx, ty) || 1;
          const nx = -ty / len, ny = tx / len;
          const rr = 2.2 + rand() * 4.2;
          const cx = x + nx * off, cy = y + ny * off;
          const cc = armColor(Math.max(0, Math.min(1, t + (rand() - 0.5) * 0.08)));
          const cg = rc.createRadialGradient(cx, cy, 0, cx, cy, rr);
          cg.addColorStop(0, rgba(cc, 0.16));
          cg.addColorStop(1, rgba(cc, 0));
          rc.fillStyle = cg;
          rc.beginPath();
          rc.arc(cx, cy, rr, 0, Math.PI * 2);
          rc.fill();
        }
      }
    }
    const blurred = makeCanvas();
    const bc = blurred.getContext("2d");
    bc.filter = "blur(2.6px)";
    bc.drawImage(raw, 0, 0);
    bc.filter = "none";
    const id = bc.getImageData(0, 0, SIZE, SIZE);
    const px = id.data;
    for (let y = 0; y < SIZE; y += 1) {
      for (let x = 0; x < SIZE; x += 1) {
        const i = (y * SIZE + x) * 4;
        if (!px[i + 3]) continue;
        const n1 = 0.50 + 1.10 * fbm(x * 0.009 + 5.3, y * 0.009 + 9.7, 733);
        px[i] = Math.max(0, Math.min(255, px[i] * n1));
        px[i + 1] = Math.max(0, Math.min(255, px[i + 1] * n1));
        px[i + 2] = Math.max(0, Math.min(255, px[i + 2] * n1));
      }
    }
    bc.putImageData(id, 0, 0);
    ctx.drawImage(blurred, 0, 0);
  }

  // 4. Dark dust lanes along the inner edge, broken up with noise.
  {
    const dust = makeCanvas();
    const dc = dust.getContext("2d");
    dc.lineCap = "round";
    for (let arm = 0; arm < 2; arm += 1) {
      for (let layer = 0; layer < 2; layer += 1) {
        const segs = 120;
        for (let i = 0; i < segs; i += 1) {
          const t0 = i / segs, t1 = (i + 1.15) / segs;
          const pt = (t) => {
            const theta = T_START + 0.35 + t * THETA_MAX * 0.88;
            const r = Math.max(2, R0 * Math.exp(B * theta) - (6 + layer * 7 + 8 * t));
            const ang = theta + arm * Math.PI;
            return [HALF + r * Math.cos(ang), HALF + r * Math.sin(ang)];
          };
          const a = pt(t0), b = pt(t1);
          const n = fbm(t0 * 7.5 + arm * 3.1 + layer, layer * 5.3 + arm, 419);
          const alpha = (0.22 + 0.5 * n) * (layer === 0 ? 1 : 0.55);
          dc.beginPath();
          dc.moveTo(a[0], a[1]);
          dc.lineTo(b[0], b[1]);
          dc.strokeStyle = "rgba(5,7,13," + alpha.toFixed(3) + ")";
          dc.lineWidth = layer === 0 ? 9 : 5;
          dc.stroke();
        }
      }
    }
    ctx.save();
    ctx.filter = "blur(2.2px)";
    ctx.drawImage(dust, 0, 0);
    ctx.restore();
  }

  // 5. Small tilted companion galaxy, bottom left. Area stays well under 4% of the stage.
  {
    const comp = CFG.companion;
    ctx.save();
    ctx.translate(comp.cx, comp.cy);
    ctx.rotate((comp.rotDeg * Math.PI) / 180);
    ctx.scale(1, comp.squash);
    radialDisc(ctx, 0, 0, comp.a, [
      [0.00, "rgba(255,241,214,0.56)"],
      [0.18, "rgba(210,214,255,0.42)"],
      [0.48, "rgba(150,156,255,0.16)"],
      [0.78, "rgba(120,128,230,0.05)"],
      [1.00, "rgba(100,110,220,0)"],
    ]);
    radialDisc(ctx, 0, 0, comp.a * 0.3, [
      [0.00, "rgba(255,248,224,0.9)"],
      [0.45, "rgba(255,231,176,0.35)"],
      [1.00, "rgba(255,231,176,0)"],
    ]);
    ctx.restore();
  }

  // 6. Pink and cyan star clusters on the arms: 60% pink #FF9ACB, 40% cyan #7FE6FF.
  {
    const rand = rng(hashSeed(SEED + "-clusters"));
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < 70; i += 1) {
      const arm = i % 2;
      const t = 0.1 + rand() * 0.8;
      const theta = T_START + t * THETA_MAX;
      const r = R0 * Math.exp(B * theta);
      const ang = theta + arm * Math.PI;
      const tx = B * Math.cos(ang) - Math.sin(ang);
      const ty = B * Math.sin(ang) + Math.cos(ang);
      const len = Math.hypot(tx, ty) || 1;
      const nx = -ty / len, ny = tx / len;
      const scatter = (rand() + rand() + rand() - 1.5) * (3 + 8 * (1 - t));
      let x = HALF + r * Math.cos(ang) + nx * scatter;
      let y = HALF + r * Math.sin(ang) + ny * scatter;
      const dist = Math.hypot(x - HALF, y - HALF);
      if (dist > HALF - 22) { const k = (HALF - 22) / dist; x = HALF + (x - HALF) * k; y = HALF + (y - HALF) * k; }
      const color = rand() < 0.6 ? [255, 154, 203] : [127, 230, 255];
      const halo = 3.6 + rand() * 5;
      const cg = ctx.createRadialGradient(x, y, 0, x, y, halo);
      cg.addColorStop(0, rgba(color, 0.62));
      cg.addColorStop(0.4, rgba(color, 0.25));
      cg.addColorStop(1, rgba(color, 0));
      ctx.fillStyle = cg;
      ctx.beginPath(); ctx.arc(x, y, halo, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = rgba([255, 255, 255], 0.72);
      ctx.beginPath(); ctx.arc(x, y, 0.75 + rand() * 0.6, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  // 7. Warm core: layered radial gradients (cream #FFF8E0, gold #FFE7B0, amber)
  //    plus a rotated, softer ellipse for the faint bar.
  {
    ctx.save();
    ctx.translate(HALF, HALF);
    ctx.rotate(-0.34);
    ctx.scale(1, 0.36);
    radialDisc(ctx, 0, 0, 112, [
      [0.00, "rgba(255,240,205,0.58)"],
      [0.36, "rgba(255,231,176,0.34)"],
      [0.70, "rgba(255,210,150,0.12)"],
      [1.00, "rgba(255,200,130,0)"],
    ]);
    ctx.restore();
    radialDisc(ctx, HALF, HALF, 150, [
      [0.00, "rgba(255,231,176,0.30)"],
      [0.42, "rgba(255,220,156,0.16)"],
      [0.78, "rgba(255,200,120,0.04)"],
      [1.00, "rgba(255,190,100,0)"],
    ]);
    radialDisc(ctx, HALF, HALF, 84, [
      [0.00, "rgba(255,255,255,0.98)"],
      [0.10, "rgba(255,248,224,0.96)"],
      [0.25, "rgba(255,243,214,0.86)"],
      [0.44, "rgba(255,231,176,0.62)"],
      [0.64, "rgba(255,199,104,0.28)"],
      [0.82, "rgba(255,185,90,0.07)"],
      [1.00, "rgba(255,180,80,0)"],
    ]);
    radialDisc(ctx, HALF, HALF, 30, [
      [0.00, "rgba(255,255,255,1)"],
      [0.38, "rgba(255,250,232,0.82)"],
      [1.00, "rgba(255,243,214,0)"],
    ]);
  }

  // Chrome's canvas WebP encoder stores smooth alpha losslessly, which bloats
  // a full-bleed 640px glow. Quantising alpha to 16 levels keeps the soft
  // haze while making the alpha plane compress well (still transparent WebP).
  {
    const img = ctx.getImageData(0, 0, SIZE, SIZE);
    const px = img.data;
    for (let i = 3; i < px.length; i += 4) {
      const a = px[i];
      if (a < 5) px[i] = 0;
      else if (a > 250) px[i] = 255;
      else px[i] = Math.round(a / 16) * 16;
    }
    ctx.putImageData(img, 0, 0);
  }

  const url = canvas.toDataURL("image/webp", ${quality});
  const marker = "BASE64:";
  document.getElementById("out").textContent = "SIZE:" + SIZE + "\\n" + marker + url.slice(url.indexOf(",") + 1);
})();
</script></body></html>`;
}

async function main() {
  const { preview, quality } = readArgs(process.argv.slice(2));
  const browser = findBrowser();
  const tmp = mkdtempSync(join(tmpdir(), "bake-galaxy-"));
  try {
    const htmlPath = join(tmp, "bake.html");
    const profile = join(tmp, "profile");
    writeFileSync(htmlPath, makeHtml(quality), "utf8");
    const run = spawnSync(browser, [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      "--hide-scrollbars",
      `--user-data-dir=${profile}`,
      "--dump-dom",
      "--virtual-time-budget=15000",
      pathToFileURL(htmlPath).href,
    ], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 120000 });
    if (run.error) throw run.error;
    if (run.status !== 0) throw new Error(`browser exited ${run.status}: ${(run.stderr || "").slice(0, 500)}`);
    const match = run.stdout.match(/BASE64:([A-Za-z0-9+/=]+)/);
    if (!match) throw new Error("browser output did not contain the baked image");
    const base64 = match[1];
    const bytes = Buffer.from(base64, "base64");
    if (bytes.length < 8 || bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.toString("ascii", 8, 12) !== "WEBP") {
      throw new Error("baked image is not a WebP");
    }
    if (preview) writeFileSync(resolve(process.cwd(), preview), bytes);
    const sha = createHash("sha256").update(bytes).digest("hex");
    const chunks = base64.match(/.{1,120}/g) || [base64];
    const moduleSource = `/**
 * GENERATED FILE — do not edit by hand.
 * Produced by: node scripts/bake-galaxy.mjs
 *
 * Face-on baked spiral galaxy for the Leadership & Community card
 * (markdown/lcu.md). Transparent 640x640 WebP, embedded as a data URI by
 * scripts/build-leadership.mjs. All blur and fractal-noise mottling is baked
 * into the raster; the SVG carries no filters.
 */

export const GALAXY_ART = Object.freeze({
  type: "image/webp",
  width: ${ART_SIZE},
  height: ${ART_SIZE},
  seed: ${JSON.stringify(SEED)},
  armExtent: ${ARM_EXTENT},
  ringFactor: ${RING_FACTOR},
  ringScale: ${RING_SCALE},
  companion: Object.freeze(${JSON.stringify(COMPANION)}),
  companionAreaRatio: ${Number(COMPANION_AREA_RATIO.toFixed(6))},
  bytes: ${bytes.length},
  sha256: ${JSON.stringify(sha)},
  base64:
${chunks.map((chunk) => `    ${JSON.stringify(chunk)}`).join(" +\n")},
});
`;
    writeFileSync(OUT_MODULE, moduleSource, "utf8");
    console.log(`baked ${browser}`);
    console.log(`wrote ${OUT_MODULE}`);
    console.log(`WebP ${ART_SIZE}x${ART_SIZE}, ${bytes.length} bytes (${(bytes.length / 1024).toFixed(1)} KB), base64 ${base64.length} chars, quality ${quality}`);
    console.log(`sha256 ${sha}`);
    console.log(`companion area ratio ${(COMPANION_AREA_RATIO * 100).toFixed(2)}% < 4%`);
    if (preview) console.log(`preview ${resolve(process.cwd(), preview)}`);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(`Error: ${error.message}`);
  process.exitCode = 1;
});
