import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { randomBytes } from '@noble/ciphers/utils.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { b64u, utf8 } from './bytes.ts';

/*
 * Large files (blob v2): a video, a recording, anything up to MAX_FILE. Unlike a blob (blobs.ts, at most 2 MB, sent
 * whole), a file is cut into chunks of CHUNK bytes, each encrypted on its own with the file's key, so any range of it can
 * be fetched, checked and opened without the rest.
 *
 * Every chunk's ciphertext is a leaf of a Merkle tree; the tree's root is the file's id. A peer that holds the file
 * hands over the leaves first (the "outboard", 32 bytes a chunk), which must give the root; after that each chunk is
 * checked against its leaf as it comes, from whoever sends it. The key never travels with the file: like a blob, it is
 * in the reference, which only the readers of the event that carries it have:
 *   wfile:<root>.<key>
 *
 * A chunk's nonce is its index (the key is the file's own and each index is encrypted once), and the additional data
 * names the index and the number of chunks: a chunk can't stand in for another, nor the file be cut short.
 */

/** Bytes of a file in one chunk (before encryption). */
export const CHUNK = 256 * 1024;
/** Bytes a chunk grows by when encrypted (the Poly1305 tag). */
export const CHUNK_TAG = 16;
/** Files are at most this large. */
export const MAX_FILE = 2 * 1024 * 1024 * 1024;
/** So many chunks at most (MAX_FILE / CHUNK). */
export const MAX_CHUNKS = MAX_FILE / CHUNK;

const CONTEXT = utf8('weave/file/v1');
const LEAF = 0x00;
const NODE = 0x01;

/** How many chunks a file of this size has (an empty file has one, empty). */
export const chunkCount = (size: number): number => Math.max(1, Math.ceil(size / CHUNK));

/** The plain bytes chunk i holds of a file of this size. */
export function chunkSize(size: number, i: number): number {
  const n = chunkCount(size);
  if (!Number.isInteger(i) || i < 0 || i >= n) throw new Error('no such chunk');
  return i < n - 1 ? CHUNK : size - CHUNK * (n - 1);
}

const nonceOf = (i: number): Uint8Array => {
  const nonce = new Uint8Array(24);
  new DataView(nonce.buffer).setUint32(20, i);
  return nonce;
};
const aadOf = (i: number, n: number): Uint8Array => {
  const aad = new Uint8Array(CONTEXT.length + 8);
  aad.set(CONTEXT);
  const view = new DataView(aad.buffer);
  view.setUint32(CONTEXT.length, i);
  view.setUint32(CONTEXT.length + 4, n);
  return aad;
};

/** A new file's key. */
export const fileKey = (): Uint8Array => randomBytes(32);

/** Encrypt chunk i of n with the file's key. */
export function encryptChunk(key: Uint8Array, i: number, n: number, plain: Uint8Array): Uint8Array {
  if (plain.length > CHUNK) throw new Error('a chunk is at most 256 KiB');
  return xchacha20poly1305(key, nonceOf(i), aadOf(i, n)).encrypt(plain);
}

/** Open chunk i of n; throws if the key is wrong or the chunk isn't chunk i of this file. */
export function decryptChunk(key: Uint8Array, i: number, n: number, sealed: Uint8Array): Uint8Array {
  return xchacha20poly1305(key, nonceOf(i), aadOf(i, n)).decrypt(sealed);
}

/** A chunk's leaf: the hash of its ciphertext. */
export function leafOf(sealed: Uint8Array): Uint8Array {
  const data = new Uint8Array(sealed.length + 1);
  data[0] = LEAF;
  data.set(sealed, 1);
  return sha256(data);
}

/** The root of the tree over these leaves (an odd last node goes up as it is). */
export function merkleRoot(leaves: Uint8Array[]): Uint8Array {
  if (!leaves.length) throw new Error('a file has at least one chunk');
  let level = leaves;
  while (level.length > 1) {
    const next: Uint8Array[] = [];
    for (let i = 0; i < level.length; i += 2) {
      if (i + 1 === level.length) next.push(level[i]);
      else {
        const data = new Uint8Array(65);
        data[0] = NODE;
        data.set(level[i], 1);
        data.set(level[i + 1], 33);
        next.push(sha256(data));
      }
    }
    level = next;
  }
  return level[0];
}

/** The leaves as they travel: all of them, 32 bytes each, one after the other. */
export function packLeaves(leaves: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(leaves.length * 32);
  leaves.forEach((leaf, i) => out.set(leaf, i * 32));
  return out;
}

