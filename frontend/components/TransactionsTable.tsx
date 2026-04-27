'use client';

import { formatAmount, type TransferRecord, type Platform } from '@/lib/api';

function StatusBadge({ status }: { status: TransferRecord['status'] }) {
  const map: Record<TransferRecord['status'], string> = {
    succeeded: 'badge-success',
    failed: 'badge-danger',
    retrying: 'badge-warn',
    pending: 'badge-neutral',
    refunded: 'badge-warn',
    partially_refunded: 'badge-warn',
  };
  const labels: Partial<Record<TransferRecord['status'], string>> = {
    partially_refunded: 'partial refund',
  };
  return <span className={map[status] || 'badge-neutral'}>{labels[status] || status}</span>;
}

export default function TransactionsTable({
  items, compact = false, platforms,
}: {
  items: TransferRecord[];
  compact?: boolean;
  platforms?: Platform[];
}) {
  if (!items.length) {
    return (
      <div className="card p-8 text-center text-sm text-slate-500">
        No transactions yet. Waiting for the first <code className="font-mono">payment_intent.succeeded</code> event.
      </div>
    );
  }

  const platformName = (id: string) =>
    platforms?.find((p) => p.id === id)?.name || id;

  return (
    <div className="card overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-2.5 text-left font-medium">Date / Time</th>
              {platforms && <th className="px-4 py-2.5 text-left font-medium">Platform</th>}
              <th className="px-4 py-2.5 text-left font-medium">Customer</th>
              <th className="px-4 py-2.5 text-right font-medium">Amount</th>
              <th className="px-4 py-2.5 text-right font-medium">Transferred</th>
              <th className="px-4 py-2.5 text-left font-medium">Cur</th>
              <th className="px-4 py-2.5 text-left font-medium">Status</th>
              <th className="px-4 py-2.5 text-left font-medium">Payment ID</th>
              <th className="px-4 py-2.5 text-left font-medium">Transfer ID</th>
            </tr>
          </thead>
          <tbody>
            {(compact ? items.slice(0, 8) : items).map((t) => (
              <tr key={`${t.platform_id}_${t.payment_intent_id}`} className="border-t border-slate-100 hover:bg-slate-50/80">
                <td className="px-4 py-2.5 text-slate-700 whitespace-nowrap">
                  {t.created_at ? new Date(t.created_at).toLocaleString() : '—'}
                </td>
                {platforms && (
                  <td className="px-4 py-2.5 text-slate-600 max-w-[10rem] truncate">{platformName(t.platform_id)}</td>
                )}
                <td className="px-4 py-2.5 text-slate-600 max-w-[12rem] truncate">
                  {t.customer || (t.manual ? 'Manual' : '—')}
                </td>
                <td className="px-4 py-2.5 text-right font-medium tabular-nums">
                  {formatAmount(t.amount, t.currency)}
                </td>
                <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">
                  {t.transferred_amount != null ? formatAmount(t.transferred_amount, t.currency) : '—'}
                </td>
                <td className="px-4 py-2.5 text-slate-600 uppercase text-xs">{t.currency}</td>
                <td className="px-4 py-2.5"><StatusBadge status={t.status} /></td>
                <td className="px-4 py-2.5 font-mono text-xs text-slate-500">{t.payment_intent_id}</td>
                <td className="px-4 py-2.5 font-mono text-xs text-slate-500">{t.transfer_id || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
