/**
 * The Saimum mark: a speech bubble shaped like an arch (a mosque-window / dome silhouette, with
 * the one sharp corner as the bubble's tail) holding three "typing" dots. It fills whatever
 * square tile contains it (the tile supplies the orange background and rounded corners), so the
 * same drawing serves the sidebar, login, splash screen and the installable-app icons
 * (scripts/make-pwa-icons.mjs draws the identical paths; keep the two in step).
 *
 * `animated` adds the splash entrance: the bubble pops in, then the dots appear one by one and
 * keep bouncing like someone typing.
 */
export const LOGO_BUBBLE = "M14 50V30A18 18 0 0 1 50 30V40A10 10 0 0 1 40 50Z";
export const LOGO_DOTS = [25, 32, 39] as const;
export const LOGO_DOTS_Y = 32;

export function LogoGlyph({ animated = false, className }: { animated?: boolean; className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 64 64" className={className ?? "size-full"} fill="none">
      <path d={LOGO_BUBBLE} fill="#fff" className={animated ? "logo-bubble" : undefined} />
      {LOGO_DOTS.map((x, i) => (
        <circle
          key={x}
          cx={x}
          cy={LOGO_DOTS_Y}
          r={2.8}
          fill="var(--logo)"
          className={animated ? "logo-dot" : undefined}
          style={animated ? ({ "--i": i } as React.CSSProperties) : undefined}
        />
      ))}
    </svg>
  );
}
