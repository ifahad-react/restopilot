'use client';

import { useQuery } from '@tanstack/react-query';
import { Building2, MapPin, Store } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useI18n } from '@/i18n/provider';
import { api } from '@/lib/api';
import { localized, type Branch, type MeResponse } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useWorkspace } from '@/stores/workspace';

export function Dashboard() {
  const { t, locale } = useI18n();
  const router = useRouter();
  const { tenantId, branchId, setTenant, setBranch } = useWorkspace();

  const me = useQuery({
    queryKey: ['me'],
    queryFn: () => api<MeResponse>('/me', { scoped: false }),
  });
  const tenants = me.data?.tenants;
  const activeTenant = tenants?.find((x) => x.id === tenantId);

  // Pick a tenant: keep the stored one if still valid, else the first; none → onboarding.
  useEffect(() => {
    if (!tenants) return;
    if (tenants.length === 0) router.replace(`/${locale}/onboarding`);
    else if (!activeTenant) setTenant(tenants[0]!.id);
  }, [tenants, activeTenant, setTenant, router, locale]);

  const branches = useQuery({
    queryKey: ['branches', tenantId],
    queryFn: () => api<Branch[]>('/branches'),
    enabled: !!activeTenant,
  });

  if (me.isPending || !activeTenant) {
    return <p className="text-muted-foreground">{t.common.loading}</p>;
  }

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">{t.dashboard.welcome(me.data!.user.name)}</h1>
          <p className="text-muted-foreground">{t.dashboard.title}</p>
        </div>
        {tenants && tenants.length > 1 ? (
          <label className="grid gap-1 text-sm">
            <span className="text-muted-foreground">{t.dashboard.business}</span>
            <select
              className="h-10 rounded-md border bg-background px-3"
              value={tenantId ?? ''}
              onChange={(e) => setTenant(e.target.value)}
            >
              {tenants.map((x) => (
                <option key={x.id} value={x.id}>
                  {localized(locale, x.nameAr, x.nameEn)}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>

      <Card>
        <CardHeader className="flex-row items-center gap-3">
          <Building2 className="size-5 text-primary" aria-hidden />
          <div>
            <CardTitle>{localized(locale, activeTenant.nameAr, activeTenant.nameEn)}</CardTitle>
            <CardDescription dir="ltr" className="text-start">
              {activeTenant.slug}
              {activeTenant.isOwner ? ` · ${t.dashboard.owner}` : ''}
            </CardDescription>
          </div>
        </CardHeader>
      </Card>

      <section className="grid gap-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">{t.dashboard.branches}</h2>
          <button
            type="button"
            onClick={() => setBranch(null)}
            className={cn(
              'text-sm text-muted-foreground hover:text-foreground',
              !branchId && 'font-semibold text-foreground',
            )}
          >
            {t.dashboard.allBranches}
          </button>
        </div>
        {branches.isPending ? (
          <p className="text-muted-foreground">{t.common.loading}</p>
        ) : branches.data?.length ? (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {branches.data.map((b) => (
              <li key={b.id}>
                <button
                  type="button"
                  onClick={() => setBranch(b.id)}
                  aria-pressed={branchId === b.id}
                  className={cn(
                    'flex w-full items-start gap-3 rounded-xl border bg-card p-4 text-start shadow-sm transition hover:border-primary',
                    branchId === b.id && 'border-primary ring-2 ring-primary/20',
                  )}
                >
                  <Store className="mt-0.5 size-5 text-primary" aria-hidden />
                  <span className="grid gap-1">
                    <span className="font-medium">{localized(locale, b.nameAr, b.nameEn)}</span>
                    <span className="flex items-center gap-1 text-xs text-muted-foreground">
                      <span dir="ltr">{b.code}</span>
                      {b.city ? (
                        <>
                          <MapPin className="size-3" aria-hidden /> {b.city}
                        </>
                      ) : null}
                      <span>· {b.isActive ? t.dashboard.active : t.dashboard.inactive}</span>
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <Card>
            <CardContent className="text-muted-foreground">{t.dashboard.noBranches}</CardContent>
          </Card>
        )}
      </section>
    </div>
  );
}
