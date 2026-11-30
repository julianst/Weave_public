import { describe, expect, it } from 'vitest';
import { attachmentOf, b64u, CHUNK, rangeOf, checkOutboard, chunkCount, chunkMatches, chunkRange, chunkSize, decryptChunk, encryptChunk, encryptFile, fileKey, formatFileRef, leafOf, MAX_FILE, merkleRoot, packLeaves, parseFileRef } from '../src/index.ts';

const bytesOf = (n: number, seed = 1): Uint8Array => {
  const out = new Uint8Array(n);
  let x = seed;
  for (let i = 0; i < n; i++) out[i] = (x = (x * 1103515245 + 12345) >>> 0) >>> 24;
  return out;
};

describe('large files (blob v2)', () => {
  it('are cut into chunks that open one by one, and their leaves give the root', () => {
    const plain = bytesOf(CHUNK * 3 + 1000);
    const file = encryptFile(plain);
    expect(file.chunks).toHaveLength(4);
    const key = b64u.decode(file.key);
    const back = file.chunks.map((c, i) => decryptChunk(key, i, 4, c));
    expect(Buffer.concat(back)).toEqual(Buffer.from(plain));
    expect(chunkSize(plain.length, 3)).toBe(1000);
    expect(b64u.encode(merkleRoot(file.leaves))).toBe(file.root);
  });

  it('take the outboard only when it gives the root', () => {
    const file = encryptFile(bytesOf(CHUNK * 5));
    const packed = packLeaves(file.leaves);
    expect(checkOutboard(file.root, packed)).toHaveLength(5);
    const bad = packed.slice();
    bad[40] ^= 1;
    expect(checkOutboard(file.root, bad)).toBeUndefined();
    expect(checkOutboard(file.root, packed.slice(0, 32 * 4))).toBeUndefined();
    expect(checkOutboard(file.root, packed.slice(0, 33))).toBeUndefined();
  });

  it('turn away a chunk that was changed, swapped or taken from another file', () => {
    const file = encryptFile(bytesOf(CHUNK * 3, 7));
    const key = b64u.decode(file.key);
    expect(chunkMatches(file.leaves[1], file.chunks[1])).toBe(true);
    const changed = file.chunks[1].slice();
    changed[5] ^= 1;
    expect(chunkMatches(file.leaves[1], changed)).toBe(false);
    expect(chunkMatches(file.leaves[1], file.chunks[2])).toBe(false);
    // the key alone doesn't help: a chunk opens only at its own place in a file of its own length
    expect(() => decryptChunk(key, 1, 3, file.chunks[2])).toThrow();
    expect(() => decryptChunk(key, 1, 2, file.chunks[1])).toThrow();
    expect(() => decryptChunk(fileKey(), 1, 3, file.chunks[1])).toThrow();
  });

  it('make the same root whether made at once or chunk by chunk', () => {
    const plain = bytesOf(CHUNK * 2 + 5);
    const key = fileKey();
    const n = chunkCount(plain.length);
    const leaves = Array.from({ length: n }, (_, i) => leafOf(encryptChunk(key, i, n, plain.subarray(i * CHUNK, (i + 1) * CHUNK))));
    expect(b64u.encode(merkleRoot(leaves))).toBe(encryptFile(plain, key).root);
  });

  it('know which chunks a byte range lies in', () => {
    const size = CHUNK * 4 + 10;
    expect(chunkRange(0, 1, size)).toEqual({ first: 0, last: 0 });
    expect(chunkRange(CHUNK - 1, CHUNK, size)).toEqual({ first: 0, last: 1 });
    expect(chunkRange(CHUNK * 4, size - 1, size)).toEqual({ first: 4, last: 4 });
    expect(() => chunkRange(0, size, size)).toThrow();
    expect(() => chunkRange(5, 4, size)).toThrow();
  });

  it('an empty file is one empty chunk', () => {
    const file = encryptFile(new Uint8Array(0));
    expect(file.chunks).toHaveLength(1);
    expect(decryptChunk(b64u.decode(file.key), 0, 1, file.chunks[0])).toHaveLength(0);
  });

  it('give a player the range it asks for, at most so many bytes at once', () => {
    const size = 1000;
    expect(rangeOf(undefined, size, 300)).toEqual({ from: 0, to: 299 });
    expect(rangeOf('bytes=0-1', size, 300)).toEqual({ from: 0, to: 1 });
    expect(rangeOf('bytes=100-', size, 300)).toEqual({ from: 100, to: 399 });
    expect(rangeOf('bytes=900-5000', size, 300)).toEqual({ from: 900, to: 999 });
    expect(rangeOf('bytes=-10', size, 300)).toEqual({ from: 990, to: 999 });
    expect(rangeOf('bytes=1000-', size, 300)).toBeUndefined();
    expect(rangeOf('bytes=5-4', size, 300)).toBeUndefined();
    expect(rangeOf('bytes=0-1,5-6', size, 300)).toBeUndefined();
    expect(rangeOf('bytes=-', size, 300)).toBeUndefined();
  });

  it('are referred to as wfile:, and a chat attachment may be one up to 2 GB', () => {
    const file = encryptFile(bytesOf(100));
    const ref = formatFileRef({ root: file.root, key: file.key });
    expect(parseFileRef(ref)).toEqual({ root: file.root, key: file.key });
    expect(parseFileRef(`wblob:${file.root}.${file.key}`)).toBeUndefined();
    expect(attachmentOf({ file: { ref, name: 'launch.mp4', size: 300 * 1024 * 1024, type: 'video/mp4' } })?.size).toBe(300 * 1024 * 1024);
    expect(attachmentOf({ file: { ref, name: 'big.mp4', size: MAX_FILE + 1, type: 'video/mp4' } })).toBeUndefined();
    // a blob stays at most 2 MB
    expect(attachmentOf({ file: { ref: `wblob:${file.root}.${file.key}`, name: 'x.mp4', size: 3 * 1024 * 1024, type: 'video/mp4' } })).toBeUndefined();
  });
});
