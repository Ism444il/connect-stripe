'use client';

import { useEffect, useRef, useState } from 'react';
import { api, type EventEntry } from '@/lib/api';

const LEVEL_STYLES: Record<EventEntry['level'], string> = {
  info: 'text-slate-600 bg-slate-100 border-slate-200',
  success: 'text-emerald-700 bg-emerald-50 border-emerald-200',
  warn: 'text-amber-700 bg-amber-50 border-amber-200',
  error: 'text-red-700 bg-red-50 border-red-200',
};

export default function ActivityFeed({ platformId }: { platformId?: string }) {
  const [events, setEvents] = useState<EventEntry[]>([]);
  const esRef = useRef<EventSource | null>(null);

  useEffect(() => {
    let cancelled = false;

    api.events(50, platformId).then((r) => {
      if (!cancelled) setEvents(r.items);
    }).catch(() => {});

    try {
      const url = platformId ? `/api/stream?platform_id=${platformId}` : '/api/stream';
      const es = new EventSource(url);
      esRef.current = es;
      es.onmessage = (msg) => {
        try {
          const parsed = JSON.parse(msg.data);
          if (parsed.type === 'event') {
            const ev = parsed.data as EventEntry;
            if (platformId && ev.platform_id && ev.platform_id !== platformId) return;
            setEvents((prev) => [ev, ...prev].slice(0, 100));
          }
        } catch {}
      };
      es.onerror = () => { es.close(); };
    } catch {}

    return () => {
      cancelled = true;
      esRef.current?.close();
    };
  }, [platformId]);

  return (
    <div className="card p-0 overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200">
        <div>
          <h3 className="text-base font-semibold text-slate-900">Activity Feed</h3>
          <p className="text-xs text-slate-500">
            {platformId ? 'Events for this platform' : 'Real-time webhook events (all platforms)'}
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
          <span className="dot dot-green animate-pulse" /> Live
        </span>
      </div>
      <div className="max-h-[380px] overflow-y-auto divide-y divide-slate-100">
        {events.length === 0 && (
          <div className="p-6 text-center text-sm text-slate-500">Waiting for events…</div>
        )}
        {events.map((e) => (
          <div key={e.id} className="px-4 py-2.5 flex items-start gap-3">
            <span className={`text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded border font-medium ${LEVEL_STYLES[e.level]}`}>
              {e.level}
            </span>
            <div className="flex-1 min-w-0">
              <div className="text-sm text-slate-800 truncate">{e.message}</div>
              <div className="text-[11px] text-slate-400">{new Date(e.timestamp).toLocaleString()}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
