import { describe, it, expect } from 'vitest';
import { keyBytes } from './restpush';

describe('push key', () => {
  it('decodes base64url without padding', () => {
    expect([...keyBytes('AQID_-8')]).toEqual([1, 2, 3, 255, 239]);
  });
});
