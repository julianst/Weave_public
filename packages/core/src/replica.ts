import { Authority, KEY_KINDS, KIND_DELEGATE, KIND_IDENTITY, KIND_ORG_FREEZE, KIND_REVOKE, KIND_ROTATE } from './authority.ts';
import { canonicalJson, type Json } from './bytes.ts';
import { eventId, isWellFormedEvent, signEvent, verifyEventSignature, type EventFields, type SigningIdentity, type WeaveEvent } from './events.ts';
import { bodyHash, bodyMatches, canonicalIdV2, classOf, eventIdV2, isWellFormedV2, isWireItemV2, signEventV2, verifyEventV2, type EventFieldsV2, type EventV2, type WireItemV2 } from './eventsV2.ts';
import type { Did } from './keys.ts';
import { isRecord, recordOfV1, recordOfV2, recordOrder, type WeaveRecord } from './records.ts';
import { MemoryStore, type LogStore, type StoredV2 } from './store.ts';
import { timed } from './spent.ts';

/**
 * Does a v2 event restate this v1 event, as a key re-signing its own history
 * does: same author, number, time, kind, space (or public, for scopes v2 doesn't
 * know) and body? Only then may it carry the v1 event's id.
 */
function restatesV1(v1: WeaveEvent, e: EventV2): boolean {
  const space = /^(public|self|[a-z]+:[A-Za-z0-9_-]{1,64})$/.test(v1.scope) ? v1.scope : 'public';
  if (v1.author !== e.author || v1.seq !== e.n || v1.time !== e.time || v1.kind !== e.kind || space !== e.space) return false;
  try {
    return e.class === 'content' ? bodyHash(v1.body) === e.body : canonicalJson(v1.body) === canonicalJson((e as { body?: Json }).body ?? null);
  } catch {
    return false;
  }
}

export type IngestResult =
  | { status: 'accepted' }
  | { status: 'duplicate' }
  | { status: 'pending'; reason: string }
  | { status: 'rejected'; reason: string };

const MAX_PENDING = 10_000;
/** Events of one key waiting at once (KtpOfhGu): one key can't fill the pool for everyone. */
const MAX_PENDING_PER_SIGNER = 256;

/** v2 key events that change who may sign; identity and rotation stay v1, signed by root keys that aren't on disk. */
const isKeyEventV2 = (event: EventV2): boolean => event.class === 'control' && event.space === 'public' && (event.kind === KIND_DELEGATE || event.kind === KIND_REVOKE || event.kind === KIND_ORG_FREEZE);

/**
 * A node's local copy of the events it knows. Every event — local or from a
 * peer, v1 or v2 — goes through `ingest`, which checks signature, chain and
 * authorization. Events that can't be judged yet (a gap in a chain, a
 * delegation not yet seen) wait in a pending pool and are retried whenever
 * something new is accepted.
 *
 * v1 events chain per signer by seq. v2 control events chain per (signer,
 * space); v2 content events stand alone, their bodies stored apart and allowed
 * to be missing. Every v2 event carries the key's number n, which goes on from
 * its v1 seq: two different events of one key with the same number are a fork,
 * whichever version they are in, unless the v2 one re-signs (`was`) the v1 one.
 *
 * A v1 log is one chain over everything its key wrote, in every place: whole, it tells whoever gets it of places that
 * are none of theirs. So a v1 event may also be taken by itself (`ingestAlone`), without the chain before it: signed
 * by its key and judged like any other, kept apart from the logs. What the chain would have shown (a gap) isn't seen
 * then; two different events of one key with the same number still are.
 */
export class Replica {
  readonly store: LogStore;
  readonly authority = new Authority();
  /** Events waiting for something: an earlier one of their key (chain), or a key event that lets their signer sign (auth). */
  #pending = new Map<string, { item: WeaveEvent | WireItemV2; signer: Did; waits: 'chain' | 'auth' }>();
  #pendingBySigner = new Map<Did, number>();
  /** Keys seen signing two different events with the same number: a sign the key is used where it shouldn't be. */
  readonly forks = new Set<Did>();
  #listeners = new Set<(record: WeaveRecord) => void>();

