import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // The logo is baked into every photo: without this, phones re-ask the server for it on each visit.
  headers: async () => [
    { source: "/logo-hourglass.webp", headers: [{ key: "Cache-Control", value: "public, max-age=604800" }] },
  ],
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
