import { readFileSync, writeFileSync } from "node:fs";

const PADDING = 4;
const files = process.argv.slice(2);

if (files.length === 0) {
  console.error("usage: node scripts/crop-snake.mjs <snake.svg> [...]");
  process.exit(1);
}

const number = (value) => {
  const rounded = Math.round(value * 1000) / 1000;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
};

// Attributes are space-separated, so match the whole name and avoid
// accidentally picking up "width" inside "stroke-width".
const attr = (attrs, name) => {
  const match = attrs.match(new RegExp(`(?:^|\\s)${name}="([^"]*)"`));
  return match ? Number.parseFloat(match[1]) : null;
};

const setAttr = (tag, name, value) => {
  const pattern = new RegExp(`(?:^|\\s)${name}="[^"]*"`);
  if (pattern.test(tag)) return tag.replace(pattern, ` ${name}="${value}"`);
  return tag.replace(/^<svg\b/, `<svg ${name}="${value}"`);
};

// snk stores the cell size in the .c rule, not on each rect.
const cssSize = (svg, name) => {
  const block = svg.match(/\.c\{([^}]*)\}/);
  if (!block) return null;
  const match = block[1].match(new RegExp(`(?:^|;)\\s*${name}:\\s*([\\d.]+)px`));
  return match ? Number.parseFloat(match[1]) : null;
};

function crop(file) {
  const svg = readFileSync(file, "utf8");
  const root = svg.match(/<svg\b[^>]*>/);
  if (!root) throw new Error(`${file}: no <svg> root element`);

  const cellWidth = cssSize(svg, "width") ?? 12;
  const cellHeight = cssSize(svg, "height") ?? 12;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let cells = 0;

  for (const match of svg.matchAll(/<rect\b([^>]*?)\/?>/g)) {
    const attrs = match[1];
    const classMatch = attrs.match(/(?:^|\s)class="([^"]*)"/);
    if (!classMatch) continue;
    const classes = classMatch[1].trim().split(/\s+/);
    if (!classes.includes("c")) continue;

    const x = attr(attrs, "x");
    const y = attr(attrs, "y");
    if (x === null || y === null) continue;

    const width = attr(attrs, "width") ?? cellWidth;
    const height = attr(attrs, "height") ?? cellHeight;

    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x + width);
    maxY = Math.max(maxY, y + height);
    cells += 1;
  }

  if (cells === 0) throw new Error(`${file}: no contribution cells found (class "c")`);

  const x = minX - PADDING;
  const y = minY - PADDING;
  const width = maxX - minX + PADDING * 2;
  const height = maxY - minY + PADDING * 2;
  const viewBox = `${number(x)} ${number(y)} ${number(width)} ${number(height)}`;

  let tag = root[0];
  tag = setAttr(tag, "viewBox", viewBox);
  tag = setAttr(tag, "width", number(width));
  tag = setAttr(tag, "height", number(height));

  writeFileSync(file, svg.replace(root[0], tag));
  console.log(`snake: cropped ${file} to ${cells} cells, viewBox="${viewBox}"`);
}

try {
  for (const file of files) crop(file);
} catch (error) {
  console.error(`snake: ${error.message}`);
  process.exitCode = 1;
}
