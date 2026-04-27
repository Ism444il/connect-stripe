'use client';

import { formatAmount, type StatsResponse } from '@/lib/api';

export default function StatsRow({ stats }: { stats: StatsResponse | null }) {
  const today = stats?.today || {};
  const month = stats?.month || {};

  const fmtMulti = (totals: Record<string, number>) => {
    const entries = Object.entries(totals);
    if (entries.length === 0) return '—';
    return entries.map(([cur, amt]) => formatAmount(amt, cur)).join(' · ');
  };

  const cards = [
    { label: 'Transferred Today', value: fmtMulti(today), accent: 'text-brand-600' },
    { label: 'Transferred This Month', value: fmtMulti(month), accent: 'text-emerald-600' },
    { label: 'Transactions', value: stats ? String(stats.transactions_count) : '—', accent: 'text-slate-900' },
    { label: 'Failed Transfers', value: stats ? String(stats.failed_count) : '—', accent: (stats?.failed_count ?? 0) > 0 ? 'text-red-600' : 'text-slate-900' },
  ];

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
      {cards.map((c) => (
        <div key={c.label} className="card p-4">
          <div className="text-xs font-medium text-slate-500 uppercase tracking-wide">{c.label}</div>
          <div className={`mt-1 text-xl font-semibold ${c.accent}`}>{c.value}</div>
        </div>
      ))}
    </div>
  );
}
