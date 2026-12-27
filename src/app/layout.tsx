import Script from 'next/script';
import type { Metadata, Viewport } from 'next';
import { seasonScript } from './season';
import { Sky } from './sky';
import './globals.css';

export const metadata: Metadata = { title: 'STARNEX — Telegram Stars', description: 'Telegram Stars xarid qilish platformasi' };
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#33337f' };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="uz" suppressHydrationWarning><head><script dangerouslySetInnerHTML={{ __html: seasonScript }}/></head><body><Sky/><Script src="https://telegram.org/js/telegram-web-app.js" strategy="beforeInteractive" />{children}</body></html>;
}
