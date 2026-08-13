import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  allowedDevOrigins: ["127.0.0.1"],
  async headers() {
    return [
      {
        source: "/canvas-assets/:path*.svg",
        headers: [
          { key: "Content-Disposition", value: "attachment" },
          {
            key: "Content-Security-Policy",
            value: "default-src 'none'; sandbox",
          },
          { key: "X-Content-Type-Options", value: "nosniff" },
        ],
      },
    ]
  },
  turbopack: {
    root: process.cwd(),
  },
};

export default nextConfig;
