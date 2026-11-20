import 'server-only';
import type { Locale } from './config';
import type { Dictionary } from './dictionaries/ar';

const loaders: Record<Locale, () => Promise<Dictionary>> = {
  ar: () => import('./dictionaries/ar').then((m) => m.default),
  en: () => import('./dictionaries/en').then((m) => m.default),
};

export const getDictionary = (locale: Locale): Promise<Dictionary> => loaders[locale]();
