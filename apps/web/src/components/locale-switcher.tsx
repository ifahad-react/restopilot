'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Languages } from 'lucide-react';
import { LOCALE_COOKIE, type Locale } from '@/i18n/config';
import { useI18n } from '@/i18n/provider';

const LABELS: Record<Locale, string> = { ar: 'العربية', en: 'English' };

export function LocaleSwitcher() {
  const { locale } = useI18n();
  const pathname = usePathname();
  const target: Locale = locale === 'ar' ? 'en' : 'ar';
  const href = pathname.replace(/^\/(ar|en)(?=\/|$)/, `/${target}`);

  return (
    <Link
      href={href}
      lang={target}
      hrefLang={target}
      onClick={() => {
        document.cookie = `${LOCALE_COOKIE}=${target}; path=/; max-age=31536000; samesite=lax`;
      }}
      className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm text-muted-foreground hover:bg-accent hover:text-accent-foreground"
    >
      <Languages className="size-4" aria-hidden />
      {LABELS[target]}
    </Link>
  );
}
