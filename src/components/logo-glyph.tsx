/**
 * The Saimum mark: a speech bubble with an "S" cut out of it. It fills whatever square tile
 * contains it (the tile supplies the orange background and rounded corners), so the same drawing
 * serves the sidebar, login, splash screen and the installable-app icons
 * (scripts/make-pwa-icons.mjs draws the identical paths).
 *
 * `animated` adds the splash entrance: the bubble pops in, then the "S" is drawn stroke by stroke.
 */
export const LOGO_BUBBLE = "M32 12H34C41 12 46 17 46 24V30C46 37 41 42 34 42H27.5L21 49.5V42.5C16.5 40.5 14 36 14 30V24C14 17 19 12 26 12Z";
export const LOGO_S =
  "M37.5 22.2C36.4 20.4 34.4 19.5 32 19.5C28.6 19.5 26.6 21.2 26.6 23.5C26.6 28 37.4 26.4 37.4 31.6C37.4 34.3 35.2 36 32 36C29.5 36 27.6 35 26.5 33.2";

export function LogoGlyph({ animated = false, className }: { animated?: boolean; className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 64 64" className={className ?? "size-full"} fill="none">
      <path d={LOGO_BUBBLE} fill="var(--logo-glyph)" className={animated ? "logo-bubble" : undefined} />
      <path
        d={LOGO_S}
        pathLength={1}
        strokeWidth={3.4}
        strokeLinecap="round"
        stroke="var(--logo)"
        className={animated ? "logo-s" : undefined}
      />
    </svg>
  );
}
