'use client';

import { useQueryClient } from '@tanstack/react-query';
import { LogOut, UtensilsCrossed } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { LocaleSwitcher } from '@/components/locale-switcher';
import { OfflineBanner } from '@/components/offline-banner';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/i18n/provider';
import { signOut, useSession } from '@/lib/auth-client';
import { useWorkspace } from '@/stores/workspace';

/** Authenticated shell. The API enforces access; this guard only routes signed-out users to login. */
export function AppShell({ children }: { children: ReactNode }) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const queryClient = useQueryClient();
  const resetWorkspace = useWorkspace((s) => s.reset);
  const { data: session, isPending } = useSession();

  useEffect(() => {
    if (!isPending && !session) router.replace(`/${locale}/login`);
  }, [isPending, session, router, locale]);

  if (isPending || !session) {
    return (
      <div className="flex min-h-dvh items-center justify-center text-muted-foreground">
        {t.common.loading}
      </div>
    );
  }

  const onSignOut = async () => {
    await signOut();
    resetWorkspace();
    queryClient.clear();
    router.replace(`/${locale}/login`);
  };

  return (
    <div className="flex min-h-dvh flex-col">
      <OfflineBanner />
      <header className="sticky top-0 z-10 border-b bg-background/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-7xl items-center gap-3 px-4">
          <UtensilsCrossed className="size-5 text-primary" aria-hidden />
          <span className="font-semibold">{t.app.name}</span>
          <div className="ms-auto flex items-center gap-2">
            <span className="hidden text-sm text-muted-foreground sm:inline">
              {session.user.name}
            </span>
            <LocaleSwitcher />
            <Button
              variant="ghost"
              className="min-h-11 min-w-11 px-3"
              onClick={onSignOut}
              aria-label={t.common.signOut}
            >
              <LogOut className="rtl:-scale-x-100" aria-hidden />
              <span className="hidden sm:inline">{t.common.signOut}</span>
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6">{children}</main>
    </div>
  );
}
