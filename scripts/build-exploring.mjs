import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const DATA_FILE = fileURLToPath(new URL("../data/exploring.json", import.meta.url));
const OUTPUT = fileURLToPath(new URL("../assets/currently-exploring.svg", import.meta.url));

const VIEW_W = 760;
const CARD = {
  halfW: 372,
  halfH: 136,
  fullH: 116,
  gutter: 16,
  radius: 12,
  pad: 24,
  rowPitch: 152,
  rightX: 388,
};
const CHIP = { x: 24, y: 20, w: 34, h: 22, rx: 6, baseline: 36 };
const TEXT = {
  chip: { size: 14, weight: 600, factor: 0.58 },
  title: { size: 21, weight: 700, factor: 0.58, baseline: 76 },
  desc: { size: 16, weight: 500, factor: 0.55, baselines: [102, 122], fullBaseline: 100 },
};
const ORB = { inset: 44, radius: 13, ring: 24, ringY: 6.4, halo: 22, orbit: 24, zone: 24, clear: 28 };
const STARS = { perCard: 10, inset: 10, minR: 0.55, maxR: 1.4 };
const SIZE_LIMIT = 40 * 1024;

const COLORS = {
  bgA: "#0A0F1C",
  bgB: "#101827",
  chip: "#101827",
  chipBorder: "#202C40",
  ink: "#F5F7FF",
  muted: "#9BA8BD",
  star: "#EAF1FF",
  link: "#3984FF",
  goldHi: "#FFE3A3",
  goldGlint: "#FFF6DC",
};

const MOTIFS = new Set(["ai", "stack", "data", "engineering", "astronomy"]);

const ARGS = process.argv.slice(2).filter((arg) => arg !== "--");
const TEST_MODE = ARGS.includes("--test");

// Usage:
//   node scripts/build-exploring.mjs          rebuild assets/currently-exploring.svg
//   node scripts/build-exploring.mjs --test   layout, fit, decor and animation checks

const esc = (value) =>
  String(value).replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&#39;";
    }
  });

const channels = (hex) => {
  const value = Number.parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
};

