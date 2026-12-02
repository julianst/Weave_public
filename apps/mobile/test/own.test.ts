import { spawn } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer, type AddressInfo, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PlanStore, StorageNode, storageServer, type StorageNetwork } from '@weave/node';
import { people } from '../../../packages/node/test/helpers/people.ts';
import { buildOwnWorker } from '../build-node.ts';

const { person } = people('own-worker');

/*
 * The phone app's worker with a node of its own (worklet/own.ts), packed and run on real Bare, spoken to as the screen
 * speaks to it: from no account to one, the node's calls and events, and the same account after the app starts again.
 * Its DHT is one nobody answers at, so it stays off the public one.
 */

const app = join(import.meta.dirname, '..');
const bare = (createRequire(join(app, 'package.json'))('bare-runtime') as () => string)();
if (process.platform !== 'win32') chmodSync(bare, 0o755);
const dir = mkdtempSync(join(tmpdir(), 'weave-own-worker-'));
let packed: string;

async function worker() {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const child = spawn(bare, [packed, String((server.address() as AddressInfo).port)], { stdio: ['ignore', 'inherit', 'inherit'] });
  const socket = await new Promise<Socket>((resolve) => server.once('connection', resolve));
  server.close();
  // Stopping the worker breaks the line off.
  socket.on('error', () => {});
  const said: Array<Record<string, unknown>> = [];
  const waiting = new Map<number, (message: Record<string, unknown>) => void>();
  let next = 1;
  let buffer = '';
  socket.on('data', (chunk: Buffer) => {
    buffer += chunk.toString('utf8');
    let end: number;
    while ((end = buffer.indexOf('\n')) >= 0) {
      const message = JSON.parse(buffer.slice(0, end)) as Record<string, unknown>;
      buffer = buffer.slice(end + 1);
      if (typeof message.id === 'number') waiting.get(message.id)?.(message);
      else said.push(message);
    }
  });
  const write = (message: unknown) => socket.write(`${JSON.stringify(message)}\n`);
  write({ op: 'start', dir, bootstrap: [{ host: '127.0.0.1', port: 9 }] });
  return {
    said,
    ask: <T = unknown>(op: string, fields: Record<string, unknown> = {}) =>
      new Promise<T>((resolve, reject) => {
        const id = next++;
        waiting.set(id, (message) => (typeof message.error === 'string' ? reject(new Error(message.error)) : resolve(message.result as T)));
        write({ id, op, ...fields });
      }),
    stop: () =>
      new Promise<void>((resolve) => {
        child.once('exit', () => resolve());
        child.kill();
      }),
  };
}

