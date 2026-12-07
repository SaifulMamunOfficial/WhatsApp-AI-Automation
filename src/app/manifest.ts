import type { MetadataRoute } from "next";

// Web app manifest (served at /manifest.webmanifest): lets staff install the CRM on their phone's
// home screen and open it full-screen like an app. Colours follow the light theme tokens
// (--bg #faf9f6); icons come from scripts/make-pwa-icons.mjs.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/inbox",
    name: "Saimum CRM",
    short_name: "Saimum CRM",
    description: "Saimum Shilpigosthi's own CRM: WhatsApp and Messenger in one inbox",
    start_url: "/inbox",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#faf9f6",
    theme_color: "#faf9f6",
    lang: "en",
    categories: ["business", "productivity"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Inbox", url: "/inbox", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "Orders", url: "/orders", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
    ],
  };
}