const toHex = (rgb) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("").toUpperCase()}`;

function mix(hex, target, amount) {
  const from = channels(hex);
  const to = channels(target);
  return toHex(from.map((v, index) => v + (to[index] - v) * amount));
}

function luminanceOf(hex) {
  const [r, g, b] = channels(hex).map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastOf(a, b) {
  const first = luminanceOf(a);
  const second = luminanceOf(b);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

function composite(fg, bg, alpha) {
  const front = channels(fg);
  const back = channels(bg);
  return toHex(front.map((v, index) => v * alpha + back[index] * (1 - alpha)));
}

const widthEstimate = (text, size, factor) => [...String(text)].length * size * factor;

function hash(value) {
  let h = 2166136261;
  for (const ch of String(value)) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function validateData(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("data/exploring.json must be an object with links and items");
  }
  if (typeof data.links !== "boolean") {
    throw new Error("data/exploring.json: links must be true or false");
  }
  if (!Array.isArray(data.items) || data.items.length === 0) {
    throw new Error("data/exploring.json: items must be a non-empty array");
  }
  if (data.items.length > 12) {
    throw new Error("data/exploring.json: at most 12 items fit this card");
  }

  const seen = new Set();
  data.items.forEach((item, index) => {
    const label = `item ${index + 1}`;
    if (!item || typeof item !== "object") throw new Error(`${label}: must be an object`);
    if (typeof item.n !== "string" || !/^\d{2}$/.test(item.n)) {
      throw new Error(`${label}: n must be a two-digit string such as "01"`);
    }
    if (seen.has(item.n)) throw new Error(`item ${item.n}: duplicate number`);
    seen.add(item.n);
    if (typeof item.title !== "string" || item.title.trim() === "") {
      throw new Error(`item ${item.n}: title must be a non-empty string`);
    }
    if (typeof item.desc !== "string" || item.desc.trim() === "") {
      throw new Error(`item ${item.n}: desc must be a non-empty string`);
    }
    if (!/^#[0-9a-fA-F]{6}$/.test(item.accent || "")) {
      throw new Error(`item ${item.n}: accent must be a six-digit hex colour`);
    }
    if (!MOTIFS.has(item.motif)) {
      throw new Error(`item ${item.n}: motif must be one of ${[...MOTIFS].join(", ")}`);
    }
  });
}

function wrapDescription(item, slot, maxLines) {
  const words = item.desc.trim().split(/\s+/);
  const lines = [];
  let line = "";

  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (widthEstimate(candidate, TEXT.desc.size, TEXT.desc.factor) * 1.06 <= slot) {
      line = candidate;
      continue;
    }
    if (!line) {
      throw new Error(`item ${item.n} "${item.title}": the word "${word}" does not fit the card`);
    }
    lines.push(line);
    line = word;
    if (widthEstimate(line, TEXT.desc.size, TEXT.desc.factor) * 1.06 > slot) {
      throw new Error(`item ${item.n} "${item.title}": the word "${word}" does not fit the card`);
    }
  }

  if (line) lines.push(line);
  if (lines.length > maxLines) {
    throw new Error(
      `item ${item.n} "${item.title}": description needs ${lines.length} lines ` +
        `(max ${maxLines}); shorten it or split the entry`,
    );
  }
  return lines;
}

function textBox(x, baseline, width, size) {
  return { x, y: baseline - size * 0.75, w: width, h: size * 0.97 };
}

function makeCard(item, box) {
  const accent = item.accent.toUpperCase();
  const orb = { cx: box.x + box.w - ORB.inset, cy: box.y + 44 };
  const chip = { x: box.x + CHIP.x, y: box.y + CHIP.y, w: CHIP.w, h: CHIP.h, rx: CHIP.rx };

  const titleSlot = box.w - CARD.pad - (ORB.inset + 16);
  const titleEstimate = widthEstimate(item.title, TEXT.title.size, TEXT.title.factor);
  if (titleEstimate * 1.06 > titleSlot) {
    throw new Error(
      `item ${item.n} "${item.title}": title needs ${(titleEstimate * 1.06).toFixed(1)} units ` +
        `but only ${titleSlot} are free beside the orb`,
    );
  }

  const descSlot = box.w - CARD.pad * 2;
  const maxLines = box.full ? 1 : 2;
  const descLines = wrapDescription(item, descSlot, maxLines);
  const descBaselines = (box.full ? [TEXT.desc.fullBaseline] : TEXT.desc.baselines)
    .slice(0, descLines.length)
    .map((baseline) => box.y + baseline);
  const descBoxes = descLines.map((line, index) =>
    textBox(box.x + CARD.pad, descBaselines[index], widthEstimate(line, TEXT.desc.size, TEXT.desc.factor), TEXT.desc.size),
  );

  const chipTextWidth = widthEstimate(item.n, TEXT.chip.size, TEXT.chip.factor);
  const chipTextBox = textBox(
    chip.x + chip.w / 2 - chipTextWidth / 2,
    chip.y + (CHIP.baseline - CHIP.y),
    chipTextWidth,
    TEXT.chip.size,
  );

  const titleBox = textBox(
    box.x + CARD.pad,
    box.y + TEXT.title.baseline,
    titleEstimate,
    TEXT.title.size,
  );

  const card = {
    item: { ...item, accent },
    box,
    orb,
    chip,
    chipTextBox,
    title: { text: item.title, baseline: box.y + TEXT.title.baseline, box: titleBox, estimate: titleEstimate, slot: titleSlot },
    desc: { lines: descLines, baselines: descBaselines, boxes: descBoxes, slot: descSlot, maxLines },
    stars: [],
  };
  card.stars = starfield(card);
  return card;
}

function starfield(card) {
  const { box } = card;
  const random = mulberry32(hash(`${card.item.n}|${card.item.title}|${card.item.accent}`));
  const boxes = [card.chipTextBox, card.title.box, ...card.desc.boxes].map((text) => ({
    x: text.x - box.x,
    y: text.y - box.y,
    w: text.w,
    h: text.h,
  }));
  const orb = { x: card.orb.cx - box.x, y: card.orb.cy - box.y };
  const stars = [];
  let attempts = 0;

  while (stars.length < STARS.perCard) {
    attempts += 1;
    if (attempts > 4000) {
      throw new Error(`item ${card.item.n} "${card.item.title}": could not place ${STARS.perCard} stars`);
    }
    const x = STARS.inset + random() * (box.w - STARS.inset * 2);
    const y = STARS.inset + random() * (box.h - STARS.inset * 2);
    const r = STARS.minR + random() * (STARS.maxR - STARS.minR);
    const opacity = 0.65 + random() * 0.35;

    const insideText = boxes.some(
      (text) => x >= text.x - 3 && x <= text.x + text.w + 3 && y >= text.y - 3 && y <= text.y + text.h + 3,
    );
    if (insideText) continue;
    if (Math.hypot(x - orb.x, y - orb.y) < ORB.clear + r) continue;

    stars.push({
      x: box.x + x,
      y: box.y + y,
      r,
      opacity,
      twinkle: (stars.length % 3) + 1,
    });
  }
  return stars;
}

function layoutCards(data) {
  validateData(data);
  const items = data.items;
  const pairRows = Math.floor(items.length / 2);
  const hasFull = items.length % 2 === 1;
  const cards = [];
  let index = 0;

  for (let row = 0; row < pairRows; row += 1) {
    for (const x of [0, CARD.rightX]) {
      cards.push(
        makeCard(items[index], {
          x,
          y: row * CARD.rowPitch,
          w: CARD.halfW,
          h: CARD.halfH,
          full: false,
        }),
      );
      index += 1;
    }
  }

  if (hasFull) {
    cards.push(
      makeCard(items[index], {
        x: 0,
        y: pairRows * CARD.rowPitch,
        w: VIEW_W,
        h: CARD.fullH,
        full: true,
      }),
    );
  }

  const height = hasFull
    ? pairRows * CARD.rowPitch + CARD.fullH
    : Math.max(CARD.halfH, pairRows * CARD.rowPitch - CARD.gutter);

  return { cards, height, pairRows, hasFull };
}

const MOTIF_SVG = {
  ai: `<g id="ex-motif-ai">
