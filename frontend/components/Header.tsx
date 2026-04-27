'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api, type Platform } from '@/lib/api';

const tabs = [
  { href: '/', label: 'Overview' },
  { href: '/platforms', label: 'Platforms' },
  { href: '/transactions', label: 'Transactions' },
];

export default function Header() {
  const pathname = usePathname();
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        const r = await api.listPlatforms();
        if (live) setCount(r.items.length);
      } catch {
        if (live) setCount(null);
      }
    };
    load();
    const interval = setInterval(load, 30_000);
    return () => { live = false; clearInterval(interval); };
  }, [pathname]);

  return (
    <header className="border-b border-slate-200 bg-white/90 backdrop-blur sticky top-0 z-20">
      <div className="mx-auto w-full max-w-7xl px-4 md:px-6">
        <div className="flex h-14 items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-2 font-semibold">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-brand-600 text-white text-xs font-bold">SC</span>
            <span>Stripe Connect Transfer</span>
          </Link>

          <nav className="hidden md:flex items-center gap-1">
            {tabs.map((t) => {
              const active = t.href === '/'
                ? pathname === '/'
                : pathname?.startsWith(t.href);
              return (
                <Link
                  key={t.href}
                  href={t.href}
                  className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                    active ? 'bg-brand-50 text-brand-700' : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                  }`}
                >
                  {t.label}
                </Link>
              );
            })}
          </nav>

          <div className="text-xs text-slate-500">
            {count == null ? '—' : `${count} platform${count === 1 ? '' : 's'}`}
          </div>
        </div>
        <nav className="flex md:hidden items-center gap-1 pb-2">
          {tabs.map((t) => {
            const active = t.href === '/' ? pathname === '/' : pathname?.startsWith(t.href);
            return (
              <Link
                key={t.href}
                href={t.href}
                className={`px-3 py-1.5 rounded-md text-sm font-medium ${
                  active ? 'bg-brand-50 text-brand-700' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {t.label}
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
