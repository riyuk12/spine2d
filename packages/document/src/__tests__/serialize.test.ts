import { describe, it, expect } from 'vitest';
import { createDocument } from '../document.js';
import { documentToJSON, documentFromJSON, encodeValue, decodeValue } from '../serialize.js';

describe('serialize', () => {
  it('round-trips an empty document', () => {
    const doc = createDocument({ name: 'roundtrip' });
    const json = documentToJSON(doc);
    const restored = documentFromJSON(json);
    expect(restored).toEqual(doc);
  });

  it('preserves BigInt values', () => {
    const wrapped = { tag: 'bigint', value: 9007199254740993n };
    const decoded = decodeValue<typeof wrapped>(encodeValue(wrapped));
    expect(decoded.value).toBe(9007199254740993n);
    expect(typeof decoded.value).toBe('bigint');
  });

  it('preserves typed arrays', () => {
    const wrapped = { arr: new Float32Array([1, 2, 3, 4]) };
    const decoded = decodeValue<{ arr: Float32Array }>(encodeValue(wrapped));
    expect(decoded.arr).toBeInstanceOf(Float32Array);
    expect(Array.from(decoded.arr)).toEqual([1, 2, 3, 4]);
  });

  it('preserves ArrayBuffer', () => {
    const src = new Uint8Array([10, 20, 30]).buffer;
    const decoded = decodeValue<ArrayBuffer>(encodeValue(src));
    expect(decoded).toBeInstanceOf(ArrayBuffer);
    expect(Array.from(new Uint8Array(decoded))).toEqual([10, 20, 30]);
  });

  it('produces pretty JSON when requested', () => {
    const doc = createDocument();
    const compact = documentToJSON(doc);
    const pretty = documentToJSON(doc, true);
    expect(pretty.length).toBeGreaterThan(compact.length);
    expect(pretty).toContain('\n');
  });
});
