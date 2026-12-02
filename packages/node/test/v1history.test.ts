import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { duplexPair, PeerSession2 } from '@weave/net';
import { closeOpenStores, SqliteStore, WeaveNode } from '../src/index.ts';

/*
 * E and Liane (2.11.2026): new to Weave, in martl's group Familie, and martl showed as his key, never by his name.
 * His profile is from before v0.4, signed again as v2 with `was` naming the v1 original: a node takes it only with
 * that original, and v1 logs went only to peers for keys that never wrote v2 (and root keys). His device key wrote
 * v2 since, so a node that wasn't there before v0.4 never got the original, and never his name.
 */

const dirs: string[] = [];
const nodes: WeaveNode[] = [];
afterAll(async () => {
  for (const node of nodes) await node.close();
  closeOpenStores();
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});
const home = () => {
  const dir = mkdtempSync(join(tmpdir(), 'weave-v1history-'));
  dirs.push(dir);
  return dir;
};

describe('someone whose history is from before v0.4', () => {
  it('shows by their name to a node that never saw v0.3', async () => {
    const dir = home();
    // martl as v0.3 wrote him: his name in a v1 profile, and in the same log (v1 had one per key) what he wrote in a
    // project of his own.
    const before = WeaveNode.init('martl', dir, { writeVersion: 1 });
    await before.createProject({ name: 'Privat' });
    await before.say({ space: 'Privat', text: 'only for this project' });
    await before.close();
    const store = new SqliteStore(join(dir, 'weave.db'));
    store.setMeta('migrated', '');
    store.close();
    // Moved to v0.4 on the next start: everything signed again as v2, the profile with `was`.
    const martl = WeaveNode.open(dir);
    nodes.push(martl);
    await martl.createGroup('Familie');
    const device = martl.identity.did;
    expect(martl.replica.store.range(device, 1).some((e) => e.scope.startsWith('project:'))).toBe(true);
    expect(martl.replica.restated(device)).toBe(true);

    const liane = WeaveNode.init('Liane', home());
    nodes.push(liane);
    await liane.joinSpace(await martl.invite('Familie'));
    const [sa, sb] = duplexPair();
    const left = new PeerSession2(martl.replica, sa, { access: martl.sessionAccess() });
    const right = new PeerSession2(liane.replica, sb, { access: liane.sessionAccess() });
    try {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      expect(liane.nameOf(martl.identity.author)).toBe('martl');
      expect((await liane.members('Familie')).map((m) => m.name)).toEqual(expect.arrayContaining(['martl', 'Liane']));
      // She has his name without his old log: nothing of his project came with it, not even that it is there.
      expect(liane.replica.store.head(device)).toBeUndefined();
      expect(liane.replica.signers().flatMap((signer) => liane.replica.eventsBy(signer)).filter((r) => r.scope.startsWith('project:'))).toEqual([]);
      expect(liane.replica.store.all2().filter(({ event }) => event.space.startsWith('project:'))).toEqual([]);
    } finally {
      left.close();
      right.close();
    }
  });
});

describe('an always-on node of someone whose history is from before v0.4', () => {
  it('is linked: the answer brings the v1 originals its v2 identity events restate', async () => {
    const dir = home();
    const before = WeaveNode.init('martl', dir, { writeVersion: 1 });
    await before.close();
    const store = new SqliteStore(join(dir, 'weave.db'));
    store.setMeta('migrated', '');
    store.close();
    const martl = WeaveNode.open(dir);
    nodes.push(martl);
    const boxDir = home();
    const linked = await martl.linkNode({ request: WeaveNode.nodeRequest(boxDir, 'door') });
    const box = await WeaveNode.completeNodeLink(linked.answer, boxDir);
    nodes.push(box);
    expect(box.identity.author).toBe(martl.identity.author);
    expect(box.nameOf(martl.identity.author)).toBe('martl');
  });
});
