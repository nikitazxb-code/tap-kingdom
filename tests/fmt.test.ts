import { describe, expect, it, vi } from 'vitest';

vi.stubGlobal('document', { documentElement: {} });
const { fmt, setLang } = await import('../src/i18n/i18n');

describe('fmt', () => {
  it('abbreviates and carries rounding into the next suffix', () => {
    setLang('en');
    expect(fmt(5)).toBe('5');
    expect(fmt(2.5)).toBe('2.5');
    expect(fmt(1234)).toBe('1.23K');
    expect(fmt(999_960)).toBe('1M');
    expect(fmt(2.5e12)).toBe('2.5T');
    setLang('ru');
    expect(fmt(999_960)).toBe('1 млн');
  });
});
