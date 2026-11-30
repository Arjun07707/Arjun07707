import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const templatePath = fileURLToPath(new URL("./city-page.template.html", import.meta.url));
const svgPath = fileURLToPath(new URL("../docs/contribution-city-web.svg", import.meta.url));
const outPath = fileURLToPath(new URL("../docs/index.html", import.meta.url));

const template = readFileSync(templatePath, "utf8");
const svg = readFileSync(svgPath, "utf8").trim();

if (!svg.includes('class="cc-svg"')) {
  throw new Error("web card is missing the cc-svg class");
}
if (!template.includes("<!-- CITY_SVG -->")) {
  throw new Error("page template is missing the CITY_SVG placeholder");
}

const page = template.replace("<!-- CITY_SVG -->", () => svg);
writeFileSync(outPath, page);
console.log(`city page: wrote ${outPath} (${Buffer.byteLength(page)} bytes)`);
