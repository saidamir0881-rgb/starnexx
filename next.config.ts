import type { NextConfig } from 'next';
const config: NextConfig = {
  reactStrictMode: true,
  outputFileTracingRoot: process.cwd(),
  serverExternalPackages: ['pg', '@electric-sql/pglite'],
  // Telegram's built-in browser otherwise keeps opening the previous version after a deploy.
  headers: async () => ['/', '/admin'].map(source => ({ source, headers: [{ key: 'Cache-Control', value: 'no-store, must-revalidate' }] })),
  // Keep `next dev` output separate so a production build cannot corrupt its webpack chunks.
  distDir: process.env.NODE_ENV === 'development' ? '.next-dev' : '.next',
};
export default config;
