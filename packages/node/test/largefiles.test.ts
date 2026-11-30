import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { CHUNK, createIdentity, parseFileRef, Replica, type SigningIdentity } from '@weave/core';
import { duplexPair, PeerSession2, type FilePeer, type FileSource, type HeldSpace } from '@weave/net';
import { LargeFiles } from '../src/largefiles.ts';

/*
 * Large files (blob v2): made here in chunks, read from elsewhere by range, each chunk checked against the file's
 * Merkle tree, on a lane of their own that lets sync through.
 */

/** Large buffers compared by their hash: comparing them byte by byte in expect takes seconds. */
const hex = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const dir = () => mkdtempSync(join(tmpdir(), 'weave-files-'));
const KEY = randomBytes(32);

interface Node {
  replica: Replica;
  me: SigningIdentity;
  files: FileSource;
  spaces: HeldSpace[];
}
const node = (files: FileSource): Node => ({ replica: new Replica(), me: createIdentity(), files, spaces: [{ space: 'group:g', keys: [KEY] }] });

function connect(a: Node, b: Node): () => void {
  const [sa, sb] = duplexPair();
  const left = new PeerSession2(a.replica, sa, { access: { spaces: () => a.spaces }, files: a.files });
  const right = new PeerSession2(b.replica, sb, { access: { spaces: () => b.spaces }, files: b.files });
  return () => (left.close(), right.close());
}

function make(files: LargeFiles, bytes: Uint8Array, type = 'video/mp4'): { ref: string; root: string } {
  const id = files.begin(bytes.length, type);
  // in uneven pieces, as a browser reads a file
  for (let at = 0; at < bytes.length; at += 700_001) files.append(id, bytes.subarray(at, Math.min(bytes.length, at + 700_001)));
  return files.end(id);
}

