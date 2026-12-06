import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Allows isolated verification alongside an existing development server.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
};

export default nextConfig;
