import path from "node:path";
import { config as loadEnv } from "dotenv";
import type { NextConfig } from "next";

// The repository keeps one .env at the root. Next.js only reads .env files
// inside the web workspace, so load the root file explicitly.
loadEnv({ path: path.resolve(process.cwd(), "../.env") });

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
};

export default nextConfig;
