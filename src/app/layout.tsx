import Script from 'next/script';
import type { Metadata, Viewport } from 'next';
import { Sky } from './sky';
import './globals.css';

export const metadata: Metadata = { title: 'STARNEX — Telegram Stars', description: 'Telegram Stars xarid qilish platformasi' };
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#33337f' };

/** The height of Telegram's own buttons over a full-screen page, handed over by the waiting page in splash/. */
const topInset = `try{var t=new URLSearchParams(location.search).get('top');if(t===null)t=sessionStorage.getItem('top');else sessionStorage.setItem('top',t);t=Number(t);if(t>0&&t<=200)document.documentElement.style.setProperty('--opened-top',t+'px')}catch(e){}`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="uz" suppressHydrationWarning><body><Sky/><script dangerouslySetInnerHTML={{ __html: topInset }}/><Script src="https://telegram.org/js/telegram-web-app.js" strategy="beforeInteractive" />{children}</body></html>;
}
