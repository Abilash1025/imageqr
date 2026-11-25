import { concatUint8, crc32Hex, splitBytes } from './binary.util';

describe('binary.util', () => {
  it('splits bytes on boundaries', () => {
    const data = new Uint8Array([1, 2, 3, 4, 5]);
    const chunks = splitBytes(data, 2);
    expect(chunks.length).toBe(3);
    expect(Array.from(chunks[0])).toEqual([1, 2]);
    expect(Array.from(chunks[1])).toEqual([3, 4]);
    expect(Array.from(chunks[2])).toEqual([5]);
  });

  it('rejects invalid chunk size', () => {
    expect(() => splitBytes(new Uint8Array([1]), 0)).toThrow();
  });

  it('concatenates parts', () => {
    const out = concatUint8([new Uint8Array([1, 2]), new Uint8Array([3])]);
    expect(Array.from(out)).toEqual([1, 2, 3]);
  });

  it('computes stable crc32', () => {
    expect(crc32Hex(new Uint8Array([1, 2, 3]))).toBe(crc32Hex(new Uint8Array([1, 2, 3])));
  });
});