<path d="M-6 -3 L5 -5 L2 5 Z" fill="none" stroke="#F5F7FF" stroke-opacity="0.55" stroke-width="0.9"/>
<circle cx="-6" cy="-3" r="1.7" fill="#F5F7FF"/>
<circle cx="5" cy="-5" r="1.7" fill="#F5F7FF"/>
<circle cx="2" cy="5" r="1.7" fill="#F5F7FF"/>
</g>`,
  stack: `<g id="ex-motif-stack">
<path d="M-9 -4 H9 M-9 4 H9" stroke="#F5F7FF" stroke-opacity="0.7" stroke-width="1.8" stroke-linecap="round"/>
</g>`,
  data: `<g id="ex-motif-data">
<circle cx="-6" cy="-4" r="1.5" fill="#F5F7FF"/>
<circle cx="5" cy="-6" r="1.2" fill="#F5F7FF" fill-opacity="0.8"/>
<circle cx="-2" cy="4" r="1.4" fill="#F5F7FF"/>
<circle cx="7" cy="3" r="1.1" fill="#F5F7FF" fill-opacity="0.7"/>
</g>`,
  engineering: `<g id="ex-motif-engineering">
<ellipse cx="0" cy="0" rx="6" ry="13" fill="none" stroke="#F5F7FF" stroke-opacity="0.6" stroke-width="0.9"/>
<path d="M-11 3 Q0 7 11 3" fill="none" stroke="#F5F7FF" stroke-opacity="0.6" stroke-width="0.9"/>
</g>`,
  astronomy: `<g id="ex-motif-astronomy">
<path d="M0 -12 L2.2 -2.2 L12 0 L2.2 2.2 L0 12 L-2.2 2.2 L-12 0 L-2.2 -2.2 Z" fill="${COLORS.goldHi}"/>
<circle r="1.6" fill="${COLORS.goldGlint}"/>
</g>`,
};

function renderDefs(layout) {
  const parts = ["<defs>"];
  parts.push(
    `<linearGradient id="ex-card-bg" x1="0" y1="0" x2="0.35" y2="1">` +
      `<stop offset="0" stop-color="${COLORS.bgA}"/>` +
      `<stop offset="1" stop-color="${COLORS.bgB}"/>` +
      `</linearGradient>`,
  );

  for (const card of layout.cards) {
    const accent = card.item.accent;
    const { cx, cy } = card.orb;
    const id = card.item.n;
    parts.push(
      `<radialGradient id="ex-neb-${id}" gradientUnits="userSpaceOnUse" cx="${cx}" cy="${cy}" r="150">` +
        `<stop offset="0" stop-color="${accent}" stop-opacity="0.18"/>` +
        `<stop offset="0.12" stop-color="${accent}" stop-opacity="0.08"/>` +
        `<stop offset="1" stop-color="${accent}" stop-opacity="0"/>` +
        `</radialGradient>`,
    );
    parts.push(
      `<radialGradient id="ex-planet-${id}" gradientUnits="userSpaceOnUse" cx="${cx - 4}" cy="${cy - 5}" r="18">` +
        `<stop offset="0" stop-color="${mix(accent, "#FFFFFF", 0.6)}"/>` +
        `<stop offset="0.5" stop-color="${accent}"/>` +
        `<stop offset="1" stop-color="${mix(accent, "#05070D", 0.5)}"/>` +
        `</radialGradient>`,
    );
    parts.push(
      `<radialGradient id="ex-halo-${id}" gradientUnits="userSpaceOnUse" cx="${cx}" cy="${cy}" r="${ORB.halo}">` +
        `<stop offset="0" stop-color="${accent}" stop-opacity="0.5"/>` +
        `<stop offset="1" stop-color="${accent}" stop-opacity="0"/>` +
        `</radialGradient>`,
    );
  }

  const motifs = [...new Set(layout.cards.map((card) => card.item.motif))];
  for (const motif of motifs) parts.push(MOTIF_SVG[motif]);

  parts.push("</defs>");
  return parts.join("\n");
}

