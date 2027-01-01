import type { NextConfig } from "next";

/**
 * The Spring Boot backend has no CORS configuration (see backend/src/main/java/com/agentshield/security/SecurityConfig.java).
 * Rather than add CORS to the backend, every request to /api/v1/* is proxied server-side to
 * the real backend, so the browser only ever talks to this Next.js origin.
 */
const BACKEND_URL = process.env.BACKEND_URL ?? "http://localhost:8081";

/**
 * "standalone" is set only by frontend/Dockerfile. `next start` does not support standalone output, so local
 * `npm run build` and `npm start` keep the default output.
 */
const output = process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined;

const nextConfig: NextConfig = {
  output,
  experimental: {
    agentUpgrade: "security",
  },
  async rewrites() {
    return [
      {
        source: "/api/v1/:path*",
        destination: `${BACKEND_URL}/api/v1/:path*`,
      },
    ];
  },
};

export default nextConfig;
