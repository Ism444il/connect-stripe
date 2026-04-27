'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import StatsRow from '@/components/StatsRow';
import TransactionsTable from '@/components/TransactionsTable';
import ManualTransferPanel from '@/components/ManualTransferPanel';
import ActivityFeed from '@/components/ActivityFeed';
import {
  api, type StatsResponse, type TransferRecord, type PlatformDetail, type AccountSummary,
} from '@/lib/api';

export default function PlatformDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = params.id;

  const [detail, setDetail] = useState<PlatformDetail | null>(null);
  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [items, setItems] = useState<TransferRecord[]>([]);
  const [tab, setTab] = useState<'overview' | 'settings'>('overview');
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      const [d, s, tx] = await Promise.all([
        api.getPlatform(id),
        api.stats(id),
        api.transactions({ platform_id: id }),
      ]);
      setDetail(d); setStats(s); setItems(tx.items); setError(null);
    } catch (e: any) {
      setError(e?.message || 'Failed to load');
    }
  };

  useEffect(() => {
    load();
    const interval = setInterval(load, 8_000);
    return () => clearInterval(interval);
  }, [id]);

  if (error) return <div className="card p-6 text-sm text-red-600">{error}</div>;
  if (!detail) return <div className="text-sm text-slate-500">Loading…</div>;

  const p = detail.platform;
  const platformAcct = detail.accounts.platform;
  const connectedAcct = detail.accounts.connected;

  const webhookUrl = detail.webhook_url;
  const checkoutUrl = detail.checkout_url;

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <Link href="/platforms" className="text-xs text-slate-500 hover:underline">← All platforms</Link>
          <h1 className="text-2xl font-semibold text-slate-900 mt-1">{p.name}</h1>
          <p className="text-sm text-slate-500">
            {p.platform_account_id || '—'} → <span className="font-mono">{p.connected_account_id}</span>
            {p.connected_account_slug && <> · slug <code className="text-xs">{p.connected_account_slug}</code></>}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={async () => {
              if (!confirm(`Delete platform "${p.name}"? This will not delete Stripe records, only this app's data.`)) return;
              try { await api.deletePlatform(p.id); router.replace('/platforms'); }
              catch (e: any) { alert(e.message); }
            }}
            className="btn-danger"
          >
            Delete
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <AccountCard title="Platform account" a={platformAcct} />
        <AccountCard title="Connected account" a={connectedAcct} />
      </div>

      <div className="border-b border-slate-200 flex gap-4 text-sm">
        {(['overview', 'settings'] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)}
            className={`pb-2 font-medium ${tab === t ? 'text-brand-700 border-b-2 border-brand-600' : 'text-slate-500 hover:text-slate-700'}`}>
            {t === 'overview' ? 'Overview' : 'Settings & integration'}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="space-y-6">
          <StatsRow stats={stats} />
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-4">
              <h2 className="text-sm font-semibold text-slate-700 uppercase tracking-wide">Recent Transactions</h2>
              <TransactionsTable items={items} compact />
            </div>
            <div className="space-y-6">
              <ManualTransferPanel platform={p} />
              <ActivityFeed platformId={p.id} />
            </div>
          </div>
        </div>
      )}

      {tab === 'settings' && (
        <SettingsTab detail={detail} webhookUrl={webhookUrl} checkoutUrl={checkoutUrl} onSaved={load} />
      )}
    </div>
  );
}

function AccountCard({ title, a }: { title: string; a: AccountSummary | { error: string } | null }) {
  if (!a) return null;
  if ('error' in a) {
    return (
      <div className="card p-4 text-sm">
        <div className="text-xs uppercase font-medium text-slate-500">{title}</div>
        <div className="text-red-600 mt-1">{a.error}</div>
      </div>
    );
  }
  return (
    <div className="card p-4">
      <div className="text-xs uppercase font-medium text-slate-500">{title}</div>
      <div className="font-medium mt-1">{a.name}</div>
      <div className="text-xs text-slate-500 font-mono">{a.id}</div>
      <div className="mt-2 text-xs flex flex-wrap gap-1.5">
        <span className={`badge-${a.charges_enabled ? 'success' : 'warn'}`}>charges {a.charges_enabled ? 'on' : 'off'}</span>
        <span className={`badge-${a.payouts_enabled ? 'success' : 'warn'}`}>payouts {a.payouts_enabled ? 'on' : 'off'}</span>
        {a.country && <span className="badge-neutral">{a.country}</span>}
        {a.default_currency && <span className="badge-neutral">{a.default_currency.toUpperCase()}</span>}
      </div>
    </div>
  );
}