function renderStyle(layout) {
  const rules = [];
  rules.push(
    `.ex-chip { font-family: "SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace; ` +
      `font-size: ${TEXT.chip.size}px; font-weight: ${TEXT.chip.weight}; fill: ${COLORS.muted}; }`,
  );
  rules.push(
    `.ex-title { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; ` +
      `font-size: ${TEXT.title.size}px; font-weight: ${TEXT.title.weight}; fill: ${COLORS.ink}; }`,
  );
  rules.push(
    `.ex-desc { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; ` +
      `font-size: ${TEXT.desc.size}px; font-weight: ${TEXT.desc.weight}; fill: ${COLORS.muted}; }`,
  );

  layout.cards.forEach((card, index) => {
    const period = 14 + index * 3;
    const delay = -(2 + index * 3);
    rules.push(
      `.ex-sat${index + 1} { transform-box: view-box; transform-origin: ${card.orb.cx}px ${card.orb.cy}px; ` +
        `animation: ex-orbit ${period}s linear ${delay}s infinite; }`,
    );
  });

  rules.push(".ex-halo { animation: ex-breathe 8s ease-in-out infinite; }");
  rules.push(".ex-tw1 { animation: ex-tw 5s ease-in-out infinite; }");
  rules.push(".ex-tw2 { animation: ex-tw 7s ease-in-out -2s infinite; }");
  rules.push(".ex-tw3 { animation: ex-tw 11s ease-in-out -5s infinite; }");
  rules.push("@keyframes ex-orbit { to { transform: rotate(360deg); } }");
  rules.push("@keyframes ex-breathe { 0%, 100% { opacity: 0.35; } 50% { opacity: 0.6; } }");
  rules.push("@keyframes ex-tw { 0%, 100% { opacity: 0.4; } 50% { opacity: 1; } }");
  rules.push(
    `@media (prefers-reduced-motion: reduce) { ` +
      `[class*="ex-sat"], .ex-halo, .ex-tw1, .ex-tw2, .ex-tw3 { animation: none; } }`,
  );

  return `<style>\n${rules.join("\n")}\n</style>`;
}

function renderStars(card) {
  return card.stars
    .map(
      (star) =>
        `<circle class="ex-tw${star.twinkle}" cx="${star.x.toFixed(1)}" cy="${star.y.toFixed(1)}" ` +
        `r="${star.r.toFixed(2)}" fill="${COLORS.star}" opacity="${star.opacity.toFixed(2)}"/>`,
    )
    .join("\n");
}

function renderOrb(card, index) {
  const { cx, cy } = card.orb;
  const id = card.item.n;
  return [
    `<g class="ex-orb">`,
    `<circle class="ex-halo" cx="${cx}" cy="${cy}" r="${ORB.halo}" fill="url(#ex-halo-${id})" opacity="0.45"/>`,
    `<ellipse cx="${cx}" cy="${cy}" rx="${ORB.ring}" ry="${ORB.ringY}" transform="rotate(-18 ${cx} ${cy})" ` +
      `fill="none" stroke="${card.item.accent}" stroke-opacity="0.65" stroke-width="1.1"/>`,
    `<circle cx="${cx}" cy="${cy}" r="${ORB.radius}" fill="url(#ex-planet-${id})"/>`,
    `<use href="#ex-motif-${card.item.motif}" xlink:href="#ex-motif-${card.item.motif}" ` +
      `transform="translate(${cx} ${cy})"/>`,
    `<g class="ex-sat ex-sat${index + 1}"><circle cx="${cx + ORB.orbit}" cy="${cy}" r="2" fill="${COLORS.ink}"/></g>`,
    `</g>`,
  ].join("\n");
}

function renderCard(card, index) {
  const { box } = card;
  const lines = [];
  lines.push(`<g class="ex-card">`);
  lines.push(
    `<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="${CARD.radius}" fill="url(#ex-card-bg)"/>`,
  );
  lines.push(
    `<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="${CARD.radius}" ` +
      `fill="url(#ex-neb-${card.item.n})"/>`,
  );
  lines.push(renderStars(card));
  lines.push(renderOrb(card, index));
  lines.push(
    `<rect x="${card.chip.x}" y="${card.chip.y}" width="${card.chip.w}" height="${card.chip.h}" ` +
      `rx="${card.chip.rx}" fill="${COLORS.chip}" stroke="${COLORS.chipBorder}"/>`,
  );
  lines.push(
    `<text class="ex-chip" x="${card.chip.x + card.chip.w / 2}" y="${card.chip.y + 16}" text-anchor="middle">` +
      `${esc(card.item.n)}</text>`,
  );
  lines.push(
    `<text class="ex-title" x="${box.x + CARD.pad}" y="${card.title.baseline}">${esc(card.item.title)}</text>`,
  );
  card.desc.lines.forEach((line, lineIndex) => {
    lines.push(
      `<text class="ex-desc" x="${box.x + CARD.pad}" y="${card.desc.baselines[lineIndex]}">${esc(line)}</text>`,
    );
  });
  lines.push(
    `<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="${CARD.radius}" ` +
      `fill="none" stroke="${card.item.accent}" stroke-opacity="0.55"/>`,
  );
  lines.push(`</g>`);
  return lines.join("\n");
}

