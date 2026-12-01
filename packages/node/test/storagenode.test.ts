import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { b64u, createIdentity, deliverTag, holdMessage, Replica, sign, spaceTopics, type Did } from '@weave/core';
import { authKey, duplexPair, LineChannel, PeerSession2, StorageClient, type FileSource, type HeldByNode, type SpaceAccess } from '@weave/net';
import { createHash, randomBytes } from 'node:crypto';
import { CHUNK } from '@weave/core';
import type { WeaveNode } from '../src/index.ts';
import { OPEN_INVITE, StorageNode, type StorageNetwork } from '../src/storagenode.ts';
import { textSocket } from '../src/websocket.ts';
import { people, stored } from './helpers/people.ts';

/*
 * A storage node (docs/web-stage2.md): an account by invitation, a sealed box a new device finds with nothing but a
 * token, a space collected while the browser is away, a quota, and deleting everything. A real WebSocket, and a
 * stand-in for the DHT: `peers` are connected by hand.
 */

const { person } = people('storage');
const dirs: string[] = [];
const servers: Server[] = [];
const nodes: StorageNode[] = [];
afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    server.close();
  }
  for (const node of nodes.splice(0)) await node.close();
});
afterAll(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })));

const settle = (ms = 600) => new Promise((resolve) => setTimeout(resolve, ms));

interface Place {
  replica: Replica;
  access: SpaceAccess;
  joined: Set<string>;
  files?: FileSource;
}

async function start(dir = mkdtempSync(join(tmpdir(), 'weave-storage-')), quota?: number) {
  dirs.push(dir);
  const places: Place[] = [];
  const network = (replica: Replica, access: SpaceAccess, _blobs: unknown, files?: FileSource): StorageNetwork => {
    const place: Place = { replica, access, joined: new Set(), files };
    places.push(place);
    return { join: async (t) => void place.joined.add(t), leave: async (t) => void place.joined.delete(t), announce: () => {}, destroy: async () => {} };
  };
  const node = await StorageNode.open({ dir, network, quota });
  nodes.push(node);
  const server = createServer((_req, res) => res.end());
  servers.push(server);
  server.on('upgrade', (req, socket, head) => void node.accept(textSocket(req, socket, head)!).catch(() => {}));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  const connect = async () => {
    const ws = new WebSocket(url);
    await new Promise<void>((resolve) => ws.addEventListener('open', () => resolve()));
    return StorageClient.connect({
      send: (text) => ws.send(text),
      close: () => ws.close(),
      onMessage: (handle) => ws.addEventListener('message', (e) => handle(String(e.data))),
      onClose: (handle) => ws.addEventListener('close', () => handle()),
    });
  };
  return { node, dir, places, connect };
}

/** What a person hands their storage node of one group: hashes of its keys, never the keys; and who gets it from there. */
function heldOf(node: WeaveNode, name: string): HeldByNode {
  const space = stored(node, name);
  const epochs = Object.keys(space.keys).map(Number).sort((a, b) => b - a);
  const auths = epochs.map((e) => authKey(b64u.decode(space.keys[String(e)])));
  const scope = `group:${space.id}`;
  const to = node.sessionAccess().deliverTo?.(scope);
  return { space: scope, auths, topics: spaceTopics(space), ...(to ? { deliver: to.map((key) => deliverTag(auths[0], key)) } : {}) };
}

/** The person's word that the storage node's holder key holds for them (sync protocol 4). */
const vouchOf = (node: WeaveNode, holder: Did | undefined) => (holder ? { key: node.identity.did, sig: b64u.encode(sign(holdMessage(holder), node.identity.keys.secretKey)) } : undefined);

/** Syncing with one's own storage node: it may have all (it can't read it). */
const own = (node: WeaveNode): SpaceAccess => Object.create(node.sessionAccess(), { mayReceive: { value: undefined } });

/** A peer on the network meets the account's place. */
function meet(place: Place, peer: WeaveNode): () => void {
  const [sa, sb] = duplexPair();
  const left = new PeerSession2(place.replica, sa, { access: place.access, files: place.files });
  const right = new PeerSession2(peer.replica, sb, { access: peer.sessionAccess(), files: peer.files });
  return () => (left.close(), right.close());
}

/** A large file made on a node, as the app makes one. */
function bigFile(node: WeaveNode, size: number): { ref: string; root: string; bytes: Uint8Array } {
  const bytes = new Uint8Array(randomBytes(size));
  const id = node.files.begin(size, 'video/mp4');
  node.files.append(id, bytes);
  return { ...node.files.end(id), bytes };
}
const hex = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

async function group(): Promise<[WeaveNode, WeaveNode]> {
  const [martl, lena] = [person('martl'), person('Lena')];
  await martl.createGroup('Climb');
  await lena.joinSpace(await martl.invite('Climb'));
  const [sa, sb] = duplexPair();
  const l = new PeerSession2(martl.replica, sa, { access: martl.sessionAccess() });
  const r = new PeerSession2(lena.replica, sb, { access: lena.sessionAccess() });
  await settle();
  l.close();
  r.close();
  return [martl, lena];
}

