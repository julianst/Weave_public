import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { b64u, CHUNK, checkOutboard, chunkCount, chunkMatches, chunkRange, decryptChunk, encryptChunk, fileKey, formatFileRef, leafOf, MAX_FILE, merkleRoot, packLeaves, parseFileRef } from '@weave/core';
import type { FilePeer, FileSource } from '@weave/net';

const ROOT = /^[A-Za-z0-9_-]{43}$/;
/** Chunks asked of one peer at a time. */
const WINDOW = 16;
/** A chunk asked for and not come in this long is asked of someone else. */
const CHUNK_MS = 15_000;
/** How far a read looks ahead: so many chunks are fetched after the ones it needs (8 MB). */
const AHEAD = 32;
/** A read waits this long for chunks before it gives up. */
const READ_MS = 60_000;

interface Fetching {
  leaves?: Uint8Array[];
  /** Waiting for the leaves. */
  outboardWaiters: Array<() => void>;
  /** Peers asked for the leaves, and those that said they haven't them. */
  outboardAsked: Set<FilePeer>;
  /** Chunks wanted, and who waits for each. */
  wanted: Map<number, Array<() => void>>;
  /** Chunk → the peer asked and when. */
  asked: Map<number, { peer: FilePeer; at: number }>;
  /** Chunk → peers that said they haven't it. */
  none: Map<number, Set<FilePeer>>;
}

interface Upload {
  dir: string;
  key: Uint8Array;
  size: number;
  type: string;
  n: number;
  leaves: Uint8Array[];
  /** Plain bytes not yet a whole chunk. */
  pending: Uint8Array[];
  pendingBytes: number;
  written: number;
}

/**
 * Large files (blob v2, @weave/core files.ts) on disk and from peers: per file a folder named by its root, with the
 * leaves (`outboard`) and one file per chunk held. Works on Weave Web's files in SQLite too (only whole files, no
 * offsets). Chunks are fetched as reads need them, a little ahead, each from a peer that speaks files and checked against
 * its leaf; a chunk that doesn't match is dropped and asked of someone else.
 */
export class LargeFiles implements FileSource {
  readonly dir: string;
  #peers = new Set<FilePeer>();
  #fetching = new Map<string, Fetching>();
  #uploads = new Map<string, Upload>();
  #timer?: ReturnType<typeof setInterval>;
  /** Told of every chunk and outboard kept (a browser's node hands them to its storage node; a storage node counts them). */
  onKept?: (root: string, part: { outboard: Uint8Array } | { i: number; data: Uint8Array }) => void;
  /** Whether parts nobody asked for are kept, from this peer (a storage node takes what its person's browser sends). */
  takesUnasked?: (from: FilePeer) => boolean;
  /** Told when a file was made here (a browser hands it to its storage node, which others fetch it from). */
  onMade?: (root: string) => void;
  /**
   * Bytes of chunks fetched for reading (others' files, not made or handed over here) kept at most: the oldest go first.
   * A computer keeps them all (it passes them on); a browser keeps a little, its storage node only what is on its way.
   */
  keepFetched = Infinity;
  /** Fetched chunks kept, oldest first, and their bytes. */
  #fetched: Array<[string, number, number]> = [];
  #fetchedBytes = 0;

  constructor(dir: string) {
    this.dir = dir;
  }

