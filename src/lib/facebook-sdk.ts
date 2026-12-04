// One shared loader for the Facebook JS SDK. Several components (WhatsApp signup, Messenger page
// connect) need it on the same page; each used to set window.fbAsyncInit itself, so the last one
// won and the others never got their "ready" signal. Here the script is added once and every
// caller gets the same promise.

let loading: Promise<void> | null = null;

export function loadFacebookSdk(appId: string, version: string): Promise<void> {
  if (loading) return loading;
  const w = window as unknown as { FB?: { init(o: Record<string, unknown>): void }; fbAsyncInit?: () => void };
  loading = new Promise<void>((resolve, reject) => {
    const ready = () => {
      w.FB?.init({ appId, autoLogAppEvents: true, xfbml: false, version });
      resolve();
    };
    if (w.FB) return ready();
    w.fbAsyncInit = ready;
    const s = document.createElement("script");
    s.id = "facebook-jssdk";
    s.async = true;
    s.defer = true;
    s.crossOrigin = "anonymous";
    s.src = "https://connect.facebook.net/en_US/sdk.js";
    s.onerror = () => {
      loading = null; // allow a retry (e.g. an ad blocker was switched off)
      reject(new Error("Facebook SDK could not be loaded"));
    };
    document.body.appendChild(s);
  });
  return loading;
}
