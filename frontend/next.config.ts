import type { NextConfig } from "next";
import { buildSecurityHeaders } from "./lib/security-headers.ts";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: buildSecurityHeaders({
          isProduction: process.env.NODE_ENV === "production",
          storageEndpoint: process.env.STORAGE_ENDPOINT,
        }),
      },
    ];
  },
};

export default nextConfig;
