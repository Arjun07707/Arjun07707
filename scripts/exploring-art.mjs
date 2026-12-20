/**
 * scripts/exploring-art.mjs
 *
 * The five icon drawers for the "Currently Exploring" strip described in
 * markdown/ceu.md (Step 4: "Icons — same positions and bounding boxes,
 * redrawn").
 *
 * Every drawer draws at the icon centre (0, 0) in card-local coordinates and
 * returns an SVG fragment. Line weights: 1.25 for icons, 0.8 for constellation
 * lines; round caps/joins. The motifs keep the node/line extents of the
 * current cards so the icon bounding boxes in exploring.layout.json do not
 * move.
 *
 * Animation hooks are classes only (CSS lives in build-exploring.mjs):
 *   ex-beam / ex-b2 / ex-b3   travelling beams (ex-run)
 *   ex-ring                   hub ring pulse (ex-tw, 7 s)
 *   ex-layer / ex-l1..l3      orbital plane rims brighten (ex-tw, 8 s)
 *   ex-tw1..ex-tw3            star twinkle (ex-tw, 5 / 7 / 11 s)
 *   ex-bead                   bead orbiting the planet (ex-orbit, 16 s)
 *   ex-spark                  sparkle breathing (ex-breathe, 6 s)
 */

const n = (v) => {
  const r = Math.round(v * 100) / 100;
  return Object.is(r, -0) ? "0" : String(r);
};

/** Zero-length round-cap strokes render as dots. */
const dotPath = (list) => list.map(([x, y]) => `M${n(x)},${n(y)}h0`).join("");

const seg = (pts) => pts.map(([x, y], i) => `${i ? "L" : "M"}${n(x)},${n(y)}`).join("");

/** 01 AI / ML — nodes become stars, edges become constellation lines. */
export function drawAI({ accent }) {
  const cols = [
    { x: -44, ys: [-24, 0, 24] },
    { x: 0, ys: [-36, -12, 12, 36] },
    { x: 44, ys: [-24, 0, 24] },
  ];
  const lines = [];
  for (let i = 0; i < 2; i += 1)
    for (const y1 of cols[i].ys)
      for (const y2 of cols[i + 1].ys)
        lines.push(seg([[cols[i].x, y1], [cols[i + 1].x, y2]]));
  const nodes = cols.flatMap((c) => c.ys.map((y) => [c.x, y]));
  return {
    svg: `  <path d="${lines.join("")}" fill="none" stroke="${accent}" stroke-opacity=".45" stroke-width=".8" stroke-linecap="round"/>
  <g fill="${accent}" fill-opacity=".16">${nodes.map(([x, y]) => `<circle cx="${n(x)}" cy="${n(y)}" r="4.6"/>`).join("")}</g>
  <path d="${dotPath(nodes)}" stroke="#F5F7FF" stroke-width="3" stroke-linecap="round"/>
  <path d="M0,-12 v-8 M0,-12 v8 M0,-12 h-8 M0,-12 h8" fill="none" stroke="#F5F7FF" stroke-width=".6" stroke-linecap="round"/>
  <g fill="none" stroke="${accent}" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round">
    <path class="ex-beam" d="M-44,-24 L0,-36 L44,-24" pathLength="1"/>
    <path class="ex-beam ex-b2" d="M-44,0 L0,-12 L44,0" pathLength="1"/>
    <path class="ex-beam ex-b3" d="M-44,24 L0,36 L44,24" pathLength="1"/>
    <circle class="ex-ring" cx="0" cy="-12" r="7" stroke-opacity=".6"/>
  </g>`,
  };
}

/** 02 Full-Stack — three stacked layers become orbital planes. */
export function drawStack({ accent }) {
  const layers = [
    { cy: -22, o: 1, cls: "ex-l1" },
    { cy: 0, o: 0.7, cls: "ex-l2" },
    { cy: 22, o: 0.45, cls: "ex-l3" },
  ];
  const verts = layers.flatMap(({ cy }) => [[-42, cy], [42, cy]]);
  const axis = "M0,-38 V38";
  return {
    svg: `  <g fill="none" stroke="${accent}" stroke-linecap="round">
    ${layers.map(({ cy, o, cls }) => `<ellipse class="ex-layer ${cls}" cx="0" cy="${cy}" rx="42" ry="16" stroke-width="1.25" stroke-opacity="${o}"/>`).join("\n    ")}
    <path d="${axis}" stroke-dasharray="2 3" stroke-opacity=".28" stroke-width=".8"/>
    <path class="ex-beam" d="${axis}" pathLength="1" stroke-width="1.25"/>
  </g>
  <path d="${dotPath(verts)}" stroke="#F5F7FF" stroke-width="2.4" stroke-linecap="round"/>`,
  };
}

