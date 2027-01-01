import type { NextConfig } from 'next';
/** What the shop's pages may load and who may show them: Telegram's own web versions open the shop in a frame. */
const policy = [
  "default-src 'self'", "script-src 'self' 'unsafe-inline' https://telegram.org", "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com", "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:", "media-src 'self' blob:", "connect-src 'self'", "worker-src 'self' blob:", "object-src 'none'", "base-uri 'none'", "form-action 'self'",
  'frame-ancestors https://web.telegram.org https://*.telegram.org',
].join('; ');
const guards = [
  { key: 'X-Content-Type-Options', value: 'nosniff' }, { key: 'Referrer-Policy', value: 'no-referrer' }, { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()' },
  // The development server needs more than the finished shop.
  ...(process.env.NODE_ENV === 'development' ? [] : [{ key: 'Content-Security-Policy', value: policy }]),
];

const config: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  outputFileTracingRoot: process.cwd(),
  serverExternalPackages: ['pg', '@electric-sql/pglite', '@mtcute/node', 'sharp', '@lottiefiles/dotlottie-web'],
  // Telegram's built-in browser otherwise keeps opening the previous version after a deploy.
  headers: async () => [{ source: '/:path*', headers: guards }, ...['/', '/admin'].map(source => ({ source, headers: [{ key: 'Cache-Control', value: 'no-store, must-revalidate' }] }))],
  // Keep `next dev` output separate so a production build cannot corrupt its webpack chunks.
  distDir: process.env.NODE_ENV === 'development' ? '.next-dev' : '.next',
};
export default config;
