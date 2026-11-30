/*
 * Large files on the wire (blob v2, @weave/core files.ts): a node asks a peer for a file's outboard (its leaves) and for
 * chunks by index; the peer answers with those it holds and says which it doesn't. Chunks go on a lane of their own
 * (PeerSession2): written one at a time, after whatever sync has to say, and only while the connection takes more.
 *
 *   fwant {root, outboard?, chunks}   please: the leaves, and these chunks
 *   fout  {root, leaves}              the leaves, base64url, 32 bytes each
 *   fchunk {root, i, data}            one chunk's ciphertext, base64url
 *   fnone {root, chunks, outboard?}   these I don't have (ask someone else)
 *
 * Peers say they speak it with 'files' in their hello's features; others are never asked.
 */

/** A connection that can carry files: what a FileSource uses to ask a peer. */
export interface FilePeer {
  /** Ask this peer for a file's leaves and/or chunks. */
  fileWant(root: string, outboard: boolean, chunks: number[]): void;
  /** Send a chunk unasked (a storage node handing its person what came for them). */
  pushChunk(root: string, i: number, data: Uint8Array): void;
  /** Send the leaves unasked. */
  pushOutboard(root: string, packed: Uint8Array): void;
}

/** Where a session finds file parts to send and hands those it receives (packages/node filestore.ts). */
export interface FileSource {
  /** A file's leaves, packed, if this node has them. */
  outboard(root: string): Uint8Array | undefined;
  /** A chunk's ciphertext, if this node has it. */
  chunk(root: string, i: number): Uint8Array | undefined;
  receiveOutboard(root: string, packed: Uint8Array, from: FilePeer): void;
  receiveChunk(root: string, i: number, data: Uint8Array, from: FilePeer): void;
  /** The peer hasn't these. */
  receiveNone(root: string, chunks: number[], outboard: boolean, from: FilePeer): void;
  /** A peer that speaks files is here, or gone. */
  peerIn(peer: FilePeer): void;
  peerOut(peer: FilePeer): void;
}

/** At most so many chunks in one fwant. */
export const FWANT_MAX = 64;
