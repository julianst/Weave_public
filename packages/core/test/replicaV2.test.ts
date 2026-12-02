import { describe, expect, it } from 'vitest';
import {
  bodyHash,
  createIdentity,
  createSubKey,
  delegation,
  eventId,
  eventIdV2,
  inception,
  Replica,
  revocation,
  signContentEventV2,
  signEvent,
  signControlEventV2,
  type WeaveRecord,
} from '../src/index.ts';

/** A person with a root (v1 foundation) and a laptop that signs day to day. */
function person() {
  const root = createIdentity();
  const laptop = createSubKey(root.did);
  const replica = new Replica();
  replica.append(root, inception(createSubKey(root.did).did, createSubKey(root.did).did));
  replica.append(root, delegation(laptop.did, 'device', ['*'], 'laptop'));
  return { root, laptop, replica };
}

/** Hand over everything `from` holds, as records (bodies included where held). */
const pass = (from: Replica, to: Replica) => from.events().forEach((r) => to.ingest(r));

const kinds = (records: WeaveRecord[]) => records.map((r) => r.kind);

describe('v2 events in the replica', () => {
  it('stores control and content events numbered on from v1, and reads them back as records in order', () => {
    const { root, laptop, replica } = person();
    replica.append(laptop, { kind: 'weave.post', body: { title: 'v1 post' } });
    expect(replica.number(laptop.did)).toBe(1);
    const create = replica.append2(laptop, { kind: 'weave.space.create', space: 'project:abc', body: { name: 'Weave' } });
    const post = replica.append2(laptop, { kind: 'weave.post', space: 'project:abc', body: { title: 'v2 post' } });
    expect([create.seq, post.seq]).toEqual([2, 3]);
    expect(replica.number(laptop.did)).toBe(3);
    expect(replica.store.chainHead(laptop.did, 'project:abc')?.seq).toBe(1);

    const records = replica.events((r) => r.author === root.did && r.signer === laptop.did);
    expect(records.map((r) => [r.v, r.kind, r.body])).toEqual([
      [1, 'weave.post', { title: 'v1 post' }],
      [2, 'weave.space.create', { name: 'Weave' }],
      [2, 'weave.post', { title: 'v2 post' }],
    ]);
    expect(records[2]).toMatchObject({ id: post.id, scope: 'project:abc', class: 'content' });

    // Another replica takes them all, in any order.
    const other = new Replica();
    for (const r of replica.events().reverse()) other.ingest(r);
    pass(replica, other);
    expect(other.events().map((r) => r.id)).toEqual(replica.events().map((r) => r.id));
  });

  it('keeps a content event without its body, and takes the body when it comes', () => {
    const { laptop, replica } = person();
    const other = new Replica();
    pass(replica, other);
    const { event, body } = signContentEventV2(laptop, { n: 1, kind: 'weave.msg', space: 'group:g', body: { text: 'hi' } });
    const seen: WeaveRecord[] = [];
    other.onAppend((r) => seen.push(r));

    // A wrong body is dropped; the event stands without it.
    expect(other.ingest({ e: event, b: { text: 'forged' } }).status).toBe('accepted');
    expect(other.events((r) => r.kind === 'weave.msg')[0]).toMatchObject({ missing: true, body: null });
    expect(other.ingest({ e: event }).status).toBe('duplicate');

    expect(other.ingest({ e: event, b: body }).status).toBe('accepted');
    expect(other.events((r) => r.kind === 'weave.msg')[0]).toMatchObject({ body: { text: 'hi' } });
    expect(other.events((r) => r.kind === 'weave.msg')[0].missing).toBeUndefined();
    expect(seen.map((r) => r.missing ?? false)).toEqual([true, false]);
    expect(other.ingest({ e: event, b: body }).status).toBe('duplicate');
  });

  it('waits for a gap in a control chain, and refuses a broken one', () => {
    const { laptop, replica } = person();
    const other = new Replica();
    pass(replica, other);
    const first = signControlEventV2(laptop, undefined, { n: 1, kind: 'weave.space.create', space: 'project:p', body: {} });
    const second = signControlEventV2(laptop, first, { n: 2, kind: 'weave.board', space: 'project:p', body: { name: 'work' } });
    expect(other.ingest({ e: second })).toEqual({ status: 'pending', reason: 'gap in chain' });
    expect(other.ingest({ e: first }).status).toBe('accepted');
    expect(kinds(other.events((r) => r.scope === 'project:p'))).toEqual(['weave.space.create', 'weave.board']);
    expect(other.pendingCount).toBe(0);
    // Chained to something else.
    const stray = signControlEventV2(laptop, undefined, { n: 3, kind: 'weave.board', space: 'project:p', body: {} });
    expect(other.ingest({ e: { ...stray, seq: 3, prev: second.prev } }).status).toBe('rejected');
  });

  it('marks a key forked when it numbers two events alike, across versions too', () => {
    const { laptop, replica } = person();
    const a = signContentEventV2(laptop, { n: 5, kind: 'weave.msg', space: 'group:g', body: { text: 'a' } });
    const b = signContentEventV2(laptop, { n: 5, kind: 'weave.msg', space: 'group:g', body: { text: 'b' } });
    expect(replica.ingest({ e: a.event, b: a.body }).status).toBe('accepted');
    expect(replica.ingest({ e: b.event, b: b.body })).toEqual({ status: 'rejected', reason: 'conflicting event (fork)' });
    expect(replica.forks.has(laptop.did)).toBe(true);

    // A v1 event and a v2 event with the same number that isn't its re-signing.
    const { laptop: other, replica: second } = person();
    const v1 = second.append(other, { kind: 'weave.post', body: { title: 'old' } });
    const clash = signContentEventV2(other, { n: v1.seq, kind: 'weave.post', space: 'public', body: { title: 'new' } });
    expect(second.ingest({ e: clash.event, b: clash.body }).status).toBe('rejected');
    expect(second.forks.has(other.did)).toBe(true);
  });

  it('takes a re-signed v1 event under its old id and shows only the v2 one', () => {
    const { laptop, replica } = person();
    const v1 = replica.append(laptop, { kind: 'weave.post', body: { title: 'old' } });
    const resigned = signContentEventV2(laptop, { n: v1.seq, kind: 'weave.post', space: 'public', body: { title: 'old' }, time: v1.time, was: eventId(v1) });
    expect(replica.ingest({ e: resigned.event, b: resigned.body }).status).toBe('accepted');
    const posts = replica.events((r) => r.kind === 'weave.post');
    expect(posts.map((r) => [r.v, r.id])).toEqual([[2, eventId(v1)]]);
    expect(replica.forks.size).toBe(0);
    // And in the other order: the v2 one first waits for the v1 event it re-signs, then takes its place.
    const { laptop: l2, replica: r2 } = person();
    const early = r2.append(l2, { kind: 'weave.post', body: { title: 'x' } });
    const fresh = new Replica();
    for (const r of r2.events((r) => r.kind !== 'weave.post')) fresh.ingest(r);
    const again = signContentEventV2(l2, { n: early.seq, kind: 'weave.post', space: 'public', body: { title: 'x' }, time: early.time, was: eventId(early) });
    expect(fresh.ingest({ e: again.event, b: again.body }).status).toBe('pending');
    expect(fresh.ingest(early).status).toBe('accepted');
    expect(fresh.events((r) => r.kind === 'weave.post').map((r) => r.v)).toEqual([2]);
    // A `was` at another number names no v1 event of this key there: it waits, and takes nothing.
    const thief = signContentEventV2(l2, { n: 9, kind: 'weave.post', space: 'public', body: {}, was: eventId(early) });
    expect(fresh.ingest({ e: thief.event, b: thief.body }).status).toBe('pending');
    expect(fresh.events((r) => r.id === eventId(early)).map((r) => r.body)).toEqual([{ title: 'x' }]);
    // Re-signing its own v1 event with another body, kind or space is refused: a rewrite isn't a restatement.
    const rewrite = signContentEventV2(l2, { n: early.seq, kind: 'weave.msg', space: 'public', body: { text: 'rewritten' }, time: early.time, was: eventId(early) });
    expect(fresh.ingest({ e: rewrite.event, b: rewrite.body }).status).not.toBe('accepted');
  });

  it('takes a re-signed event with the v1 event it restates as its proof, without the log that event is in', () => {
    const { laptop, replica } = person();
    // The key's v1 log: something of another place first, then the post. Only the post is anyone else's business.
    replica.append(laptop, { kind: 'weave.sealed', scope: 'direct:d', body: { box: 'private' } });
    const post = replica.append(laptop, { kind: 'weave.post', body: { title: 'old' } });
    const resigned = signContentEventV2(laptop, { n: post.seq, kind: 'weave.post', space: 'public', body: { title: 'old' }, time: post.time, was: eventId(post) });
    expect(replica.ingest({ e: resigned.event, b: resigned.body }).status).toBe('accepted');
    expect(replica.proofOf(resigned.event)).toEqual(post);
    expect(replica.restated(laptop.did)).toBe(false); // the direct chat's event has no re-signing here

    // Someone who holds nothing of that log: who the key is (the root's own log), then the event with its proof.
    const fresh = new Replica();
    for (const r of replica.events((r) => r.signer !== laptop.did)) fresh.ingest(r);
    expect(fresh.ingest({ e: resigned.event }).status).toBe('pending'); // alone, it waits as before
    expect(fresh.ingest({ e: resigned.event, w: post }).status).toBe('accepted');
    expect(fresh.events((r) => r.kind === 'weave.post').map((r) => [r.v, r.id, r.body])).toEqual([[2, eventId(post), { title: 'old' }]]);
    // Nothing of the log came with it, and the proof is there to hand on.
    expect(fresh.store.head(laptop.did)).toBeUndefined();
    expect(fresh.heads()[laptop.did]).toBeUndefined();
    expect(fresh.proofOf(resigned.event)).toEqual(post);
    expect(fresh.forks.size).toBe(0);

    // A proof that isn't the event it names, or another key's, or with a bad signature, proves nothing.
    const other = new Replica();
    for (const r of replica.events((r) => r.signer !== laptop.did)) other.ingest(r);
    const stranger = person();
    const theirs = stranger.replica.append(stranger.laptop, { kind: 'weave.post', body: { title: 'old' } });
    expect(other.ingest({ e: resigned.event, w: theirs }).status).toBe('pending');
    expect(other.ingest({ e: resigned.event, w: { ...post, sig: theirs.sig } }).status).toBe('pending');
    const rewrite = signContentEventV2(laptop, { n: post.seq, kind: 'weave.post', space: 'public', body: { title: 'rewritten' }, time: post.time, was: eventId(post) });
    expect(other.ingest({ e: rewrite.event, b: rewrite.body, w: post }).status).toBe('rejected');
    expect(other.events((r) => r.kind === 'weave.post')).toEqual([]);

    // The log arriving later (one of the person's own devices would send it) changes nothing of what shows.
    for (const event of replica.store.range(laptop.did, 1)) expect(fresh.ingest(event).status).toBe('accepted');
    expect(fresh.events((r) => r.kind === 'weave.post').map((r) => r.v)).toEqual([2]);
    expect(fresh.forks.size).toBe(0);
  });

  it("doesn't let another key take an event's id with was (94YOOwAC)", () => {
    const victim = person();
    const other = new Replica();
    for (const r of victim.replica.events()) other.ingest(r);
    const real = signContentEventV2(victim.laptop, { n: 3, kind: 'weave.post', space: 'public', body: { text: 'mine' } });
    const attacker = createIdentity();
    const squat = signContentEventV2(attacker, { n: 1, kind: 'weave.post', space: 'public', body: { text: 'squat' }, was: eventIdV2(real.event) });
    expect(other.ingest({ e: squat.event, b: squat.body }).status).not.toBe('accepted');
    expect(other.ingest({ e: real.event, b: real.body }).status).toBe('accepted');
    expect(other.record2(eventIdV2(real.event))?.author).toBe(victim.laptop.author);
  });

  it('voids a revoked key’s v2 events after the cutoff, by number', () => {
    const { root, laptop, replica } = person();
    for (let i = 1; i <= 4; i++) replica.append2(laptop, { kind: 'weave.msg', space: 'group:g', body: { text: `m${i}` } });
    replica.append(root, revocation(laptop.did, 2));
    expect(replica.events((r) => r.kind === 'weave.msg').map((r) => r.body)).toEqual([{ text: 'm1' }, { text: 'm2' }]);
    // A thief can't backdate: a later number is void whatever time it claims.
    const backdated = signContentEventV2(laptop, { n: 5, kind: 'weave.msg', space: 'group:g', body: { text: 'forged' }, time: '2020-01-01T00:00:00.000Z' });
    expect(replica.ingest({ e: backdated.event, b: backdated.body })).toEqual({ status: 'rejected', reason: 'signer revoked' });
  });

  it('lets a device delegate an agent with a v2 event, and keeps it after a restart', () => {
    const { root, laptop, replica } = person();
    const agent = createSubKey(root.did);
    expect(replica.ingest({ e: signContentEventV2(agent, { n: 1, kind: 'weave.post', space: 'public', body: {} }).event }).status).toBe('pending');
    replica.append2(laptop, { kind: 'weave.delegate', body: { subject: agent.did, role: 'agent', permissions: ['weave.post'], name: 'helper' } });
    expect(replica.pendingCount).toBe(0);
    expect(replica.events((r) => r.signer === agent.did)).toHaveLength(1);
    // A kind it wasn't allowed: not taken, but kept waiting, since a newer delegation allowing it may still be on its way.
    expect(replica.ingest({ e: signContentEventV2(agent, { n: 2, kind: 'weave.msg', space: 'public', body: {} }).event })).toEqual({ status: 'pending', reason: 'signer may not sign weave.msg' });
    expect(replica.events((r) => r.signer === agent.did)).toHaveLength(1);

    const restarted = new Replica(replica.store);
    expect(restarted.authority.grant(agent.did)?.name).toBe('helper');
    expect(restarted.events((r) => r.signer === agent.did)).toHaveLength(1);
  });

  it('refuses identity and rotation as v2, and malformed items', () => {
    const { root, replica } = person();
    const identity = signControlEventV2(root, undefined, { n: 9, kind: 'weave.identity', body: {} });
    expect(replica.ingest({ e: identity })).toEqual({ status: 'rejected', reason: 'weave.identity stays v1' });
    expect(replica.ingest({ e: { v: 2, class: 'content' } }).status).toBe('rejected');
    expect(replica.ingest({ e: { ...identity, sig: identity.sig.replace(/^./, (c) => (c === 'A' ? 'B' : 'A')) } }).status).toBe('rejected');
    expect(bodyHash(null)).toBeTypeOf('string');
  });
});

