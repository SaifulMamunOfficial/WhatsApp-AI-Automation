import { SplashScreen } from "@/components/splash-screen";

/**
 * The animated splash, played once each time the app is opened (per browser session), whatever
 * the load speed. On a fast phone connection the page is ready before the Suspense splash would
 * ever show, so only Android's own plain icon screen appeared; this one is part of the static
 * shell, so it paints with the first HTML and plays the whole intro (~2s), then fades away.
 *
 * Pure CSS plus a tiny inline script: the script runs while the HTML is parsed (before the first
 * paint) and marks the page "skip" if this session has already seen the intro, so reloads and
 * later visits do not flash it. Reduced-motion users never see it.
 */
const SKIP_SCRIPT = `try{if(sessionStorage.getItem("launch-splash")){document.documentElement.setAttribute("data-splash","skip")}else{sessionStorage.setItem("launch-splash","1")}}catch(e){}`;

export function LaunchSplash() {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: SKIP_SCRIPT }} />
      <div className="launch-splash" aria-hidden>
        <SplashScreen />
      </div>
    </>
  );
}
