'use client';

import { createContext, useContext, type ReactNode } from 'react';
import type { Locale } from './config';
import ar, { type Dictionary } from './dictionaries/ar';
import en from './dictionaries/en';

const dictionaries: Record<Locale, Dictionary> = { ar, en };

const I18nContext = createContext<{ locale: Locale; t: Dictionary } | null>(null);

export function I18nProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  return (
    <I18nContext.Provider value={{ locale, t: dictionaries[locale] }}>
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n() {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used inside <I18nProvider>');
  return ctx;
}