/** The leaves of a file from what a peer sent, if they give its root; else undefined. */
export function checkOutboard(root: string, packed: Uint8Array): Uint8Array[] | undefined {
  if (!packed.length || packed.length % 32 || packed.length / 32 > MAX_CHUNKS) return undefined;
  const leaves = Array.from({ length: packed.length / 32 }, (_, i) => packed.slice(i * 32, i * 32 + 32));
  return b64u.encode(merkleRoot(leaves)) === root ? leaves : undefined;
}

/** Whether a chunk that arrived is the one its leaf says. */
export function chunkMatches(leaf: Uint8Array, sealed: Uint8Array): boolean {
  const got = leafOf(sealed);
  for (let i = 0; i < 32; i++) if (got[i] !== leaf[i]) return false;
  return true;
}

/** The chunks bytes from..to (inclusive, as HTTP Range has them) of a file of this size lie in. */
export function chunkRange(from: number, to: number, size: number): { first: number; last: number } {
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 0 || to < from || to >= size) throw new Error('no such range');
  return { first: Math.floor(from / CHUNK), last: Math.floor(to / CHUNK) };
}

/**
 * A file made at once (tests, small inputs): its chunks, leaves and root. Large files are made chunk by chunk with
 * encryptChunk and leafOf, so they are never whole in memory.
 */
export function encryptFile(bytes: Uint8Array, key = fileKey()): { chunks: Uint8Array[]; leaves: Uint8Array[]; root: string; key: string } {
  if (bytes.length > MAX_FILE) throw new Error('files are at most 2 GB');
  const n = chunkCount(bytes.length);
  const chunks = Array.from({ length: n }, (_, i) => encryptChunk(key, i, n, bytes.subarray(i * CHUNK, Math.min(bytes.length, (i + 1) * CHUNK))));
  const leaves = chunks.map(leafOf);
  return { chunks, leaves, root: b64u.encode(merkleRoot(leaves)), key: b64u.encode(key) };
}

export interface FileRef {
  /** base64url Merkle root over the chunks' ciphertexts: the file's id, and how peers ask for it. */
  root: string;
  /** base64url 32-byte key that opens its chunks. */
  key: string;
}

const REF = /^wfile:([A-Za-z0-9_-]{43})\.([A-Za-z0-9_-]{43})$/;
export const formatFileRef = (ref: FileRef): string => `wfile:${ref.root}.${ref.key}`;
export function parseFileRef(text: unknown): FileRef | undefined {
  const match = typeof text === 'string' ? REF.exec(text.trim()) : null;
  return match ? { root: match[1], key: match[2] } : undefined;
}

/**
 * The bytes from..to (inclusive) of a large file for a player, as a stream that reads `piece` bytes at a time when the
 * player takes them: the first piece is read before this returns (so a file that can't be had fails at once), the rest
 * as it goes. A player of a page's own address (weave-file:, a service worker's answer) asks once for all it wants and
 * reads that as it plays: the answer must hold all of it, and a stream holds it without having it.
 */
export async function rangeStream(read: (from: number, to: number) => Promise<Uint8Array>, from: number, to: number, piece = 1024 * 1024): Promise<ReadableStream<Uint8Array>> {
  let at = from;
  const next = async (): Promise<Uint8Array | undefined> => {
    if (at > to) return undefined;
    const end = Math.min(to, at + piece - 1);
    const bytes = await read(at, end);
    at = end + 1;
    return bytes;
  };
  const first = await next();
  let given = false;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const bytes = given ? await next() : first;
        given = true;
        if (bytes) controller.enqueue(bytes);
        else controller.close();
      } catch (error) {
        controller.error(error);
      }
    },
  });
}

/**
 * What a player asked for with an HTTP Range header, as bytes from..to (inclusive) of a file of this size, at most `max`
 * of them: `bytes=a-b`, `bytes=a-` and `bytes=-n` (the last n). Without a header, from the start. Undefined when the
 * range lies outside the file (416).
 */
export function rangeOf(header: string | null | undefined, size: number, max: number): { from: number; to: number } | undefined {
  if (size === 0) return undefined;
  let from = 0;
  let to = size - 1;
  const m = header ? /^bytes=(\d*)-(\d*)$/.exec(header.trim()) : null;
  if (header && !m) return undefined;
  if (m) {
    const [a, b] = [m[1], m[2]];
    if (a === '' && b === '') return undefined;
    if (a === '') from = Math.max(0, size - Number(b));
    else {
      from = Number(a);
      if (b !== '') to = Math.min(size - 1, Number(b));
    }
  }
  if (!Number.isSafeInteger(from) || from >= size || to < from) return undefined;
  return { from, to: Math.min(to, from + max - 1) };
}
