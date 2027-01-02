// Bake the heavy universe artwork once into assets-src/universe/*.webp.
// Deterministic: the same source always produces byte-identical textures.
import sharp from 'sharp';
import { mkdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const OUT = fileURLToPath(new URL('../assets-src/universe/', import.meta.url));
mkdirSync(OUT, { recursive: true });

const clamp = (n, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, n));
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const lerp = (a, b, t) => a + (b - a) * t;
const mixRgb = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

function hash2(x, y, seed) {
  let h = (seed ^ Math.imul(x, 374761393) ^ Math.imul(y, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// Value noise whose x lattice wraps every `periodX` cells, giving a seamless
// horizontal repeat for every planet texture.
function tileNoise(x, y, periodX, seed) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = smoothstep(0, 1, x - x0);
  const fy = smoothstep(0, 1, y - y0);
  const wrap = (i) => ((i % periodX) + periodX) % periodX;
  const xa = wrap(x0), xb = wrap(x0 + 1);
  const a = hash2(xa, y0, seed);
  const b = hash2(xb, y0, seed);
  const c = hash2(xa, y0 + 1, seed);
  const d = hash2(xb, y0 + 1, seed);
  return lerp(lerp(a, b, fx), lerp(c, d, fx), fy);
}

function fbmTile(u, v, cellsX, cellsY, octaves, seed) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let fx = cellsX;
  let fy = cellsY;
  for (let o = 0; o < octaves; o++) {
    sum += tileNoise(u * fx, v * fy, fx, seed + o * 1013) * amp;
    norm += amp;
    amp *= 0.5;
    fx *= 2;
    fy *= 2;
  }
  return sum / norm;
}

function makePixels(width, height) {
  return { width, height, data: Buffer.alloc(width * height * 3) };
}

function setPixel(img, x, y, rgb) {
  const i = (y * img.width + x) * 3;
  img.data[i] = Math.round(clamp(rgb[0], 0, 255));
  img.data[i + 1] = Math.round(clamp(rgb[1], 0, 255));
  img.data[i + 2] = Math.round(clamp(rgb[2], 0, 255));
}

async function writeWebp(img, name, quality, lossless = false) {
  const file = `${OUT}${name}.webp`;
  await sharp(img.data, { raw: { width: img.width, height: img.height, channels: 3 } })
    .webp(lossless ? { lossless: true, effort: 6 } : { quality, effort: 6 })
    .toFile(file);
  const { size } = statSync(file);
  console.log(`assets-src/universe/${name}.webp  ${img.width}x${img.height}  ${size} bytes`);
}

/* ---------------------------------------------------------------- sky */

function bakeSky() {
  const W = 1200;
  const H = 420;
  const img = makePixels(W, H);

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W;
      const v = (y + 0.5) / H;

      const cloudA = fbmTile(u, v, 4, 3, 4, 101);
      const cloudB = fbmTile(u, v, 7, 4, 3, 211);
      const dust = fbmTile(u, v, 5, 3, 4, 307);

      const gBlue = Math.exp(-(((u - 0.63) / 0.34) ** 2 + ((v - 0.45) / 0.36) ** 2));
      const gViolet = Math.exp(-(((u - 0.81) / 0.27) ** 2 + ((v - 0.30) / 0.30) ** 2));
      const gCyan = Math.exp(-(((u - 0.47) / 0.24) ** 2 + ((v - 0.69) / 0.27) ** 2));

      const neb = smoothstep(0.40, 0.78, cloudA) * (0.62 + 0.38 * cloudB);
      const lane = smoothstep(0.52, 0.72, dust);

      const base = [5 + 4 * v, 7 + 5 * v, 13 + 11 * v];
      const blue = neb * gBlue * 58;
      const violet = neb * gViolet * 66 + neb * gBlue * 12;
      const cyan = neb * gCyan * 48 + neb * gBlue * 8;

      let rgb = [
        base[0] + blue * 0.24 + violet * 0.46 + cyan * 0.16,
        base[1] + blue * 0.47 + violet * 0.34 + cyan * 0.52,
        base[2] + blue * 0.88 + violet * 0.88 + cyan * 0.82,
      ];
      rgb = rgb.map((c) => c * (1 - lane * 0.42));
      setPixel(img, x, y, rgb);
    }
  }

  // Soft, seeded star clusters. The wide gaussian falloff gives the blurred
  // far-star layer without relying on a runtime blur pass.
  const rnd = (() => {
    let a = 0x1234abcd;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  })();

  const addStar = (cx, cy, radius, color, strength) => {
    const reach = Math.ceil(radius * 2.6);
    const minX = Math.max(0, Math.floor(cx - reach));
    const maxX = Math.min(W - 1, Math.ceil(cx + reach));
    const minY = Math.max(0, Math.floor(cy - reach));
    const maxY = Math.min(H - 1, Math.ceil(cy + reach));
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const d2 = (x - cx) ** 2 + (y - cy) ** 2;
        const g = Math.exp(-d2 / (2 * radius * radius)) * strength;
        if (g < 0.004) continue;
        const i = (y * W + x) * 3;
        img.data[i] = Math.round(clamp(img.data[i] + color[0] * g, 0, 255));
        img.data[i + 1] = Math.round(clamp(img.data[i + 1] + color[1] * g, 0, 255));
        img.data[i + 2] = Math.round(clamp(img.data[i + 2] + color[2] * g, 0, 255));
      }
    }
  };

  const palette = [
    [245, 247, 255],
    [191, 233, 255],
    [255, 227, 163],
    [201, 181, 255],
  ];
  const clusters = [
    [0.58, 0.38, 0.16, 0.15, 80],
    [0.78, 0.25, 0.12, 0.14, 70],
    [0.45, 0.68, 0.11, 0.3, 46],
    [0.90, 0.67, 0.12, 0.12, 50],
    [0.24, 0.3, 0.1, 1.5, 34],
  ];
  for (const [cu, cv, su, sv, count] of clusters) {
    for (let i = 0; i < count; i++) {
      const u = clamp(cu + (rnd() + rnd() + rnd() - 1.5) * su * 0.9);
      const v = clamp(cv + (rnd() + rnd() + rnd() - 1.5) * sv * 0.9);
      const radius = 0.45 + rnd() ** 2 * 1.75;
      const color = palette[Math.floor(rnd() * palette.length)];
      const strength = 0.28 + rnd() * 0.72;
      addStar(u * W, v * H, radius, color, strength);
    }
  }
  for (let i = 0; i < 170; i++) {
    const u = rnd();
    const v = rnd();
    const radius = 0.4 + rnd() ** 2 * 1.1;
    const color = palette[Math.floor(rnd() * palette.length)];
    addStar(u * W, v * H, radius, color, 0.2 + rnd() * 0.55);
  }

  return img;
}

