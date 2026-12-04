import type { NextConfig } from "next";

// Build switches for scripts/bundle-delta.mjs (gate G12) and e2e/realtime.e2e.mjs (a separate
// distDir for the gateway build). A normal build sets neither.
const bundleDistDir = process.env.LUXE_BUNDLE_DIST_DIR;
const stubTypelex = process.env.LUXE_TYPELEX_STUB === "1";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Development only. `npm run demo` allows the app at both localhost and 127.0.0.1; without
  // this, `next dev` refuses its own scripts at 127.0.0.1 and the page never becomes interactive.
  allowedDevOrigins: ["127.0.0.1"],
  // The floating dev badge sat on top of the sidebar's last control.
  devIndicators: false,
  transpilePackages: ["@luxe/ui", "@luxe/typelex"],
  ...(bundleDistDir ? { distDir: bundleDistDir } : {}),
  ...(stubTypelex ? { turbopack: { resolveAlias: { "@luxe/typelex": "./scripts/typelex-stub.ts" } } } : {}),
};

export default nextConfig;
