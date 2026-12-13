import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Deploy this `web` folder on Vercel (Project Settings → Root Directory = web).
  // Set NEXT_PUBLIC_API_URL to the public FastAPI URL. The Python API is not hosted on Vercel.
};

export default nextConfig;