describe('large files', () => {
  it('are made in chunks and read back by any range, here and from a peer', async () => {
    const a = new LargeFiles(dir()), b = new LargeFiles(dir());
    const bytes = new Uint8Array(randomBytes(CHUNK * 9 + 12345));
    const { ref, root } = make(a, bytes);
    expect(parseFileRef(ref)?.root).toBe(root);
    expect(a.held(root)).toEqual({ chunks: 10, have: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] });
    expect(hex(await a.read(ref, bytes.length, 0, bytes.length - 1))).toBe(hex(bytes));

    const close = connect(node(a), node(b));
    for (const [from, to] of [[0, 1], [CHUNK - 3, CHUNK + 3], [CHUNK * 9, bytes.length - 1], [5_000_00, 1_900_000], [0, bytes.length - 1]]) {
      expect(hex(await b.read(ref, bytes.length, from, to))).toBe(hex(bytes.subarray(from, to + 1)));
    }
    close();
    a.close();
    b.close();
  });

  it('reads only what it needs and a little ahead, not the whole file', async () => {
    const a = new LargeFiles(dir()), b = new LargeFiles(dir());
    const bytes = new Uint8Array(randomBytes(CHUNK * 60));
    const { ref, root } = make(a, bytes);
    const close = connect(node(a), node(b));
    await b.read(ref, bytes.length, CHUNK * 10, CHUNK * 10 + 10);
    await new Promise((r) => setTimeout(r, 300));
    const have = b.held(root)!.have;
    expect(have).toContain(10);
    expect(have).not.toContain(0);
    expect(have.length).toBeLessThanOrEqual(1 + 32);
    close();
    a.close();
    b.close();
  });

  it("drops a chunk that isn't what the tree says and takes it from someone honest", async () => {
    const good = new LargeFiles(dir()), bad = new LargeFiles(dir()), reader = new LargeFiles(dir());
    const bytes = new Uint8Array(randomBytes(CHUNK * 4));
    const { ref, root } = make(good, bytes);
    // A peer with the right leaves that sends rubbish for every chunk.
    const liar: FileSource = {
      outboard: (r) => good.outboard(r),
      chunk: (r, i) => (good.chunk(r, i) ? new Uint8Array(randomBytes(CHUNK + 16)) : undefined),
      receiveOutboard: () => {},
      receiveChunk: () => {},
      receiveNone: () => {},
      peerIn: () => {},
      peerOut: () => {},
    };
    void bad;
    const r = node(reader);
    const closeLiar = connect(node(liar), r);
    const closeGood = connect(node(good), r);
    expect(hex(await reader.read(ref, bytes.length, 0, bytes.length - 1))).toBe(hex(bytes));
    for (let i = 0; i < 4; i++) expect(reader.chunk(root, i)).toEqual(good.chunk(root, i));
    closeLiar();
    closeGood();
    good.close();
    reader.close();
  });

  it('turns away leaves that give another root, and parts nobody asked for', async () => {
    const a = new LargeFiles(dir()), b = new LargeFiles(dir());
    const { root } = make(a, new Uint8Array(randomBytes(CHUNK * 3)));
    const peer = {} as FilePeer;
    b.receiveOutboard(root, a.outboard(root)!, peer);
    expect(b.outboard(root)).toBeUndefined();
    b.receiveChunk(root, 0, a.chunk(root, 0)!, peer);
    expect(b.chunk(root, 0)).toBeUndefined();
    // a storage node takes what its person's browser sends, checked against the tree
    b.takesUnasked = () => true;
    const other = make(a, new Uint8Array(randomBytes(CHUNK)));
    b.receiveOutboard(root, a.outboard(other.root)!, peer);
    expect(b.outboard(root)).toBeUndefined();
    b.receiveOutboard(root, a.outboard(root)!, peer);
    b.receiveChunk(root, 1, a.chunk(root, 0)!, peer);
    expect(b.chunk(root, 1)).toBeUndefined();
    b.receiveChunk(root, 1, a.chunk(root, 1)!, peer);
    expect(b.chunk(root, 1)).toEqual(a.chunk(root, 1));
    a.close();
    b.close();
  });

  it('lets go of the oldest chunks it fetched beyond what it keeps, never of what it made', async () => {
    const a = new LargeFiles(dir()), b = new LargeFiles(dir());
    const bytes = new Uint8Array(randomBytes(CHUNK * 100));
    const { ref, root } = make(a, bytes);
    b.keepFetched = CHUNK * 10;
    const mine = make(b, new Uint8Array(randomBytes(CHUNK * 3)));
    const close = connect(node(a), node(b));
    expect(hex(await b.read(ref, bytes.length, 0, bytes.length - 1))).toBe(hex(bytes));
    await new Promise((r) => setTimeout(r, 200));
    const have = b.held(root)!.have;
    // the last 64 stay (a read may be on them), the oldest went
    expect(have.length).toBe(64);
    expect(have[0]).toBe(36);
    expect(b.held(mine.root)!.have).toEqual([0, 1, 2]);
    // read again, it comes again
    expect(hex(await b.read(ref, bytes.length, 0, CHUNK - 1))).toBe(hex(bytes.subarray(0, CHUNK)));
    close();
    a.close();
    b.close();
  });

  it('fetches again after it let go of a file it had fetched the leaves of (a storage node for its browser, a second play)', async () => {
    const a = new LargeFiles(dir()), b = new LargeFiles(dir());
    const bytes = new Uint8Array(randomBytes(CHUNK * 8));
    const { ref, root } = make(a, bytes);
    const close = connect(node(a), node(b));
    // only the leaves, as a storage node asks for them first
    b.want(root, []);
    for (let i = 0; i < 100 && !b.outboard(root); i++) await new Promise((r) => setTimeout(r, 10));
    expect(b.outboard(root)).toBeDefined();
    // the sweep lets go of what it was fetching (nothing wanted any more)
    await new Promise((r) => setTimeout(r, 2300));
    b.want(root, [3]);
    for (let i = 0; i < 200 && !b.chunk(root, 3); i++) await new Promise((r) => setTimeout(r, 10));
    expect(b.chunk(root, 3)).toEqual(a.chunk(root, 3));
    // and a read after the sweep too
    await new Promise((r) => setTimeout(r, 2300));
    expect(hex(await b.read(ref, bytes.length, CHUNK * 6, CHUNK * 6 + 99))).toBe(hex(bytes.subarray(CHUNK * 6, CHUNK * 6 + 100)));
    close();
    a.close();
    b.close();
  }, 15_000);

  it('refuses an upload that is longer or shorter than it said', () => {
    const a = new LargeFiles(dir());
    const id = a.begin(10, 'video/mp4');
    expect(() => a.append(id, new Uint8Array(11))).toThrow(/more bytes/);
    a.append(id, new Uint8Array(4));
    expect(() => a.end(id)).toThrow(/said to have 10 bytes/);
    expect(() => a.begin(-1, 'video/mp4')).toThrow(/at most 2 GB/);
  });

  it('let sync through while chunks are on their way', async () => {
    const a = new LargeFiles(dir()), b = new LargeFiles(dir());
    const bytes = new Uint8Array(randomBytes(CHUNK * 40));
    const { ref, root } = make(a, bytes);
    const na = node(a), nb = node(b);
    const close = connect(na, nb);
    const reading = b.read(ref, bytes.length, 0, CHUNK * 16 - 1);
    // a message written while the chunks are on their way arrives before they all are
    await new Promise((r) => setTimeout(r, 5));
    na.replica.append2(na.me, { kind: 'weave.msg', space: 'group:g', body: { text: 'hello' } });
    let chunksWhenSaid = -1;
    for (let i = 0; i < 400 && chunksWhenSaid < 0; i++) {
      await new Promise((r) => setTimeout(r, 2));
      if (nb.replica.events((e) => e.scope === 'group:g').length) chunksWhenSaid = b.held(root)?.have.length ?? 0;
    }
    expect(chunksWhenSaid).toBeGreaterThanOrEqual(0);
    expect(chunksWhenSaid).toBeLessThan(16 + 32);
    await reading;
    close();
    a.close();
    b.close();
  });
});
