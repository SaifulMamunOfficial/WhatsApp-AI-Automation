// Builds the installable-app icons in public/icons/ from the app's logo mark
// (the orange tile with the "messages-square" glyph, as drawn by <LogoMark /> in src/components/ui.tsx).
// Run once after changing the logo: `node scripts/make-pwa-icons.mjs` (uses sharp, which Next.js ships).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";

const OUT = join(import.meta.dirname, "..", "public", "icons");
const LOGO = "#FF6A13"; // --logo
const GLYPH = "#1B1A17"; // --logo-glyph

// lucide "messages-square" (24x24 grid)
const PATHS = [
  "M16 10a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 14.286V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z",
  "M20 9a2 2 0 0 1 2 2v10.286a.71.71 0 0 1-1.212.502l-2.202-2.202A2 2 0 0 0 17.172 19H10a2 2 0 0 1-2-2v-1",
];

/**
 * @param size   output size in px
 * @param glyph  glyph size as a share of the icon (the logo tile uses 0.5)
 * @param radius corner radius as a share of the icon (0 = full-bleed square, for maskable/apple icons)
 */
function svg(size, glyph, radius) {
  const g = size * glyph;
  const off = (size - g) / 2;
  const scale = g / 24;
  const r = size * radius;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <rect width="${size}" height="${size}" rx="${r}" fill="${LOGO}"/>
  <g transform="translate(${off} ${off}) scale(${scale})" fill="none" stroke="${GLYPH}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
    ${PATHS.map((d) => `<path d="${d}"/>`).join("\n    ")}
  </g>
</svg>`;
}

mkdirSync(OUT, { recursive: true });
const jobs = [
  // "any" purpose: the rounded tile, as in the app.
  ["icon-192.png", svg(192, 0.5, 0.22)],
  ["icon-512.png", svg(512, 0.5, 0.22)],
  // maskable: full-bleed, glyph well inside the 80% safe circle.
  ["icon-maskable-512.png", svg(512, 0.42, 0)],
  // iOS adds its own rounding and does not like transparency.
  ["apple-touch-icon.png", svg(180, 0.5, 0)],
];
for (const [name, s] of jobs) {
  await sharp(Buffer.from(s)).png().toFile(join(OUT, name));
}
writeFileSync(join(OUT, "icon.svg"), svg(512, 0.5, 0.22));
console.log(`wrote ${jobs.length + 1} icons to ${OUT}`);
