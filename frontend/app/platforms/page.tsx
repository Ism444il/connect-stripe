'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api, type Platform } from '@/lib/api';

export default function PlatformsPage() {
  const [items, setItems] = useState<Platform[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.listPlatforms().then((r) => setItems(r.items)).catch((e) => setError(e.message));
  }, []);

  if (error) return <div className="card p-6 text-sm text-red-600">{error}</div>;
  if (!items) return <div className="text-sm text-slate-500">Loading…</div>;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Platforms</h1>
          <p className="text-sm text-slate-500">Each platform pairs one Stripe platform account with one connected account.</p>
        </div>
        <Link href="/platforms/new" className="btn-primary">+ Add platform</Link>
      </div>

      {items.length === 0 ? (
        <div className="card p-10 text-center text-sm text-slate-500">
          No platforms yet. <Link href="/platforms/new" className="text-brand-600 underline">Add one</Link>.
        </div>
      ) : (
        <div className="card overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2.5 text-left font-medium">Name</th>
                <th className="px-4 py-2.5 text-left font-medium">Platform Acct</th>
                <th className="px-4 py-2.5 text-left font-medium">Connected Acct</th>
                <th className="px-4 py-2.5 text-left font-medium">Slug</th>
                <th className="px-4 py-2.5 text-right font-medium">Commission</th>
                <th className="px-4 py-2.5 text-left font-medium">Refund</th>
                <th className="px-4 py-2.5"></th>
              </tr>
            </thead>
            <tbody>
              {items.map((p) => (
                <tr key={p.id} className="border-t border-slate-100 hover:bg-slate-50/80">
                  <td className="px-4 py-2.5 font-medium text-slate-900">{p.name}</td>
                  <td className="px-4 py-2.5 font-mono text-xs text-slate-500">{p.platform_account_id || '—'}</td>
                  <td className="px-4 py-2.5 font-mono text-xs text-slate-500">{p.connected_account_id}</td>
                  <td className="px-4 py-2.5 text-xs text-slate-600">{p.connected_account_slug || '—'}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{p.commission_percent}%</td>
                  <td className="px-4 py-2.5 text-xs">
                    <span className={`badge-${p.refund_mode === 'reverse' ? 'success' : 'neutral'}`}>{p.refund_mode}</span>
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <Link href={`/platforms/${p.id}`} className="text-brand-600 text-sm hover:underline">Open →</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
