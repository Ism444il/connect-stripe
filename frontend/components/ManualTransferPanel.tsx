'use client';

import { useState } from 'react';
import { api, type Platform } from '@/lib/api';

const CURRENCIES = ['usd', 'eur', 'gbp', 'cad', 'aud', 'jpy', 'chf', 'sek', 'nok', 'dkk', 'pln', 'thb'];

export default function ManualTransferPanel({ platform }: { platform: Platform }) {
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState('usd');
  const [destination, setDestination] = useState(platform.connected_account_id);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; msg: string } | null>(null);

  const submit = async () => {
    setBusy(true); setFeedback(null);
    try {
      const amt = Math.round(Number(amount) * 100);
      if (!Number.isFinite(amt) || amt <= 0) throw new Error('Amount must be positive');
      await api.manualTransfer({
        platform_id: platform.id,
        amount: amt, currency,
        destination: destination || platform.connected_account_id,
      });
      setFeedback({ kind: 'ok', msg: 'Transfer created' });
      setAmount('');
      setConfirmed(false);
    } catch (e: any) {
      setFeedback({ kind: 'err', msg: e?.message || 'Failed' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card p-5 space-y-4">
      <div>
        <h3 className="text-base font-semibold text-slate-900">Manual Transfer</h3>
        <p className="text-xs text-slate-500 mt-0.5">
          Move funds from <span className="font-medium">{platform.name}</span>'s platform balance to a connected account.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3">
        <label className="text-xs font-medium text-slate-600">
          Amount
          <input
            className="input mt-1"
            type="number" step="0.01" min="0" placeholder="0.00"
            value={amount} onChange={(e) => setAmount(e.target.value)}
          />
        </label>

        <label className="text-xs font-medium text-slate-600">
          Currency
          <select className="input mt-1" value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {CURRENCIES.map((c) => <option key={c} value={c}>{c.toUpperCase()}</option>)}
          </select>
        </label>

        <label className="text-xs font-medium text-slate-600">
          Destination account
          <input
            className="input mt-1 font-mono text-xs"
            placeholder={platform.connected_account_id}
            value={destination} onChange={(e) => setDestination(e.target.value)}
          />
        </label>

        <label className="flex items-start gap-2 text-xs text-slate-600">
          <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-0.5" />
          <span>I confirm this transfer — funds will move immediately and cannot be undone.</span>
        </label>

        <button className="btn-primary" onClick={submit} disabled={!confirmed || busy || !amount}>
          {busy ? 'Processing…' : 'Create transfer'}
        </button>

        {feedback && (
          <div className={`text-xs ${feedback.kind === 'ok' ? 'text-emerald-600' : 'text-red-600'}`}>
            {feedback.msg}
          </div>
        )}
      </div>
    </div>
  );
}
