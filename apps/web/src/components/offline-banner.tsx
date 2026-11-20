'use client';

import { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';
import { plural } from '@/i18n/format';
import { useI18n } from '@/i18n/provider';
import { pendingCount } from '@/lib/offline/outbox';

export function OfflineBanner() {
  const { t, locale } = useI18n();
  const [online, setOnline] = useState(true);
  const [pending, setPending] = useState(0);

  useEffect(() => {
    const update = () => {
      setOnline(navigator.onLine);
      pendingCount().then(setPending, () => setPending(0));
    };
    update();
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    const timer = window.setInterval(update, 5_000);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
      window.clearInterval(timer);
    };
  }, []);

  if (online && pending === 0) return null;
  return (
    <div
      role="status"
      className="flex items-center justify-center gap-2 bg-amber-100 px-4 py-2 text-sm text-amber-900"
    >
      <WifiOff className="size-4" aria-hidden />
      <span>{online ? plural(locale, t.common.pendingSync, pending) : t.common.offline}</span>
    </div>
  );
}
