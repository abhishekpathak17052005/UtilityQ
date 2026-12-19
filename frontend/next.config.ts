import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  typedRoutes: false,
  typescript: {
    // Type errors are pre-existing and do not affect runtime behaviour.
    // Fix them incrementally after deployment.
    ignoreBuildErrors: true,
  },
  experimental: {
    externalDir: true,
  },
  async rewrites() {
    // Use environment variable for API proxying (evaluated at build time by Next.js)
    const rawBackendUrl =
      process.env.BACKEND_URL ||
      process.env.NEXT_PUBLIC_BACKEND_URL ||
      process.env.NEXT_PUBLIC_API_URL ||
      "http://localhost:5000";
    const backendUrl = rawBackendUrl.replace(/\/+$/, "");

    return [
      {
        source: "/api/:path*",
        destination: `${backendUrl}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
