'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { api, type AccountSummary } from '@/lib/api';

export default function NewPlatformPage() {
  const router = useRouter();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [secretKey, setSecretKey] = useState('');
  const [connectedAccountId, setConnectedAccountId] = useState('');
  const [webhookSecret, setWebhookSecret] = useState('');
  const [slug, setSlug] = useState('');
  const [commission, setCommission] = useState('0');
  const [refundMode, setRefundMode] = useState<'reverse' | 'absorb'>('reverse');
  const [useSourceTx, setUseSourceTx] = useState(true);

  const [validated, setValidated] = useState<{ platform: AccountSummary; connected: AccountSummary } | null>(null);

  const validate = async () => {
    setBusy(true); setError(null);
    try {
      const r = await api.validatePlatform(secretKey, connectedAccountId);
      setValidated({ platform: r.platform, connected: r.connected });
      if (!slug && r.connected.name) {
        setSlug(r.connected.name.toLowerCase().replace(/[^a-z0-9-_]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, ''));
      }
      setStep(2);
    } catch (e: any) {
      setError(e?.message || 'Validation failed');
    } finally { setBusy(false); }
  };

  const create = async () => {
    setBusy(true); setError(null);
    try {
      const r = await api.createPlatform({
        name,
        secret_key: secretKey,
        webhook_secret: webhookSecret,
        connected_account_id: connectedAccountId,
        connected_account_slug: slug || undefined,
        commission_percent: Number(commission) || 0,
        refund_mode: refundMode,
        use_source_transaction: useSourceTx,
      });
      router.replace(`/platforms/${r.platform.id}`);
    } catch (e: any) {
      setError(e?.message || 'Create failed');
    } finally { setBusy(false); }
  };

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold text-slate-900">Add platform</h1>
        <Link href="/platforms" className="text-sm text-slate-500 hover:underline">← Back</Link>
      </div>

      <div className="flex items-center gap-3 text-xs">
        {[1, 2, 3].map((n) => (
          <div key={n} className={`flex items-center gap-1.5 ${step >= n ? 'text-brand-700' : 'text-slate-400'}`}>
            <span className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[10px] ${step >= n ? 'bg-brand-600 text-white' : 'bg-slate-200'}`}>{n}</span>
            <span>{n === 1 ? 'Stripe keys' : n === 2 ? 'Confirm' : 'Settings'}</span>
          </div>
        ))}
      </div>

      {step === 1 && (
        <div className="card p-6 space-y-4">
          <label className="block text-sm">
            <span className="font-medium text-slate-700">Display name</span>
            <input className="input mt-1" placeholder="e.g. Acme Storefront" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="block text-sm">
            <span className="font-medium text-slate-700">Platform secret key</span>
            <input className="input mt-1 font-mono" placeholder="sk_live_... or sk_test_..." value={secretKey} onChange={(e) => setSecretKey(e.target.value)} />
            <span className="text-xs text-slate-500">Stored locally on this server. Stripe → Developers → API keys.</span>
          </label>
          <label className="block text-sm">
            <span className="font-medium text-slate-700">Connected account ID</span>
            <input className="input mt-1 font-mono" placeholder="acct_..." value={connectedAccountId} onChange={(e) => setConnectedAccountId(e.target.value)} />
            <span className="text-xs text-slate-500">The Stripe Connect account that will receive transferred funds.</span>
          </label>

          {error && <div className="text-sm text-red-600">{error}</div>}

          <div className="flex justify-end">
            <button className="btn-primary" disabled={busy || !name || !secretKey || !connectedAccountId} onClick={validate}>
              {busy ? 'Validating…' : 'Validate with Stripe →'}
            </button>
          </div>
        </div>
      )}

      {step === 2 && validated && (
        <div className="card p-6 space-y-4">
          <h3 className="font-semibold text-slate-900">Confirm accounts</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <AccountCard title="Platform account" a={validated.platform} />
            <AccountCard title="Connected account" a={validated.connected} />
          </div>

          <label className="block text-sm pt-2">
            <span className="font-medium text-slate-700">Webhook signing secret</span>
            <input className="input mt-1 font-mono" placeholder="whsec_..." value={webhookSecret} onChange={(e) => setWebhookSecret(e.target.value)} />
            <span className="text-xs text-slate-500">
              Create a webhook in Stripe Dashboard → Developers → Webhooks. After saving, you'll see the signing secret.
            </span>
          </label>

          {error && <div className="text-sm text-red-600">{error}</div>}

          <div className="flex justify-between pt-2">
            <button className="btn-secondary" onClick={() => setStep(1)} disabled={busy}>← Back</button>
            <button className="btn-primary" disabled={busy || !webhookSecret} onClick={() => setStep(3)}>
              Next: settings →
            </button>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="card p-6 space-y-4">
          <h3 className="font-semibold text-slate-900">Transfer settings</h3>

          <label className="block text-sm">
            <span className="font-medium text-slate-700">Friendly slug (optional)</span>
            <input className="input mt-1 font-mono" placeholder="acme-shop" value={slug} onChange={(e) => setSlug(e.target.value)} />
            <span className="text-xs text-slate-500">Lets storefronts pass <code>connected_account: "acme-shop"</code> instead of the acct_ id.</span>
          </label>

          <label className="block text-sm">
            <span className="font-medium text-slate-700">Commission %</span>
            <input className="input mt-1" type="number" step="0.1" min="0" max="100" value={commission} onChange={(e) => setCommission(e.target.value)} />
            <span className="text-xs text-slate-500">Percentage retained on the platform balance from each transfer.</span>
          </label>

          <label className="block text-sm">
            <span className="font-medium text-slate-700">Refund mode</span>
            <select className="input mt-1" value={refundMode} onChange={(e) => setRefundMode(e.target.value as any)}>
              <option value="reverse">Reverse transfer (pull funds back from connected account)</option>
              <option value="absorb">Absorb (platform absorbs the refund — connected account keeps funds)</option>
            </select>
          </label>

          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={useSourceTx} onChange={(e) => setUseSourceTx(e.target.checked)} className="mt-0.5" />
            <span>
              <span className="font-medium text-slate-700">Use <code>source_transaction</code></span>
              <span className="block text-xs text-slate-500">
                Recommended. Transfers reference the original charge so funds move as soon as it clears, bypassing the platform's pending balance hold.
              </span>
            </span>
          </label>

          {error && <div className="text-sm text-red-600">{error}</div>}

          <div className="flex justify-between pt-2">
            <button className="btn-secondary" onClick={() => setStep(2)} disabled={busy}>← Back</button>
            <button className="btn-primary" onClick={create} disabled={busy}>
              {busy ? 'Creating…' : 'Create platform'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function AccountCard({ title, a }: { title: string; a: AccountSummary }) {
  return (
    <div className="rounded-lg border border-slate-200 p-3 text-sm">
      <div className="text-xs uppercase font-medium text-slate-500">{title}</div>
      <div className="font-medium mt-1">{a.name}</div>
      <div className="text-xs text-slate-500 font-mono">{a.id}</div>
      <div className="mt-2 text-xs flex flex-wrap gap-1.5">
        <span className={`badge-${a.charges_enabled ? 'success' : 'warn'}`}>charges {a.charges_enabled ? 'on' : 'off'}</span>
        <span className={`badge-${a.payouts_enabled ? 'success' : 'warn'}`}>payouts {a.payouts_enabled ? 'on' : 'off'}</span>
        {a.country && <span className="badge-neutral">{a.country}</span>}
      </div>
    </div>
  );
}
