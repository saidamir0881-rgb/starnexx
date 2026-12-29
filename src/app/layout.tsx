import Script from 'next/script';
import type { Metadata, Viewport } from 'next';
import { Sky } from './sky';
import './globals.css';

export const metadata: Metadata = { title: 'STARNEX — Telegram Stars', description: 'Telegram Stars xarid qilish platformasi' };
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#0d0d10' };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="uz" suppressHydrationWarning><body><Sky/><Script src="https://telegram.org/js/telegram-web-app.js" strategy="beforeInteractive" />{children}</body></html>;
}
