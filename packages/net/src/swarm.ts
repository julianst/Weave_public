import { sha256 } from '@noble/hashes/sha2.js';
import HyperDHT from 'hyperdht';
import Hyperswarm, { type Discovery, type HyperswarmOptions } from 'hyperswarm';
import { utf8, type Replica } from '@weave/core';
import type { BlobSource } from './session.ts';
import type { FileSource } from './files.ts';
import { PeerSession2, type SpaceAccess } from './session2.ts';

/** How long leaving the DHT may take before we go anyway. */
const LEAVE_MS = 4000;

/**
 * How long a new connection may stay silent before we drop it. Two peers that dial each other at once each get a
 * connection; Hyperswarm keeps one and destroys the other, and the side whose copy went may not hear it until the
 * stream times out (12 s or more). Meanwhile it turns away the other side's new attempts as duplicates of the one it
 * thinks it has: a join waited 15 to 40 s under load. Dropped, both sides connect again.
 */
const SILENT_MS = 6000;


/**
 * One DHT node for many swarms: each swarm keeps its own key and its own connections, and they share one UDP socket and
 * one routing table, which are what costs (a storage node has a swarm per account). A swarm destroys the DHT it was
 * given when it's destroyed, so the one handed out here doesn't go that way: `destroy` of the returned pair does.
 */
export function sharedDht(options: { bootstrap?: Array<{ host: string; port: number }> } = {}): { dht: HyperDHT; destroy(): Promise<void> } {
  const dht = new HyperDHT(options);
  const destroy = dht.destroy.bind(dht);
  dht.destroy = async () => {};
  // Every swarm on it listens for network changes.
  (dht as unknown as { setMaxListeners(n: number): void }).setMaxListeners(0);
  return { dht, destroy: () => destroy({ force: true }) };
}

/** 32-byte DHT topic for a name. Hashed, so the DHT never sees the name itself. */
export function topicFor(name: string): Buffer {
  return Buffer.from(sha256(utf8(`weave/topic/v1:${name}`)));
}

/**
 * Connects a Replica to peers over Hyperswarm: DHT discovery, hole punching
 * and Noise-encrypted connections come from Hyperswarm; every connection runs
 * a PeerSession2, which shares a space only with peers that hold it.
 */
export class SwarmNode {
  readonly replica: Replica;
  readonly swarm: Hyperswarm;
  readonly sessions = new Set<PeerSession2>();
  /** Topics joined, by name. */
  #discoveries = new Map<string, Discovery>();
  #timers: Array<ReturnType<typeof setTimeout>> = [];

  constructor(replica: Replica, options: HyperswarmOptions = {}, blobs?: BlobSource, access: SpaceAccess = { spaces: () => [] }, files?: FileSource) {
    this.replica = replica;
    this.swarm = new Hyperswarm(options);
    this.swarm.on('connection', (socket) => {
      const session = new PeerSession2(replica, socket, { access, blobs, files });
      this.sessions.add(session);
      // Every peer says hello at once: a connection that brings nothing is one the other side already let go.
      let heard = false;
      socket.once('data', () => (heard = true));
      // Looked at after the next poll for input: a node busy for seconds runs its timers before what came meanwhile.
      const silent = setTimeout(() => setImmediate(() => !heard && session.close()), SILENT_MS);
      silent.unref?.();
      socket.on('close', () => {
        clearTimeout(silent);
        this.sessions.delete(session);
      });
    });
    // Look again every 20s while alone, so peers that came up in the meantime are found.
    this.#timers.push(setInterval(() => {
      if (this.sessions.size === 0) this.#refreshAll();
    }, 20_000).unref());
  }

  #refreshAll(): void {
    for (const [name, discovery] of this.#discoveries) discovery.refresh({ client: true, server: !this.#lookOnly.has(name) }).catch(() => {});
  }

  /** Topics only looked up, never announced on. */
  #lookOnly = new Set<string>();

  /**
   * Announce on and look up a topic; resolves once the announcement is in the DHT. `announce: false` only looks:
   * for someone else's meeting point, where announcing would tell whoever looks there where we are.
   */
  async join(name: string, options: { announce?: boolean } = {}): Promise<void> {
    if (this.#discoveries.has(name)) return;
    const server = options.announce !== false;
    if (!server) this.#lookOnly.add(name);
    const discovery = this.swarm.join(topicFor(name), { server, client: true });
    this.#discoveries.set(name, discovery);
    await discovery.flushed();
    // Two nodes joining at the same moment each look before the other has announced;
    // a second look a moment later finds them.
    this.#timers.push(setTimeout(() => discovery.refresh({ client: true, server }).catch(() => {}), 1500).unref());
  }

  /** Announce on a topic joined, or only look it up from now on (who holds a space for others changed). */
  setAnnounce(name: string, announce: boolean): void {
    const discovery = this.#discoveries.get(name);
    if (!discovery || this.#lookOnly.has(name) === !announce) return;
    if (announce) this.#lookOnly.delete(name);
    else this.#lookOnly.add(name);
    discovery.refresh({ client: true, server: announce }).catch(() => {});
  }

  /** Stop announcing on and looking up a topic. */
  async leave(name: string): Promise<void> {
    if (!this.#discoveries.delete(name)) return;
    this.#lookOnly.delete(name);
    await this.swarm.leave(topicFor(name));
  }

  /** The topics joined. */
  get joined(): string[] {
    return [...this.#discoveries.keys()];
  }

  /** Tell every connected peer again which spaces this node holds (after joining, leaving or a new key). */
  announce(): void {
    for (const session of this.sessions) session.announce();
  }

  /** Whose public events peers get changed: each session asks again. */
  refreshPublic(): void {
    for (const session of this.sessions) session.refreshPublic();
  }

  /** Ask every peer that shares the space for its content between two times, bodies included. */
  fetchRange(space: string, since: string, until: string): void {
    for (const session of this.sessions) session.fetchRange(space, since, until);
  }

  /** Ask every connected peer for these blobs (new peers are asked when they connect). */
  want(hashes: string[]): void {
    for (const session of this.sessions) session.want(hashes);
  }

  async destroy(): Promise<void> {
    for (const timer of this.#timers) clearTimeout(timer);
    for (const session of this.sessions) session.close();
    // Without unannouncing every topic first: that waits out timeouts when the DHT can't be reached (seconds on
    // Linux), and the announcements expire on their own. And not for ever: a server still starting to listen (the
    // DHT not reached yet, e.g. stopped right after starting without a network) never finishes closing.
    const left = this.swarm.destroy({ force: true }).then(
      () => true,
      () => true,
    );
    const done = await Promise.race([left, new Promise<boolean>((resolve) => setTimeout(() => resolve(false), LEAVE_MS).unref())]);
    if (!done) console.error(`weave: left the DHT without waiting for it (still starting after ${LEAVE_MS / 1000} s)`);
  }
}