const TOKEN = new Uint8Array(32).fill(5);

describe('a storage node', { timeout: 60_000 }, () => {
  it('takes an account only with an invitation, once', async () => {
    const { node, connect } = await start();
    const client = await connect();
    await expect(client.register(createIdentity(), 'made-up')).rejects.toThrow('that invitation is not valid');
    const invite = node.invite();
    await client.register(createIdentity(), invite);
    const other = await connect();
    await expect(other.register(createIdentity(), invite)).rejects.toThrow('that invitation is not valid');
  });

  it('takes a shared invitation for as many accounts as it says', async () => {
    const { node, connect, dir } = await start();
    const shared = node.invite(2);
    await (await connect()).register(createIdentity(), shared);
    expect(StorageNode.invitesIn(dir).shared).toEqual([{ id: expect.any(String), left: 1 }]);
    await (await connect()).register(createIdentity(), shared);
    await expect((await connect()).register(createIdentity(), shared)).rejects.toThrow('that invitation is not valid');
    expect(StorageNode.invitesIn(dir)).toEqual({ single: 0, shared: [] });
  });

  it('takes accounts without an invitation where it is open: so many from one address, so many a day', async () => {
    const { connect, dir } = await start();
    await expect((await connect()).register(createIdentity(), OPEN_INVITE)).rejects.toThrow('that invitation is not valid');
    StorageNode.openIn(dir, { perDay: 3, perAddress: 2 });
    await (await connect()).register(createIdentity(), OPEN_INVITE);
    await (await connect()).register(createIdentity(), OPEN_INVITE);
    await expect((await connect()).register(createIdentity(), OPEN_INVITE)).rejects.toThrow('enough new accounts from here today');
    StorageNode.openIn(dir, { perDay: 3, perAddress: 5 });
    await (await connect()).register(createIdentity(), OPEN_INVITE);
    await expect((await connect()).register(createIdentity(), OPEN_INVITE)).rejects.toThrow('all the new accounts it may today');
    // The day's count is kept in the folder, so a restart doesn't start it over; addresses are never written down.
    expect(JSON.parse(readFileSync(join(dir, 'opened.json'), 'utf8'))).toEqual({ day: new Date().toISOString().slice(0, 10), count: 3 });
    expect(StorageNode.openIn(dir)).toBeUndefined();
    await expect((await connect()).register(createIdentity(), OPEN_INVITE)).rejects.toThrow('that invitation is not valid');
  });

  it('counts what it holds for whoever runs it, and shows that only for its token', async () => {
    const { node, connect, dir } = await start();
    await (await connect()).register(createIdentity(), node.invite());
    node.invite(5);
    const stats = node.stats();
    expect(stats).toMatchObject({ accounts: 1, created: { day: 1, week: 1 }, seen: { day: 1, week: 1, month: 1 }, invites: { single: 0, shared: [{ left: 5 }] } });
    expect(stats.storage.used).toBeGreaterThan(0);
    expect(stats.disk.size).toBeGreaterThan(0);
    expect(stats.open).toBeUndefined();
    expect(node.statsToken('a'.repeat(43))).toBe(false);
    const token = StorageNode.statsTokenIn(dir);
    expect(node.statsToken(token)).toBe(true);
    expect(node.statsToken(StorageNode.statsTokenIn(dir))).toBe(true);
    expect(node.statsToken(token)).toBe(false);
  });

  it('signs in only with the account key, on this very connection', async () => {
    const { node, connect } = await start();
    const account = createIdentity();
    await (await connect()).register(account, node.invite());
    await expect((await connect()).signIn(createIdentity())).rejects.toThrow('no such account');
    await (await connect()).signIn(account);
    await expect((await connect()).hold([])).rejects.toThrow('sign in first');
  });

  it('gives a new device its sealed box for a token, and nothing for another', async () => {
    const { node, connect } = await start();
    const account = createIdentity();
    const first = await connect();
    await first.register(account, node.invite());
    await first.putBox(TOKEN, 'sealed keys');
    const device = await connect();
    expect(await device.open(TOKEN)).toBe('sealed keys');
    expect(await device.open(new Uint8Array(32).fill(6))).toBeUndefined();
    await first.removeBox(TOKEN);
    expect(await device.open(TOKEN)).toBeUndefined();
  });

  it('closes a connection that keeps guessing', async () => {
    const { connect } = await start();
    const client = await connect();
    const guess = (n: number) => client.open(new Uint8Array(32).fill(n));
    for (let i = 0; i < 4; i++) await guess(i);
    await guess(4).catch(() => {});
    await expect(guess(5)).rejects.toThrow();
  });

  it('collects a space while the browser is away, unread, and hands it over', async () => {
    const [martl, lena] = await group();
    const { node, connect, places } = await start();
    const account = createIdentity();
    const client = await connect();
    await client.register(account, node.invite());
    await client.hold([heldOf(lena, 'Climb')], vouchOf(lena, client.holder));
    expect(places[0].joined.size).toBeGreaterThan(0);
    client.close();

    await martl.say({ space: 'Climb', text: 'the rope is in the van' });
    const leave = meet(places[0], martl);
    await settle();
    leave();
    expect(JSON.stringify(places[0].replica.events())).not.toContain('rope');

    const back = await connect();
    await back.signIn(account);
    const session = await back.sync(lena.replica, own(lena));
    await settle();
    session.close();
    expect((await lena.messages('Climb')).map((m) => m.text)).toContain('the rope is in the van');
  });

  it("lets the session it hands the connection to see how much is still to be sent (its chunks' lane waits on it)", () => {
    let queued = 0;
    const socket = { handshakeHash: new Uint8Array(32), isInitiator: false, on: () => {}, write: () => true, destroy: () => {}, pressure: () => queued };
    const released = new LineChannel(socket, () => {}, 1024).release();
    queued = 5_000_000;
    expect(released.pressure?.()).toBe(5_000_000);
  });

  it('takes the topics of more than 64 spaces, all on the first, as a browser sends them', async () => {
    const [, lena] = await group();
    const { node, connect } = await start();
    const client = await connect();
    await client.register(createIdentity(), node.invite());
    const first = heldOf(lena, 'Climb');
    const many = { ...first, topics: Array.from({ length: 90 }, (_, i) => `topic-${i}`), looks: Array.from({ length: 70 }, (_, i) => `look-${i}`) };
    await client.hold([many], vouchOf(lena, client.holder));
    client.close();
  });

  it("takes a large file from its person's browser, checked, and hands it to peers on the network", async () => {
    const [martl, lena] = await group();
    const { node, connect, places } = await start();
    const account = createIdentity();
    const client = await connect();
    await client.register(account, node.invite());
    await client.hold([heldOf(lena, 'Climb')], vouchOf(lena, client.holder));
    // the browser (lena) made a video and hands it over: the leaves, then the chunks
    const file = bigFile(lena, CHUNK * 6 + 99);
    const session = await client.sync(lena.replica, own(lena), undefined, lena.files);
    await settle(300);
    session.pushOutboard(file.root, lena.files.outboard(file.root)!);
    for (let i = 0; i < 7; i++) session.pushChunk(file.root, i, lena.files.chunk(file.root, i)!);
    await settle();
    session.close();
    // the browser is gone; martl, on the network, reads it from the storage node
    const leave = meet(places[0], martl);
    await settle(300);
    expect(hex(await martl.files.read(file.ref, file.bytes.length, 0, file.bytes.length - 1))).toBe(hex(file.bytes));
    leave();
    expect((await (await connect()).signIn(account), true)).toBe(true);
  });

  it('fetches a large file from the network for its browser, as the browser reads it', async () => {
    const [martl, lena] = await group();
    const { node, connect, places } = await start();
    const account = createIdentity();
    const client = await connect();
    await client.register(account, node.invite());
    await client.hold([heldOf(lena, 'Climb')], vouchOf(lena, client.holder));
    const file = bigFile(martl, CHUNK * 5);
    const leave = meet(places[0], martl);
    const session = await client.sync(lena.replica, own(lena), undefined, lena.files);
    await settle(300);
    // the browser's only peer is its storage node, which has nothing of it yet
    const from = CHUNK * 2 - 10, to = CHUNK * 3 + 10;
    expect(hex(await lena.files.read(file.ref, file.bytes.length, from, to))).toBe(hex(file.bytes.subarray(from, to + 1)));
    session.close();
    leave();
  });

  it('comes back after a restart with its accounts, their boxes and their places', async () => {
    const [, lena] = await group();
    const first = await start();
    const account = createIdentity();
    const client = await first.connect();
    await client.register(account, first.node.invite());
    await client.hold([heldOf(lena, 'Climb')], vouchOf(lena, client.holder));
    await client.putBox(TOKEN, 'sealed keys');
    client.close();
    await first.node.close();

    const again = await start(first.dir);
    expect(again.places[0].joined.size).toBeGreaterThan(0);
    expect(await (await again.connect()).open(TOKEN)).toBe('sealed keys');
    await (await again.connect()).signIn(account);
  });

  it('stops collecting over the quota, and shows nothing to peers', async () => {
    const [, lena] = await group();
    const { node, connect, places } = await start(undefined, 1);
    const client = await connect();
    await client.register(createIdentity(), node.invite());
    await client.hold([heldOf(lena, 'Climb')], vouchOf(lena, client.holder));
    expect(await client.usage()).toMatchObject({ quota: 1, over: true });
    expect(places[0].access.spaces()).toEqual([]);
    expect(places[0].joined.size).toBe(0);
  });

  it('deletes an account and everything in it', async () => {
    const { node, dir, connect } = await start();
    const account = createIdentity();
    const client = await connect();
    await client.register(account, node.invite());
    await client.putBox(TOKEN, 'sealed keys');
    expect(readdirSync(join(dir, 'accounts'))).toHaveLength(1);
    await client.deleteAccount();
    expect(readdirSync(join(dir, 'accounts'))).toEqual([]);
    expect(existsSync(join(dir, 'invites.json'))).toBe(true);
    expect(await (await connect()).open(TOKEN)).toBeUndefined();
    await expect((await connect()).signIn(account)).rejects.toThrow('no such account');
  });
});