function SettingsTab({ detail, webhookUrl, checkoutUrl, onSaved }: {
  detail: PlatformDetail; webhookUrl: string; checkoutUrl: string; onSaved: () => void;
}) {
  const p = detail.platform;
  const [name, setName] = useState(p.name);
  const [slug, setSlug] = useState(p.connected_account_slug || '');
  const [commission, setCommission] = useState(String(p.commission_percent));
  const [refundMode, setRefundMode] = useState(p.refund_mode);
  const [useSourceTx, setUseSourceTx] = useState(p.use_source_transaction);
  const [secretKey, setSecretKey] = useState('');
  const [webhookSecret, setWebhookSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const save = async () => {
    setBusy(true); setMsg(null);
    try {
      const patch: any = {
        name, connected_account_slug: slug,
        commission_percent: Number(commission) || 0,
        refund_mode: refundMode,
        use_source_transaction: useSourceTx,
      };
      if (secretKey) patch.secret_key = secretKey;
      if (webhookSecret) patch.webhook_secret = webhookSecret;
      await api.updatePlatform(p.id, patch);
      setSecretKey(''); setWebhookSecret('');
      setMsg({ kind: 'ok', text: 'Saved' });
      onSaved();
    } catch (e: any) {
      setMsg({ kind: 'err', text: e?.message || 'Save failed' });
    } finally { setBusy(false); }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <div className="card p-6 space-y-4">
        <h3 className="font-semibold text-slate-900">General</h3>

        <label className="block text-sm">
          <span className="font-medium text-slate-700">Name</span>
          <input className="input mt-1" value={name} onChange={(e) => setName(e.target.value)} />
        </label>

        <label className="block text-sm">
          <span className="font-medium text-slate-700">Slug</span>
          <input className="input mt-1 font-mono" value={slug} onChange={(e) => setSlug(e.target.value)} />
        </label>

        <label className="block text-sm">
          <span className="font-medium text-slate-700">Commission %</span>
          <input className="input mt-1" type="number" step="0.1" min="0" max="100" value={commission} onChange={(e) => setCommission(e.target.value)} />
        </label>

        <label className="block text-sm">
          <span className="font-medium text-slate-700">Refund mode</span>
          <select className="input mt-1" value={refundMode} onChange={(e) => setRefundMode(e.target.value as any)}>
            <option value="reverse">Reverse transfer (pull funds back)</option>
            <option value="absorb">Absorb (platform takes the loss)</option>
          </select>
        </label>

        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={useSourceTx} onChange={(e) => setUseSourceTx(e.target.checked)} className="mt-0.5" />
          <span className="text-slate-700">Use <code>source_transaction</code> (recommended)</span>
        </label>

        <details className="text-sm">
          <summary className="cursor-pointer text-slate-700 font-medium">Rotate Stripe credentials</summary>
          <div className="mt-3 space-y-3">
            <label className="block">
              <span className="text-xs text-slate-600">New secret key (leave blank to keep)</span>
              <input className="input mt-1 font-mono" placeholder={p.masked_secret_key} value={secretKey} onChange={(e) => setSecretKey(e.target.value)} />
            </label>
            <label className="block">
              <span className="text-xs text-slate-600">New webhook secret (leave blank to keep)</span>
              <input className="input mt-1 font-mono" placeholder={p.masked_webhook_secret} value={webhookSecret} onChange={(e) => setWebhookSecret(e.target.value)} />
            </label>
          </div>
        </details>

        <div className="flex justify-end pt-2">
          <button className="btn-primary" onClick={save} disabled={busy}>
            {busy ? 'Saving…' : 'Save changes'}
          </button>
        </div>

        {msg && (
          <div className={`text-sm ${msg.kind === 'ok' ? 'text-emerald-600' : 'text-red-600'}`}>{msg.text}</div>
        )}
      </div>

      <div className="card p-6 space-y-4">
        <h3 className="font-semibold text-slate-900">Integration</h3>

        <Field label="Webhook URL" value={webhookUrl} hint="Configure this in Stripe Dashboard → Developers → Webhooks. Listen for payment_intent.succeeded, charge.succeeded, charge.refunded." />
        <Field label="API key (X-API-Key)" value={p.api_key} hint="Use this key from your storefront when calling /checkout/create-payment-intent." secret />
        <Field label="Connected account ID" value={p.connected_account_id} mono />
        {p.connected_account_slug && (
          <Field label="Connected account slug" value={p.connected_account_slug} mono />
        )}

        <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs space-y-2">
          <div className="font-semibold">Storefront example</div>
          <pre className="overflow-x-auto text-[11px] leading-relaxed">{`curl -X POST ${checkoutUrl} \\
  -H "X-API-Key: ${p.api_key}" \\
  -H "Content-Type: application/json" \\
  -d '{ "amount": 2500, "currency": "usd" }'`}</pre>
        </div>
      </div>
    </div>
  );
}

function Field({ label, value, hint, mono, secret }: {
  label: string; value: string; hint?: string; mono?: boolean; secret?: boolean;
}) {
  const [revealed, setRevealed] = useState(!secret);
  const display = secret && !revealed ? value.slice(0, 6) + '••••••••' + value.slice(-4) : value;
  return (
    <div>
      <div className="flex items-center justify-between">
        <label className="text-sm font-medium text-slate-700">{label}</label>
        <div className="flex gap-2 text-xs">
          {secret && (
            <button onClick={() => setRevealed((r) => !r)} className="text-slate-500 hover:text-slate-700">
              {revealed ? 'Hide' : 'Reveal'}
            </button>
          )}
          <button onClick={() => navigator.clipboard?.writeText(value)} className="text-brand-600 hover:underline">
            Copy
          </button>
        </div>
      </div>
      <div className={`mt-1 input bg-slate-50 ${mono || secret ? 'font-mono text-xs' : ''} break-all`}>{display}</div>
      {hint && <div className="text-xs text-slate-500 mt-1">{hint}</div>}
    </div>
  );
}