  #path(root: string, part?: string): string {
    if (!ROOT.test(root)) throw new Error('not a file root');
    return part === undefined ? join(this.dir, root) : join(this.dir, root, part);
  }

  // ---------------------------------------------------------------- what is here

  outboard(root: string): Uint8Array | undefined {
    if (!ROOT.test(root)) return undefined;
    const path = this.#path(root, 'outboard');
    return existsSync(path) ? new Uint8Array(readFileSync(path)) : undefined;
  }

  chunk(root: string, i: number): Uint8Array | undefined {
    if (!ROOT.test(root) || !Number.isSafeInteger(i) || i < 0) return undefined;
    const path = this.#path(root, String(i));
    return existsSync(path) ? new Uint8Array(readFileSync(path)) : undefined;
  }

  /** The chunks of a file held here (by index), and how many it has (undefined without its leaves). */
  held(root: string): { chunks: number; have: number[] } | undefined {
    const leaves = this.#leaves(root);
    if (!leaves) return undefined;
    const have = existsSync(this.#path(root)) ? (readdirSync(this.#path(root)) as string[]).filter((n) => /^\d+$/.test(n)).map(Number).sort((a, b) => a - b) : [];
    return { chunks: leaves.length, have };
  }

  /** A fetched chunk kept: the oldest go while there are more than keepFetched (never the last 64, a read may be on them). */
  #trimFetched(root: string, i: number, size: number): void {
    if (this.keepFetched === Infinity) return;
    this.#fetched.push([root, i, size]);
    this.#fetchedBytes += size;
    while (this.#fetchedBytes > this.keepFetched && this.#fetched.length > 64) {
      const [r, j, bytes] = this.#fetched.shift()!;
      this.#fetchedBytes -= bytes;
      rmSync(this.#path(r, String(j)), { force: true });
    }
  }

  /** Forget a file: its folder goes. */
  drop(root: string): void {
    if (ROOT.test(root)) rmSync(this.#path(root), { recursive: true, force: true });
  }

  #leavesCache = new Map<string, Uint8Array[]>();
  #leaves(root: string): Uint8Array[] | undefined {
    const cached = this.#leavesCache.get(root) ?? this.#fetching.get(root)?.leaves;
    if (cached) return cached;
    const packed = this.outboard(root);
    const leaves = packed && checkOutboard(root, packed);
    if (leaves) this.#remember(root, leaves);
    return leaves;
  }
  #remember(root: string, leaves: Uint8Array[]): void {
    this.#leavesCache.set(root, leaves);
    if (this.#leavesCache.size > 64) this.#leavesCache.delete(this.#leavesCache.keys().next().value!);
  }

  #keepOutboard(root: string, packed: Uint8Array): void {
    mkdirSync(this.#path(root), { recursive: true });
    writeFileSync(this.#path(root, 'outboard'), packed);
    this.onKept?.(root, { outboard: packed });
  }
  #keepChunk(root: string, i: number, data: Uint8Array): void {
    mkdirSync(this.#path(root), { recursive: true });
    const path = this.#path(root, String(i));
    writeFileSync(`${path}.tmp`, data);
    renameSync(`${path}.tmp`, path);
    this.onKept?.(root, { i, data });
  }

  // ---------------------------------------------------------------- making one

  /** Start a file of this size and media type; its plain bytes come with append, in order. */
  begin(size: number, type: string): string {
    if (!Number.isSafeInteger(size) || size < 0 || size > MAX_FILE) throw new Error('files are at most 2 GB');
    const id = b64u.encode(fileKey()).slice(0, 16);
    const dir = join(this.dir, `.up-${id}`);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    this.#uploads.set(id, { dir, key: fileKey(), size, type, n: chunkCount(size), leaves: [], pending: [], pendingBytes: 0, written: 0 });
    return id;
  }

  /** More of a file being made, in order. */
  append(id: string, bytes: Uint8Array): void {
    const up = this.#uploads.get(id);
    if (!up) throw new Error('no such upload (it ended, or Weave restarted)');
    if (up.written + up.pendingBytes + bytes.length > up.size) throw new Error('more bytes than the file was said to have');
    up.pending.push(bytes);
    up.pendingBytes += bytes.length;
    while (up.pendingBytes >= CHUNK && up.leaves.length < up.n - 1) this.#seal(up, CHUNK);
  }

  #seal(up: Upload, length: number): void {
    const plain = new Uint8Array(length);
    let at = 0;
    while (at < length) {
      const part = up.pending[0];
      const take = Math.min(part.length, length - at);
      plain.set(part.subarray(0, take), at);
      at += take;
      if (take === part.length) up.pending.shift();
      else up.pending[0] = part.subarray(take);
    }
    up.pendingBytes -= length;
    const i = up.leaves.length;
    const sealed = encryptChunk(up.key, i, up.n, plain);
    writeFileSync(join(up.dir, String(i)), sealed);
    up.leaves.push(leafOf(sealed));
    up.written += length;
  }

  /** The file made: its reference (wfile:<root>.<key>). Its chunks are here from now on, for anyone who asks. */
  end(id: string): { ref: string; root: string; size: number; type: string } {
    const up = this.#uploads.get(id);
    if (!up) throw new Error('no such upload (it ended, or Weave restarted)');
    this.#uploads.delete(id);
    if (up.written + up.pendingBytes !== up.size) {
      rmSync(up.dir, { recursive: true, force: true });
      throw new Error(`the file was said to have ${up.size} bytes, and ${up.written + up.pendingBytes} came`);
    }
    this.#seal(up, up.pendingBytes);
    const root = b64u.encode(merkleRoot(up.leaves));
    const packed = packLeaves(up.leaves);
    writeFileSync(join(up.dir, 'outboard'), packed);
    if (existsSync(this.#path(root))) rmSync(up.dir, { recursive: true, force: true });
    else renameSync(up.dir, this.#path(root));
    this.#remember(root, up.leaves);
    this.onMade?.(root);
    return { ref: formatFileRef({ root, key: b64u.encode(up.key) }), root, size: up.size, type: up.type };
  }

  /** Give up making a file. */
  abort(id: string): void {
    const up = this.#uploads.get(id);
    if (up) rmSync(up.dir, { recursive: true, force: true });
    this.#uploads.delete(id);
  }

  // ---------------------------------------------------------------- reading one

  /**
   * Bytes from..to (inclusive) of a file of this size, opened: from here, or fetched from peers as needed (and a little
   * ahead). Rejects when they can't be had in time.
   */
  async read(ref: string, size: number, from: number, to: number): Promise<Uint8Array> {
    const parsed = parseFileRef(ref);
    if (!parsed) throw new Error('not a file reference');
    const { first, last } = chunkRange(from, to, size);
    const n = chunkCount(size);
    const leaves = await this.#needLeaves(parsed.root);
    if (leaves.length !== n) throw new Error("the file isn't as large as it was said to be");
    const ahead = Array.from({ length: Math.max(0, Math.min(n - 1, last + AHEAD) - last) }, (_, k) => last + 1 + k);
    const need = Array.from({ length: last - first + 1 }, (_, k) => first + k);
    // All asked for at once, taken in order: one let go meanwhile (keepFetched) is asked for again.
    this.#want(parsed.root, [...need, ...ahead].filter((i) => !this.#has(parsed.root, i)));
    const key = b64u.decode(parsed.key);
    const out = new Uint8Array(to - from + 1);
    for (const i of need) {
      let sealed: Uint8Array | undefined;
      for (let tries = 0; !sealed && tries < 3; tries++) {
        await this.#needChunk(parsed.root, i);
        sealed = this.chunk(parsed.root, i);
      }
      if (!sealed) throw new Error("couldn't keep part of that file long enough to read it");
      const plain = decryptChunk(key, i, n, sealed);
      const start = i * CHUNK;
      const a = Math.max(from, start), b = Math.min(to, start + plain.length - 1);
      out.set(plain.subarray(a - start, b - start + 1), a - from);
    }
    return out;
  }

  #has(root: string, i: number): boolean {
    return existsSync(this.#path(root, String(i)));
  }

  #state(root: string): Fetching {
    let f = this.#fetching.get(root);
    if (!f) {
      // Leaves already here (fetched before, and its state let go since) are its leaves: asked for again, they'd be turned away.
      f = { leaves: this.#leaves(root), outboardWaiters: [], outboardAsked: new Set(), wanted: new Map(), asked: new Map(), none: new Map() };
      this.#fetching.set(root, f);
      this.#timer ??= setInterval(() => this.#sweep(), 2000);
      (this.#timer as { unref?: () => void }).unref?.();
    }
    return f;
  }

  #withTimeout<T>(wait: Promise<T>, what: string): Promise<T> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`couldn't get ${what} from anyone online right now`)), READ_MS);
      wait.then((v) => (clearTimeout(timer), resolve(v)), (e) => (clearTimeout(timer), reject(e)));
    });
  }

  #needLeaves(root: string): Promise<Uint8Array[]> {
    const here = this.#leaves(root);
    if (here) return Promise.resolve(here);
    const f = this.#state(root);
    const done = new Promise<Uint8Array[]>((resolve) => f.outboardWaiters.push(() => resolve(f.leaves!)));
    this.#askOutboard(root);
    return this.#withTimeout(done, 'that file');
  }

  #askOutboard(root: string): void {
    const f = this.#state(root);
    if (f.leaves) return;
    for (const peer of this.#peers) {
      if (f.outboardAsked.has(peer)) continue;
      f.outboardAsked.add(peer);
      peer.fileWant(root, true, []);
    }
  }

  #needChunk(root: string, i: number): Promise<void> {
    if (this.#has(root, i)) return Promise.resolve();
    const f = this.#state(root);
    const done = new Promise<void>((resolve) => {
      const list = f.wanted.get(i) ?? [];
      list.push(resolve);
      f.wanted.set(i, list);
    });
    this.#schedule(root);
    return this.#withTimeout(done, 'part of that file');
  }

  /** Fetch these chunks (and the leaves) with nobody waiting for them here: a storage node, for its person's browser. */
  want(root: string, chunks: number[]): void {
    if (!ROOT.test(root)) return;
    if (!this.#leaves(root)) this.#askOutboard(root);
    this.#want(root, chunks.filter((i) => !this.#has(root, i)));
  }

  /** Bytes all files here take on disk. */
  bytes(): number {
    if (!existsSync(this.dir)) return 0;
    let total = 0;
    for (const name of readdirSync(this.dir) as string[]) {
      const folder = join(this.dir, name);
      for (const part of readdirSync(folder) as string[]) total += readFileSync(join(folder, part)).length;
    }
    return total;
  }

  /** Chunks to fetch with nobody waiting for them (reading ahead). */
  #want(root: string, chunks: number[]): void {
    if (!chunks.length) return;
    const f = this.#state(root);
    for (const i of chunks) if (!f.wanted.has(i)) f.wanted.set(i, []);
    this.#schedule(root);
  }

  /** Ask peers for wanted chunks not asked yet: in order, each of the peer with the most room in its window. */
  #schedule(root: string): void {
    const f = this.#fetching.get(root);
    if (!f?.leaves) return;
    const load = new Map<FilePeer, number>();
    for (const { peer } of f.asked.values()) load.set(peer, (load.get(peer) ?? 0) + 1);
    const batches = new Map<FilePeer, number[]>();
    for (const i of [...f.wanted.keys()].sort((a, b) => a - b)) {
      if (f.asked.has(i)) continue;
      const tried = f.none.get(i);
      let best: FilePeer | undefined;
      for (const peer of this.#peers) {
        if (tried?.has(peer) || (load.get(peer) ?? 0) >= WINDOW) continue;
        if (!best || (load.get(peer) ?? 0) < (load.get(best) ?? 0)) best = peer;
      }
      if (!best) continue;
      load.set(best, (load.get(best) ?? 0) + 1);
      f.asked.set(i, { peer: best, at: Date.now() });
      batches.set(best, [...(batches.get(best) ?? []), i]);
    }
    for (const [peer, chunks] of batches) peer.fileWant(root, false, chunks);
  }

  /** Chunks asked for too long ago are asked again (of whoever has room), and finished files are let go. */
  #sweep(): void {
    const now = Date.now();
    for (const [root, f] of this.#fetching) {
      for (const [i, a] of f.asked) if (now - a.at > CHUNK_MS) f.asked.delete(i);
      f.none.clear();
      f.outboardAsked.clear();
      if (f.leaves && !f.wanted.size && !f.asked.size) {
        this.#fetching.delete(root);
        continue;
      }
      if (!f.leaves) this.#askOutboard(root);
      this.#schedule(root);
    }
    if (!this.#fetching.size && this.#timer) {
      clearInterval(this.#timer);
      this.#timer = undefined;
    }
  }

  // ---------------------------------------------------------------- FileSource: what peers send

  receiveOutboard(root: string, packed: Uint8Array, from: FilePeer): void {
    if (!ROOT.test(root)) return;
    const f = this.#fetching.get(root);
    if (!f && !this.takesUnasked?.(from)) return;
    if (f?.leaves) return;
    const here = this.#leaves(root);
    if (here) {
      if (f) {
        f.leaves = here;
        for (const done of f.outboardWaiters.splice(0)) done();
        this.#schedule(root);
      }
      return;
    }
    const leaves = checkOutboard(root, packed);
    if (!leaves) return;
    this.#keepOutboard(root, packed);
    this.#remember(root, leaves);
    if (f) {
      f.leaves = leaves;
      for (const done of f.outboardWaiters.splice(0)) done();
      this.#schedule(root);
    }
  }

  receiveChunk(root: string, i: number, data: Uint8Array, from: FilePeer): void {
    if (!ROOT.test(root)) return;
    const f = this.#fetching.get(root);
    const asked = f?.wanted.has(i) || f?.asked.has(i);
    if (!asked && !this.takesUnasked?.(from)) return;
    const leaves = f?.leaves ?? this.#leaves(root);
    if (!leaves || i >= leaves.length) return;
    if (f?.asked.get(i)?.peer === from) f.asked.delete(i);
    if (!chunkMatches(leaves[i], data)) {
      // Not what its leaf says: dropped, and asked of someone else.
      if (f) f.none.set(i, new Set([...(f.none.get(i) ?? []), from]));
      if (f) this.#schedule(root);
      return;
    }
    if (!this.#has(root, i)) {
      this.#keepChunk(root, i, data);
      if (asked) this.#trimFetched(root, i, data.length);
    }
    if (f) {
      for (const done of f.wanted.get(i) ?? []) done();
      f.wanted.delete(i);
      f.asked.delete(i);
      f.none.delete(i);
      this.#schedule(root);
    }
  }

  receiveNone(root: string, chunks: number[], outboard: boolean, from: FilePeer): void {
    const f = this.#fetching.get(root);
    if (!f) return;
    for (const i of chunks) {
      if (f.asked.get(i)?.peer === from) f.asked.delete(i);
      f.none.set(i, new Set([...(f.none.get(i) ?? []), from]));
    }
    void outboard;
    this.#schedule(root);
  }

  peerIn(peer: FilePeer): void {
    this.#peers.add(peer);
    for (const root of this.#fetching.keys()) {
      this.#askOutboard(root);
      this.#schedule(root);
    }
  }

  peerOut(peer: FilePeer): void {
    this.#peers.delete(peer);
    for (const [root, f] of this.#fetching) {
      f.outboardAsked.delete(peer);
      for (const [i, a] of f.asked) if (a.peer === peer) f.asked.delete(i);
      for (const tried of f.none.values()) tried.delete(peer);
      this.#schedule(root);
    }
  }

  /** Peers that speak files, connected now. */
  get peers(): number {
    return this.#peers.size;
  }

  close(): void {
    if (this.#timer) clearInterval(this.#timer);
    this.#timer = undefined;
  }
}
