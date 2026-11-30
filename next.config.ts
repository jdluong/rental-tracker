import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // PGlite ships a WebAssembly Postgres and data files; load it from node_modules as-is.
  serverExternalPackages: ["@electric-sql/pglite"],
  experimental: {
    // Listing photos (L5) are compressed in the browser to well under this; the default is 1 MB.
    serverActions: { bodySizeLimit: "3mb" },
  },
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
