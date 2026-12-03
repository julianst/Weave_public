import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { b64u, canonicalIdV2, timed, compact, expand, holdMessage, idMessage, isDid, isWireItemV2, openRanges, publicKeyFromDid, reconcileStep, reconKey, utf8, verify, verifyEventV2, type Did, type ReconItem, type ReconRange, type Replica, type WeaveEvent, type WireItemV2 } from '@weave/core';
import type { BlobSource } from './session.ts';
import { FWANT_MAX, type FilePeer, type FileSource } from './files.ts';

/*
 * Sync protocol v2 (docs/v2-stage1.md): a space's events go only to peers that
 * prove, on this very connection, that they hold its key, and (protocol 4) that
 * they are someone who may have it: a member (SpaceAccess.mayReceive). The key
 * alone, from a link passed on or taken, gets nothing.
 *
 * Messages, one JSON object per line:
 * - `hello {v, tags, id?}`: `v` is the protocol this node speaks (WIRE_VERSION), and
 *   per space it holds, HMAC(authKey, role ‖ handshake hash) for its current
 *   and previous key. The handshake hash is known only to the two ends of this
 *   connection, so a tag can't be replayed on another one and tells nobody
 *   else anything. The role (initiator or responder) makes each end's tags its
 *   own: a peer echoing ours back proves nothing, it must show the other
 *   role's tag. Sent again when this node's spaces change. `id {key, sig, by?}`:
 *   the key this node signs with, and its signature over its role and the
 *   handshake hash (idMessage), so it, too, holds for this connection only;
 *   `by {key, sig}` for a holder (a storage node) that holds for someone: one
 *   of that person's keys says so (holdMessage).
 * - A peer that shows a space's key but may not have it (not a member yet) gets
 *   nothing of it; it is asked for its chains, and of what it sends only a join
 *   the node accepts is taken (as from a peer behind). Once the join is in, the
 *   next look (recheck, after control events) lets it have the space.
 * - `chains {space, heads}`: per signer, the last seq of its control chain in
 *   the space; the other side sends what comes after.
 * - `sync {space, since, until?, bare?}`: content from `since` on, please
 *   (the newest held minus a week; everything for a space new to this node).
 *   Answered with `have {space, ids, bare?}`, the ids held; the asker
 *   `fetch`es what it lacks. In a pulled space (stage 4) bodies come only for
 *   the recent window and what the node wants (`wantsBody`); for the rest
 *   `bare` asks for the envelopes alone.
 * - `neg {space, since, until?, bare?, ranges}`: between peers that both say
 *   `features: ['neg']` in their hello, range-based set reconciliation
 *   (stage 7) instead of `sync`/`have`: ranges of items compared by
 *   fingerprint until each side knows what it lacks, then `fetch` as before.
 *   Without `bare` the items are the events with their bodies; with it, all
 *   envelopes.
 * - `items {items}`: v2 events `{e, b?}`.
 * - `keys {space, items}`: a space's rekey events, for a peer that proved only
 *   the space's previous key: a member who is behind takes the new key from
 *   them (if a box opens for them) and says hello again; someone removed has no
 *   box and gets nothing else of the space.
 * - `heads` / `events`: v1 logs, whole, as v0.3 sends them; only of keys that
 *   never wrote v2 (frozen history) and root keys (the identity foundation).
 * - `want` / `blob`: blobs by hash, as before.
 * - `fwant` / `fout` / `fchunk` / `fnone`: large files in chunks (files.ts), between peers that both say
 *   `features: ['files']`. Chunks go on a lane of their own: one at a time, after what sync has to say, and only
 *   while the connection takes more.
 * - `keeping? {ids}` → `keeping {streams: {id: tags}}`, `kept? {id}` →
 *   `kept {id, items}`, `drop {id}`: the copies friends hold from before
 *   (keepers, stage 5). Until 6.11.2026 a friend kept wrapped, padded items of
 *   our small spaces under ids only we can make. Nothing new is kept any more
 *   (`keep {id, items}` is neither sent nor taken): a node asks what a friend
 *   still holds, takes back what it lost, and tells them to let a stream go
 *   once its person decided so and it holds all of it.
 *
 * `public` is shared with everyone, unless the node has a firewall
 * (`access.firewall`: trust starts before the first packet): then
 * a peer gets nothing, public included, until its hello shows a space that
 * admits or a proof (the secret behind a contact link's meeting point), and a
 * hello that shows none closes the connection. A peer whose first message is `heads` is
 * v0.3: it gets the v1 logs (ending in a farewell, where this node wrote one)
 * and nothing is taken from it.
 *
 * Protocol versions: a peer whose hello says a lower `v` than ours proves
 * nothing to us and gets nothing of ours, except one thing: the node's
 * farewell (`access.farewells`), a message in each shared group and project
 * asking it to update, served in the shape it reads (a hello of its version,
 * with the role-less tags of protocol 2, then the farewell events). A peer with
 * a higher `v` is the newer one: it does the same for us, so its hello is
 * taken as any, and the node can tell its person to update (`peerStanding`).
 */
export type Message2 =
  | { t: 'hello'; v: number; tags: string[]; features?: string[]; id?: { key: string; sig: string; by?: { key: string; sig: string } } }
  | { t: 'neg'; space: string; since: string; until?: string; bare?: true; init?: true; ranges: Array<Partial<ReconRange>> }
  | { t: 'chains'; space: string; heads: Record<string, number> }
  | { t: 'sync'; space: string; since: string; until?: string; bare?: true }
  | { t: 'have'; space: string; ids: string[]; bare?: true }
  | { t: 'fetch'; space: string; ids: string[]; bare?: true }
  | { t: 'items'; items: unknown[] }
  | { t: 'keys'; space: string; items: unknown[] }
  | { t: 'heads'; heads: Record<string, number> }
  | { t: 'events'; events: unknown[] }
  | { t: 'v1'; ids: Array<[string, number]> }
  | { t: 'v1want'; ids: Array<[string, number]> }
  | { t: 'v1events'; events: unknown[] }
  | { t: 'keeping?'; ids: string[]; choice?: true }
  | { t: 'keeping'; streams: Record<string, string[]> }
  | { t: 'kept?'; id: string }
  | { t: 'kept'; id: string; items: Array<{ tag: string; data: string }> }
  | { t: 'drop'; id: string }
  | { t: 'open'; spaces: string[] }
  | { t: 'want'; hashes: string[] }
  | { t: 'blob'; hash: string; data: string }
  | { t: 'fwant'; root: string; outboard?: boolean; chunks: number[] }
  | { t: 'fout'; root: string; leaves: string }
  | { t: 'fchunk'; root: string; i: number; data: string }
  | { t: 'fnone'; root: string; chunks: number[]; outboard?: boolean };

/** A space this node holds, with the keys that prove it: the current epoch's first, then the earlier ones, newest first (a peer proving only an earlier one is behind: it gets the rekeys). */
export interface HeldSpace {
  space: string;
  keys: Uint8Array[];
  /** A pulled space (stage 4): bodies come for this recent window (ms) and what the node wants; envelopes for everything. */
  pulled?: { windowMs: number };
  /** Not a space: a secret that only proves the peer was given a link (a contact link's meeting point). Never synced. */
  proof?: true;
  /**
   * `keys` are auth keys (`authKey`), not the space's keys: this node syncs the space's events as they travel and
   * can't open them. A storage node holds a person's spaces this way (Weave Web, stage 2).
   */
  blind?: true;
  /** Behind the firewall, sharing this lets a peer in. False for what anyone could hold with us (a stranger's direct chat). */
  admits?: boolean;
}

/** Who a peer proved to be on a connection: the key it signs with, and (a holder for someone) whose key vouched for it. */
export interface PeerIdentity {
  key: Did;
  /** One of a person's keys says `key` holds for them (holdMessage), unchecked: whoever decides knows whose key that is. */
  by?: { key: Did; sig: string };
}

export { holdMessage, idMessage };

