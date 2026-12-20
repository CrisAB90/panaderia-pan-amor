import { describe, expect, it } from 'vitest';
import { formatPairingCode, isValidPairingCode, normalizePairingCode, pairingCode } from '../src';

describe('códigos de vinculación', () => {
  it('genera códigos válidos y sin caracteres ambiguos', () => {
    for (let i = 0; i < 200; i++) {
      const c = pairingCode();
      expect(isValidPairingCode(c)).toBe(true);
      expect(c).not.toMatch(/[01OI]/);
    }
  });
  it('formatea y normaliza', () => {
    expect(formatPairingCode('ABCD2345')).toBe('ABCD-2345');
    expect(normalizePairingCode(' abcd-2345 ')).toBe('ABCD2345');
  });
});
