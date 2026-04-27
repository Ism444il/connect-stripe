'use client';

import { useEffect, useMemo, useState } from 'react';
import TransactionsTable from '@/components/TransactionsTable';
import { api, type TransferRecord, type Platform } from '@/lib/api';

export default function TransactionsPage() {
  const [platforms, setPlatforms] = useState<Platform[]>([]);
  const [items, setItems] = useState<TransferRecord[]>([]);
  const [platformId, setPlatformId] = useState('');
  const [status, setStatus] = useState('');
  const [currency, setCurrency] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [min, setMin] = useState('');
  const [max, setMax] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    api.listPlatforms().then((r) => setPlatforms(r.items)).catch(() => {});
  }, []);

  const query = useMemo(() => {
    const q: Record<string, string> = {};
    if (platformId) q.platform_id = platformId;
    if (status) q.status = status;
    if (currency) q.currency = currency;
    if (start) q.start = start;
    if (end) q.end = end;
    if (min) q.min = min;
    if (max) q.max = max;
    return q;
  }, [platformId, status, currency, start, end, min, max]);

  useEffect(() => {
    let live = true;
    setLoading(true);
    api.transactions(query).then((r) => {
      if (live) setItems(r.items);
    }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [query]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Transactions</h1>
        <p className="text-sm text-slate-500">All payments and their auto-transfers across every platform.</p>
      </div>

      <div className="card p-4 grid grid-cols-2 md:grid-cols-7 gap-3">
        <label className="text-xs font-medium text-slate-600">Platform
          <select className="input mt-1" value={platformId} onChange={(e) => setPlatformId(e.target.value)}>
            <option value="">All</option>
            {platforms.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label className="text-xs font-medium text-slate-600">Status
          <select className="input mt-1" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Any</option>
            <option value="succeeded">Succeeded</option>
            <option value="failed">Failed</option>
            <option value="retrying">Retrying</option>
            <option value="pending">Pending</option>
            <option value="refunded">Refunded</option>
            <option value="partially_refunded">Partially refunded</option>
          </select>
        </label>
        <label className="text-xs font-medium text-slate-600">Currency
          <input className="input mt-1 uppercase" placeholder="USD" value={currency} onChange={(e) => setCurrency(e.target.value)} />
        </label>
        <label className="text-xs font-medium text-slate-600">From
          <input className="input mt-1" type="date" value={start} onChange={(e) => setStart(e.target.value)} />
        </label>
        <label className="text-xs font-medium text-slate-600">To
          <input className="input mt-1" type="date" value={end} onChange={(e) => setEnd(e.target.value)} />
        </label>
        <label className="text-xs font-medium text-slate-600">Min amount
          <input className="input mt-1" type="number" placeholder="0" value={min} onChange={(e) => setMin(e.target.value)} />
        </label>
        <label className="text-xs font-medium text-slate-600">Max amount
          <input className="input mt-1" type="number" placeholder="∞" value={max} onChange={(e) => setMax(e.target.value)} />
        </label>
      </div>

      {loading ? (
        <div className="card p-8 text-center text-sm text-slate-500">Loading…</div>
      ) : (
        <TransactionsTable items={items} platforms={platforms} />
      )}
    </div>
  );
}
