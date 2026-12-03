import type { Did } from './keys.ts';
import type { WeaveEvent } from './events.ts';
import type { Json } from './bytes.ts';
import type { ControlEventV2, EventV2 } from './eventsV2.ts';

/** A v2 event as stored: under its canonical id (the v1 id it re-signs, else its own). */
export interface StoredV2 {
  id: string;
  event: EventV2;
  /** A content event's body, when the store read it along (all2 does); else look it up with body(). */
  body?: Json;
}

/**
 * Append-only storage of the events a node holds. Validation happens in
 * Replica, not here.
 *
 * - v1: one log per signing key, by seq (the identity foundation, and history
 *   from before v0.4).
 * - v2: events by canonical id, by (signer, n), control chains by (signer,
 *   space, seq), and content bodies by hash, apart from their events.
 */
export interface LogStore {
  /** Run `fn` as one write, where a commit costs something (a browser's file system: ten times a batch). */
  transaction?<T>(fn: () => T): T;

  head(signer: Did): WeaveEvent | undefined;
  get(signer: Did, seq: number): WeaveEvent | undefined;
  /** Events with `from <= seq <= to` (to defaults to the head). */
  range(signer: Did, from: number, to?: number): WeaveEvent[];
  append(event: WeaveEvent): void;
  signers(): Did[];
  /**
   * A key's v1 event held by itself, apart from its log: the original that a re-signed (v2, `was`) event restates,
   * kept as that event's proof where the key's log isn't held (and to hand on with it). Not part of the log: `head`,
   * `get`, `range` and `signers` know nothing of it. Also a v1 event no v2 event restates, taken by itself because
   * the rest of its key's log is not for this node (Replica.ingestAlone): `originals` lists them all.
   */
  original?(signer: Did, seq: number): WeaveEvent | undefined;
  putOriginal?(event: WeaveEvent): void;
  originals?(): WeaveEvent[];

  /** Store a checked v2 event under its canonical id. */
  add2(item: StoredV2): void;
  /** The v2 event with this canonical id. */
  get2(id: string): StoredV2 | undefined;
  /** The v2 event a key signed with number n. */
  byNumber(signer: Did, n: number): StoredV2 | undefined;
  /** The highest n of a key's v2 events (0 if none). */
  number2(signer: Did): number;
  /** A key's control event at position `seq` of its chain in a space. */
  chainAt(signer: Did, space: string, seq: number): ControlEventV2 | undefined;
  /** A key's latest control event in a space. */
  chainHead(signer: Did, space: string): ControlEventV2 | undefined;
  /** A key's content event numbered `cs` in a space. */
  contentAt(signer: Did, space: string, cs: number): StoredV2 | undefined;
  /** The highest cs of a key's content in a space (0 if none). */
  contentCount(signer: Did, space: string): number;
  /** The order this store took a v2 event in (arrival), lower first: undefined if it doesn't hold it. */
  order2(id: string): number | undefined;
  /** Every v2 event (in no particular order), content events with their bodies where held. */
  all2(): StoredV2[];
  /** Keys with v2 events. */
  signers2(): Did[];
  /** The v2 events of a space, by claimed time; from `since` on if given (and before `until`). */
  inSpace2(space: string, since?: string, until?: string): StoredV2[];
  /** A key's v2 events, by n. */
  range2(signer: Did): StoredV2[];
  body(hash: string): Json | undefined;
  /** Is this body held? Where reading one costs something (a database: fetched and parsed), without reading it. */
  hasBody?(hash: string): boolean;
  /** Keep a body; the caller checked it against its event's hash. Forgotten ones aren't kept again. */
  putBody(hash: string, body: Json): void;
  /** Let go of a body this node doesn't hold (stage 4): it may be fetched again later. */
  releaseBody(hash: string): void;
  /** Forget a body: drop it, and remember that it was forgotten so it isn't fetched again. */
  dropBody(hash: string): void;
  forgotten(hash: string): boolean;

  /** Keeping for others (stage 5): store an item of a stream (wrapped, opaque); the node decides quotas. */
  keepPut(stream: string, tag: string, data: string): void;
  /** The tags of a stream's items held here. */
  keepTags(stream: string): string[];
  keepItems(stream: string): Array<{ tag: string; data: string }>;
  /** Bytes kept for others: of one stream, or in all. */
  keepBytes(stream?: string): number;
  /** Let a stream go: its owner no longer wants it kept here (it chose another keeper, or stopped keeping the space). */
  keepDrop(stream: string): void;
  /** Every stream kept here. */
  keepStreams(): string[];
}

/** The v2 part of a store, in memory: for MemoryStore, and for FileStore to keep beside its files. */
export class MemoryV2 {
  #byId = new Map<string, StoredV2>();
  #byNumber = new Map<string, StoredV2>();
  #numbers = new Map<Did, number>();
  #chains = new Map<string, ControlEventV2[]>();
  #contents = new Map<string, StoredV2>();
  #order = new Map<string, number>();
  #contentCounts = new Map<string, number>();
  #bodies = new Map<string, Json>();
  #forgotten = new Set<string>();
  #kept = new Map<string, Map<string, string>>();
  #originals = new Map<string, WeaveEvent>();

  original(signer: Did, seq: number): WeaveEvent | undefined {
    return this.#originals.get(`${signer} ${seq}`);
  }

  putOriginal(event: WeaveEvent): void {
    this.#originals.set(`${event.signer} ${event.seq}`, event);
  }

