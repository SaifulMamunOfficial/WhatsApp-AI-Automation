// Builds the installable-app icons in public/icons/ from the app's logo mark
// (the orange tile with the speech-bubble "S", as drawn by <LogoMark /> in src/components/ui.tsx).
// Run once after changing the logo: `node scripts/make-pwa-icons.mjs` (uses sharp, which Next.js ships).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";

const OUT = join(import.meta.dirname, "..", "public", "icons");
const LOGO = "#FF6A13"; // --logo
const GLYPH = "#1B1A17"; // --logo-glyph

// The bubble + "S" paths from src/components/logo-glyph.tsx (64x64 grid; keep the two in step).
const BUBBLE = "M32 12H34C41 12 46 17 46 24V30C46 37 41 42 34 42H27.5L21 49.5V42.5C16.5 40.5 14 36 14 30V24C14 17 19 12 26 12Z";
const S = "M37.5 22.2C36.4 20.4 34.4 19.5 32 19.5C28.6 19.5 26.6 21.2 26.6 23.5C26.6 28 37.4 26.4 37.4 31.6C37.4 34.3 35.2 36 32 36C29.5 36 27.6 35 26.5 33.2";

/**
 * @param size   output size in px
 * @param glyph  glyph size as a share of the icon (the logo tile uses 0.5)
 * @param radius corner radius as a share of the icon (0 = full-bleed square, for maskable/apple icons)
 */
function svg(size, glyph, radius) {
  // The glyph grid is 64 wide; glyph = 1 fills the tile exactly, as in the app.
  const scale = (size * glyph) / 64;
  const off = (size - size * glyph) / 2;
  const r = size * radius;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <rect width="${size}" height="${size}" rx="${r}" fill="${LOGO}"/>
  <g transform="translate(${off} ${off}) scale(${scale})">
    <path d="${BUBBLE}" fill="${GLYPH}"/>
    <path d="${S}" fill="none" stroke="${LOGO}" stroke-width="3.4" stroke-linecap="round"/>
  </g>
</svg>`;
}

mkdirSync(OUT, { recursive: true });
const jobs = [
  // "any" purpose: the rounded tile, as in the app.
  ["icon-192.png", svg(192, 1, 0.22)],
  ["icon-512.png", svg(512, 1, 0.22)],
  // maskable: full-bleed, glyph well inside the 80% safe circle.
  ["icon-maskable-512.png", svg(512, 0.78, 0)],
  // iOS adds its own rounding and does not like transparency.
  ["apple-touch-icon.png", svg(180, 1, 0)],
];
for (const [name, s] of jobs) {
  await sharp(Buffer.from(s)).png().toFile(join(OUT, name));
}
writeFileSync(join(OUT, "icon.svg"), svg(512, 1, 0.22));
console.log(`wrote ${jobs.length + 1} icons to ${OUT}`);