/** What a session needs of its connection: Hyperswarm's secret stream, a Duplex in tests, a WebSocket (wspeer.ts). It also carries handshakeHash and isInitiator, unless they're passed. */
export interface PeerStream {
  on(event: string, listener: (...args: any[]) => void): unknown;
  write(text: string): unknown;
  destroy(): unknown;
  /** Bytes written but not sent yet, where the connection can tell (a WebSocket's bufferedAmount). */
  pressure?(): number;
}

/** What a session needs to know of the node: which spaces it holds, and where rekey events offered by peers go. */
export interface SpaceAccess {
  spaces(): HeldSpace[];
  /** Rekey events of a space from a peer that holds a newer key: the node takes a key from them if it may. */
  offerKeys?(items: WireItemV2[]): void;
  /** In a pulled space: does the node keep this event's body (its share, or something it keeps)? */
  wantsBody?(space: string, id: string): boolean;
  /** The copies friends hold from before (keepers, stage 5), by the spaces this connection shares (a direct chat says which friend it is). */
  keep?: KeepAccess;
  /** For a peer on an older protocol: this node's farewell in each group and project, signed in the shape that protocol reads. The only thing such a peer gets. */
  farewells?(): WireItemV2[];
  /**
   * Strangers are turned away: until its hello shows a space (or a proof) that admits, a peer gets nothing, not even
   * public, and nothing it sends is read; a hello that shows none closes the connection.
   */
  firewall?: boolean;
  /**
   * A control event from a peer that holds only an older key of the space: may it be taken? Only a join with an invite
   * the space knows: whoever's behind may also be someone removed, and control events aren't rate-limited. Without
   * it, nothing from such a peer is taken.
   */
  fromBehind?(item: WireItemV2): boolean;
  /**
   * Whose public events this peer gets, by the spaces this connection shares: the node's own person, and those the
   * peer shares a space or a direct chat with here (everyone, for one of the person's own devices). Undefined: all of
   * them. A peer let in only by a contact link learns the person it reached, not who else that person knows.
   */
  publicFor?(shared: ReadonlySet<string>): ((author: Did) => boolean) | undefined;
  /** Who this node is on a connection: the key it signs with (and its signature), and for a holder whose key vouches for it. */
  identity?(): { key: Did; sign(message: Uint8Array): Uint8Array; by?: { key: Did; sig: string } } | undefined;
  /**
   * May the peer get this space from us, and send it to us? `peer`: who it proved to be on this connection (undefined:
   * nobody). Without it, everyone who shows a space's key does (a person's own storage node, tests).
   */
  mayReceive?(space: string, peer: PeerIdentity | undefined): boolean;
  /**
   * Does the peer only read this space: it gets it, but nothing it sends in it is taken (a release channel's guest,
   * whose events would otherwise reach the other guests through us).
   */
  readOnly?(space: string, peer: PeerIdentity | undefined): boolean;
  /**
   * Every key that may get this space now, for a holder that can't read its members (a person's storage node, which
   * this node tells): undefined for anyone who shows its key.
   */
  deliverTo?(space: string): Did[] | undefined;
}

/** How many control events one connection takes from a peer behind in a space: a join or two, never a flood. */
const MAX_FROM_BEHIND = 16;

export interface KeepAccess {
  /**
   * Our streams this peer may hold, with the tags of the items we have: asked about, so that what we lost can be taken
   * back. `drop`: our person decided that what it holds goes (told once we hold all of it). Otherwise what it holds
   * stays: nothing is let go without a decision.
   */
  streams(shared: ReadonlySet<string>): Array<{ id: string; tags: string[]; drop?: boolean }>;
  /** Items a keeper gave back: unwrap and take them. Returns how many were new to us. */
  take(id: string, items: Array<{ tag: string; data: string }>): number;
  /** As a keeper: this peer asked about these streams we hold. Only their owner can name them: it is still around. */
  asked?(shared: ReadonlySet<string>, ids: string[]): void;
  /** As an owner: how many items of ours this peer said it holds, in all our streams. Told once every part of a question is answered. */
  holds?(shared: ReadonlySet<string>, items: number): void;
  /** As a keeper: may this peer tell us to let this stream go? Not when we know it as someone else's. */
  mayDrop?(shared: ReadonlySet<string>, id: string): boolean;
}

const MAX_FRAME = 4 * 1024 * 1024;
/** The chunks' lane waits while a connection holds more than this unsent (bytes). */
const BULK_PRESSURE = 1024 * 1024;
/** How many stream ids a keeper reads of one `keeping?`. */
const MAX_KEEP_IDS = 256;
const BATCH = 256;
const MAX_IDS = 10_000;
/** How far back a space's content is compared on connect. */
export const RECENT_MS = 7 * 24 * 60 * 60 * 1000;

/** The scopes of a key's v1 events, read once per length of its log (v1 logs hardly grow any more). */
const scopesOfV1 = new WeakMap<Replica, Map<Did, { seq: number; scopes: Set<string> }>>();
function v1Scopes(replica: Replica, signer: Did): Set<string> {
  let known = scopesOfV1.get(replica);
  if (!known) scopesOfV1.set(replica, (known = new Map()));
  const seq = replica.store.head(signer)?.seq ?? 0;
  const had = known.get(signer);
  if (had?.seq === seq) return had.scopes;
  const scopes = new Set(replica.store.range(signer, 1).map((event) => event.scope));
  known.set(signer, { seq, scopes });
  return scopes;
}

/** The key a space's tags are made with, derived from one of its keys (so the tag never shows the key itself). */
export const authKey = (key: Uint8Array): Uint8Array => sha256(new Uint8Array([...utf8('weave/auth/v2'), ...key]));

/** Which end of the connection made a tag: the one that dialled, or the one that answered. */
export type Role = 'initiator' | 'responder';

/**
 * The protocol this node speaks, said in its hello. 3 since the review before
 * the first public release: tags carry the role, sealed events sign their inner
 * hash (ih), content is numbered in its space (cs), joins prove their link.
 * Nodes before it drop such events as malformed, so the two sides don't sync:
 * the older one gets the farewell and nothing else. 4: a peer says who it is
 * (`id`), and a space goes only to those who may have it (mayReceive); a peer
 * on 3 gets nothing and hears that we're newer.
 */
export const WIRE_VERSION = 4;

/** A space's tag on one connection, made by one end: the other end's tag for the same key differs, so a reflected tag never matches. */
export const spaceTag = (key: Uint8Array, handshakeHash: Uint8Array, role: Role): string => authTag(authKey(key), handshakeHash, role);

/** The same tag from the auth key alone: what a blind holder shows, who can prove a space but not open it. */
export const authTag = (auth: Uint8Array, handshakeHash: Uint8Array, role: Role): string =>
  b64u.encode(hmac(sha256, auth, new Uint8Array([...utf8(`weave/tag/v3/${role}`), ...handshakeHash])));

/** A space's tag as protocol 2 made it, the same at both ends: only for the hello that carries the farewell to a peer still on it. */
export const legacyTag = (key: Uint8Array, handshakeHash: Uint8Array): string => b64u.encode(hmac(sha256, authKey(key), new Uint8Array([...utf8('weave/tag/v2'), ...handshakeHash])));

/** How a peer's protocol stands to ours: `older` peers get the farewell and nothing else; `newer` ones speak ours to us, and our person should update. */
export type PeerStanding = 'current' | 'older' | 'newer';