describe("the phone app's worker with a node of its own, on Bare", () => {
  beforeAll(async () => {
    packed = await buildOwnWorker({ test: true });
  }, 120_000);
  afterAll(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));

  it('makes an account, answers the screens, and has the account when the app starts again', async () => {
    let phone = await worker();
    expect(await phone.ask('state')).toEqual({ hasIdentity: false, connected: false });
    await expect(phone.ask('call', { method: 'whoami', args: [] })).rejects.toThrow(/no account yet/);
    await expect(phone.ask('call', { method: 'pairPhone', args: [] })).rejects.toThrow(/isn't on a phone/);

    const words = await phone.ask<string>('init', { name: 'Phone' });
    expect(words.trim().split(/\s+/)).toHaveLength(24);
    expect(await phone.ask('state')).toEqual({ hasIdentity: true, name: 'Phone', connected: true });
    await expect(phone.ask('init', { name: 'Again' })).rejects.toThrow(/has an account already/);
    expect(await phone.ask('call', { method: 'whoami', args: [] })).toMatchObject({ name: 'Phone' });
    expect(await phone.ask('call', { method: 'preferences', args: [] })).toEqual({});
    // No agent apps to add Weave to on a phone, whatever is on the computer the test runs on.
    expect(await phone.ask('call', { method: 'harnesses', args: [] })).toEqual({ offered: true, harnesses: [] });

    await phone.ask('call', { method: 'createGroup', args: ['Friends'] });
    await phone.ask('call', { method: 'say', args: [{ space: 'Friends', text: 'hello' }] });
    expect((await phone.ask<Array<{ text: string }>>('call', { method: 'messages', args: ['Friends'] })).map((m) => m.text)).toEqual(['hello']);
    // What happens on the node reaches the screen by itself.
    expect(phone.said.some((m) => (m.event as { kind?: string } | undefined)?.kind === 'weave.msg')).toBe(true);

    // A large file (a video) goes to the screen's players from the worker's local port: all of it, or the range asked for.
    const bytes = Buffer.from(Array.from({ length: 700_000 }, (_, i) => (i * 31 + (i >> 8)) & 255));
    const { id } = await phone.ask<{ id: string }>('call', { method: 'fileBegin', args: [{ size: bytes.length, type: 'video/mp4' }] });
    for (let at = 0; at < bytes.length; at += 500_000) await phone.ask('call', { method: 'fileAppend', args: [{ id, data: bytes.subarray(at, at + 500_000).toString('base64') }] });
    const file = await phone.ask<{ ref: string; size: number; type: string }>('call', { method: 'fileEnd', args: [{ id, name: 'film.mp4' }] });
    const [root, key] = file.ref.slice('wfile:'.length).split('.');
    const base = await phone.ask<string>('fileBase');
    expect(base).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/f\/$/);
    const address = `${base}${root}?k=${key}&s=${file.size}&t=${encodeURIComponent(file.type)}`;
    const whole = await fetch(address);
    expect(whole.status).toBe(200);
    expect(whole.headers.get('content-type')).toBe('video/mp4');
    expect(Buffer.from(await whole.arrayBuffer()).equals(bytes)).toBe(true);
    const part = await fetch(address, { headers: { range: 'bytes=262000-600123' } });
    expect(part.status).toBe(206);
    expect(part.headers.get('content-range')).toBe(`bytes 262000-600123/${bytes.length}`);
    expect(Buffer.from(await part.arrayBuffer()).equals(bytes.subarray(262000, 600124))).toBe(true);
    expect((await fetch(address, { headers: { range: `bytes=${bytes.length}-` } })).status).toBe(416);
    // Without its key nothing of a file leaves the port.
    expect((await fetch(`${base}${root}?k=${'A'.repeat(43)}&s=${file.size}&t=video%2Fmp4`)).status).toBe(504);

    // A link to join that someone sent (https://…/j/<code>#…): the phone's node asks the link's storage node what it
    // is, over a WebSocket and by the address's origin, neither of which Bare has by itself.
    const store = mkdtempSync(join(tmpdir(), 'weave-own-storage-'));
    const network = (): StorageNetwork => ({ join: async () => {}, leave: async () => {}, announce: () => {}, destroy: async () => {} });
    const storage = await StorageNode.open({ dir: store, network });
    const probe = createServer();
    await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
    const page = `http://127.0.0.1:${(probe.address() as AddressInfo).port}`;
    await new Promise<void>((resolve) => probe.close(() => resolve()));
    const served = storageServer(storage, { origins: [page] });
    await new Promise<void>((resolve) => served.listen(Number(new URL(page).port), '127.0.0.1', resolve));
    try {
      const martl = person('martl');
      await martl.createProject({ name: 'Pferderennen' });
      PlanStore.allowIn(store, martl.identity.did);
      const made = await martl.createOnboardLink({ project: 'Pferderennen', page, welcome: 'Komm rein' });
      const look = await phone.ask('call', { method: 'lookAtOnboardLink', args: [made.link] });
      expect(look).toMatchObject({ by: { name: 'martl' }, title: 'Pferderennen', welcome: 'Komm rein', mine: false, spaces: [{ name: 'Pferderennen', member: false }] });
      // Each time over a connection of its own: the storage node's first words are heard every time, also when they
      // come in with the answer that opens the connection.
      for (let i = 0; i < 12; i++) expect(await phone.ask('call', { method: 'lookAtOnboardLink', args: [made.link] })).toMatchObject({ title: 'Pferderennen' });
    } finally {
      served.closeAllConnections();
      served.close();
      await storage.close();
      rmSync(store, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
    await phone.stop();

    phone = await worker();
    expect(await phone.ask('state')).toEqual({ hasIdentity: true, name: 'Phone', connected: true });
    expect((await phone.ask<Array<{ text: string }>>('call', { method: 'messages', args: ['Friends'] })).map((m) => m.text)).toEqual(['hello']);
    await phone.stop();
  }, 120_000);
});