/* ------------------------------------------------------------ ocean */

function bakeOcean() {
  const W = 256;
  const H = 128;
  const img = makePixels(W, H);
  const TAU = Math.PI * 2;

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W;
      const v = (y + 0.5) / H;

      const coastField = fbmTile(u, v, 4, 3, 4, 501);
      const detail = fbmTile(u, v, 9, 5, 3, 577);
      const ridges = fbmTile(u, v, 6, 4, 3, 613);
      const landLevel = coastField + (detail - 0.5) * 0.09;

      const deep = [7, 30, 60];
      const midSea = [11, 76, 111];
      const shallow = [32, 155, 166];
      const wave = 0.5 + 0.5 * Math.sin(TAU * (u * 5 + v * 2) + detail * 4.2);
      const seaT = clamp(0.22 + detail * 0.5 + wave * 0.16);
      let rgb = mixRgb(deep, midSea, seaT);
      rgb = mixRgb(rgb, shallow, smoothstep(0.47, 0.56, landLevel) * 0.65);

      if (landLevel > 0.53) {
        const landT = smoothstep(0.53, 0.68, landLevel);
        const low = [44, 116, 86];
        const mid = [131, 148, 94];
        const high = [146, 128, 100];
        let land = mixRgb(low, mid, smoothstep(0.12, 0.55, landT));
        land = mixRgb(land, high, smoothstep(0.55, 1, landT));
        const shore = 1 - smoothstep(0.045, 0.09, landLevel - 0.53);
        land = mixRgb(land, [201, 173, 117], shore * 0.72);
        land = mixRgb(land, [84, 96, 82], smoothstep(0.45, 0.7, ridges) * 0.35);
        rgb = land;
      }

      const cloudNoise = fbmTile(u, v, 5, 4, 4, 701);
      const streak = 0.5 + 0.5 * Math.sin(TAU * (u * 2 + 0.4 * Math.sin(TAU * v * 2)) + detail * 2);
      const cloud = smoothstep(0.53, 0.76, cloudNoise * 0.72 + streak * 0.28);
      rgb = mixRgb(rgb, [241, 248, 255], cloud * 0.62);
      setPixel(img, x, y, rgb);
    }
  }
  return img;
}

/* -------------------------------------------------------------- gas */