describe('peer input that can\'t be read (KixI_JwE)', () => {
  it('rejects a body with a non-finite number instead of throwing', () => {
    const laptop = createIdentity();
    const other = new Replica();
    const { event } = signContentEventV2(laptop, { n: 1, kind: 'weave.post', space: 'public', body: { x: 1 } });
    // On the wire {"x":1e400} parses to Infinity, which canonical JSON can't hash.
    expect(() => other.ingest({ e: event, b: JSON.parse('{"x":1e400}') })).not.toThrow();
    expect(other.ingest({ e: event, b: { x: Number.POSITIVE_INFINITY } }).status).not.toBe('accepted');
  });
});

describe('one key can\'t fill the pending pool (KtpOfhGu)', () => {
  it("a key's flood of gapped events waits only so far; an honest out-of-order event still waits, and comes in", () => {
    const attacker = createIdentity();
    const other = new Replica();
    let head;
    const flood = [];
    for (let i = 0; i < 400; i++) {
      head = signEvent(attacker, head, { kind: 'weave.post', body: null });
      flood.push(head);
    }
    const rest = flood.slice(1); // its first event never sent
    const results = rest.map((e) => other.ingest(e));
    expect(results.filter((r) => r.status === 'pending')).toHaveLength(256);
    expect(results.at(-1)).toMatchObject({ status: 'rejected', reason: 'too many events of this key waiting' });
    // An honest laptop's second event before its first: it waits, and comes in when the first does.
    const { laptop, replica } = person();
    replica.append2(laptop, { kind: 'weave.space.create', space: 'group:g', body: { name: 'G' } });
    replica.append2(laptop, { kind: 'weave.space.join', space: 'group:g', body: { invite: 'x' } });
    const control = replica.events((r) => r.scope === 'group:g').sort((a, b) => a.seq - b.seq);
    expect(other.ingest(control[1]).status).toBe('pending');
    for (const r of replica.events((r) => r.scope !== 'group:g')) other.ingest(r);
    expect(other.ingest(control[0]).status).toBe('accepted');
    expect(other.events((r) => r.scope === 'group:g')).toHaveLength(2);
  });
});
