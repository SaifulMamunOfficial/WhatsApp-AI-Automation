import type { NextConfig } from "next";

// Identifies this build in the service worker (/sw.js), so each deploy ships a changed worker and
// installed apps update. Coolify sets SOURCE_COMMIT; otherwise the build time is used.
const APP_BUILD_ID = process.env.SOURCE_COMMIT || process.env.APP_BUILD_ID || `t${Date.now()}`;

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  env: { APP_BUILD_ID },
  // The inbox reply box, the CSV import and keyword-reply attachments send files through Server
  // Actions (pictures up to 5 MB, keyword videos up to 16 MB).
  experimental: { serverActions: { bodySizeLimit: "17mb" } },
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