  /**
   * The node's say on a v2 event it otherwise accepts: a reason to refuse it
   * (stage 8: over its author's budget), or undefined. Refused events aren't
   * stored or passed on; a later sync may bring them again.
   */
  admit?: (event: EventV2, body: Json | undefined) => string | undefined;

  /**
   * Every valid event, as `events` reads them, kept between readings: only where this replica is its store's one
   * writer and reading is dear (a browser: half a second for 15000 events, and the page asks several things a
   * second, each a reading). An event taken in is put in its place there, and a body that comes fills in the events
   * that waited for it: letting go of it for each made a peer's 256 events 161 readings of the whole log (70 s in a
   * browser, with nothing else answered meanwhile). Let go only when a key event changes which events count, a
   * re-signed event takes an older one's place, or the store is written to past the replica (a body leaves).
   */
  #kept?: WeaveRecord[];
  #keeps = false;
  /** The replica is writing to its store itself, and says what that does to #kept. */
  #writing = false;

  /** Keep what `events` reads until something changes (see #kept). Only for a store nobody else writes to. */
  keepEvents(): void {
    if (this.#keeps) return;
    this.#keeps = true;
    // Every write to the store past the replica lets go of it: bodies that leave (retention, releasing), whatever else.
    const store = this.store as unknown as Record<string, (...args: unknown[]) => unknown>;
    for (const method of ['append', 'add2', 'putBody', 'releaseBody', 'dropBody']) {
      const original = store[method].bind(this.store);
      store[method] = (...args: unknown[]) => {
        if (!this.#writing) this.#kept = undefined;
        return original(...args);
      };
    }
  }

  /** A write of the replica's own to its store: what is kept stays, and the caller brings it up to date. */
  #write(fn: () => void): void {
    const was = this.#writing;
    this.#writing = true;
    try {
      fn();
    } catch (error) {
      this.#kept = undefined;
      throw error;
    } finally {
      this.#writing = was;
    }
  }

  /** An event just taken in, in its place in what is kept. */
  #keep(record: WeaveRecord): void {
    const kept = this.#kept;
    if (!kept) return;
    let lo = 0;
    let hi = kept.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (recordOrder(kept[mid], record) <= 0) lo = mid + 1;
      else hi = mid;
    }
    kept.splice(lo, 0, record);
  }

  /** A body came: the kept events that stood without it are read with it. */
  #bodyCame(hash: string): void {
    const kept = this.#kept;
    if (!kept) return;
    for (let i = 0; i < kept.length; i++) {
      const r = kept[i];
      if (r.missing && isWireItemV2(r.wire) && r.wire.e.body === hash) kept[i] = this.#recordOf({ id: r.id, event: r.wire.e });
    }
  }

  /** Whose key this is, by what it signed (Authority.vouch). Where that changes which grant counts, what is kept is read anew. */
  #vouch(signer: Did, author: Did, n: number): void {
    const before = this.#kept && this.authority.grant(signer);
    this.authority.vouch(signer, author, n);
    if (this.#kept && this.authority.grant(signer) !== before) this.#kept = undefined;
  }

  /** 1 writes as v0.3 did: for tests that build an older home. */
  writeVersion: 1 | 2 = 2;
  /** Asked before anything is written here: throws to refuse it (a node's read-only spaces: a guest writes nothing in a release channel). */
  writeGuard?: (fields: EventFields) => void;

  /** A store that already holds events (e.g. loaded from disk) is trusted as-is; delegations in it are re-applied. */
  constructor(store: LogStore = new MemoryStore()) {
    this.store = store;
    // Replay key events in dependency order: identities, then rotations (each needs the one before),
    // then delegations and revocations of both versions (twice: devices delegate agents).
    const v1 = [...store.signers().flatMap((signer) => store.range(signer, 1)), ...this.#alone()];
    const v2 = store.all2();
    // What each key signed says whose it is (see Authority.vouch): whatever order the delegations come in.
    for (const e of v1) this.authority.vouch(e.signer, e.author, e.seq);
    for (const { event } of v2) this.authority.vouch(event.signer, event.author, event.n);
    const keyEvents = v1.filter((e) => KEY_KINDS.has(e.kind));
    const byKind = (kind: string) => keyEvents.filter((e) => e.kind === kind);
    for (const event of byKind(KIND_IDENTITY)) this.authority.apply(event);
    const rotations = byKind(KIND_ROTATE);
    for (let round = 0; round < rotations.length; round++) for (const event of rotations) this.authority.apply(event);
    const grants = [
      ...keyEvents.filter((e) => e.kind === KIND_DELEGATE || e.kind === KIND_REVOKE),
      ...v2.filter(({ event }) => isKeyEventV2(event)).map(({ id, event }) => recordOfV2(id, event)),
    ];
    for (let round = 0; round < 2; round++) for (const event of grants) this.authority.apply(event);
  }

  /**
   * Take several events as one write. If `fn` throws, what it took before that stays taken, as it would one by one:
   * listeners have heard of those events already.
   */
  batch(fn: () => void): void {
    if (!this.store.transaction) return fn();
    let failed: { error: unknown } | undefined;
    try {
      this.store.transaction(() => {
        try {
          fn();
        } catch (error) {
          failed = { error };
        }
      });
    } catch (error) {
      // The write didn't happen: what is kept may hold events the store doesn't.
      this.#kept = undefined;
      throw error;
    }
    if (failed) throw failed.error;
  }

  /** Called for every newly accepted event of either version, and again for a content event when its missing body arrives. Returns an unsubscribe function. */
  onAppend(listener: (record: WeaveRecord) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** v1 events taken in this run, in order (v2 ones are ordered by the store). */
  #taken1 = new Map<string, number>();

  /** In what order this node got an event (lower first), as far as it knows: v2 by its store, v1 in this run. */
  arrival(id: string): number | undefined {
    return this.store.order2(id) ?? this.#taken1.get(id);
  }

  /** Latest v1 seq per signer. */
  heads(): Record<Did, number> {
    const heads: Record<Did, number> = {};
    for (const signer of this.store.signers()) heads[signer] = this.store.head(signer)!.seq;
    return heads;
  }

  /** Every key with events here, of either version. */
  signers(): Did[] {
    return [...new Set([...this.store.signers(), ...this.store.signers2(), ...this.#alone().map((e) => e.signer)])];
  }

  /** v1 events held by themselves that stand for themselves: no v2 event restates them, and no log here holds them. */
  #aloneList?: WeaveEvent[];
  #alone(): WeaveEvent[] {
    return (this.#aloneList ??= (this.store.originals?.() ?? []).filter((e) => !this.store.byNumber(e.signer, e.seq) && !this.store.get(e.signer, e.seq)));
  }

  /** Can this replica take v1 events one at a time (its store keeps them apart from the logs)? */
  get takesAlone(): boolean {
    return !!this.store.putOriginal && !!this.store.originals;
  }

  /** v1 events no v2 event restates, by the place they are in: from the logs and those held by themselves. */
  #unrestated?: Map<string, WeaveEvent[]>;
  v1In(scope: string): WeaveEvent[] {
    if (!this.#unrestated) {
      const by = new Map<string, WeaveEvent[]>();
      const put = (e: WeaveEvent) => {
        if (this.store.byNumber(e.signer, e.seq)) return;
        const list = by.get(e.scope);
        if (list) list.push(e);
        else by.set(e.scope, [e]);
      };
      for (const signer of this.store.signers()) for (const e of this.store.range(signer, 1)) put(e);
      for (const e of this.#alone()) put(e);
      this.#unrestated = by;
    }
    return this.#unrestated.get(scope) ?? [];
  }

  /** The v1 event a key signed with this number, wherever it is held: in its log, or by itself. */
  v1At(signer: Did, seq: number): WeaveEvent | undefined {
    return this.store.get(signer, seq) ?? this.store.original?.(signer, seq);
  }

  /** Is a key's event with this number here, in any form (its v1 event, or the v2 event that restates it)? */
  hasNumber(signer: Did, seq: number): boolean {
    return !!this.v1At(signer, seq) || !!this.store.byNumber(signer, seq);
  }

  /** A key's valid events of both versions, by number (a re-signed v1 event only once, as v2). */
  eventsBy(signer: Did): WeaveRecord[] {
    const v2 = this.store.range2(signer).map((stored) => this.#recordOf(stored));
    const v1 = [...this.store.range(signer, 1), ...this.#alone().filter((e) => e.signer === signer)].filter((e) => !this.store.byNumber(signer, e.seq)).map((e) => recordOfV1(e));
    return [...v1, ...v2].filter((r) => this.authority.check(r).ok).sort((a, b) => a.seq - b.seq);
  }

  /** A key's highest number, v1 seq and v2 n alike: its next event is this plus one. */
  number(signer: Did): number {
    return Math.max(this.store.head(signer)?.seq ?? 0, this.store.number2(signer));
  }

  /** The v1 event a re-signed event (`was`) restates, to send along as its proof: from the key's log, or held by itself. */
  proofOf(event: EventV2): WeaveEvent | undefined {
    return event.was === undefined ? undefined : (this.store.get(event.signer, event.n) ?? this.store.original?.(event.signer, event.n));
  }

  /**
   * Does every event of a key's v1 log have its re-signing (v2, `was`) here? Then nobody else needs the log: each of
   * its events goes where it belongs as v2, with the v1 event as its proof. Not so for a root key (the identity
   * foundation stays v1), a key that never moved to v2 (frozen history), or a log re-signed only in part. Looked at
   * once per length of the log and of the key's v2 history.
   */
  restated(signer: Did): boolean {
    const seq = this.store.head(signer)?.seq ?? 0;
    if (!seq) return false;
    const n = this.store.number2(signer);
    const had = this.#restated.get(signer);
    if (had && had.seq === seq && had.n === n) return had.whole;
    let whole = n >= seq;
    for (let i = 1; whole && i <= seq; i++) whole = this.store.byNumber(signer, i)?.event.was !== undefined;
    this.#restated.set(signer, { seq, n, whole });
    return whole;
  }

  #restated = new Map<Did, { seq: number; n: number; whole: boolean }>();

  get pendingCount(): number {
    return this.#pending.size;
  }

  /** Create, sign and store the next v1 event from a local identity. */
  append(identity: SigningIdentity, fields: EventFields): WeaveEvent {
    const event = signEvent(identity, this.store.head(identity.did), fields);
    const result = this.ingest(event);
    // What we refuse to write ourselves doesn't wait to be taken later: only what peers send does.
    if (result.status === 'pending') this.#unpark(pendingKey(event));
    if (result.status !== 'accepted') throw new Error(`local event not accepted: ${'reason' in result ? result.reason : result.status}`);
    return event;
  }

  /**
   * Create, sign and store a local identity's next event the way v0.4 writes:
   * v2, except what root keys sign (identity, rotation, delegating devices),
   * which stays v1, the identity foundation. A root key signs rarely, from
   * recovery words, often on a device that may not hold all its history: its
   * v1 chain makes that show as a gap instead of a second event numbered alike.
   */
  write(identity: SigningIdentity, fields: EventFields): WeaveRecord {
    this.writeGuard?.(fields);
    const root = !this.authority.grant(identity.did);
    if (this.writeVersion === 1 || root || fields.kind === KIND_IDENTITY || fields.kind === KIND_ROTATE) return recordOfV1(this.append(identity, fields));
    const { scope, ...rest } = fields;
    return this.append2(identity, { ...rest, space: scope ?? 'public' });
  }

  /** Create, sign and store the next v2 event from a local identity: numbered after the key's last, chained if control. */
  append2(identity: SigningIdentity, fields: Omit<EventFieldsV2, 'n'>): WeaveRecord {
    const space = fields.space ?? 'public';
    // Content is numbered in its space too (cs): what a removal names as seen there. Not the farewell to older peers (legacy): they don't know the field.
    const content = (fields.class ?? classOf(fields.kind)) === 'content' && !fields.legacy;
    const { event, body } = signEventV2(identity, this.store.chainHead(identity.did, space), { ...fields, space, n: this.number(identity.did) + 1, ...(content ? { cs: this.store.contentCount(identity.did, space) + 1 } : {}) });
    const result = this.ingest({ e: event, ...(body !== undefined ? { b: body } : {}) });
    if (result.status === 'pending') this.#unpark(`v2 ${eventIdV2(event)}`);
    if (result.status !== 'accepted') throw new Error(`local event not accepted: ${'reason' in result ? result.reason : result.status}`);
    return recordOfV2(canonicalIdV2(event), event, body);
  }

  /** Take a v1 event, a v2 wire item `{e, b?}`, or a record of either. */
  /** Take an event from a peer (or our own). Never throws on what a peer sends: whatever can't be read is rejected as malformed. */
  ingest(input: unknown): IngestResult {
    let result: IngestResult;
    try {
      const item = isRecord(input) ? input.wire : input;
      result = isWireItemV2(item) ? this.#ingestV2(item.e, item.b, item.w) : this.#ingestOne(item);
    } catch {
      // Whatever threw may have left the store ahead of what is kept.
      this.#kept = undefined;
      return { status: 'rejected', reason: 'malformed' };
    }
    if (result.status === 'accepted') timed('events that waited', () => this.#drainPending(this.#about(isRecord(input) ? input.wire : input)));
    return result;
  }

  /**
   * Take a v1 event by itself, without the chain before it: where the rest of its key's log is not for this node (a
   * key that never moved to v2 wrote in a place we share and in others we don't). Checked as any v1 event but for its
   * place in the chain, and kept apart from the logs.
   */
  ingestAlone(input: unknown): IngestResult {
    let result: IngestResult;
    try {
      result = this.#ingestAlone(input);
    } catch {
      this.#kept = undefined;
      return { status: 'rejected', reason: 'malformed' };
    }
    if (result.status === 'accepted') timed('events that waited', () => this.#drainPending(this.#about(input)));
    return result;
  }

  #ingestAlone(input: unknown): IngestResult {
    if (!this.takesAlone) return { status: 'rejected', reason: 'no place for an event by itself' };
    if (!isWellFormedEvent(input)) return { status: 'rejected', reason: 'malformed event' };
    const event = input;
    if (!verifyEventSignature(event)) return { status: 'rejected', reason: 'bad signature' };
    this.#vouch(event.signer, event.author, event.seq);
    const held = this.v1At(event.signer, event.seq);
    if (held) return eventId(held) === eventId(event) ? { status: 'duplicate' } : this.#fork(event.signer);
    // Its number is taken by a v2 event: its re-signing (which came without it), or a fork.
    const taken = this.store.byNumber(event.signer, event.seq);
    if (taken && taken.event.was !== eventId(event)) return this.#fork(event.signer);
    const key = `alone ${pendingKey(event)}`;
    const check = this.authority.check(event);
    if (!check.ok) return check.retry ? this.#park(key, event, check.reason, 'auth') : { status: 'rejected', reason: check.reason };

    this.#write(() => this.store.putOriginal!(event));
    this.#aloneList = this.#unrestated = undefined;
    this.#unpark(key);
    if (taken) return { status: 'accepted' }; // the v2 event stands for it, and was told of
    this.#taken1.set(eventId(event), this.#taken1.size + 1);
    if (KEY_KINDS.has(event.kind)) {
      this.authority.apply(event);
      this.#kept = undefined;
    } else this.#keep(recordOfV1(event));
    if (this.#listeners.size) this.#notify(recordOfV1(event));
    return { status: 'accepted' };
  }

  /**
   * All valid events of both versions as records, oldest first by claimed time
   * (then signer, then number). Events from revoked keys past their cutoff are
   * left out, and so is a v1 event that a v2 event re-signs: the v2 one stands
   * for it, under the same id.
   */
  events(filter: (record: WeaveRecord) => boolean = () => true): WeaveRecord[] {
    if (this.#keeps) return (this.#kept ??= this.#read(() => true)).filter(filter);
    return this.#read(filter);
  }

  #read(filter: (record: WeaveRecord) => boolean): WeaveRecord[] {
    const all: WeaveRecord[] = [];
    for (const stored of this.store.all2()) {
      const record = this.#recordOf(stored);
      if (this.authority.check(record).ok && filter(record)) all.push(record);
    }
    for (const signer of this.store.signers()) {
      for (const event of this.store.range(signer, 1)) {
        // A v2 event with the same number can only be its re-signing (anything else is refused as a fork).
        if (this.store.byNumber(signer, event.seq) || !this.authority.check(event).ok) continue;
        const record = recordOfV1(event);
        if (filter(record)) all.push(record);
      }
    }
    for (const event of this.#alone()) {
      if (!this.authority.check(event).ok) continue;
      const record = recordOfV1(event);
      if (filter(record)) all.push(record);
    }
    return all.sort(recordOrder);
  }

  /** The v2 record stored under this id, with its body if at hand. */
  record2(id: string): WeaveRecord | undefined {
    const stored = this.store.get2(id);
    return stored && this.#recordOf(stored);
  }

  #recordOf({ id, event, body }: StoredV2): WeaveRecord {
    return recordOfV2(id, event, event.class === 'content' ? (body ?? this.store.body(event.body)) : undefined);
  }

  #ingestOne(input: unknown): IngestResult {
    if (!isWellFormedEvent(input)) return { status: 'rejected', reason: 'malformed event' };
    const event = input;
    if (!verifyEventSignature(event)) return { status: 'rejected', reason: 'bad signature' };
    this.#vouch(event.signer, event.author, event.seq);

    const head = this.store.head(event.signer);
    const expected = (head?.seq ?? 0) + 1;
    if (event.seq < expected) {
      const stored = this.store.get(event.signer, event.seq)!;
      // Two different events with the same seq from one key is equivocation.
      if (eventId(stored) === eventId(event)) return { status: 'duplicate' };
      return this.#fork(event.signer);
    }
    if (event.seq > expected) return this.#park(pendingKey(event), event, 'gap in log', 'chain');
    if (event.prev !== (head ? eventId(head) : null)) return { status: 'rejected', reason: 'broken hash chain' };
    // The number is taken by a v2 event that isn't this one re-signed.
    const taken = this.store.byNumber(event.signer, event.seq);
    if (taken && taken.event.was !== eventId(event)) return this.#fork(event.signer);
    // Held by itself already (taken alone, before the log was for us): the same event, or a fork.
    const alone = this.store.original?.(event.signer, event.seq);
    if (alone && eventId(alone) !== eventId(event)) return this.#fork(event.signer);

    const check = this.authority.check(event);
    if (!check.ok) return check.retry ? this.#park(pendingKey(event), event, check.reason, 'auth') : { status: 'rejected', reason: check.reason };

    this.#write(() => this.store.append(event));
    this.#unrestated = undefined;
    if (alone) {
      // It counted already, and was told of: it is in its log now, nothing else changes.
      this.#aloneList = undefined;
      this.#kept = undefined;
      this.#unpark(pendingKey(event));
      return { status: 'accepted' };
    }
    this.#taken1.set(eventId(event), this.#taken1.size + 1);
    this.#unpark(pendingKey(event));
    if (KEY_KINDS.has(event.kind)) {
      // Which events count may have changed with it.
      this.authority.apply(event);
      this.#kept = undefined;
    } else if (!taken) this.#keep(recordOfV1(event)); // re-signed already: the v2 event stands for it
    if (this.#listeners.size) this.#notify(recordOfV1(event));
    return { status: 'accepted' };
  }

  #ingestV2(input: unknown, body: Json | undefined, proof?: unknown): IngestResult {
    if (!isWellFormedV2(input)) return { status: 'rejected', reason: 'malformed event' };
    const event = input;
    if (event.kind === KIND_IDENTITY || event.kind === KIND_ROTATE) return { status: 'rejected', reason: `${event.kind} stays v1` };
    if (!verifyEventV2(event)) return { status: 'rejected', reason: 'bad signature' };
    this.#vouch(event.signer, event.author, event.n);
    // The v1 event it re-signs, sent along as its proof (WireItemV2.w): the key's own, with that number. Its body is the event's.
    const sent = event.was !== undefined && isWellFormedEvent(proof) && proof.signer === event.signer && proof.seq === event.n && verifyEventSignature(proof) ? proof : undefined;
    if (sent && body === undefined && event.class === 'content') body = sent.body;
    // A body that doesn't match is dropped; the event stands without it.
    const goodBody = event.class === 'content' && body !== undefined && !this.store.forgotten(event.body) && bodyMatches(event, body) ? body : undefined;
    const ownId = eventIdV2(event);

    // Numbers: one event per (key, n), across both versions.
    const sameNumber = this.store.byNumber(event.signer, event.n);
    if (sameNumber) {
      if (eventIdV2(sameNumber.event) !== ownId) return this.#fork(event.signer);
      if (event.class === 'content' && goodBody !== undefined && this.store.body(event.body) === undefined) {
        // The body of an event held without one.
        const hash = event.body;
        this.#write(() => this.store.putBody(hash, goodBody));
        this.#bodyCame(hash);
        this.#notify(recordOfV2(sameNumber.id, event, goodBody));
        return { status: 'accepted' };
      }
      return { status: 'duplicate' };
    }
    // The v1 event with its number: in the key's log, or held by itself as an earlier proof, or sent along now.
    const held = this.store.get(event.signer, event.n) ?? this.store.original?.(event.signer, event.n);
    const v1 = held ?? (this.store.putOriginal ? sent : undefined);
    if (event.was !== undefined) {
      // `was` lets a key re-sign its own v1 event under its old id, and nothing else: it waits for that event, and must restate it.
      if (!v1) return this.#park(`v2 ${ownId}`, wireItem(event, goodBody), 'was: waiting for the v1 event it restates', 'chain');
      if (event.was !== eventId(v1) || !restatesV1(v1, event)) return { status: 'rejected', reason: "was names an event it doesn't restate" };
    } else if (v1) return this.#fork(event.signer);
    // What waits (for its chain, for its key to be allowed) keeps its proof with it.
    const waiting = () => wireItem(event, goodBody, held ? undefined : sent);
    const id = canonicalIdV2(event);
    // Another event already answers to this id (a `was` naming another key's event).
    if (this.store.get2(id)) return { status: 'rejected', reason: 'id already taken' };

    if (event.class === 'control') {
      const head = this.store.chainHead(event.signer, event.space);
      const expected = (head?.seq ?? 0) + 1;
      if (event.seq < expected) return eventIdV2(this.store.chainAt(event.signer, event.space, event.seq)!) === ownId ? { status: 'duplicate' } : this.#fork(event.signer);
      if (event.seq > expected) return this.#park(`v2 ${ownId}`, waiting(), 'gap in chain', 'chain');
      if (event.prev !== (head ? eventIdV2(head) : null)) return { status: 'rejected', reason: 'broken hash chain' };
    }
    // Two content events of one key at the same number in a space: a fork, like two at one n.
    if (event.class === 'content' && event.cs !== undefined && this.store.contentAt(event.signer, event.space, event.cs)) return this.#fork(event.signer);

    const record = recordOfV2(id, event, goodBody);
    const check = this.authority.check(record);
    if (!check.ok) return check.retry ? this.#park(`v2 ${ownId}`, waiting(), check.reason, 'auth') : { status: 'rejected', reason: check.reason };
    const refused = timed('admitting', () => this.admit?.(event, goodBody));
    if (refused) return { status: 'rejected', reason: refused };

    this.#write(() => {
      // The proof stays with the event, for whoever gets the event from here.
      if (!held && v1) this.store.putOriginal!(v1);
      this.store.add2({ id, event });
      if (event.was !== undefined) this.#aloneList = this.#unrestated = undefined;
      if (goodBody !== undefined) this.store.putBody(event.body as string, goodBody);
    });
    this.#unpark(`v2 ${ownId}`);
    if (isKeyEventV2(event)) {
      // Which events count may have changed with it.
      this.authority.apply(record);
      this.#kept = undefined;
    } else if (event.was !== undefined) {
      // It takes the place of the v1 event it restates.
      this.#kept = undefined;
    } else {
      if (goodBody !== undefined) this.#bodyCame(event.body as string);
      // As a reading gives it: with its body where the store held that already.
      this.#keep(this.#recordOf({ id, event }));
    }
    this.#notify(record);
    return { status: 'accepted' };
  }

  #notify(record: WeaveRecord): void {
    timed('telling of it', () => {
      for (const listener of this.#listeners) listener(record);
    });
  }

  #fork(signer: Did): IngestResult {
    this.forks.add(signer);
    return { status: 'rejected', reason: 'conflicting event (fork)' };
  }

  #park(key: string, item: WeaveEvent | WireItemV2, reason: string, waits: 'chain' | 'auth'): IngestResult {
    // Waiting already: it stays (a retry on a full pool doesn't throw it out).
    const parked = this.#pending.get(key);
    if (parked) {
      parked.waits = waits;
      return { status: 'pending', reason };
    }
    const signer = this.#about(item).signer;
    const mine = this.#pendingBySigner.get(signer) ?? 0;
    if (mine >= MAX_PENDING_PER_SIGNER) return { status: 'rejected', reason: 'too many events of this key waiting' };
    if (this.#pending.size >= MAX_PENDING) {
      // Full: make room from the key with the most waiting, if that's not this one.
      let most: Did | undefined;
      for (const [s, n] of this.#pendingBySigner) if (!most || n > this.#pendingBySigner.get(most)!) most = s;
      if (!most || most === signer || this.#pendingBySigner.get(most)! <= mine + 1) return { status: 'rejected', reason: 'pending pool full' };
      for (const [k, p] of this.#pending) {
        if (p.signer === most) {
          this.#unpark(k);
          break;
        }
      }
    }
    this.#pending.set(key, { item, signer, waits });
    this.#pendingBySigner.set(signer, mine + 1);
    return { status: 'pending', reason };
  }

  #unpark(key: string): void {
    const parked = this.#pending.get(key);
    if (!parked) return;
    this.#pending.delete(key);
    const n = (this.#pendingBySigner.get(parked.signer) ?? 1) - 1;
    if (n > 0) this.#pendingBySigner.set(parked.signer, n);
    else this.#pendingBySigner.delete(parked.signer);
  }

  /** Who signed an event of either version, as it travels, and what kind it is. */
  #about(item: unknown): { signer: Did; kind: string } {
    const e = (isWireItemV2(item) ? item.e : item) as { signer: Did; kind: string };
    return { signer: e.signer, kind: e.kind };
  }

  /**
   * After an event is accepted, retry only what may have waited for it: events
   * of the same key (the gap it filled), and after a key event, those waiting
   * for their signer to be allowed (KtpOfhGu: not every parked event each time).
   */
  #drainPending(first: { signer: Did; kind: string }): void {
    const queue = [first];
    while (queue.length && this.#pending.size > 0) {
      const accepted = queue.shift()!;
      const keyEvent = KEY_KINDS.has(accepted.kind);
      for (const [key, parked] of [...this.#pending]) {
        if (!this.#pending.has(key) || (parked.signer !== accepted.signer && !(keyEvent && parked.waits === 'auth'))) continue;
        const result = isWireItemV2(parked.item) ? this.#ingestV2(parked.item.e, parked.item.b, parked.item.w) : key.startsWith('alone ') ? this.#ingestAlone(parked.item) : this.#ingestOne(parked.item);
        if (result.status === 'accepted') queue.push(this.#about(parked.item));
        else if (result.status !== 'pending') this.#unpark(key);
      }
    }
  }
}

const pendingKey = (event: WeaveEvent): string => `${event.signer}#${event.seq}`;
const wireItem = (event: EventV2, body: Json | undefined, proof?: WeaveEvent): WireItemV2 => ({ e: event, ...(body !== undefined ? { b: body } : {}), ...(proof ? { w: proof } : {}) });
