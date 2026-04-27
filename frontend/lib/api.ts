export type AccountSummary = {
  id: string;
  name: string;
  email: string | null;
  country: string | null;
  default_currency: string | null;
  charges_enabled: boolean;
  payouts_enabled: boolean;
  details_submitted: boolean;
  type: string | null;
};

export type Platform = {
  id: string;
  name: string;
  platform_account_id: string | null;
  connected_account_id: string;
  connected_account_slug: string | null;
  connected_account_name: string | null;
  commission_percent: number;
  refund_mode: 'reverse' | 'absorb';
  use_source_transaction: boolean;
  masked_secret_key: string;
  masked_webhook_secret: string;
  api_key: string;
  created_at: string;
};

export type PlatformDetail = {
  platform: Platform;
  public_url: string;
  webhook_url: string;
  checkout_url: string;
  accounts: {
    platform: AccountSummary | { error: string } | null;
    connected: AccountSummary | { error: string } | null;
  };
};

export type TransferRecord = {
  id: number;
  platform_id: string;
  payment_intent_id: string;
  charge_id?: string | null;
  transfer_id?: string | null;
  reversal_id?: string | null;
  amount: number;
  transferred_amount?: number | null;
  commission_amount?: number;
  currency: string;
  customer?: string | null;
  destination: string;
  status: 'pending' | 'retrying' | 'succeeded' | 'failed' | 'refunded' | 'partially_refunded';
  attempts: number;
  error?: string | null;
  manual?: number | boolean;
  created_at: string;
  updated_at: string;
};

export type StatsResponse = {
  today: Record<string, number>;
  month: Record<string, number>;
  transactions_count: number;
  failed_count: number;
  succeeded_count: number;
};

export type EventEntry = {
  id: number;
  platform_id: string | null;
  timestamp: string;
  level: 'info' | 'warn' | 'error' | 'success';
  message: string;
  meta?: Record<string, unknown>;
};

async function jsonFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    cache: 'no-store',
    credentials: 'include',
  });
  if (res.status === 401) throw new Error('Authentication required');
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) throw new Error(data?.error || `Request failed: ${res.status}`);
  return data as T;
}

export const api = {
  listPlatforms:   () => jsonFetch<{ items: Platform[] }>('/api/platforms'),
  getPlatform:     (id: string) => jsonFetch<PlatformDetail>(`/api/platforms/${id}`),
  validatePlatform:(secret_key: string, connected_account_id: string) =>
    jsonFetch<{ ok: boolean; platform: AccountSummary; connected: AccountSummary }>('/api/platforms/validate', {
      method: 'POST',
      body: JSON.stringify({ secret_key, connected_account_id }),
    }),
  createPlatform:  (body: {
    name: string;
    secret_key: string;
    webhook_secret: string;
    connected_account_id: string;
    connected_account_slug?: string;
    commission_percent?: number;
    refund_mode?: 'reverse' | 'absorb';
    use_source_transaction?: boolean;
  }) =>
    jsonFetch<{ ok: boolean; platform: Platform }>('/api/platforms', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updatePlatform:  (id: string, patch: Partial<Platform> & { secret_key?: string; webhook_secret?: string }) =>
    jsonFetch<{ ok: boolean; platform: Platform }>(`/api/platforms/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deletePlatform:  (id: string) =>
    jsonFetch<{ ok: boolean }>(`/api/platforms/${id}`, { method: 'DELETE' }),

  stats:           (platform_id?: string) =>
    jsonFetch<StatsResponse>(`/api/backend/stats${platform_id ? `?platform_id=${platform_id}` : ''}`),
  transactions:    (q?: Record<string, string>) => {
    const qs = q ? '?' + new URLSearchParams(q).toString() : '';
    return jsonFetch<{ items: TransferRecord[] }>(`/api/backend/transactions${qs}`);
  },
  events:          (limit = 50, platform_id?: string) => {
    const qs = new URLSearchParams({ limit: String(limit) });
    if (platform_id) qs.set('platform_id', platform_id);
    return jsonFetch<{ items: EventEntry[] }>(`/api/backend/events?${qs.toString()}`);
  },
  manualTransfer:  (body: { platform_id: string; amount: number; currency: string; destination?: string }) =>
    jsonFetch<{ ok: boolean; transfer: unknown }>('/api/backend/transfer', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
};

export function formatAmount(amount: number, currency: string): string {
  const zeroDecimals = new Set(['bif','clp','djf','gnf','jpy','kmf','krw','mga','pyg','rwf','ugx','vnd','vuv','xaf','xof','xpf']);
  const cur = (currency || 'usd').toLowerCase();
  const value = zeroDecimals.has(cur) ? amount : amount / 100;
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: cur.toUpperCase() }).format(value);
  } catch {
    return `${value.toFixed(2)} ${cur.toUpperCase()}`;
  }
}
