import { describe, it, expect } from 'vitest';
import { toCsv } from './csv';

describe('toCsv', () => {
  it('quotes commas, quotes and newlines, and writes objects as JSON', () => {
    const csv = toCsv([{ a: 1, b: 'x,y' }, { a: null, b: 'say "hi"', c: { k: 1 } }]);
    expect(csv).toBe('a,b,c\r\n1,"x,y",\r\n,"say ""hi""","{""k"":1}"\r\n');
  });
  it('returns empty text for no rows', () => expect(toCsv([])).toBe(''));
});