function renderLinks(layout) {
  const parts = [
    `<g class="ex-links" fill="none" stroke="${COLORS.link}" stroke-opacity="0.25" ` +
      `stroke-width="1" stroke-dasharray="3 5">`,
  ];
  const gutterX = CARD.halfW + CARD.gutter / 2;
  const pairBottom = layout.pairRows * CARD.rowPitch - CARD.gutter;
  const gutters = [];
  for (let row = 1; row < layout.pairRows; row += 1) {
    gutters.push(row * CARD.rowPitch - CARD.gutter / 2);
  }
  if (layout.hasFull) {
    gutters.push(layout.pairRows * CARD.rowPitch - CARD.gutter / 2);
  }

  const verticalEnd = gutters.length > 0 ? Math.max(...gutters) : pairBottom;
  parts.push(`<line x1="${gutterX}" y1="0" x2="${gutterX}" y2="${verticalEnd}"/>`);
  for (const y of gutters) {
    parts.push(`<line x1="0" y1="${y}" x2="${VIEW_W}" y2="${y}"/>`);
    parts.push(`<circle cx="${gutterX}" cy="${y}" r="1.6" fill="${COLORS.star}" stroke="none" opacity="0.85"/>`);
  }
  parts.push(`</g>`);
  return parts.join("\n");
}

function lowerFirstSentence(text) {
  return /^[A-Z][a-z]/.test(text) ? text[0].toLowerCase() + text.slice(1) : text;
}

