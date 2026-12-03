import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = { title: 'STARNEX — Telegram Stars', description: 'Telegram Stars xarid qilish platformasi' };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="uz"><body>{children}<script src="https://telegram.org/js/telegram-web-app.js" async /></body></html>;
}