/** 03 Data Science — points become a star cluster, trend line a dashed arc. */
export function drawData({ accent }) {
  const pts = [[-34, 26], [-24, 22], [-14, 24], [-4, 10], [6, 14], [26, 2], [36, -16], [-44, 30], [16, -2]];
  const sizes = [1.6, 1.3, 1.9, 1.2, 2.2, 1.5, 2.8, 1.1, 3];
  return {
    svg: `  <g fill="none" stroke="${accent}" stroke-linecap="round">
    <path d="M-48,38 V-38 M-48,38 H52" stroke-opacity=".5" stroke-width=".8"/>
    <path d="M-42,30 Q2,-10 46,-20" stroke-dasharray="3 3" stroke-opacity=".8" stroke-width=".8"/>
    <path class="ex-beam" d="M-42,30 Q2,-10 46,-20" pathLength="1" stroke-width="1.25"/>
  </g>
  <g fill="#F5F7FF">
    ${pts.map(([x, y], i) => `<circle class="ex-tw${(i % 3) + 1}" cx="${n(x)}" cy="${n(y)}" r="${sizes[i]}"/>`).join("\n    ")}
  </g>`,
  };
}

/** 04 Software Engineering — hairline window frame, </> as a constellation. */
export function drawCode({ accent }) {
  const frame = "M-40,-40 H40 Q50,-40 50,-30 V30 Q50,40 40,40 H-40 Q-50,40 -50,30 V-30 Q-50,-40 -40,-40Z";
  const chevL = "M-16,-8 L-34,8 L-16,24";
  const chevR = "M16,-8 L34,8 L16,24";
  const slash = "M6,-12 L-6,28";
  const verts = [[-16, -8], [-34, 8], [-16, 24], [16, -8], [34, 8], [16, 24], [6, -12], [-6, 28]];
  return {
    svg: `  <g fill="none" stroke="${accent}" stroke-linecap="round" stroke-linejoin="round">
    <path d="${frame}" stroke-opacity=".55" stroke-width=".8"/>
    <path d="M-50,-24 H50" stroke-opacity=".4" stroke-width="1.25"/>
    <path d="${dotPath([[-41, -32], [-34, -32], [-27, -32]])}" stroke-width="2" stroke-linecap="round"/>
    <path d="${chevL}" stroke-width="1.25"/>
    <path d="${chevR}" stroke-width="1.25"/>
    <path d="${slash}" stroke-width="1.25"/>
    <path class="ex-beam" d="${chevL}" pathLength="1" stroke-width="1.25"/>
    <path class="ex-beam ex-b2" d="${slash}" pathLength="1" stroke-width="1.25"/>
    <path class="ex-beam ex-b3" d="${chevR}" pathLength="1" stroke-width="1.25"/>
  </g>
  <path d="${dotPath(verts)}" stroke="#F5F7FF" stroke-width="2.6" stroke-linecap="round"/>`,
  };
}

/** 05 Astronomy — banded planet, two-half ring, moon, dashed orbit, sparkle. */
export function drawAstronomy({ accent }) {
  const ringBack = "M-54,0 A54,15 0 0 1 54,0";
  const ringFront = "M-54,0 A54,15 0 0 0 54,0";
  const orbit = 'rx="34" ry="10"';
  return {
    svg: `  <g transform="rotate(-18)" fill="none" stroke-linecap="round">
    <path d="${ringBack}" stroke="${accent}" stroke-opacity=".35" stroke-width="1.25"/>
    <ellipse cx="0" cy="0" ${orbit} stroke="${accent}" stroke-opacity=".3" stroke-width=".8" stroke-dasharray="2 4"/>
    <ellipse class="ex-bead" cx="0" cy="0" ${orbit} pathLength="1" stroke="${accent}" stroke-width="3"/>
    <circle r="24" fill="url(#ex-planet)" stroke="${accent}" stroke-width="1.25"/>
    <g clip-path="url(#ex-planet-clip)" fill="none" stroke="#6B4E18" stroke-linecap="round">
      <path d="M-25,-9 Q0,-3 25,-9" stroke-opacity=".38" stroke-width="2.4"/>
      <path d="M-25,3 Q0,11 25,3" stroke-opacity=".3" stroke-width="2"/>
      <path d="M-20,14 Q0,19 20,14" stroke-opacity=".24" stroke-width="1.6"/>
    </g>
    <path d="M-19,-13 A24,24 0 0 1 8,-23" stroke="${accent}" stroke-opacity=".28" stroke-width="1"/>
    <path d="${ringFront}" stroke="${accent}" stroke-opacity=".9" stroke-width="1.25"/>
  </g>
  <circle cx="34" cy="-22" r="3" fill="#F5F7FF" fill-opacity=".9"/>
  <g transform="translate(58 -36)"><g class="ex-spark" fill="${accent}" stroke="${accent}" stroke-width=".8" stroke-linejoin="round">
    <path d="M0,-6 Q.85,-.85 6,0 Q.85,.85 0,6 Q-.85,.85 -6,0 Q-.85,-.85 0,-6Z"/>
    <circle r="1.1" fill="#F5F7FF" stroke="none"/>
  </g></g>`,
  };
}

export const DRAWERS = {
  ai: drawAI,
  stack: drawStack,
  data: drawData,
  code: drawCode,
  astronomy: drawAstronomy,
};