  originals(): WeaveEvent[] {
    return [...this.#originals.values()];
  }

  add2(item: StoredV2): void {
    const { id, event } = item;
    if (this.#byId.has(id)) throw new Error(`v2 event ${id} already stored`);
    const numberKey = `${event.signer} ${event.n}`;
    if (this.#byNumber.has(numberKey)) throw new Error(`${event.signer} already has an event numbered ${event.n}`);
    if (event.class === 'control') {
      const chain = this.#chains.get(`${event.signer} ${event.space}`) ?? [];
      if (event.seq !== chain.length + 1) throw new Error(`out-of-order control event: seq ${event.seq} after ${chain.length}`);
      chain.push(event);
      this.#chains.set(`${event.signer} ${event.space}`, chain);
    }
    if (event.class === 'content' && event.cs !== undefined) {
      const key = `${event.signer} ${event.space} ${event.cs}`;
      if (this.#contents.has(key)) throw new Error(`${event.signer} already has content numbered ${event.cs} in ${event.space}`);
      this.#contents.set(key, { id, event });
      const pair = `${event.signer} ${event.space}`;
      this.#contentCounts.set(pair, Math.max(this.#contentCounts.get(pair) ?? 0, event.cs));
    }
    this.#byId.set(id, { id, event });
    this.#order.set(id, this.#order.size + 1);
    this.#byNumber.set(numberKey, { id, event });
    this.#numbers.set(event.signer, Math.max(this.#numbers.get(event.signer) ?? 0, event.n));
  }

  get2(id: string): StoredV2 | undefined {
    return this.#byId.get(id);
  }

  byNumber(signer: Did, n: number): StoredV2 | undefined {
    return this.#byNumber.get(`${signer} ${n}`);
  }

  number2(signer: Did): number {
    return this.#numbers.get(signer) ?? 0;
  }

  chainAt(signer: Did, space: string, seq: number): ControlEventV2 | undefined {
    return this.#chains.get(`${signer} ${space}`)?.[seq - 1];
  }

  chainHead(signer: Did, space: string): ControlEventV2 | undefined {
    return this.#chains.get(`${signer} ${space}`)?.at(-1);
  }

  contentAt(signer: Did, space: string, cs: number): StoredV2 | undefined {
    return this.#contents.get(`${signer} ${space} ${cs}`);
  }

  contentCount(signer: Did, space: string): number {
    return this.#contentCounts.get(`${signer} ${space}`) ?? 0;
  }

  order2(id: string): number | undefined {
    return this.#order.get(id);
  }

  all2(): StoredV2[] {
    return [...this.#byId.values()].map((item) => {
      const body = item.event.class === 'content' ? this.#bodies.get(item.event.body) : undefined;
      return body === undefined ? item : { ...item, body };
    });
  }

  signers2(): Did[] {
    return [...this.#numbers.keys()];
  }

  inSpace2(space: string, since = '', until = '\uffff'): StoredV2[] {
    return [...this.#byId.values()].filter(({ event }) => event.space === space && event.time >= since && event.time < until).sort((a, b) => a.event.time.localeCompare(b.event.time));
  }

  range2(signer: Did): StoredV2[] {
    return [...this.#byId.values()].filter(({ event }) => event.signer === signer).sort((a, b) => a.event.n - b.event.n);
  }

  body(hash: string): Json | undefined {
    return this.#bodies.get(hash);
  }

  putBody(hash: string, body: Json): void {
    if (!this.#forgotten.has(hash)) this.#bodies.set(hash, body);
  }

  releaseBody(hash: string): void {
    this.#bodies.delete(hash);
  }

  dropBody(hash: string): void {
    this.#bodies.delete(hash);
    this.#forgotten.add(hash);
  }

  forgotten(hash: string): boolean {
    return this.#forgotten.has(hash);
  }

  keepPut(stream: string, tag: string, data: string): void {
    const items = this.#kept.get(stream) ?? new Map<string, string>();
    items.set(tag, data);
    this.#kept.set(stream, items);
  }

  keepTags(stream: string): string[] {
    return [...(this.#kept.get(stream)?.keys() ?? [])];
  }

  keepItems(stream: string): Array<{ tag: string; data: string }> {
    return [...(this.#kept.get(stream) ?? new Map<string, string>())].map(([tag, data]) => ({ tag, data }));
  }

  keepBytes(stream?: string): number {
    const streams = stream ? [this.#kept.get(stream) ?? new Map<string, string>()] : [...this.#kept.values()];
    return streams.reduce((sum, items) => sum + [...items.values()].reduce((s, d) => s + d.length, 0), 0);
  }

  keepDrop(stream: string): void {
    this.#kept.delete(stream);
  }

  keepStreams(): string[] {
    return [...this.#kept.keys()];
  }
}

export class MemoryStore extends MemoryV2 implements LogStore {
  #logs = new Map<Did, WeaveEvent[]>();

  head(signer: Did): WeaveEvent | undefined {
    return this.#logs.get(signer)?.at(-1);
  }

  get(signer: Did, seq: number): WeaveEvent | undefined {
    return this.#logs.get(signer)?.[seq - 1];
  }

  range(signer: Did, from: number, to?: number): WeaveEvent[] {
    const log = this.#logs.get(signer) ?? [];
    return log.slice(Math.max(0, from - 1), to === undefined ? undefined : to);
  }

  append(event: WeaveEvent): void {
    const log = this.#logs.get(event.signer) ?? [];
    if (event.seq !== log.length + 1) throw new Error(`out-of-order append: seq ${event.seq} after ${log.length}`);
    log.push(event);
    this.#logs.set(event.signer, log);
  }

  signers(): Did[] {
    return [...this.#logs.keys()];
  }
}
