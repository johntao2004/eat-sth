import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The Sites source also contains Cloudflare-only worker and D1 helpers.
  // Vercel's native Next.js build should type-check only the application.
  typescript: process.env.VERCEL
    ? { tsconfigPath: "tsconfig.vercel.json" }
    : undefined,
};

export default nextConfig;