export class PeerSession2 implements FilePeer {
  readonly replica: Replica;
  readonly stream: PeerStream;
  readonly blobs?: BlobSource;
  readonly files?: FileSource;
  readonly #access: SpaceAccess;
  readonly #handshakeHash: Uint8Array;
  /** Our end of the connection, and the peer's: we tag as ours, and expect theirs. */
  readonly #role: Role;
  readonly #peerRole: Role;
  /** Spaces both ends hold (public always), and those whose sync has started on this connection. */
  #shared = new Set<string>(['public']);
  /** The peer may have what we share (always, without a firewall); behind one, once its hello showed something that admits. */
  #admitted: boolean;
  /** Control events taken from the peer in spaces it's behind in (see MAX_FROM_BEHIND). */
  #takenFromBehind = 0;
  /** Whose public events the peer gets (see SpaceAccess.publicFor), decided by what its hello showed. */
  #publicOk: (author: Did) => boolean = () => true;
  /** May this event of this space go to the peer: always in a space both hold; in public, only of whom it may know. */
  #mayShow(space: string, author: string): boolean {
    return space !== 'public' || this.#publicOk(author as Did);
  }
  /** Spaces the peer proved only the previous key of: it gets their rekey events and nothing else. */
  #behind = new Set<string>();
  /** Spaces the peer showed the key of but may not have (not a member yet): only its join is taken. */
  #pending = new Set<string>();
  /** Shared spaces the peer only reads (SpaceAccess.readOnly): it gets them, nothing it sends in them is taken. */
  #readOnly = new Set<string>();
  /** Who the peer proved to be on this connection, by its last hello. */
  #peerId?: PeerIdentity;
  /** A look again at what the peer may have is due (control events came in). */
  #recheckSoon?: ReturnType<typeof setTimeout>;
  /** Per space whose sync has started, the tag of the key it started with: a new key starts it again. */
  #started = new Map<string, string>();
  /** The tags of the peer's last hello. */
  #peerTags?: unknown[];
  /** The peer reconciles by ranges (stage 7); else it gets id lists. */
  #peerNeg = false;
  /** The peer takes a re-signed event with the v1 event it restates as its proof (`proofs` in its hello). */
  #peerProofs = false;
  /** Set false to speak only id lists (as v0.4–v0.9 do): for tests of the fallback. */
  readonly neg: boolean;
  /** Set false to say nothing of `proofs` (as nodes before it do): for tests of what such a peer gets. */
  readonly proofs: boolean;
  /** The peer takes v1 events one at a time, each in its place (`alone` in its hello). */
  #peerAlone = false;
  /** We do (where the store keeps them apart from the logs). Set false to say nothing of it, as nodes before it do. */
  readonly alone: boolean;
  /** v1 events offered to the peer one at a time on this connection: only those are handed over when it asks. */
  #aloneOffered = new Set<string>();
  /** Asking a keeper again is due (after it was told to let go, or gave something back). */
  #keepSoon?: ReturnType<typeof setTimeout>;
  /** Asked once more after telling a keeper to let go, so the node knows that it did (once per connection). */
  #keepConfirmed = false;
  /** The ids of each `keeping?` we sent and wait for, in order: an id its answer leaves out isn't held there. */
  #keepAsked: string[][] = [];
  /** What the peer said it holds of each of our streams (items), over the answers of this connection. */
  #keepHeld = new Map<string, number>();
  /** As a keeper: we answered a `keeping?` on this connection. */
  #keepAnswered = false;
  /** What the peer is known to hold: v1 heads, and v2 events by canonical id (`<id>+body` with the body). */
  #peerHeads = new Map<string, number>();
  #peerHas = new Set<string>();
  /** null until the peer's first message says which protocol it speaks: 1 for v0.3 (it sends heads first), else what its hello says. */
  #peerVersion: number | null = null;
  /** The peer said a higher version than ours in some hello (it speaks ours to us afterwards, as we do for older peers). */
  #peerNewer = false;
  /** An older peer was given the farewell: once per connection. */
  #toldOlder = false;
  #buffer = '';
  #unsubscribe: () => void;
  #closed = false;

  constructor(replica: Replica, stream: PeerStream, options: { access: SpaceAccess; handshakeHash?: Uint8Array; initiator?: boolean; blobs?: BlobSource; files?: FileSource; neg?: boolean; proofs?: boolean; alone?: boolean }) {
    this.replica = replica;
    this.neg = options.neg !== false;
    this.proofs = options.proofs !== false;
    this.alone = options.alone !== false && replica.takesAlone;
    this.stream = stream;
    this.blobs = options.blobs;
    this.files = options.files;
    this.#access = options.access;
    this.#admitted = !options.access.firewall;
    if (!this.#admitted) this.#shared = new Set();
    const hash = options.handshakeHash ?? (stream as { handshakeHash?: Uint8Array | null }).handshakeHash;
    if (!hash) throw new Error('a v2 session needs the connection’s handshake hash');
    this.#handshakeHash = hash;
    const initiator = options.initiator ?? (stream as { isInitiator?: unknown }).isInitiator;
    if (typeof initiator !== 'boolean') throw new Error('a v2 session needs to know which end of the connection it is');
    this.#role = initiator ? 'initiator' : 'responder';
    this.#peerRole = initiator ? 'responder' : 'initiator';
    this.#unsubscribe = replica.onAppend((record) => {
      // Who may have what follows control events (joins, admissions, removals, keys): looked at again soon.
      if (this.#access.mayReceive && (!isWireItemV2(record.wire) || record.wire.e.class === 'control')) this.#recheckLater();
      if (!this.#admitted) return;
      if (isWireItemV2(record.wire)) this.#offer([record.wire]);
      else this.#offerV1(record.wire);
    });
    stream.on('data', (chunk: { toString(): string }) => this.#receive(chunk.toString()));
    stream.on('close', () => this.close());
    stream.on('error', () => this.close());
    timed('saying hello', () => {
      this.announce();
      if (this.#admitted) this.#welcome();
    });
  }

  /** What a peer we let in gets first: our v1 heads (v0.3 peers start from them) and the blobs we're after. */
  #welcome(): void {
    this.#filesIn();
    this.#send({ t: 'heads', heads: this.#v1Heads() });
    const wanted = this.blobs?.wanted() ?? [];
    if (wanted.length) this.want(wanted);
    for (const [hash, data] of this.#toPush) this.pushBlob(hash, data);
    this.#toPush.clear();
  }

  /** Spaces this connection shares, public included (nothing, with a peer on an older protocol). */
  get shared(): ReadonlySet<string> {
    return this.#shared;
  }

  /** Spaces the peer showed the key of but may not have yet. */
  get pending(): ReadonlySet<string> {
    return this.#pending;
  }

  /** Who the peer proved to be on this connection, if it did. */
  get peerId(): PeerIdentity | undefined {
    return this.#peerId;
  }

  /** Look again at what the peer may have (someone joined, was let in or removed): what it may no longer have stops at once. */
  recheck(): void {
    if (this.#closed || !this.#peerTags || !this.#admitted || !this.#speaks()) return;
    this.#hello(this.#peerTags);
  }

  #recheckLater(): void {
    if (this.#recheckSoon || this.#closed) return;
    this.#recheckSoon = setTimeout(() => {
      this.#recheckSoon = undefined;
      this.recheck();
    }, 150);
    this.#recheckSoon.unref?.();
  }

  /** Our `id` for a hello: who we are on this connection. */
  #ourId(): { key: string; sig: string; by?: { key: string; sig: string } } | undefined {
    const me = this.#access.identity?.();
    if (!me) return undefined;
    return { key: me.key, sig: b64u.encode(me.sign(idMessage(this.#role, this.#handshakeHash))), ...(me.by ? { by: me.by } : {}) };
  }

  /** The peer's `id`, if its signature over its role and this connection's handshake holds. */
  #theirId(id: unknown): PeerIdentity | undefined {
    if (!id || typeof id !== 'object') return undefined;
    const { key, sig, by } = id as { key?: unknown; sig?: unknown; by?: unknown };
    if (!isDid(key) || typeof sig !== 'string' || sig.length > 200) return undefined;
    try {
      if (!verify(b64u.decode(sig), idMessage(this.#peerRole, this.#handshakeHash), publicKeyFromDid(key))) return undefined;
    } catch {
      return undefined;
    }
    const b = by && typeof by === 'object' ? (by as { key?: unknown; sig?: unknown }) : undefined;
    return { key, ...(b && isDid(b.key) && typeof b.sig === 'string' && b.sig.length <= 200 ? { by: { key: b.key, sig: b.sig } } : {}) };
  }

  /** The protocol the peer speaks, once its first message said: 1 for v0.3, else its hello's `v`. */
  get peerVersion(): number | null {
    return this.#peerVersion;
  }

  /** How the peer's protocol stands to ours, once known. */
  get peerStanding(): PeerStanding | undefined {
    if (this.#peerVersion === null) return undefined;
    return this.#peerNewer ? 'newer' : this.#peerVersion < WIRE_VERSION ? 'older' : 'current';
  }

  /** The peer speaks our protocol (or a newer one, in which case it speaks ours to us): what it sends counts. */
  #speaks(): boolean {
    return this.#peerVersion !== null && this.#peerVersion >= WIRE_VERSION;
  }

  #tag(held: HeldSpace, key: Uint8Array, role: Role): string {
    return (held.blind ? authTag : spaceTag)(key, this.#handshakeHash, role);
  }

  /** Tell the peer which spaces this node holds (again, after they changed). A peer on an older protocol was told all it gets. */
  announce(): void {
    if (this.#peerVersion !== null && !this.#speaks()) return;
    const tags = this.#access.spaces().flatMap((held) => held.keys.map((key) => this.#tag(held, key, this.#role)));
    const id = this.#ourId();
    const features = [...(this.neg ? ['neg'] : []), ...(this.files ? ['files'] : []), ...(this.proofs ? ['proofs'] : []), ...(this.alone ? ['alone'] : [])];
    this.#send({ t: 'hello', v: WIRE_VERSION, tags, ...(features.length ? { features } : {}), ...(id ? { id } : {}) });
    // Spaces new here may be ones the peer already said it holds.
    if (this.#peerTags) this.#hello(this.#peerTags);
  }

  want(hashes: string[]): void {
    if (hashes.length && this.#admitted) this.#send({ t: 'want', hashes: hashes.slice(0, 256) });
  }

  /**
   * Whose public events the peer gets may change without what it shares changing (someone new wrote in a shared space):
   * ask publicFor again, and go through the public events once more.
   */
  refreshPublic(): void {
    if (this.#closed || !this.#admitted || !this.#access.publicFor) return;
    this.#publicOk = this.#access.publicFor(this.#shared) ?? (() => true);
    this.#started.set('public', '');
    this.#startSpace('public');
    if (this.#peerHeads.size) this.#sendMissingV1();
    else this.#offerAlone();
  }

  /** A blob for a peer that keeps ours (a person's storage node), or one it asked for that came late. */
  pushBlob(hash: string, data: Uint8Array): void {
    if (this.#admitted) this.#send({ t: 'blob', hash, data: b64u.encode(data) });
    // Not let in yet (its hello is on the way): the blob waits for that, it isn't dropped unheard. A browser's
    // pictures made offline went to its storage node a moment too early, and never again.
    else if (!this.#closed) this.#toPush.set(hash, data);
  }

  /** Blobs to push once the peer is let in. */
  #toPush = new Map<string, Uint8Array>();

  // ---------------------------------------------------------------- large files (files.ts)

  /** The peer speaks files (its hello said so), and it was told it is in (FileSource.peerIn). */
  #peerFiles = false;
  #filesAreIn = false;
  #filesIn(): void {
    if (this.#filesAreIn || !this.#peerFiles || !this.#admitted || this.#closed || !this.files) return;
    this.#filesAreIn = true;
    this.files.peerIn(this);
  }

  fileWant(root: string, outboard: boolean, chunks: number[]): void {
    if (!this.#filesAreIn || (!outboard && !chunks.length)) return;
    if (!chunks.length) return this.#send({ t: 'fwant', root, outboard: true, chunks: [] });
    for (let at = 0; at < chunks.length; at += FWANT_MAX) this.#send({ t: 'fwant', root, ...(outboard && at === 0 ? { outboard: true } : {}), chunks: chunks.slice(at, at + FWANT_MAX) });
  }

  pushChunk(root: string, i: number, data: Uint8Array): void {
    if (this.#filesAreIn) this.#queueBulk({ t: 'fchunk', root, i, data: b64u.encode(data) });
  }

  /** Chunks waiting on the lane, not written yet. */
  get bulkWaiting(): number {
    return this.#bulk.length;
  }

  pushOutboard(root: string, packed: Uint8Array): void {
    if (this.#filesAreIn) this.#send({ t: 'fout', root, leaves: b64u.encode(packed) });
  }

  #fileMessage(m: Extract<Message2, { t: 'fwant' | 'fout' | 'fchunk' | 'fnone' }>): void {
    const files = this.files!;
    if (typeof m.root !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(m.root)) return;
    const indexes = (v: unknown): number[] => (Array.isArray(v) ? v.slice(0, FWANT_MAX).filter((i): i is number => Number.isSafeInteger(i) && i >= 0) : []);
    switch (m.t) {
      case 'fwant': {
        const missing: number[] = [];
        let noOutboard = false;
        if (m.outboard) {
          const packed = files.outboard(m.root);
          if (packed) this.#send({ t: 'fout', root: m.root, leaves: b64u.encode(packed) });
          else noOutboard = true;
        }
        for (const i of indexes(m.chunks)) {
          const data = files.chunk(m.root, i);
          if (data) this.#queueBulk({ t: 'fchunk', root: m.root, i, data: b64u.encode(data) });
          else missing.push(i);
        }
        if (missing.length || noOutboard) this.#send({ t: 'fnone', root: m.root, chunks: missing, ...(noOutboard ? { outboard: true } : {}) });
        break;
      }
      case 'fout':
        if (typeof m.leaves === 'string') files.receiveOutboard(m.root, b64u.decode(m.leaves), this);
        break;
      case 'fchunk':
        if (Number.isSafeInteger(m.i) && m.i >= 0 && typeof m.data === 'string') files.receiveChunk(m.root, m.i, b64u.decode(m.data), this);
        break;
      case 'fnone':
        files.receiveNone(m.root, indexes(m.chunks), m.outboard === true, this);
        break;
    }
  }

  /** The chunks' lane: written one at a time, each after what came before it had a turn, while the connection takes more. */
  #bulk: string[] = [];
  #bulkBusy = false;
  #queueBulk(message: Message2): void {
    if (this.#closed) return;
    this.#bulk.push(JSON.stringify(message) + '\n');
    this.#pumpBulk();
  }
  #pumpBulk(): void {
    if (this.#bulkBusy || this.#closed || !this.#bulk.length) return;
    this.#bulkBusy = true;
    const go = () => {
      this.#bulkBusy = false;
      if (this.#closed || !this.#bulk.length) return;
      // A WebSocket that hasn't sent what it has: wait a little and look again.
      if ((this.stream.pressure?.() ?? 0) > BULK_PRESSURE) {
        this.#bulkBusy = true;
        setTimeout(go, 15);
        return;
      }
      const more = this.stream.write(this.#bulk.shift()!);
      this.#bulkBusy = true;
      // A stream that said "enough" (write gave false) goes on when it drained; otherwise after the next turn.
      if (more === false && typeof (this.stream as { once?: unknown }).once === 'function') (this.stream as unknown as { once(e: string, f: () => void): void }).once('drain', go);
      else setTimeout(go, 0);
    };
    setTimeout(go, 0);
  }

  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    this.#bulk.length = 0;
    if (this.#filesAreIn) this.files?.peerOut(this);
    if (this.#keepSoon) clearTimeout(this.#keepSoon);
    if (this.#recheckSoon) clearTimeout(this.#recheckSoon);
    this.#unsubscribe();
    this.stream.destroy();
  }

  #send(message: Message2): void {
    if (!this.#closed) this.stream.write(JSON.stringify(message) + '\n');
  }

  #receive(text: string): void {
    this.#buffer += text;
    if (this.#buffer.length > MAX_FRAME) return this.close();
    let newline: number;
    while ((newline = this.#buffer.indexOf('\n')) >= 0) {
      const line = this.#buffer.slice(0, newline);
      this.#buffer = this.#buffer.slice(newline + 1);
      let message: Message2;
      try {
        message = JSON.parse(line);
      } catch {
        return this.close();
      }
      if (!message || typeof message !== 'object') return this.close();
      // One message a peer sends must never take the process down: what can't be handled is dropped.
      try {
        // Counted by what the peer said (spent.ts): a node that was busy for seconds can say on which kind of message.
        timed(`a peer's ${typeof message.t === 'string' ? message.t.slice(0, 16) : 'message'}`, () => this.#handle(message));
      } catch {
        // ignore this message
      }
    }
  }

  #handle(message: Message2): void {
    // The first message tells the versions apart: v0.4 and later say hello first (with their protocol's number since 3), v0.3 sends its heads.
    if (this.#peerVersion === null) this.#peerVersion = message.t === 'hello' ? (Number.isSafeInteger(message.v) && message.v >= 2 ? message.v : 2) : 1;
    // What a peer on an older protocol sends never counts; v0.3 peers still get v1 logs and blobs, as they did.
    const v2 = this.#speaks();
    const serves = v2 || this.#peerVersion === 1;
    // Behind the firewall, a peer not let in is heard only saying hello; a v0.3 peer (heads first) proves nothing, ever.
    if (!this.#admitted && message.t !== 'hello') return this.#peerVersion === 1 ? this.close() : undefined;
    switch (message.t) {
      case 'hello': {
        if (this.#peerVersion === 1) break;
        const v = Number.isSafeInteger(message.v) && message.v >= 2 ? message.v : 2;
        if (v < WIRE_VERSION) {
          this.#tellOlder(Array.isArray(message.tags) ? message.tags : [], v);
          break;
        }
        // A newer peer's first hello is in its own protocol (its tags match nothing here); it then says hello in ours, as we do for older peers.
        if (v > WIRE_VERSION) this.#peerNewer = true;
        if (v2 && Array.isArray(message.tags)) {
          this.#peerNeg = this.neg && Array.isArray(message.features) && message.features.includes('neg');
          this.#peerFiles = !!this.files && Array.isArray(message.features) && message.features.includes('files');
          this.#peerProofs = Array.isArray(message.features) && message.features.includes('proofs');
          this.#peerAlone = Array.isArray(message.features) && message.features.includes('alone');
          this.#filesIn();
          this.#peerId = this.#theirId(message.id);
          this.#hello(message.tags, v === WIRE_VERSION);
        }
        break;
      }
      case 'neg':
        if (v2 && this.neg && this.#shared.has(message.space) && typeof message.since === 'string' && Array.isArray(message.ranges)) {
          const until = typeof message.until === 'string' ? message.until : undefined;
          const step = reconcileStep(this.#reconItems(message.space, message.since, until, !!message.bare), expand(message.ranges).slice(0, 4096));
          // The side that started the exchange keeps saying so; replies come from the other side.
          if (step.reply.length) this.#send({ t: 'neg', space: message.space, since: message.since, ...(until ? { until } : {}), ...(message.bare ? { bare: true as const } : {}), ...(message.init ? {} : { init: true as const }), ranges: compact(step.reply) });
          // As with id lists, whoever asked fetches, by its own rules; the other side's turn is its own exchange.
          if (!message.init) this.#fetchLacking(message.space, step.lacking, !!message.bare);
        }
        break;
      case 'heads':
        if (serves && message.heads && typeof message.heads === 'object') {
          for (const [signer, seq] of Object.entries(message.heads)) if (Number.isSafeInteger(seq)) this.#notePeerHead(signer, seq);
          this.#sendMissingV1();
        }
        break;
      case 'events':
        // From v0.3 peers nothing is taken: their history is frozen where it was when we moved.
        if (v2 && Array.isArray(message.events)) {
          for (const event of message.events) {
            const e = event as Partial<WeaveEvent>;
            if (typeof e.signer === 'string' && Number.isSafeInteger(e.seq)) this.#notePeerHead(e.signer, e.seq!);
            this.replica.ingest(event);
          }
        }
        break;
      case 'v1':
        // v1 events offered one at a time: those not here are asked for.
        if (v2 && this.alone && Array.isArray(message.ids)) {
          const want = message.ids.slice(0, 4096).filter((id): id is [string, number] => Array.isArray(id) && typeof id[0] === 'string' && Number.isSafeInteger(id[1]) && !this.replica.hasNumber(id[0] as Did, id[1]));
          for (let i = 0; i < want.length; i += 1024) this.#send({ t: 'v1want', ids: want.slice(i, i + 1024) });
        }
        break;
      case 'v1want':
        if (v2 && Array.isArray(message.ids)) {
          const events: WeaveEvent[] = [];
          for (const id of message.ids.slice(0, 4096)) {
            if (!Array.isArray(id) || typeof id[0] !== 'string' || !Number.isSafeInteger(id[1]) || !this.#aloneOffered.has(`${id[0]} ${id[1]}`)) continue;
            const event = this.replica.v1At(id[0] as Did, id[1]);
            // Looked at again: what the peer may have can have changed since the offer.
            if (event && this.#aloneFor(event)) events.push(event);
          }
          for (let i = 0; i < events.length; i += BATCH) this.#send({ t: 'v1events', events: events.slice(i, i + BATCH) });
        }
        break;
      case 'v1events':
        // Each in a place this connection shares, and nothing where the peer only reads.
        if (v2 && this.alone && Array.isArray(message.events)) {
          for (const event of message.events) {
            const scope = (event as Partial<WeaveEvent> | null)?.scope;
            if (typeof scope !== 'string' || !this.#shared.has(scope) || this.#readOnly.has(scope)) continue;
            this.replica.ingestAlone(event);
          }
        }
        break;
      case 'chains':
        if (v2 && this.#shared.has(message.space) && message.heads && typeof message.heads === 'object') this.#sendChains(message.space, message.heads);
        break;
      case 'sync':
        if (v2 && this.#shared.has(message.space) && typeof message.since === 'string') {
          const until = typeof message.until === 'string' ? message.until : undefined;
          const ids = this.replica.store.inSpace2(message.space, message.since, until).filter(({ event }) => event.class === 'content' && this.#mayShow(message.space, event.author)).map(({ id }) => id);
          for (let i = 0; i < ids.length; i += MAX_IDS) this.#send({ t: 'have', space: message.space, ids: ids.slice(i, i + MAX_IDS), ...(message.bare ? { bare: true as const } : {}) });
        }
        break;
      case 'have':
        if (v2 && this.#shared.has(message.space) && Array.isArray(message.ids)) this.#fetchLacking(message.space, message.ids.filter((x): x is string => typeof x === 'string'), !!message.bare);
        break;
      case 'fetch':
        if (v2 && this.#shared.has(message.space) && Array.isArray(message.ids)) {
          const items: WireItemV2[] = [];
          for (const id of message.ids.slice(0, MAX_IDS)) {
            const record = typeof id === 'string' ? this.replica.record2(id) : undefined;
            // Only what belongs to the space asked about, which both hold.
            if (record && record.scope === message.space && isWireItemV2(record.wire) && this.#mayShow(message.space, record.wire.e.author)) items.push(message.bare ? { e: record.wire.e } : record.wire);
          }
          // Asked for, so lacked: sent again even if it was before (turned away while the peer couldn't take it yet).
          if (!message.bare) for (const item of items) this.#peerHas.delete(`${canonicalIdV2(item.e)}+body`);
          this.#sendItems(items);
        }
        break;
      case 'keys':
        // Only from a peer that holds a space we hold too; taken by the node, never stored as they come.
        if (v2 && (this.#shared.has(message.space) || this.#behind.has(message.space) || this.#peerHasKeyOf(message.space)) && Array.isArray(message.items)) {
          const items = message.items.filter((item): item is WireItemV2 => isWireItemV2(item) && item.e.space === message.space && item.e.class === 'control' && verifyEventV2(item.e));
          if (items.length) this.#access.offerKeys?.(items);
        }
        break;
      case 'items':
        if (v2 && Array.isArray(message.items)) {
          const items: unknown[] = message.items;
          this.replica.batch(() => {
            for (const item of items) {
              if (!isWireItemV2(item)) continue;
              if (this.#readOnly.has(item.e.space)) continue;
              if (!this.#shared.has(item.e.space)) {
                // From a peer behind in a space, only a join the node accepts (one that came in before our newer key was
                // made), and only a few: someone behind may be someone removed. The same from a peer that holds the key
                // but isn't a member yet: its join is what makes it one.
                if ((!this.#behind.has(item.e.space) && !this.#pending.has(item.e.space)) || item.e.class !== 'control' || this.#takenFromBehind >= MAX_FROM_BEHIND || !this.#access.fromBehind?.(item)) continue;
                this.#takenFromBehind++;
              }
              // Marked as held by the peer before taking it, so accepting it doesn't echo it back.
              this.#notePeerHas(item);
              this.replica.ingest(item);
            }
          });
        }
        break;
      case 'keeping?':
        if (v2 && Array.isArray(message.ids) && this.#access.keep) {
          const streams: Record<string, string[]> = {};
          const held: string[] = [];
          // An owner on a Weave with keepers sends what a stream lacks at every ask, and nothing is taken any more:
          // such an owner gets what we hold in our first answer on a connection (to take back what it lost) and not
          // again, so it has nothing to send over and over.
          const again = this.#keepAnswered && message.choice !== true;
          for (const id of message.ids.filter((x): x is string => typeof x === 'string').slice(0, MAX_KEEP_IDS)) {
            const tags = this.replica.store.keepTags(id);
            if (!tags.length) continue;
            held.push(id);
            if (!again) streams[id] = tags;
          }
          if (held.length) this.#access.keep.asked?.(this.#shared, held);
          this.#keepAnswered = true;
          this.#send({ t: 'keeping', streams });
        }
        break;
      case 'keeping':
        if (v2 && message.streams && typeof message.streams === 'object' && this.#access.keep) {
          const mine = new Map(this.#access.keep.streams(this.#shared).map((s) => [s.id, s]));
          // An answer nobody asked for would be matched to the wrong question: not taken.
          const asked = this.#keepAsked.shift();
          if (!asked) break;
          // What this answer was asked about and leaves out isn't held there (any more).
          for (const id of asked) if (!Object.hasOwn(message.streams, id)) this.#keepHeld.delete(id);
          let told = false;
          for (const [id, tags] of Object.entries(message.streams)) {
            const stream = mine.get(id);
            if (!stream || !Array.isArray(tags)) continue;
            const ours = new Set(stream.tags);
            const theirs = new Set(tags.filter((t): t is string => typeof t === 'string'));
            this.#keepHeld.set(id, theirs.size);
            // It holds what we don't: we lost it, it's ours to take back.
            if ([...theirs].some((t) => !ours.has(t))) this.#send({ t: 'kept?', id });
            // Our person decided that this copy goes, and nothing of it is ours to take back: it lets the stream go.
            // Never while we're missing something, and never without that decision.
            else if (stream.drop && theirs.size) {
              this.#send({ t: 'drop', id });
              told = true;
            }
          }
          // Where things stand is told once every part is answered: a part alone would say too little.
          if (!this.#keepAsked.length) {
            let held = 0;
            for (const [id, items] of this.#keepHeld) if (mine.has(id)) held += items;
            this.#access.keep.holds?.(this.#shared, held);
          }
          // Told to let go: asked once more, so the node knows that it did.
          if (told && !this.#keepConfirmed) {
            this.#keepConfirmed = true;
            this.#askKeepingSoon();
          }
        }
        break;
      case 'drop':
        // Only the owner can name a stream's id (it comes from their secret and our key): theirs to let go. Where the
        // node knows whose a stream is, nobody else's word lets it go.
        if (v2 && typeof message.id === 'string' && this.#access.keep && this.#access.keep.mayDrop?.(this.#shared, message.id) !== false) this.replica.store.keepDrop(message.id);
        break;
      case 'kept?':
        if (v2 && typeof message.id === 'string') {
          const items = this.replica.store.keepItems(message.id);
          for (let i = 0; i < items.length; i += BATCH) this.#send({ t: 'kept', id: message.id, items: items.slice(i, i + BATCH) });
        }
        break;
      case 'kept':
        if (v2 && typeof message.id === 'string' && Array.isArray(message.items) && this.#access.keep) {
          // What came back may show more to ask for (our own space lists our small spaces): asked again, but only when
          // something of it was new, so a keeper holding what we can't take isn't asked in a loop.
          if (this.#access.keep.take(message.id, message.items.filter((i) => i && typeof i.tag === 'string' && typeof i.data === 'string')) > 0) this.#askKeepingSoon();
        }
        break;
      case 'open':
        // The peer let us have these spaces just now: what we asked of them before got nothing, so we ask again.
        if (v2 && Array.isArray(message.spaces)) {
          for (const space of message.spaces.slice(0, 1000)) {
            if (typeof space !== 'string' || !this.#shared.has(space)) continue;
            this.#startSpace(space);
          }
        }
        break;
      case 'want':
        if (serves && Array.isArray(message.hashes) && this.blobs) {
          for (const hash of message.hashes.slice(0, 256)) {
            const data = typeof hash === 'string' ? this.blobs.get(hash) : undefined;
            if (data) this.#send({ t: 'blob', hash, data: b64u.encode(data) });
          }
        }
        break;
      case 'blob':
        if (serves && typeof message.hash === 'string' && typeof message.data === 'string' && this.blobs) this.blobs.receive(message.hash, b64u.decode(message.data));
        break;
      case 'fwant':
      case 'fout':
      case 'fchunk':
      case 'fnone':
        if (v2 && this.#peerFiles) this.#fileMessage(message);
        break;
    }
  }

  /**
   * A peer on an older protocol: it shares nothing with us (not even public) and
   * gets one thing, once: the node's farewell in each group and project it showed
   * a key of, so its person hears why nothing else comes. Served as that protocol
   * reads it: a hello of its version with role-less tags (so it takes the spaces
   * as shared), then the farewell events, signed without the fields it rejects.
   */
  #tellOlder(tags: unknown[], v = 2): void {
    this.#shared = new Set();
    this.#pending = new Set();
    this.#started.clear();
    // Protocol 3 reads our hello as a newer peer's: its person hears to update. Nothing else goes to it.
    if (this.#toldOlder || v >= 3) return;
    this.#toldOlder = true;
    const held = this.#access.spaces().filter((h) => !h.blind); // the older tags need the key itself
    this.#send({ t: 'hello', v: 2, tags: held.flatMap(({ keys }) => keys.map((key) => legacyTag(key, this.#handshakeHash))) });
    const theirs = new Set(tags.filter((t): t is string => typeof t === 'string'));
    const shown = new Set(held.filter(({ keys }) => keys.some((key) => theirs.has(legacyTag(key, this.#handshakeHash)))).map((h) => h.space));
    const items = (this.#access.farewells?.() ?? []).filter((item) => shown.has(item.e.space));
    for (let i = 0; i < items.length; i += BATCH) this.#send({ t: 'items', items: items.slice(i, i + BATCH) });
  }

  /**
   * The peer's spaces: start syncing those newly shared. Behind the firewall, the first hello (in our protocol) that
   * shows something admitting lets the peer in; one that shows nothing closes the connection (`final`: not for a
   * newer peer's first hello, in its own protocol, nor for our own spaces changing).
   */
  #hello(tags: unknown[], final = false): void {
    this.#peerTags = tags;
    const theirs = new Set(tags.filter((t): t is string => typeof t === 'string'));
    const shared = new Set(['public']);
    const behind = new Set<string>();
    const pending = new Set<string>();
    const startedWith = new Map<string, string>([['public', '']]);
    let admits = false;
    const may = this.#access.mayReceive;
    for (const held of this.#access.spaces()) {
      const { space, keys, proof, admits: lets } = held;
      // The peer's tags are made as the other end: our own tags, echoed back, match nothing here.
      const theirTag = (key: Uint8Array) => this.#tag(held, key, this.#peerRole);
      const [current, ...earlier] = keys;
      const now = !!current && theirs.has(theirTag(current));
      const before = !now && earlier.some((key) => theirs.has(theirTag(key)));
      if ((now || before) && lets !== false) admits = true;
      // A proof is only that: nothing of it is synced.
      if (proof) continue;
      if (keys[0]) startedWith.set(space, theirTag(keys[0]));
      // The key alone isn't enough: a peer that may not have the space (not a member, yet) gets nothing of it.
      if ((now || before) && may && !may(space, this.#peerId)) pending.add(space);
      else if (now) shared.add(space);
      else if (before) behind.add(space);
    }
    if (!this.#admitted) {
      if (!admits) {
        if (final) this.close();
        return;
      }
      this.#admitted = true;
      this.#publicOk = this.#access.publicFor?.(shared) ?? (() => true);
      this.#welcome();
    }
    // Whose public events it gets follows what it shares: more shared, more to compare again (and v1 logs to send).
    const sharedBefore = [...this.#shared].sort().join(',');
    this.#shared = shared;
    this.#readOnly = new Set([...shared].filter((space) => this.#access.readOnly?.(space, this.#peerId)));
    if (this.#access.publicFor && [...shared].sort().join(',') !== sharedBefore) {
      this.#publicOk = this.#access.publicFor(shared) ?? (() => true);
      this.#started.delete('public');
      if (this.#peerHeads.size) this.#sendMissingV1();
    }
    // v1 events of the places shared now, for a peer their logs aren't for: one at a time. A look again may come
    // after the node closed its store (a timer of this session's): then there is nothing to offer.
    try {
      this.#offerAlone();
    } catch {
      // The store is gone.
    }
    for (const space of behind) {
      if (this.#behind.has(space)) continue;
      this.#sendKeys(space);
      this.#askChains(space);
    }
    this.#behind = behind;
    // A newcomer's join is in its chains: asked for, so it can become a member here. Asked again at every look: a join
    // that came before the key that signed it was known here was turned away, and only asking brings it again.
    for (const space of pending) this.#askChains(space);
    // Let in since: what it asked for while it wasn't came to nothing, so it asks again; and we ask again too, as what
    // it sent us meanwhile was turned away.
    const opened = [...this.#pending].filter((space) => shared.has(space));
    if (opened.length) this.#send({ t: 'open', spaces: opened });
    for (const space of opened) this.#started.delete(space);
    this.#pending = pending;
    // What is held is listed once for all of them (listing may cost: a node derives its direct chats for it).
    let pulled: Map<string, HeldSpace['pulled']> | undefined;
    for (const space of shared) {
      const key = startedWith.get(space) ?? '';
      if (this.#started.get(space) === key) continue;
      this.#started.set(space, key);
      pulled ??= new Map(this.#access.spaces().map((h) => [h.space, h.pulled]));
      this.#startSpace(space, pulled.get(space) ?? false);
    }
    // A space the peer left starts again if it comes back.
    for (const space of this.#started.keys()) if (!shared.has(space)) this.#started.delete(space);
    this.#askKeeping();
  }

  /** Ask the peer what it still holds of our streams (it answers only for those it holds). */
  #askKeeping(): void {
    const streams = this.#access.keep?.streams(this.#shared) ?? [];
    // A keeper reads so many ids per question: asked in parts, the streams with something in them first.
    const ids = [...streams.filter((s) => s.tags.length), ...streams.filter((s) => !s.tags.length)].map((s) => s.id);
    for (let i = 0; i < ids.length; i += MAX_KEEP_IDS) {
      const part = ids.slice(i, i + MAX_KEEP_IDS);
      this.#keepAsked.push(part);
      this.#send({ t: 'keeping?', ids: part, choice: true });
    }
    // A peer that never answers doesn't make this grow.
    if (this.#keepAsked.length > 64) this.#keepAsked.splice(0, this.#keepAsked.length - 64);
  }

  #askKeepingSoon(): void {
    if (this.#keepSoon || !this.#speaks() || !this.#access.keep) return;
    this.#keepSoon = setTimeout(() => {
      this.#keepSoon = undefined;
      this.#askKeeping();
    }, 500);
    this.#keepSoon.unref?.();
  }

  #startSpace(space: string, pulledIn?: HeldSpace['pulled'] | false): void {
    // The space is read once for its newest content and its chains' heads (a hello starts every shared space: a
    // browser with 76 of them was held for three seconds reading each several times).
    const stored = this.replica.store.inSpace2(space);
    let newest = '';
    for (const { event } of stored) if (event.class === 'content' && event.time > newest) newest = event.time;
    this.#askChains(space, stored);
    const pulled = pulledIn === undefined ? this.#access.spaces().find((h) => h.space === space)?.pulled : pulledIn;
    if (pulled) {
      // Bodies for the recent window; envelopes of the rest (with the bodies this node keeps).
      this.#syncRange(space, new Date(Date.now() - pulled.windowMs).toISOString(), undefined, false);
      this.#syncRange(space, '', undefined, true);
      return;
    }
    // By ranges, everything costs only its differences; by id lists, the last week (or all, for a newcomer).
    const since = this.#peerNeg || !newest ? '' : new Date(Date.parse(newest) - RECENT_MS).toISOString();
    this.#syncRange(space, since, undefined, false);
  }

  /**
   * Ask the peer for a space's control events we lack. Also of a peer behind in it: someone who joined just before we
   * made a newer key holds only the older one, and their join must reach us before they can get the newer one.
   */
  #askChains(space: string, stored = this.replica.store.inSpace2(space)): void {
    const heads: Record<string, number> = {};
    for (const { event } of stored) if (event.class === 'control') heads[event.signer] = Math.max(heads[event.signer] ?? 0, event.seq);
    this.#send({ t: 'chains', space, heads });
  }

  /** Ask the peer for a space's content between two times, bodies included ("load older"). */
  fetchRange(space: string, since: string, until: string): void {
    if (this.#shared.has(space)) this.#syncRange(space, since, until, false);
  }

  /** Compare a stretch of a space with the peer: by ranges if it can, else by id lists. */
  #syncRange(space: string, since: string, until: string | undefined, bare: boolean): void {
    const context = { space, since, ...(until ? { until } : {}), ...(bare ? { bare: true as const } : {}) };
    if (this.#peerNeg) this.#send({ t: 'neg', ...context, init: true, ranges: compact(openRanges(this.#reconItems(space, since, until, bare))) });
    else this.#send({ t: 'sync', ...context });
  }

  /** What a stretch of a space holds, for reconciling: events with their bodies, or (bare) every envelope. */
  #reconItems(space: string, since: string, until: string | undefined, bare: boolean): ReconItem[] {
    return this.replica.store
      .inSpace2(space, since, until)
      .filter(({ event }) => event.class === 'content' && this.#mayShow(space, event.author) && (bare || (this.replica.store.hasBody ? this.replica.store.hasBody(event.body) : this.replica.store.body(event.body) !== undefined)))
      .map(({ id, event }) => ({ key: reconKey(event.time, id), id }))
      .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  }

  /** Ids the peer holds and we may lack: fetch the events (with bodies where we keep them), not what we forgot on purpose. */
  #fetchLacking(space: string, ids: string[], bare: boolean): void {
    const full: string[] = [];
    const envelopes: string[] = [];
    for (const id of ids) {
      this.#peerHas.add(id);
      const held = this.replica.store.get2(id);
      const bodyLacking = !held || (held.event.class === 'content' && this.replica.store.body(held.event.body) === undefined && !this.replica.store.forgotten(held.event.body));
      const wanted = !bare || this.#access.wantsBody?.(space, id) !== false;
      if (bodyLacking && wanted) full.push(id);
      else if (!held) envelopes.push(id);
    }
    for (let i = 0; i < full.length; i += MAX_IDS) this.#send({ t: 'fetch', space, ids: full.slice(i, i + MAX_IDS) });
    for (let i = 0; i < envelopes.length; i += MAX_IDS) this.#send({ t: 'fetch', space, ids: envelopes.slice(i, i + MAX_IDS), bare: true });
  }

  /** A space's rekey events, for a peer that holds only its previous key. */
  #sendKeys(space: string): void {
    const items = this.replica.store
      .inSpace2(space)
      .filter(({ event }) => event.class === 'control' && /\.rekey$/.test(event.kind))
      .map(({ event }): WireItemV2 => ({ e: event }));
    if (items.length) this.#send({ t: 'keys', space, items });
  }

  /** Does the peer's last hello show any key we hold of this space? (Keys come from someone ahead of us, whose current key we don't hold yet.) */
  #peerHasKeyOf(space: string): boolean {
    const theirs = new Set((this.#peerTags ?? []).filter((t): t is string => typeof t === 'string'));
    return this.#access.spaces().some((held) => held.space === space && held.keys.some((key) => theirs.has(this.#tag(held, key, this.#peerRole))));
  }

  /** Control events of a space the peer lacks, in chain order per signer. */
  #sendChains(space: string, theirs: Record<string, unknown>): void {
    const items: WireItemV2[] = [];
    const control = this.replica.store.inSpace2(space).filter(({ event }) => event.class === 'control' && this.#mayShow(space, event.author));
    control.sort((a, b) => (a.event.signer === b.event.signer ? (a.event as { seq: number }).seq - (b.event as { seq: number }).seq : a.event.signer.localeCompare(b.event.signer)));
    for (const { event } of control) {
      const peerSeq = Number.isSafeInteger(theirs[event.signer]) ? (theirs[event.signer] as number) : 0;
      if (event.class !== 'control' || event.seq <= peerSeq) continue;
      // Asked for, so lacked: sent again even if it was before (a peer turns away a join whose key it didn't know yet).
      this.#peerHas.delete(`${canonicalIdV2(event)}+body`);
      items.push({ e: event });
    }
    this.#sendItems(items);
  }

  #notePeerHas(item: WireItemV2): void {
    const id = canonicalIdV2(item.e);
    this.#peerHas.add('b' in item || item.e.class === 'control' ? `${id}+body` : id);
  }

  /** New v2 events: to the peer if it shares their space and doesn't have them yet (a peer on an older protocol shares none). */
  #offer(items: WireItemV2[]): void {
    if (this.#peerVersion !== null && !this.#speaks()) return;
    this.#sendItems(items.filter((item) => this.#shared.has(item.e.space) && this.#mayShow(item.e.space, item.e.author)));
    // A new key of a space the peer is behind in: theirs to take, if a box is for them.
    for (const item of items) if (this.#behind.has(item.e.space) && item.e.class === 'control' && /\.rekey$/.test(item.e.kind)) this.#send({ t: 'keys', space: item.e.space, items: [{ e: item.e }] });
  }

  #sendItems(items: WireItemV2[]): void {
    const out: WireItemV2[] = [];
    for (const item of items) {
      const id = canonicalIdV2(item.e);
      // A re-signed event goes with the v1 event it restates, where the peer takes that as its proof: it then needs
      // nothing of the key's v1 log (its body is in the v1 event, so it isn't sent twice).
      const proof = this.#peerProofs ? this.replica.proofOf(item.e) : undefined;
      const withBody = 'b' in item || item.e.class === 'control' || !!proof;
      if (this.#peerHas.has(`${id}+body`) || (!withBody && this.#peerHas.has(id))) continue;
      this.#peerHas.add(withBody ? `${id}+body` : id);
      out.push(proof ? { e: item.e, w: proof } : item);
    }
    for (let i = 0; i < out.length; i += BATCH) this.#send({ t: 'items', items: out.slice(i, i + BATCH) });
  }

  // ---------------------------------------------------------------- v1 logs

  /**
   * Keys whose v1 logs travel: those that never wrote v2 (frozen history), root keys (the identity foundation), and
   * keys that signed their v1 events again as v2 (`was`): a node takes those only with the v1 original, so one that
   * came after v0.4 needs it too (E and Liane, 2.11.2026: a profile from before v0.4 never showed for them).
   */
  #sendsV1(signer: Did): boolean {
    return this.#peerVersion === 1 || this.replica.store.number2(signer) === 0 || !this.replica.authority.grant(signer) || this.replica.store.range(signer, 1, 1).length > 0;
  }

  /**
   * Does a key's v1 log go to this peer? A log is one chain over everything the key wrote, in every place: it goes
   * whole or not at all. So it goes only to whom all of it is for: one of the person's own devices (which shares
   * `self`), and a peer that shares every place in it (a root key's log of nothing but identity and delegations, all
   * public, goes to anyone who may know the person). Everyone else gets what is for them one event at a time: what
   * the key re-signed as v2 with its v1 original as proof (#sendItems), the rest as v1 events by themselves, each in
   * its place (#offerAlone).
   *
   * Until 3.12.2026 a log went whole to anyone it held something for: a profile in it took the key's direct chats
   * and other projects along, sealed, to everyone who shared a group with its person. A peer from before `proofs` or
   * `alone` (v0.41 and older) takes events no other way, and no longer gets such a log: what the key wrote stays away
   * from it until it is updated.
   */
  #v1Goes(signer: Did): boolean {
    if (!this.#sendsV1(signer)) return false;
    if (this.#shared.has('self')) return true;
    if (this.replica.restated(signer)) return false;
    const scopes = v1Scopes(this.replica, signer);
    if (!scopes.size) return false;
    for (const scope of scopes) if (!this.#shared.has(scope)) return false;
    return true;
  }

  #v1Heads(): Record<string, number> {
    const heads: Record<string, number> = {};
    for (const [signer, seq] of Object.entries(this.replica.heads())) if (this.#sendsV1(signer as Did) && this.#publicOk(this.replica.authority.personOf(signer as Did))) heads[signer] = seq;
    return heads;
  }

  #notePeerHead(signer: string, seq: number): void {
    if (seq > (this.#peerHeads.get(signer) ?? 0)) this.#peerHeads.set(signer, seq);
  }

  /** May this v1 event go to the peer by itself: in a place the two share, of someone it may know, and not restated (that goes as v2). */
  #aloneFor(event: WeaveEvent): boolean {
    return this.#shared.has(event.scope) && this.#publicOk(this.replica.authority.personOf(event.signer)) && !this.replica.store.byNumber(event.signer, event.seq);
  }

  /**
   * v1 events for this peer whose log isn't (#v1Goes): offered by key and number, each in a place the two share. The
   * peer asks for those it hasn't, so a frozen history costs its numbers per connection, not its events.
   */
  #offerAlone(events?: WeaveEvent[]): void {
    if (!this.#peerAlone || !this.#speaks()) return;
    const goes = new Map<Did, boolean>();
    const ids: Array<[string, number]> = [];
    for (const event of events ?? [...this.#shared].flatMap((scope) => this.replica.v1In(scope))) {
      const key = `${event.signer} ${event.seq}`;
      if (this.#aloneOffered.has(key) || !this.#aloneFor(event)) continue;
      let whole = goes.get(event.signer);
      if (whole === undefined) goes.set(event.signer, (whole = this.#v1Goes(event.signer)));
      if (whole) continue;
      this.#aloneOffered.add(key);
      ids.push([event.signer, event.seq]);
    }
    for (let i = 0; i < ids.length; i += 1024) this.#send({ t: 'v1', ids: ids.slice(i, i + 1024) });
  }

  #sendMissingV1(): void {
    for (const [signer, seq] of Object.entries(this.#v1Heads())) {
      const peerSeq = this.#peerHeads.get(signer) ?? 0;
      if (seq <= peerSeq || !this.#v1Goes(signer as Did)) continue;
      const missing = this.replica.store.range(signer as Did, peerSeq + 1);
      for (let i = 0; i < missing.length; i += BATCH) this.#send({ t: 'events', events: missing.slice(i, i + BATCH) });
      this.#peerHeads.set(signer, seq);
    }
    this.#offerAlone();
  }

  #offerV1(event: WeaveEvent): void {
    if (!this.#publicOk(this.replica.authority.personOf(event.signer))) return;
    if (!this.#v1Goes(event.signer)) return this.#offerAlone([event]);
    if ((this.#peerHeads.get(event.signer) ?? 0) >= event.seq || !this.replica.store.get(event.signer, event.seq)) return;
    this.#send({ t: 'events', events: [event] });
    this.#peerHeads.set(event.signer, event.seq);
  }
}