function bakeGas() {
  const W = 256;
  const H = 128;
  const img = makePixels(W, H);
  const TAU = Math.PI * 2;
  const wrapDx = (dx) => Math.min(Math.abs(dx), 1 - Math.abs(dx));

  const bands = [
    [38, 24, 82],
    [68, 48, 148],
    [57, 132, 255],
    [66, 198, 230],
    [146, 112, 255],
    [244, 225, 196],
    [255, 200, 87],
  ];

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W;
      const v = (y + 0.5) / H;

      const flow = Math.sin(TAU * u * 2) * 0.07 + Math.sin(TAU * u * 3 + 1.3) * 0.035;
      const bandA = 0.5 + 0.5 * Math.sin(TAU * (v * 5.5 + flow * 2.2));
      const bandB = 0.5 + 0.5 * Math.sin(TAU * (v * 3.1 - flow * 1.7) + 1.1);
      const turb = fbmTile(u, v, 5, 4, 4, 801);
      const fine = fbmTile(u, v, 14, 7, 3, 829);

      const idx = clamp(bandA * 0.62 + bandB * 0.25 + turb * 0.28, 0, 0.999) * (bands.length - 1);
      const i0 = Math.floor(idx);
      const i1 = Math.min(bands.length - 1, i0 + 1);
      let rgb = mixRgb(bands[i0], bands[i1], idx - i0);

      rgb = mixRgb(rgb, [220, 236, 255], smoothstep(0.55, 0.86, fine) * 0.2);
      rgb = rgb.map((c) => c * (0.84 + 0.22 * turb));

      // One persistent storm oval on the gas giant.
      const du = wrapDx(u - 0.62);
      const dv = v - 0.56;
      const stormD = Math.sqrt((du / 0.115) ** 2 + (dv / 0.068) ** 2);
      const storm = 1 - smoothstep(0.58, 1.0, stormD);
      if (storm > 0) {
        const swirl = 0.5 + 0.5 * Math.sin(stormD * 17 - Math.atan2(dv / 0.068, du / 0.115) * 2.2);
        const stormColor = mixRgb([255, 154, 92], [255, 220, 150], swirl * 0.75);
        rgb = mixRgb(rgb, stormColor, storm * 0.9);
        const eye = 1 - smoothstep(0.18, 0.42, stormD);
        rgb = mixRgb(rgb, [255, 243, 213], eye * 0.55);
      }

      setPixel(img, x, y, rgb);
    }
  }
  return img;
}

/* ------------------------------------------------------------ rocky */

function bakeRocky() {
  const W = 256;
  const H = 128;
  const img = makePixels(W, H);
  const TAU = Math.PI * 2;

  let seed = 0x9e3779b9;
  const rnd = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const craters = Array.from({ length: 18 }, () => ({
    u: 0.08 + rnd() * 0.84,
    v: 0.12 + rnd() * 0.76,
    r: 2.2 + rnd() ** 1.6 * 8.5,
  }));

  const palette = [
    [46, 34, 35],
    [92, 62, 50],
    [146, 99, 72],
    [194, 143, 99],
    [224, 184, 139],
  ];

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W;
      const v = (y + 0.5) / H;

      const terrain = fbmTile(u, v, 5, 4, 5, 901);
      const mottled = fbmTile(u, v, 11, 7, 4, 941);
      const grit = fbmTile(u, v, 23, 12, 2, 977);
      const vein = 0.5 + 0.5 * Math.sin(TAU * (u * 2 + v * 2.5) + terrain * 6);
      const t = clamp(terrain * 0.58 + mottled * 0.32 + grit * 0.1 + (vein - 0.5) * 0.07);
      const idx = t * (palette.length - 1);
      const i0 = Math.floor(idx);
      const i1 = Math.min(palette.length - 1, i0 + 1);
      let rgb = mixRgb(palette[i0], palette[i1], idx - i0);

      // Craters are stamped in pixel space so they stay round in the texture;
      // horizontal distance wraps, so craters near the edge stay seamless.
      for (const crater of craters) {
        let du = u - crater.u;
        du -= Math.round(du);
        const dx = du * W;
        const dy = (v - crater.v) * H;
        const d = Math.hypot(dx, dy) / crater.r;
        if (d > 1.5) continue;
        if (d < 0.86) {
          const bowl = 1 - smoothstep(0.15, 0.86, d);
          rgb = rgb.map((c) => c * (1 - bowl * 0.3));
        }
        if (d > 0.72 && d < 1.2) {
          const rim = Math.sin(clamp((d - 0.72) / 0.48) * Math.PI);
          const lit = clamp(-(dx / crater.r) * 0.45 - (dy / crater.r) * 0.55, -1, 1);
          const delta = rim * (lit > 0 ? 32 : -24) * Math.abs(lit);
          rgb = rgb.map((c) => c + delta);
        }
      }

      setPixel(img, x, y, rgb);
    }
  }
  return img;
}

const sky = bakeSky();
const ocean = bakeOcean();
const gas = bakeGas();
const rocky = bakeRocky();

await writeWebp(sky, 'sky', 78);
// Lossless keeps the source's seamless wrap exact at the texture edges.
await writeWebp(ocean, 'ocean', 100, true);
await writeWebp(gas, 'gas', 100, true);
await writeWebp(rocky, 'rocky', 100, true);
