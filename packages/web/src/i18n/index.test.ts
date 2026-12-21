import { afterEach, describe, expect, it } from 'vitest';
import i18n, { LANGS, detectInitialLang, setLang } from './index';

afterEach(() => {
  localStorage.clear();
  void i18n.changeLanguage('en');
});

describe('i18n', () => {
  it('translates a key in each language', () => {
    void i18n.changeLanguage('en');
    expect(i18n.t('nav.dashboard')).toBe('Dashboard');
    void i18n.changeLanguage('zh');
    expect(i18n.t('nav.dashboard')).toBe('主控台');
    void i18n.changeLanguage('fr');
    expect(i18n.t('nav.dashboard')).toBe('Tableau de bord');
  });

  it('setLang changes language and persists to localStorage', () => {
    setLang('fr');
    expect(i18n.language).toBe('fr');
    expect(localStorage.getItem('autoreg.lang')).toBe('fr');
  });

  it('detectInitialLang prefers a saved choice', () => {
    localStorage.setItem('autoreg.lang', 'zh');
    expect(detectInitialLang()).toBe('zh');
  });

  it('interpolates values', () => {
    void i18n.changeLanguage('en');
    expect(i18n.t('ticker.minSuffix', { j: 3 })).toBe('± 3 min');
  });

  it('renders every key of every language as written, with its placeholders filled in', () => {
    // Walks the whole dictionaries rather than a hand-picked list, so an i18next upgrade
    // that changes lookup, plural handling or escaping cannot slip past unnoticed. The
    // `<&>` sample also proves that interpolated values are not HTML-escaped.
    const leaves = (node: object, prefix = ''): [string, string][] =>
      Object.entries(node).flatMap(([k, v]): [string, string][] =>
        typeof v === 'string' ? [[prefix + k, v]] : leaves(v as object, `${prefix}${k}.`),
      );
    const sample = (name: string) => (name === 'count' ? 3 : '<&>');

    for (const lng of LANGS) {
      void i18n.changeLanguage(lng);
      const entries = leaves(i18n.getResourceBundle(lng, 'translation') as object);
      expect(entries.length).toBeGreaterThan(100);
      for (const [key, text] of entries) {
        const names = [...text.matchAll(/{{\s*(\w+)\s*}}/g)].map((m) => m[1]);
        const vars = Object.fromEntries(names.map((n) => [n, sample(n)]));
        const expected = text.replace(/{{\s*(\w+)\s*}}/g, (_, n: string) => String(sample(n)));
        expect(i18n.t(key, vars), `${lng} → ${key}`).toBe(expected);
      }
    }
  });

  it('translates every keep-awake key in all three languages', () => {
    // The keep-awake switch must be explained identically well in zh/en/fr —
    // a missing key would silently fall back to English.
    const keys = [
      'settings.keepAwakeSection',
      'settings.keepAwake',
      'settings.keepAwakeAria',
      'settings.keepAwakeNoSleep',
      'settings.keepAwakeDisplayNote',
      'settings.keepAwakeLaptopNote',
      'settings.keepAwakeDesktopNote',
      'settings.keepAwakeExitNote',
      'settings.keepAwakeStatus',
      'settings.keepAwakeStatusActive',
      'settings.keepAwakeStatusBattery',
      'settings.keepAwakeStatusDisabled',
      'settings.keepAwakeStatusUnavailable',
      'settings.keepAwakeStatusKeeperFailed',
      'settings.keepAwakeStatusUnsupported',
      'settings.keepAwakeStatusPending',
      'settings.keepAwakeStatusStarting',
    ];
    for (const lng of LANGS) {
      void i18n.changeLanguage(lng);
      for (const key of keys) {
        const value = i18n.t(key);
        expect(value, `${lng} is missing ${key}`).not.toBe(key);
        expect(value.length).toBeGreaterThan(0);
      }
    }
  });

  // The operation-speed settings are user-facing copy: every language must
  // actually carry it (the `typeof en` dictionaries catch missing keys at
  // compile time; this catches empty or un-interpolated strings).
  it('carries the operation-speed settings copy in all three languages', () => {
    const keys = [
      'settings.pacingSection',
      'settings.opPause',
      'settings.opJitter',
      'settings.pacingHint',
      'settings.pacingRange',
    ];
    for (const lang of LANGS) {
      void i18n.changeLanguage(lang);
      for (const key of keys) {
        const value = i18n.t(key, { min: 250, max: 60000 });
        expect(value, `${lang} → ${key}`).not.toBe(key);
        expect(value, `${lang} → ${key}`).not.toContain('{{');
        expect(value.trim().length, `${lang} → ${key}`).toBeGreaterThan(0);
      }
    }
  });
});
