import type { Metadata } from 'next';
import './globals.css';
import Header from '@/components/Header';

export const metadata: Metadata = {
  title: 'Stripe Connect Transfer Platform',
  description: 'Auto-transfer payments between two Stripe accounts',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen">
        <Header />
        <main className="mx-auto w-full max-w-7xl px-4 md:px-6 py-6">{children}</main>
      </body>
    </html>
  );
}
