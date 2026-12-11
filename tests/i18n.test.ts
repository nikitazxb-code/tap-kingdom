import { describe, expect, it } from 'vitest';
// @ts-expect-error — node-скрипт без типов
import { checkI18n } from '../scripts/i18n-check.mjs';

describe('i18n', () => {
  it('ru and en have the same non-empty keys', () => {
    expect(checkI18n()).toEqual([]);
  });
});
