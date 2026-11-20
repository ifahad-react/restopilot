/** Plural forms of one message, keyed by CLDR plural category. `other` is required. */
export type Plural = Partial<Record<Intl.LDMLPluralRule, string>> & { other: string };

/** Fills `{name}` placeholders. Dictionaries stay plain strings so the server can send only the active one. */
export function format(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in vars ? String(vars[key]) : match,
  );
}

/** Picks the plural form for `n` in `locale` and fills `{n}`. */
export function plural(locale: string, forms: Plural, n: number): string {
  const category = new Intl.PluralRules(locale).select(n);
  return format(forms[category] ?? forms.other, { n: n.toLocaleString(locale) });
}
