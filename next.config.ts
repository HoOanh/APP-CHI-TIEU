import type { NextConfig } from "next";
import packageJson from "./package.json";

const resolvedBuildId = (
  process.env.NEXT_PUBLIC_BUILD_ID
  || process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 8)
  || process.env.RAILWAY_GIT_COMMIT_SHA?.slice(0, 8)
  || process.env.GITHUB_SHA?.slice(0, 8)
  || packageJson.version
).trim();

const nextConfig: NextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  devIndicators: false,
  env: {
    NEXT_PUBLIC_APP_VERSION: packageJson.version,
    NEXT_PUBLIC_BUILD_ID: resolvedBuildId,
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'lh3.googleusercontent.com',
        pathname: '/**',
      },
    ],
  },
  async headers() {
    return [
      {
        source: '/:path*',
        has: [{ type: 'header', key: 'accept', value: '.*text/html.*' }],
        headers: [{ key: 'X-Accel-Buffering', value: 'no' }],
      },
      {
        source: '/api/version',
        headers: [
          { key: 'Cache-Control', value: 'no-store, no-cache, must-revalidate, max-age=0' },
        ],
      },
      {
        source: '/sw.js',
        headers: [
          { key: 'Content-Type', value: 'application/javascript; charset=utf-8' },
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
        ],
      },
    ];
  },
};

export default nextConfig;
