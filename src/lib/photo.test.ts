import { describe, it, expect } from 'vitest';
import { crc32, zip } from './photo';

describe('photo zip', () => {
  it('crc32 check value', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });
  it('zip has one local header per file and an end record', async () => {
    const z = new Uint8Array(await zip([{ name: 'a.jpg', data: new Uint8Array([1, 2, 3]) }, { name: 'b.jpg', data: new Uint8Array([4]) }]).arrayBuffer());
    const dv = new DataView(z.buffer);
    expect(dv.getUint32(0, true)).toBe(0x04034b50);
    expect(dv.getUint32(z.length - 22, true)).toBe(0x06054b50);
    expect(dv.getUint16(z.length - 22 + 10, true)).toBe(2);
  });
});
