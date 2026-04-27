'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import StatsRow from '@/components/StatsRow';
import TransactionsTable from '@/components/TransactionsTable';
import ActivityFeed from '@/components/ActivityFeed';
import {
  api, type StatsResponse, type TransferRecord, type Platform,
} from '@/lib/api';

export default function OverviewPage() {
  const [platforms, setPlatforms] = useState<Platform[] | null>(null);
  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [items, setItems] = useState<TransferRecord[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      const [p, s, tx] = await Promise.all([
        api.listPlatforms(), api.stats(), api.transactions(),
      ]);
      setPlatforms(p.items); setStats(s); setItems(tx.items);
      setError(null);
    } catch (e: any) {
      setError(e?.message || 'Failed to load');
    }
  };

  useEffect(() => {
    load();
    const interval = setInterval(load, 8_000);
    return () => clearInterval(interval);
  }, []);

  if (error) return <div className="card p-6 text-sm text-red-600">{error}</div>;
  if (!platforms) return <div className="text-sm text-slate-500">Loading…</div>;

  if (platforms.length === 0) {
    return (
      <div className="card p-10 text-center space-y-4">
        <h1 className="text-xl font-semibold text-slate-900">No platforms yet</h1>
        <p className="text-sm text-slate-500 max-w-md mx-auto">
          Add your first Stripe platform account to start receiving payments and auto-transferring them to a connected account.
        </p>
        <Link href="/platforms/new" className="btn-primary inline-block">Add platform</Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Overview</h1>
          <p className="text-sm text-slate-500">Aggregate activity across all platforms.</p>
        </div>
        <Link href="/platforms/new" className="btn-primary">+ Add platform</Link>
      </div>

      <StatsRow stats={stats} />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {platforms.map((p) => (
          <Link key={p.id} href={`/platforms/${p.id}`} className="card p-4 hover:shadow-md transition-shadow">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="font-semibold text-slate-900 truncate">{p.name}</div>
                <div className="text-xs text-slate-500 truncate">→ {p.connected_account_name || p.connected_account_id}</div>
              </div>
              <span className="text-[10px] uppercase font-medium bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded">
                {p.commission_percent}% fee
              </span>
            </div>
            <div className="mt-3 flex items-center gap-2 text-xs text-slate-500">
              <span className="font-mono truncate">{p.connected_account_id}</span>
            </div>
          </Link>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-4">
          <h2 className="text-sm font-semibold text-slate-700 uppercase tracking-wide">Recent Transactions</h2>
          <TransactionsTable items={items} compact platforms={platforms} />
        </div>
        <ActivityFeed />
      </div>
    </div>
  );
}
