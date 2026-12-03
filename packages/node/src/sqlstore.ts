import { eventId, eventIdV2, type ControlEventV2, type Did, type EventV2, type Json, type LogStore, type StoredV2, type WeaveEvent } from '@weave/core';

/*
 * The event store over SQL: one table of signed events, indexed by id, signer and seq, space and time, so nothing has
 * to be held in memory as a whole: only each signer's latest event is. It knows nothing of where the database lives:
 * on a computer that's node:sqlite on a file (sqlitestore.ts), in a browser sqlite-wasm on OPFS. See docs/v2-stage0.md.
 */

const SCHEMA_VERSION = '2';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS events (
  id     TEXT PRIMARY KEY,
  signer TEXT NOT NULL,
  seq    INTEGER NOT NULL,
  author TEXT NOT NULL,
  time   TEXT NOT NULL,
  kind   TEXT NOT NULL,
  scope  TEXT NOT NULL,
  v      INTEGER NOT NULL,
  json   TEXT NOT NULL,
  UNIQUE (signer, seq)
);
CREATE INDEX IF NOT EXISTS events_scope ON events (scope, time);
CREATE INDEX IF NOT EXISTS events_time ON events (time, signer, seq);
CREATE INDEX IF NOT EXISTS events_kind ON events (kind);
CREATE TABLE IF NOT EXISTS events2 (
  id     TEXT PRIMARY KEY,
  v2id   TEXT UNIQUE NOT NULL,
  class  TEXT NOT NULL,
  author TEXT NOT NULL,
  signer TEXT NOT NULL,
  space  TEXT NOT NULL,
  n      INTEGER NOT NULL,
  seq    INTEGER,
  time   TEXT NOT NULL,
  kind   TEXT NOT NULL,
  body   TEXT,
  json   TEXT NOT NULL,
  UNIQUE (signer, n)
);
CREATE INDEX IF NOT EXISTS events2_space ON events2 (space, time);
CREATE UNIQUE INDEX IF NOT EXISTS events2_chain ON events2 (signer, space, seq) WHERE seq IS NOT NULL;
CREATE INDEX IF NOT EXISTS events2_cs ON events2 (signer, space, json_extract(json, '$.cs')) WHERE class = 'content';
CREATE TABLE IF NOT EXISTS bodies (hash TEXT PRIMARY KEY, json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS forgotten (hash TEXT PRIMARY KEY, time TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS keep (stream TEXT NOT NULL, tag TEXT NOT NULL, data TEXT NOT NULL, time TEXT NOT NULL, PRIMARY KEY (stream, tag));
CREATE TABLE IF NOT EXISTS originals (signer TEXT NOT NULL, seq INTEGER NOT NULL, json TEXT NOT NULL, PRIMARY KEY (signer, seq));
`;

/** The values a statement takes. */
export type SqlValue = string | number | null | Uint8Array;

export interface SqlStatement {
  run(...values: SqlValue[]): unknown;
  /** The first row, or undefined. */
  get(...values: SqlValue[]): unknown;
  all(...values: SqlValue[]): unknown[];
}

/** What the store needs of a database. Synchronous: LogStore is. */
export interface SqlDatabase {
  exec(sql: string): void;
  prepare(sql: string): SqlStatement;
  close(): void;
}

export class SqlStore implements LogStore {
  protected readonly db: SqlDatabase;
  #closed = false;
  #inTransaction = false;
  readonly #get: SqlStatement;
  readonly #range: SqlStatement;
  readonly #insert: SqlStatement;
  readonly #v2: Record<'insert' | 'byId' | 'byNumber' | 'chainAt' | 'contentAt' | 'order' | 'all' | 'bySigner' | 'inSpace' | 'body' | 'hasBody' | 'putBody' | 'drop' | 'forget' | 'forgotten' | 'keepPut' | 'keepTags' | 'keepItems' | 'keepBytes' | 'keepAll' | 'keepDrop' | 'keepStreams', SqlStatement>;
  readonly #heads = new Map<Did, WeaveEvent>();
  /** Each key's highest v2 n, and its latest control event per space. */
  readonly #numbers = new Map<Did, number>();
  readonly #chainHeads = new Map<string, ControlEventV2>();
  /** Each key's highest content number (cs) per space. */
  readonly #contentCounts = new Map<string, number>();

  constructor(db: SqlDatabase, options: { readOnly?: boolean } = {}) {
    this.db = db;
    if (!options.readOnly) {
      this.db.exec(SCHEMA);
      this.db.prepare('INSERT OR IGNORE INTO meta (key, value) VALUES (?, ?)').run('schema', SCHEMA_VERSION);
    }
    this.#get = this.db.prepare('SELECT json FROM events WHERE signer = ? AND seq = ?');
    this.#range = this.db.prepare('SELECT json FROM events WHERE signer = ? AND seq BETWEEN ? AND ? ORDER BY seq');
    this.#insert = this.db.prepare('INSERT INTO events (id, signer, seq, author, time, kind, scope, v, json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
    const heads = this.db.prepare('SELECT e.json FROM events e JOIN (SELECT signer, MAX(seq) AS seq FROM events GROUP BY signer) h ON e.signer = h.signer AND e.seq = h.seq').all() as Array<{ json: string }>;
    for (const row of heads) {
      const event = JSON.parse(row.json) as WeaveEvent;
      this.#heads.set(event.signer, event);
    }
    this.#v2 = {
      insert: this.db.prepare('INSERT INTO events2 (id, v2id, class, author, signer, space, n, seq, time, kind, body, json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'),
      byId: this.db.prepare('SELECT id, json FROM events2 WHERE id = ?'),
      byNumber: this.db.prepare('SELECT id, json FROM events2 WHERE signer = ? AND n = ?'),
      chainAt: this.db.prepare('SELECT json FROM events2 WHERE signer = ? AND space = ? AND seq = ?'),
      order: this.db.prepare('SELECT rowid AS n FROM events2 WHERE id = ?'),
      contentAt: this.db.prepare("SELECT id, json FROM events2 WHERE signer = ? AND space = ? AND class = 'content' AND json_extract(json, '$.cs') = ?"),
      all: this.db.prepare('SELECT e.id, e.json, b.json AS body FROM events2 e LEFT JOIN bodies b ON b.hash = e.body'),
      bySigner: this.db.prepare('SELECT id, json FROM events2 WHERE signer = ? ORDER BY n'),
      inSpace: this.db.prepare('SELECT id, json FROM events2 WHERE space = ? AND time >= ? AND time < ? ORDER BY time'),
      body: this.db.prepare('SELECT json FROM bodies WHERE hash = ?'),
      hasBody: this.db.prepare('SELECT 1 AS held FROM bodies WHERE hash = ?'),
      putBody: this.db.prepare('INSERT OR IGNORE INTO bodies (hash, json) SELECT ?, ? WHERE NOT EXISTS (SELECT 1 FROM forgotten WHERE hash = ?)'),
      drop: this.db.prepare('DELETE FROM bodies WHERE hash = ?'),
      forget: this.db.prepare('INSERT OR IGNORE INTO forgotten (hash, time) VALUES (?, ?)'),
      forgotten: this.db.prepare('SELECT 1 AS yes FROM forgotten WHERE hash = ?'),
      keepPut: this.db.prepare('INSERT OR REPLACE INTO keep (stream, tag, data, time) VALUES (?, ?, ?, ?)'),
      keepTags: this.db.prepare('SELECT tag FROM keep WHERE stream = ?'),
      keepItems: this.db.prepare('SELECT tag, data FROM keep WHERE stream = ?'),
      keepBytes: this.db.prepare('SELECT COALESCE(SUM(LENGTH(data)), 0) AS n FROM keep WHERE stream = ?'),
      keepAll: this.db.prepare('SELECT COALESCE(SUM(LENGTH(data)), 0) AS n FROM keep'),
      keepDrop: this.db.prepare('DELETE FROM keep WHERE stream = ?'),
      keepStreams: this.db.prepare('SELECT DISTINCT stream FROM keep'),
    };
    for (const row of this.db.prepare('SELECT signer, MAX(n) AS n FROM events2 GROUP BY signer').all() as Array<{ signer: Did; n: number }>) this.#numbers.set(row.signer, row.n);
    const chainHeads = this.db.prepare('SELECT e.json FROM events2 e JOIN (SELECT signer, space, MAX(seq) AS seq FROM events2 WHERE seq IS NOT NULL GROUP BY signer, space) h ON e.signer = h.signer AND e.space = h.space AND e.seq = h.seq').all() as Array<{ json: string }>;
    for (const row of chainHeads) {
      const event = JSON.parse(row.json) as ControlEventV2;
      this.#chainHeads.set(`${event.signer} ${event.space}`, event);
    }
    const counts = this.db.prepare("SELECT signer, space, MAX(json_extract(json, '$.cs')) AS cs FROM events2 WHERE class = 'content' GROUP BY signer, space").all() as Array<{ signer: Did; space: string; cs: number | null }>;
    for (const row of counts) if (row.cs) this.#contentCounts.set(`${row.signer} ${row.space}`, row.cs);
  }

  head(signer: Did): WeaveEvent | undefined {
    return this.#heads.get(signer);
  }

  get(signer: Did, seq: number): WeaveEvent | undefined {
    const row = this.#get.get(signer, seq) as { json: string } | undefined;
    return row ? (JSON.parse(row.json) as WeaveEvent) : undefined;
  }

  range(signer: Did, from: number, to?: number): WeaveEvent[] {
    const last = to ?? this.#heads.get(signer)?.seq ?? 0;
    if (last < from) return [];
    return (this.#range.all(signer, Math.max(1, from), last) as Array<{ json: string }>).map((row) => JSON.parse(row.json) as WeaveEvent);
  }

  append(event: WeaveEvent): void {
    const head = this.#heads.get(event.signer)?.seq ?? 0;
    if (event.seq !== head + 1) throw new Error(`out-of-order append: seq ${event.seq} after ${head}`);
    this.#insert.run(eventId(event), event.signer, event.seq, event.author, event.time, event.kind, event.scope, event.v, JSON.stringify(event));
    this.#heads.set(event.signer, event);
  }

  signers(): Did[] {
    return [...this.#heads.keys()];
  }

  /** v1 originals held apart from their logs (LogStore.original). A home opened only to read, from before the table was: none. */
  #originals?: { get: SqlStatement; put: SqlStatement; all: SqlStatement } | null;
  #originalsTable(): { get: SqlStatement; put: SqlStatement; all: SqlStatement } | null {
    if (this.#originals !== undefined) return this.#originals;
    try {
      this.#originals = { get: this.db.prepare('SELECT json FROM originals WHERE signer = ? AND seq = ?'), put: this.db.prepare('INSERT OR IGNORE INTO originals (signer, seq, json) VALUES (?, ?, ?)'), all: this.db.prepare('SELECT json FROM originals') };
    } catch {
      this.#originals = null;
    }
    return this.#originals;
  }

  original(signer: Did, seq: number): WeaveEvent | undefined {
    const row = this.#originalsTable()?.get.get(signer, seq) as { json: string } | undefined;
    return row ? (JSON.parse(row.json) as WeaveEvent) : undefined;
  }

  putOriginal(event: WeaveEvent): void {
    this.#originalsTable()?.put.run(event.signer, event.seq, JSON.stringify(event));
  }

  originals(): WeaveEvent[] {
    return ((this.#originalsTable()?.all.all() ?? []) as Array<{ json: string }>).map((row) => JSON.parse(row.json) as WeaveEvent);
  }

  add2({ id, event }: StoredV2): void {
    const chainKey = `${event.signer} ${event.space}`;
    const chainHead = this.#chainHeads.get(chainKey)?.seq ?? 0;
    if (event.class === 'control' && event.seq !== chainHead + 1) throw new Error(`out-of-order control event: seq ${event.seq} after ${chainHead}`);
    const seq = event.class === 'control' ? event.seq : null;
    this.#v2.insert.run(id, eventIdV2(event), event.class, event.author, event.signer, event.space, event.n, seq, event.time, event.kind, event.class === 'content' ? event.body : null, JSON.stringify(event));
    this.#numbers.set(event.signer, Math.max(this.#numbers.get(event.signer) ?? 0, event.n));
    if (event.class === 'control') this.#chainHeads.set(chainKey, event);
    if (event.class === 'content' && event.cs !== undefined) this.#contentCounts.set(chainKey, Math.max(this.#contentCounts.get(chainKey) ?? 0, event.cs));
  }

  get2(id: string): StoredV2 | undefined {
    return stored(this.#v2.byId.get(id));
  }

  byNumber(signer: Did, n: number): StoredV2 | undefined {
    return stored(this.#v2.byNumber.get(signer, n));
  }

  number2(signer: Did): number {
    return this.#numbers.get(signer) ?? 0;
  }

  chainAt(signer: Did, space: string, seq: number): ControlEventV2 | undefined {
    const row = this.#v2.chainAt.get(signer, space, seq) as { json: string } | undefined;
    return row ? (JSON.parse(row.json) as ControlEventV2) : undefined;
  }

  chainHead(signer: Did, space: string): ControlEventV2 | undefined {
    return this.#chainHeads.get(`${signer} ${space}`);
  }

  contentAt(signer: Did, space: string, cs: number): StoredV2 | undefined {
    return stored(this.#v2.contentAt.get(signer, space, cs));
  }

  contentCount(signer: Did, space: string): number {
    return this.#contentCounts.get(`${signer} ${space}`) ?? 0;
  }

  order2(id: string): number | undefined {
    return (this.#v2.order.get(id) as { n: number } | undefined)?.n;
  }

  all2(): StoredV2[] {
    return (this.#v2.all.all() as Array<{ id: string; json: string; body: string | null }>).map((row) => (row.body === null ? stored(row)! : { ...stored(row)!, body: JSON.parse(row.body) as Json }));
  }

  signers2(): Did[] {
    return [...this.#numbers.keys()];
  }

  /**
   * Every v2 event of one kind as it is stored, as text and not parsed, with its scope: a content event's body, or
   * (`event`) the whole of an event whose body is in it. For handing them on to be opened elsewhere (core's preopen.ts).
   */
  rawOfKind(kind: string): Array<{ scope: string; json: string; event?: boolean }> {
    const bodies = this.db.prepare('SELECT e.space AS scope, b.json AS json FROM events2 e JOIN bodies b ON b.hash = e.body WHERE e.kind = ?').all(kind) as Array<{ scope: string; json: string }>;
    const whole = this.db.prepare('SELECT space AS scope, json FROM events2 WHERE kind = ? AND body IS NULL').all(kind) as Array<{ scope: string; json: string }>;
    return [...bodies.map((row) => ({ scope: row.scope, json: row.json })), ...whole.map((row) => ({ scope: row.scope, json: row.json, event: true }))];
  }

  inSpace2(space: string, since = '', until = '\uffff'): StoredV2[] {
    return (this.#v2.inSpace.all(space, since, until) as Array<{ id: string; json: string }>).map((row) => stored(row)!);
  }

  range2(signer: Did): StoredV2[] {
    return (this.#v2.bySigner.all(signer) as Array<{ id: string; json: string }>).map((row) => stored(row)!);
  }

  body(hash: string): Json | undefined {
    const row = this.#v2.body.get(hash) as { json: string } | undefined;
    return row ? (JSON.parse(row.json) as Json) : undefined;
  }

  hasBody(hash: string): boolean {
    return !!this.#v2.hasBody.get(hash);
  }

  putBody(hash: string, body: Json): void {
    // The hash twice, by place: numbered parameters (?1) are named ones to bare-sqlite, a phone's SQLite.
    this.#v2.putBody.run(hash, JSON.stringify(body), hash);
  }

  releaseBody(hash: string): void {
    this.#v2.drop.run(hash);
  }

  dropBody(hash: string): void {
    this.#v2.forget.run(hash, new Date().toISOString());
    this.#v2.drop.run(hash);
  }

  forgotten(hash: string): boolean {
    return !!this.#v2.forgotten.get(hash);
  }

  keepPut(stream: string, tag: string, data: string): void {
    this.#v2.keepPut.run(stream, tag, data, new Date().toISOString());
  }

  keepTags(stream: string): string[] {
    return (this.#v2.keepTags.all(stream) as Array<{ tag: string }>).map((r) => r.tag);
  }

  keepItems(stream: string): Array<{ tag: string; data: string }> {
    return this.#v2.keepItems.all(stream) as Array<{ tag: string; data: string }>;
  }

  keepBytes(stream?: string): number {
    const row = (stream ? this.#v2.keepBytes.get(stream) : this.#v2.keepAll.get()) as { n: number };
    return Number(row.n);
  }

  keepDrop(stream: string): void {
    this.#v2.keepDrop.run(stream);
  }

  keepStreams(): string[] {
    return (this.#v2.keepStreams.all() as Array<{ stream: string }>).map((r) => r.stream);
  }

  /** How many events each signer has, from the table itself (for checking an import). */
  counts(): Map<Did, number> {
    const rows = this.db.prepare('SELECT signer, COUNT(*) AS n FROM events GROUP BY signer').all() as Array<{ signer: Did; n: number }>;
    return new Map(rows.map((r) => [r.signer, r.n]));
  }

  meta(key: string): string | undefined {
    const row = this.db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as { value: string } | undefined;
    return row?.value;
  }

  setMeta(key: string, value: string): void {
    this.db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(key, value);
  }

  /**
   * Take over the events of JSON-lines logs in one transaction: add them, check
   * the counts per signer, and mark the import done; all of it or nothing.
   */
  importEvents(events: WeaveEvent[]): void {
    this.db.exec('BEGIN');
    const heads = new Map(this.#heads);
    try {
      for (const event of events) this.append(event);
      const expected = new Map<Did, number>();
      for (const e of events) expected.set(e.signer, (expected.get(e.signer) ?? 0) + 1);
      const counts = this.counts();
      for (const [signer, n] of expected) if (counts.get(signer) !== n) throw new Error(`import of ${signer} stored ${counts.get(signer) ?? 0} of ${n} events`);
      this.setMeta('imported', new Date().toISOString());
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      this.#heads.clear();
      for (const [signer, head] of heads) this.#heads.set(signer, head);
      throw error;
    }
  }

  /**
   * Run `fn` in one transaction: all its writes or none. The cached heads
   * follow a rollback.
   */
  transaction<T>(fn: () => T): T {
    // Inside another one (a listener of a batch, say), it is part of that one.
    if (this.#inTransaction) return fn();
    this.#inTransaction = true;
    const heads = new Map(this.#heads);
    const numbers = new Map(this.#numbers);
    const chainHeads = new Map(this.#chainHeads);
    const contentCounts = new Map(this.#contentCounts);
    this.db.exec('BEGIN');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      for (const [map, saved] of [[this.#heads, heads], [this.#numbers, numbers], [this.#chainHeads, chainHeads], [this.#contentCounts, contentCounts]] as Array<[Map<unknown, unknown>, Map<unknown, unknown>]>) {
        map.clear();
        for (const [k, v] of saved) map.set(k, v);
      }
      throw error;
    } finally {
      this.#inTransaction = false;
    }
  }

  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    this.db.close();
  }
}

const stored = (row: unknown): StoredV2 | undefined => {
  const r = row as { id: string; json: string } | undefined;
  return r && { id: r.id, event: JSON.parse(r.json) as EventV2 };
};
