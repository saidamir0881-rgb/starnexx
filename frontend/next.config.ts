import type { NextConfig } from 'next';
const config: NextConfig = {
  reactStrictMode: true,
  outputFileTracingRoot: process.cwd(),
  // Keep `next dev` output separate so a production build cannot corrupt its webpack chunks.
  distDir: process.env.NODE_ENV === 'development' ? '.next-dev' : '.next',
};
export default config;
