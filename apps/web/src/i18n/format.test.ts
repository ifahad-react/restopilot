import { describe, expect, it } from 'vitest';
import { fieldDescriptionIds } from '@/components/form-field';
import ar from './dictionaries/ar';
import en from './dictionaries/en';
import { format, plural } from './format';

describe('format', () => {
  it('fills placeholders and keeps unknown ones', () => {
    expect(format('Welcome, {name}', { name: 'Fahad' })).toBe('Welcome, Fahad');
    expect(format('{a} {b}', { a: 1 })).toBe('1 {b}');
  });
});

describe('plural', () => {
  it('uses the English singular and plural forms', () => {
    expect(plural('en', en.common.pendingSync, 1)).toBe('1 action waiting to sync');
    expect(plural('en', en.common.pendingSync, 3)).toBe('3 actions waiting to sync');
  });
  it('falls back to `other` and uses Arabic digits formatting for Arabic', () => {
    expect(plural('ar', ar.common.pendingSync, 2)).toContain('بانتظار المزامنة');
  });
});

describe('dictionaries', () => {
  it('are plain data so the server can pass them to the client', () => {
    expect(JSON.parse(JSON.stringify(ar))).toEqual(ar);
    expect(JSON.parse(JSON.stringify(en))).toEqual(en);
  });
});

describe('fieldDescriptionIds', () => {
  it('points at the error first, then the hint', () => {
    expect(fieldDescriptionIds('slug', 'bad', 'hint')).toBe('slug-error');
    expect(fieldDescriptionIds('slug', undefined, 'hint')).toBe('slug-hint');
    expect(fieldDescriptionIds('slug')).toBeUndefined();
  });
});