function render(layout, links) {
  const alt =
    `Currently exploring: ${layout.cards
      .map(
        (card) =>
          `${card.item.n} ${card.item.title}, ${lowerFirstSentence(card.item.desc).replace(/\.$/, "")}`,
      )
      .join(". ")}.`;
  const titles = layout.cards.map((card) => card.item.title).join(", ");
  const parts = [];

  parts.push(`<?xml version="1.0" encoding="UTF-8"?>`);
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ` +
      `width="${VIEW_W}" height="${layout.height}" viewBox="0 0 ${VIEW_W} ${layout.height}" ` +
      `role="img" aria-labelledby="ex-title ex-desc">`,
  );
  parts.push(`<title id="ex-title">Currently exploring — ${esc(titles)}</title>`);
  parts.push(`<desc id="ex-desc">${esc(alt)}</desc>`);
  parts.push(renderDefs(layout));
  parts.push(renderStyle(layout));
  if (links) parts.push(renderLinks(layout));
  layout.cards.forEach((card, index) => parts.push(renderCard(card, index)));
  parts.push(`</svg>`);
  return parts.join("\n");
}

function fitReport(layout) {
  let tightest = { spare: Infinity, label: "" };
  const record = (label, estimate, slot) => {
    const spare = slot - estimate * 1.06;
    if (spare < 0) throw new Error(`${label} overflows its box by ${(-spare).toFixed(1)} units`);
    if (spare < tightest.spare) tightest = { spare, label };
  };

  for (const card of layout.cards) {
    const item = `item ${card.item.n} "${card.item.title}"`;
    record(`${item} title`, card.title.estimate, card.title.slot);
    record(`${item} chip`, card.chipTextBox.w, CHIP.w);
    card.desc.lines.forEach((line, index) => {
      record(
        `${item} description line ${index + 1}`,
        widthEstimate(line, TEXT.desc.size, TEXT.desc.factor),
        card.desc.slot,
      );
    });
    if (card.desc.lines.length > card.desc.maxLines) {
      throw new Error(`${item}: ${card.desc.lines.length} description lines (max ${card.desc.maxLines})`);
    }
  }

  return `tightest ${tightest.label} — ${tightest.spare.toFixed(1)} units spare`;
}

const rectIntersects = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const pointInRect = (x, y, rect) => x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h;

function distanceToRect(x, y, rect) {
  const dx = Math.max(rect.x - x, 0, x - (rect.x + rect.w));
  const dy = Math.max(rect.y - y, 0, y - (rect.y + rect.h));
  return Math.hypot(dx, dy);
}

function overlapReport(layout) {
  const boxes = [];
  for (const card of layout.cards) {
    boxes.push({ label: `item ${card.item.n} chip`, ...card.chipTextBox, card });
    boxes.push({ label: `item ${card.item.n} title`, ...card.title.box, card });
    card.desc.boxes.forEach((box, index) => {
      boxes.push({ label: `item ${card.item.n} description line ${index + 1}`, ...box, card });
    });
  }

  for (let first = 0; first < boxes.length; first += 1) {
    const a = boxes[first];
    for (let second = first + 1; second < boxes.length; second += 1) {
      const b = boxes[second];
      if (rectIntersects(a, b)) throw new Error(`${a.label} overlaps ${b.label}`);
    }
  }

  for (const box of boxes) {
    const { card } = box;
    if (
      box.x < card.box.x ||
      box.y < card.box.y ||
      box.x + box.w > card.box.x + card.box.w ||
      box.y + box.h > card.box.y + card.box.h
    ) {
      throw new Error(`${box.label} leaves its card`);
    }
    if (distanceToRect(card.orb.cx, card.orb.cy, box) < ORB.zone) {
      throw new Error(`${box.label} overlaps the orb zone`);
    }
  }

  return `${boxes.length} text boxes clear of each other, the orbs and the card edges`;
}

function decorReport(layout) {
  let count = 0;
  for (const card of layout.cards) {
    const textBoxes = [card.chipTextBox, card.title.box, ...card.desc.boxes];
    for (const star of card.stars) {
      count += 1;
      if (
        star.x < card.box.x ||
        star.y < card.box.y ||
        star.x > card.box.x + card.box.w ||
        star.y > card.box.y + card.box.h
      ) {
        throw new Error(`item ${card.item.n}: a star leaves its card`);
      }
      for (const text of textBoxes) {
        if (pointInRect(star.x, star.y, text)) {
          throw new Error(`item ${card.item.n}: a star sits inside a text box`);
        }
      }
      if (Math.hypot(star.x - card.orb.cx, star.y - card.orb.cy) < ORB.zone) {
        throw new Error(`item ${card.item.n}: a star sits inside the orb zone`);
      }
    }
    if (card.stars.length !== STARS.perCard) {
      throw new Error(`item ${card.item.n}: ${card.stars.length} stars (expected ${STARS.perCard})`);
    }
  }
  return `${count} stars, none inside text boxes or orb zones`;
}

function styleOf(svg) {
  const match = /<style>([\s\S]*?)<\/style>/.exec(svg);
  return match ? match[1] : "";
}

function animationSelectors(css) {
  const selectors = [];
  const stack = [];
  let buffer = "";

  const flush = () => {
    const declaration = buffer.trim();
    if (declaration.startsWith("animation")) {
      const value = declaration.slice(declaration.indexOf(":") + 1).trim();
      if (value !== "none") {
        const path = stack.filter((entry) => entry && !entry.startsWith("@")).join(" ");
        selectors.push(path);
      }
    }
    buffer = "";
  };

  for (const ch of css) {
    if (ch === "{") {
      stack.push(buffer.trim());
      buffer = "";
    } else if (ch === "}") {
      flush();
      stack.pop();
    } else if (ch === ";") {
      flush();
    } else {
      buffer += ch;
    }
  }
  return selectors;
}

function animationReport(svg, layout) {
  const css = styleOf(svg);
  if (/<animate(?:Transform|Motion)?\b/.test(svg)) throw new Error("SMIL animation is not allowed");

  const allowed = /^\.ex-(?:sat\d+|halo|tw[123])$/;
  const selectors = animationSelectors(css);
  for (const path of selectors) {
    for (const selector of path.split(",").map((part) => part.trim()).filter(Boolean)) {
      if (!allowed.test(selector)) throw new Error(`unexpected animated selector ${selector}`);
    }
  }

  const expected = layout.cards.length + 4;
  if (selectors.length !== expected) {
    throw new Error(`${selectors.length} animated selectors (expected ${expected})`);
  }

  for (const match of svg.matchAll(/<text\b([^>]*)>/g)) {
    const attrs = match[1];
    if (/class="[^"]*ex-(?:sat|halo|tw)/.test(attrs) || /style="[^"]*animation/.test(attrs)) {
      throw new Error("a text element is animated");
    }
  }

  const keyframes = [...css.matchAll(/@keyframes\s+([\w-]+)/g)].map((match) => match[1]);
  for (const name of keyframes) {
    if (!["ex-orbit", "ex-breathe", "ex-tw"].includes(name)) {
      throw new Error(`unexpected keyframes ${name}`);
    }
  }

  return `${layout.cards.length} satellites, 1 halo group and 3 twinkle groups; no SMIL, no text animation`;
}

function extractCssBlock(css, index) {
  const start = css.indexOf("{", index);
  let depth = 0;
  for (let position = start; position < css.length; position += 1) {
    if (css[position] === "{") depth += 1;
    else if (css[position] === "}") {
      depth -= 1;
      if (depth === 0) return css.slice(start + 1, position);
    }
  }
  throw new Error("unterminated CSS block");
}

function reducedMotionReport(svg) {
  const css = styleOf(svg);
  const index = css.indexOf("@media (prefers-reduced-motion: reduce)");
  if (index < 0) throw new Error("missing prefers-reduced-motion media query");
  const block = extractCssBlock(css, index);
  if (!/animation:\s*none/.test(block)) throw new Error("reduced motion does not disable animations");
  for (const required of ['[class*="ex-sat"]', ".ex-halo", ".ex-tw1", ".ex-tw2", ".ex-tw3"]) {
    if (!block.includes(required)) throw new Error(`reduced motion does not cover ${required}`);
  }
  return "media query disables every animated class";
}

function contrastReport(layout) {
  const accents = [...new Set(layout.cards.map((card) => card.item.accent))];
  const pairs = [
    { label: "chip number", fg: COLORS.muted, backgrounds: [COLORS.chip] },
    { label: "title", fg: COLORS.ink, backgrounds: [COLORS.bgA, COLORS.bgB] },
    { label: "description", fg: COLORS.muted, backgrounds: [COLORS.bgA, COLORS.bgB] },
  ];
  let worst = { ratio: Infinity, label: "" };

  const record = (ratio, label) => {
    if (ratio < worst.ratio) worst = { ratio, label };
    if (ratio < 4.5) throw new Error(`${label} is ${ratio.toFixed(2)}:1 (needs 4.5:1)`);
  };

  for (const pair of pairs) {
    for (const background of pair.backgrounds) {
      record(contrastOf(pair.fg, background), `${pair.label} on ${background}`);
    }
  }

  for (const pair of pairs.filter((entry) => entry.label !== "chip number")) {
    for (const background of pair.backgrounds) {
      for (const accent of accents) {
        const tinted = composite(accent, background, 0.08);
        record(contrastOf(pair.fg, tinted), `${pair.label} on ${accent} at 8% over ${background}`);
      }
    }
  }

  return `lowest ${worst.ratio.toFixed(2)}:1 (${worst.label})`;
}

function xmlProblems(svg) {
  const problems = [];
  const stack = [];
  const tag = /<(\/?)([A-Za-z][\w:.-]*)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>/g;
  let match;

  while ((match = tag.exec(svg))) {
    const [, closing, name, , selfClose] = match;
    if (closing) {
      const open = stack.pop();
      if (open !== name) problems.push(`unexpected </${name}>${open ? ` (open: <${open}>)` : ""}`);
    } else if (!selfClose) {
      stack.push(name);
    }
  }

  if (stack.length > 0) problems.push(`unclosed: ${stack.join(", ")}`);
  if (!/^<\?xml[^>]*\?>\s*<svg\b/.test(svg.trim())) problems.push("missing XML declaration or svg root");

  const withoutEntities = svg.replace(/&(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);/g, "");
  if (withoutEntities.includes("&")) problems.push("unescaped ampersand");

  return problems;
}

function validityReport(svg) {
  const problems = xmlProblems(svg);
  if (problems.length > 0) throw new Error(problems.join("; "));

  const result = spawnSync("xmllint", ["--noout", "-"], { input: svg, encoding: "utf8" });
  if (result.error && result.error.code === "ENOENT") return "well-formed (fallback checker)";
  if (result.status !== 0) throw new Error(`xmllint: ${(result.stderr || "failed").trim()}`);
  return "well-formed (xmllint)";
}

function sizeReport(svg) {
  const bytes = Buffer.byteLength(svg, "utf8");
  if (bytes > SIZE_LIMIT) {
    throw new Error(`${(bytes / 1024).toFixed(1)} KB exceeds the 40 KB limit`);
  }
  return `${(bytes / 1024).toFixed(1)} KB / 40 KB`;
}

function buildRaw(data) {
  const layout = layoutCards(data);
  const svg = render(layout, data.links);
  return { svg, layout };
}

function guardList({ svg, layout }) {
  return [
    ["text fit", () => fitReport(layout)],
    ["overlap", () => overlapReport(layout)],
    ["decor", () => decorReport(layout)],
    ["animation scope", () => animationReport(svg, layout)],
    ["reduced motion", () => reducedMotionReport(svg)],
    ["contrast", () => contrastReport(layout)],
    ["validity", () => validityReport(svg)],
    ["size", () => sizeReport(svg)],
  ];
}

function build(data) {
  const built = buildRaw(data);
  for (const [, guard] of guardList(built)) guard();
  return built;
}

function runTests() {
  const failures = [];
  const check = (name, fn) => {
    try {
      const detail = fn();
      console.log(`PASS  ${name}${detail ? ` — ${detail}` : ""}`);
    } catch (error) {
      failures.push(name);
      console.log(`FAIL  ${name} — ${error.message}`);
    }
  };

  const real = JSON.parse(readFileSync(DATA_FILE, "utf8"));
  const five = buildRaw(real);
  const guards = guardList(five);

  check("five entries — layout", () => {
    const expected = [
      [0, 0, 372, 136],
      [388, 0, 372, 136],
      [0, 152, 372, 136],
      [388, 152, 372, 136],
      [0, 304, 760, 116],
    ];
    if (five.layout.cards.length !== 5) throw new Error(`${five.layout.cards.length} cards`);
    five.layout.cards.forEach((card, index) => {
      const [x, y, w, h] = expected[index];
      const box = card.box;
      if (box.x !== x || box.y !== y || box.w !== w || box.h !== h) {
        throw new Error(`card ${card.item.n} is ${box.x},${box.y} ${box.w}×${box.h}`);
      }
      if (card.title.baseline !== y + 76) throw new Error(`card ${card.item.n} title baseline`);
      if (card.orb.cx !== x + w - 44 || card.orb.cy !== y + 44) {
        throw new Error(`card ${card.item.n} orb centre`);
      }
      if (card.chip.x !== x + 24 || card.chip.y !== y + 20) throw new Error(`card ${card.item.n} chip`);
      const desc = card.desc.baselines.map((baseline) => baseline - y);
      const want = card.box.full ? [100] : [102, 122];
      if (desc.join(",") !== want.slice(0, desc.length).join(",")) {
        throw new Error(`card ${card.item.n} description baselines`);
      }
    });
    if (five.layout.height !== 420) throw new Error(`height ${five.layout.height}`);
    return "5 cards at 760×420, fifth card full width";
  });

  check("five entries — escaped ampersand", () => {
    if (!five.svg.includes("Astronomy &amp; Space Science")) throw new Error("missing &amp; in the title");
    const withoutEntities = five.svg.replace(/&(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);/g, "");
    if (withoutEntities.includes("&")) throw new Error("raw ampersand in the output");
    return "Astronomy &amp; Space Science";
  });

  for (const [name, guard] of guards) check(name, guard);

  check("four entries", () => {
    const four = build({ links: false, items: real.items.slice(0, 4) });
    if (four.layout.cards.length !== 4) throw new Error(`${four.layout.cards.length} cards`);
    if (four.layout.hasFull) throw new Error("a full-width row was added");
    if (four.layout.cards.some((card) => card.box.full)) throw new Error("a card is full width");
    if (four.layout.height !== 288) throw new Error(`height ${four.layout.height}`);
    return "4 half cards, no full-width row, 760×288";
  });

  check("six entries", () => {
    // A sixth entry moves every card into a half-width slot. "Astronomy & Space
    // Science" only fits the full-width row, so the fixture shortens that one
    // title; six entries with it are rejected by the title guard below.
    const items = real.items.map((item) =>
      item.n === "05" ? { ...item, title: "Astronomy" } : item,
    );
    items.push({
      n: "06",
      title: "Astrochemistry",
      desc: "Molecules, ices, and the chemistry of space.",
      accent: "#42D9FF",
      motif: "data",
    });
    const six = build({ links: false, items });
    if (six.layout.cards.length !== 6) throw new Error(`${six.layout.cards.length} cards`);
    if (six.layout.hasFull) throw new Error("a full-width row was added");
    if (six.layout.height !== 440) throw new Error(`height ${six.layout.height}`);
    return "6 half cards in three rows, 760×440";
  });

  check("over-long title", () => {
    const items = [
      ...real.items.slice(0, 4),
      { ...real.items[4], title: "Astronomy, Astrophysics and Space Science" },
      {
        n: "06",
        title: "Astrochemistry",
        desc: "Molecules, ices, and the chemistry of space.",
        accent: "#42D9FF",
        motif: "data",
      },
    ];
    try {
      build({ links: false, items });
    } catch (error) {
      if (!/item 05/.test(error.message) || !/title/.test(error.message)) {
        throw new Error(`wrong error: ${error.message}`);
      }
      return error.message;
    }
    throw new Error("the build accepted an over-long title");
  });

  check("over-long description", () => {
    const bad = structuredClone(real);
    bad.items[2].desc =
      "A description that keeps going well past the two lines this card allows, " +
      "so the build has to reject it and name the item instead of letting the text overflow.";
    try {
      build(bad);
    } catch (error) {
      if (!/item 03/.test(error.message) || !/Data Science/.test(error.message)) {
        throw new Error(`wrong error: ${error.message}`);
      }
      return error.message;
    }
    throw new Error("the build accepted an over-long description");
  });

  check("constellation links", () => {
    if (five.svg.includes("ex-links")) throw new Error("LINKS=false still draws links");
    const linked = build({ ...real, links: true });
    if (!linked.svg.includes('class="ex-links"')) throw new Error("LINKS=true drew no links");
    const group = /<g class="ex-links"[\s\S]*?<\/g>/.exec(linked.svg);
    if (!group) throw new Error("missing ex-links group");
    const lines = [...group[0].matchAll(/<line x1="([\d.]+)" y1="([\d.]+)" x2="([\d.]+)" y2="([\d.]+)"/g)];
    if (lines.length === 0) throw new Error("no link lines");
    for (const [, x1, y1, x2, y2] of lines) {
      const vertical = x1 === x2;
      if (vertical) {
        if (Number(x1) !== 380) throw new Error(`vertical link at x=${x1}`);
        if (Math.min(Number(y1), Number(y2)) < 0 || Math.max(Number(y1), Number(y2)) > 420) {
          throw new Error("vertical link leaves the canvas");
        }
      } else {
        if (Number(y1) !== Number(y2)) throw new Error("diagonal link");
        const y = Number(y1);
        const inGutter = y === 144 || y === 296;
        if (!inGutter) throw new Error(`horizontal link at y=${y}`);
      }
    }
    return `${lines.length} dashed links in the gutters, default off`;
  });

  if (failures.length > 0) {
    console.log(`\nFAIL  ${failures.length} check${failures.length === 1 ? "" : "s"} failed`);
    process.exitCode = 1;
  } else {
    console.log("\nPASS  all checks passed");
  }
}

try {
  if (TEST_MODE) {
    runTests();
  } else {
    const data = JSON.parse(readFileSync(DATA_FILE, "utf8"));
    const built = build(data);
    mkdirSync(dirname(OUTPUT), { recursive: true });
    writeFileSync(OUTPUT, built.svg);
    console.log(
      `exploring: wrote assets/currently-exploring.svg ` +
        `(${built.layout.cards.length} cards, ${VIEW_W}×${built.layout.height}, ` +
        `${(Buffer.byteLength(built.svg, "utf8") / 1024).toFixed(1)} KB)`,
    );
  }
} catch (error) {
  console.error(`exploring: ${error.message}`);
  process.exitCode = 1;
}
