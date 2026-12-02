import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statfsSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { b64u, blobHash, deliverTag, didFromPublicKey, generateKeyPair, holdMessage, isDid, MAX_BLOB, publicKeyFromDid, Replica, sign, verify, type Did } from '@weave/core';
import { admitMessage, LineChannel, PeerSession2, planMessage, sharedDht, signinMessage, SwarmNode, wsPeerStream, type BlobSource, type FilePeer, type FileSource, type HeldSpace, type PeerIdentity, type SpaceAccess, type TextSocket } from '@weave/net';
import { BlobStore } from './blobstore.ts';
import { LargeFiles } from './largefiles.ts';
import { SqliteStore } from './sqlitestore.ts';
import { PlanStore } from './storageplans.ts';
import type HyperDHT from 'hyperdht';
import type { PushSubscriptionData, VapidKeys } from './webpush.ts';

/*
 * A storage node (docs/web-stage2.md): always on, it holds people's spaces without being able to open them. Each
 * account has its own log, its own place on the network and a quota; deleting an account deletes a folder. It gets
 * auth keys and topics, never a key: its protocol is in @weave/net (storageclient.ts).
 *
 * Accounts come by invitation, or, where its operator opens it (`weave-storage open`), without one: so many a day, and a
 * few a day from one address. An account's id is a key of its own, not the person's identity.
 *
 * Sync protocol 4: peers prove who they are, and a space goes only to who may have it. The node shows peers a key it
 * holds for each account (`holder`), which one of the person's keys vouches for; and it gives a space only to the keys
 * the person's browser listed for it (`deliver`: hashes, so the list names nobody to whoever reads it). Someone with a
 * space's key and nothing else gets nothing here. One more way in: a pass from one of the person's onboarding links
 * (storageplans.ts), which lets the key that shows it into that link's spaces, so a newcomer finds them here while no
 * device of the person's is on to list them.
 *
 * Blobs go by hash alone. What a blob is for lies in sealed events, so a node can't look for them itself: it keeps what
 * its person's browser hands it, and when the browser asks for one it hasn't got, it asks the peers and keeps that too.
 */

const QUOTA = 512 * 1024 * 1024;
/** Over the quota nothing new is collected; this far over, a browser can't sync either (it could fill a disk otherwise). */
const HARD_LIMIT = 2;
const MAX_LINE = 512 * 1024;
const MAX_BOX = 256 * 1024;
const MAX_BOXES = 8;
const MAX_SPACES = 5000;
const MAX_KEYS = 64;
/** Keys a space may be given to from here (members times their devices and agents). */
const MAX_DELIVER = 20_000;
/** Wrong tokens, proofs or invitations on one connection before it's closed. */
const MAX_TRIES = 5;
/** A ticket for the relay (relayTicket) is good this long, once. */
const TICKET_MS = 60_000;
/** Relayed connections to websites one account may have open at once. */
const MAX_RELAYS = 4;
const CONTROL_MS = 60_000;
/** A person's own space: its events are all theirs (packages/node/src/shared.ts). */
const SELF_SCOPE = 'self';
/** Blobs looked for at once, per account. */
const MAX_ASKED = 512;
const DAY_MS = 86_400_000;
/** Someone let in by a link's pass gets the space this long without the person's device listing them. */
const GUEST_DAYS = 30;
const MAX_GUESTS = 2000;

/** What a browser gives as its invitation where this node takes new accounts without one. */
export const OPEN_INVITE = 'open';

/** Sign-up without an invitation: new accounts a day in all, and a day from one address. */
export interface OpenSignup {
  perDay: number;
  perAddress: number;
}

/** What a node holds, in numbers (`GET /stats` with its token): for whoever runs it, nothing of anyone's. */
export interface StorageStats {
  at: string;
  accounts: number;
  /** Accounts made in the last day and week. */
  created: { day: number; week: number };
  /** Accounts that connected in the last day, week and month (by the day they last did). */
  seen: { day: number; week: number; month: number };
  /** Bytes the accounts take, in all and the largest; how many are over their quota. */
  storage: { used: number; largest: number; quota: number; over: number };
  disk: { free: number; size: number };
  invites: { single: number; shared: Array<{ id: string; left: number }> };
  open?: OpenSignup & { today: number };
}

/** A place on the network for one account: Hyperswarm in production. */
export interface StorageNetwork {
  /** `announce: false` only looks: someone else's meeting point. */
  join(topic: string, options?: { announce?: boolean }): Promise<void>;
  leave(topic: string): Promise<void>;
  announce(): void;
  /** Ask whoever is there for blobs. */
  want?(hashes: string[]): void;
  /** Whose public events peers get changed. */
  refreshPublic?(): void;
  destroy(): Promise<void>;
}

/**
 * Where each account goes on the network; `close` ends what they share, after them. `dht`: the DHT node they share, which
 * also carries browsers' connections to websites (relayDht), if this network has one.
 */
export type StorageNetworks = ((replica: Replica, access: SpaceAccess, blobs: BlobSource, files?: FileSource) => StorageNetwork) & { close?(): Promise<void>; dht?(): HyperDHT };

export interface StorageOptions {
  dir: string;
  network: StorageNetworks;
  quota?: number;
  /**
   * Web Push (docs/web-push.md): the contact push services see on this node's requests (its page's address), and for
   * tests the fetch and the endpoints taken besides the real push services.
   */
  push?: { subject: string; fetch?: typeof fetch; endpoints?: string[] };
}

/** Pushes to one address in an hour: from one sender, and in all. */
export const PUSH_PER_SENDER = 30;
export const PUSH_PER_ADDRESS = 120;
// One per place, sender and browser (docs/web-push.md, stage 3): a person in many places with a few browsers.
const MAX_PUSH_ADDRESSES = 1024;
const MAX_PUSH = 3 * 1024;

interface HeldRecord {
  space: string;
  auths: string[];
  topics: string[];
  looks?: string[];
  proof?: true;
  /** Who gets the space from this node: deliverTag of each person who may (undefined: whoever shows its key). */
  deliver?: string[];
}

/** Every topic of a list, and whether to be found there: where it's announced on anywhere, it is. */
function topicsOf(spaces: HeldRecord[]): Map<string, boolean> {
  const topics = new Map<string, boolean>();
  for (const s of spaces) for (const topic of s.looks ?? []) topics.set(topic, false);
  for (const s of spaces) for (const topic of s.topics) topics.set(topic, true);
  return topics;
}

interface AccountFile {
  id: Did;
  created: string;
  /** The day it last connected (YYYY-MM-DD): only the day, for the operator's numbers. */
  seen?: string;
  /** The key this node shows peers as, holding for this account (made once). */
  holder?: { did: Did; secret: string };
  /** One of the person's keys saying the holder holds for them (holdMessage). */
  vouch?: { key: Did; sig: string };
  quota?: number;
  spaces: HeldRecord[];
  /** Sealed boxes by the hash of their token. */
  boxes: Record<string, string>;
  /** Its browsers' push subscriptions, by the address senders push to (docs/web-push.md). */
  push?: Record<string, PushSubscriptionData & { created: string; scoped?: true }>;
  /** Keys let into a space by a pass of one of the person's links, until the person's device lists them: deliverTag of each. */
  guests?: Record<string, Array<{ tag: string; until: string }>>;
}

interface Account {
  file: AccountFile;
  dir: string;
  store: SqliteStore;
  replica: Replica;
  network: StorageNetwork;
  sessions: Set<PeerSession2>;
  over: boolean;
  blobs: BlobStore;
  blobBytes: number;
  /** Who wrote in each space it holds, as the envelopes say: for whose public events a peer gets. */
  authors: Map<string, Set<Did>>;
  /** Blobs the browser asked for, that the peers are being asked for. */
  asked: Set<string>;
  /** Large files (blob v2): what the browser made, and what it reads, fetched from the network for it. */
  files: LargeFiles;
  fileBytes: number;
  /** Parts of files the browser asked for that aren't here yet: handed to it when they come ('o' for the leaves). */
  filesAsked: Map<string, Set<number | 'o'>>;
  /** The browser's sessions, as file peers: what they send unasked is kept. */
  owners: Set<FilePeer>;
}

const tokenHash = (token: string): string => createHash('sha256').update('weave/storage/token/v1').update(token).digest('base64url');
const folderOf = (id: Did): string => createHash('sha256').update(id).digest('hex').slice(0, 32);
const fieldsOf = (message: unknown): Record<string, unknown> => (message && typeof message === 'object' ? (message as Record<string, unknown>) : {});
const isText = (v: unknown, max = 4096): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;

function writeJson(path: string, value: unknown): void {
  const temp = `${path}.${randomBytes(4).toString('hex')}.tmp`;
  writeFileSync(temp, JSON.stringify(value));
  renameSync(temp, path);
}

/** An invitation's hash: for one account (a string, as before), or for several, with how many are left. */
export type StoredInvite = string | { hash: string; left: number };

const readInvites = (dir: string): StoredInvite[] => {
  const path = join(dir, 'invites.json');
  return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as StoredInvite[]) : [];
};
const hashOf = (invite: StoredInvite): string => (typeof invite === 'string' ? invite : invite.hash);

function validHold(spaces: unknown): HeldRecord[] | undefined {
  if (!Array.isArray(spaces) || spaces.length > MAX_SPACES) return undefined;
  const held: HeldRecord[] = [];
  // A browser puts all its topics on the first space (apps/web host/net.ts): counted over the list, a topic per space at most.
  let topics = 0;
  for (const s of spaces as Array<Record<string, unknown>>) {
    if (!s || !isText(s.space, 200) || !Array.isArray(s.auths) || !Array.isArray(s.topics)) return undefined;
    const looks = s.looks === undefined ? [] : s.looks;
    if (!Array.isArray(looks) || (s.proof !== undefined && s.proof !== true)) return undefined;
    if (s.deliver !== undefined && (!Array.isArray(s.deliver) || s.deliver.length > MAX_DELIVER || !s.deliver.every((t) => isText(t, 64)))) return undefined;
    topics += s.topics.length + looks.length;
    if (s.space === 'public' || !s.auths.length || s.auths.length > MAX_KEYS || topics > MAX_SPACES * 2) return undefined;
    if (!s.auths.every((a) => isText(a, 64)) || !s.topics.every((t) => isText(t, 200)) || !looks.every((t) => isText(t, 200))) return undefined;
    held.push({ space: s.space, auths: s.auths as string[], topics: s.topics as string[], ...(looks.length ? { looks: looks as string[] } : {}), ...(s.proof ? { proof: true as const } : {}), ...(s.deliver ? { deliver: s.deliver as string[] } : {}) });
  }
  return held;
}

/**
 * An account's place on the real network: a Hyperswarm of its own, with a key of its own, on the one DHT node all the
 * accounts share (`options.bootstrap` for a test network). The DHT node comes up with the first account.
 */
export function swarmNetwork(options: { bootstrap?: Array<{ host: string; port: number }> } = {}): StorageNetworks {
  let shared: ReturnType<typeof sharedDht> | undefined;
  const networks = (replica: Replica, access: SpaceAccess, blobs: BlobSource, files?: FileSource): StorageNetwork => {
    shared ??= sharedDht(options);
    return new SwarmNode(replica, { dht: shared.dht }, blobs, access, files);
  };
  return Object.assign(networks, { close: async () => void (await shared?.destroy()), dht: () => (shared ??= sharedDht(options)).dht });
}

/** Join each topic, looking only where that's all it should do. */
const joinAll = (network: StorageNetwork, topics: Map<string, boolean>) => Promise.all([...topics].map(([topic, announce]) => network.join(topic, announce ? undefined : { announce: false })));

export class StorageNode {
  readonly #dir: string;
  readonly #accounts = new Map<Did, Account>();
  readonly #boxes = new Map<string, Did>();
  /** Push addresses, whose account each is. */
  readonly #pushes = new Map<string, Did>();
  /** Pushes in the last hour, per address and per sender at an address. */
  readonly #pushed = new Map<string, number[]>();
  #vapid?: VapidKeys;
  readonly #options: StorageOptions;
  /** Onboarding links' plans, sealed, and their previews (storageplans.ts). */
  readonly plans: PlanStore;
  #closing = false;
  /** Tickets for the relay, by their hash: whose, and until when. */
  readonly #tickets = new Map<string, { id: Did; until: number; again?: boolean }>();
  /** Relayed connections open, per account. */
  readonly #relays = new Map<Did, number>();
  /** Accounts made without an invitation today, in all (kept in its folder) and per address (in memory only). */
  #opened = { day: '', count: 0, byAddress: new Map<string, number>() };

  private constructor(options: StorageOptions) {
    this.#options = options;
    this.#dir = options.dir;
    mkdirSync(join(this.#dir, 'accounts'), { recursive: true });
    this.plans = new PlanStore(this.#dir);
  }

  /** Open a storage node: every account comes back and takes its place on the network. */
  static async open(options: StorageOptions): Promise<StorageNode> {
    const node = new StorageNode(options);
    for (const folder of readdirSync(join(node.#dir, 'accounts'))) {
      const path = join(node.#dir, 'accounts', folder, 'account.json');
      if (existsSync(path)) await node.#start(JSON.parse(readFileSync(path, 'utf8')) as AccountFile);
    }
    return node;
  }

  async #start(file: AccountFile): Promise<Account> {
    const dir = join(this.#dir, 'accounts', folderOf(file.id));
    mkdirSync(dir, { recursive: true });
    const store = new SqliteStore(join(dir, 'log.sqlite'));
    const replica = new Replica(store);
    const blobDir = join(dir, 'blobs');
    const blobBytes = existsSync(blobDir) ? readdirSync(blobDir).reduce((n, name) => n + statSync(join(blobDir, name)).size, 0) : 0;
    const files = new LargeFiles(join(dir, 'files'));
    const account: Account = { file, dir, store, replica, network: undefined as unknown as StorageNetwork, sessions: new Set(), over: false, blobs: new BlobStore(blobDir), blobBytes, asked: new Set(), authors: new Map(), files, fileBytes: files.bytes(), filesAsked: new Map(), owners: new Set() };
    files.takesUnasked = (from) => account.owners.has(from) && !account.over;
    // What it fetches for its browser is on its way there, not kept: it isn't the account's.
    files.keepFetched = 0;
    files.onKept = (root, part) => this.#fileKept(account, root, part);
    const wrote = (scope: string, author: Did): boolean => {
      const set = account.authors.get(scope) ?? new Set<Did>();
      account.authors.set(scope, set);
      return !set.has(author) && !!set.add(author);
    };
    for (const r of replica.events()) wrote(r.scope, r.author);
    // Someone new in a space: peers sharing it may now get their public side (their keys, without which nothing of theirs is taken).
    let refresh: ReturnType<typeof setTimeout> | undefined;
    replica.onAppend((r) => {
      if (!wrote(r.scope, r.author) || r.scope === 'public') return;
      clearTimeout(refresh);
      // Not once the node or this account closed: its store is gone by then (a test closing at once saw it, on CI).
      refresh = setTimeout(() => !this.#closing && this.#accounts.get(file.id) === account && account.network.refreshPublic?.(), 100);
      refresh.unref?.();
    });
    // The key this node shows peers as, for this account: made once.
    if (!file.holder) {
      const keys = generateKeyPair();
      file.holder = { did: didFromPublicKey(keys.publicKey), secret: b64u.encode(keys.secretKey) };
      if (existsSync(join(dir, 'account.json'))) writeJson(join(dir, 'account.json'), file);
    }
    // Strangers are turned away: only who shows one of these spaces gets anything, and of a space only who may have it.
    account.network = this.#options.network(
      replica,
      {
        firewall: true,
        spaces: () => (account.over ? [] : this.#held(account)),
        publicFor: (shared) => this.#publicFor(account, shared),
        identity: () => this.#identity(account),
        mayReceive: (space, peer) => this.#mayReceive(account, space, peer),
        // From someone who shows a space's key but isn't on its list yet: a few control events (their join), taken
        // unread. The node can't tell a join from anything else; the person's browser can, and lets them in or not.
        fromBehind: () => true,
      },
      this.#fromPeers(account),
      files,
    );
    this.#accounts.set(file.id, account);
    for (const hash of Object.keys(file.boxes)) this.#boxes.set(hash, file.id);
    for (const address of Object.keys(file.push ?? {})) this.#pushes.set(address, file.id);
    this.measure(file.id);
    if (!account.over) await joinAll(account.network, topicsOf(file.spaces));
    return account;
  }

  /**
   * Whose public events a peer on the network gets: the account's person, and whoever wrote in what the peer shares
   * with it, as a person's own node decides (SpaceAccess.publicFor). Who the person is shows in their own space, the
   * only one whose events they all sign. Someone let in by a contact link learns the person they reached, not whom
   * that person knows.
   */
  #publicFor(account: Account, shared: ReadonlySet<string>): (author: Did) => boolean {
    // Public is shared with everyone: who wrote there says nothing of whom the peer may see.
    const seen = [...shared, SELF_SCOPE].filter((scope) => scope !== 'public');
    // And the person it holds for, as the key that vouched for it says: a browser just come with the words has written
    // nothing in its own space yet, and its new key must reach the person's other devices for them to let it in.
    const vouch = account.file.vouch?.key;
    const owner = vouch ? account.replica.authority.personOf(vouch) : undefined;
    return (author) => author === owner || seen.some((scope) => account.authors.get(scope)?.has(author));
  }

  /** Who this node is to peers, for an account: its holder key, and the person's word that it holds for them. */
  #identity(account: Account): ReturnType<NonNullable<SpaceAccess['identity']>> | undefined {
    const holder = account.file.holder;
    if (!holder) return undefined;
    const secret = b64u.decode(holder.secret);
    return { key: holder.did, sign: (message) => sign(message, secret), ...(account.file.vouch ? { by: account.file.vouch } : {}) };
  }

  /**
   * May a peer get a space from this node: only someone the person's browser listed for it. Who a key acts for, the
   * node reads from the public keys it holds (identity, delegations: signed, and readable without any space); a holder
   * for someone acts for the person whose key vouched for it. A space listed without a list (one the browser doesn't
   * know yet) goes to who shows its key.
   */
  #mayReceive(account: Account, space: string, peer: PeerIdentity | undefined): boolean {
    const held = account.file.spaces.find((s) => s.space === space);
    if (!held) return false;
    if (!held.deliver) return true;
    if (!peer) return false;
    const authority = account.replica.authority;
    let key = peer.key;
    if (peer.by) {
      try {
        if (!verify(b64u.decode(peer.by.sig), holdMessage(peer.key), publicKeyFromDid(peer.by.key))) return false;
      } catch {
        return false;
      }
      key = peer.by.key;
    }
    if (!authority.isLive(key)) return false;
    const auth = b64u.decode(held.auths[0]);
    if (held.deliver.includes(deliverTag(auth, authority.personOf(key)))) return true;
    // Let in by a link's pass, as the key they showed it with.
    const guests = account.file.guests?.[space];
    if (!guests?.length) return false;
    const tag = deliverTag(auth, key);
    const now = new Date().toISOString();
    return guests.some((g) => g.tag === tag && g.until > now);
  }

  /**
   * A link's pass was shown by `guest`: every account of the link's creator gives them the link's spaces it holds.
   * Whose an account is, its vouch says (one of the person's keys); the creator signed the plan as one of theirs.
   */
  #admit(by: Did, spaces: string[], guest: Did): void {
    const now = new Date();
    const until = new Date(now.getTime() + GUEST_DAYS * DAY_MS).toISOString();
    for (const account of this.#accounts.values()) {
      const vouch = account.file.vouch?.key;
      const authority = account.replica.authority;
      if (!vouch || !authority.isLive(by) || authority.personOf(vouch) !== authority.personOf(by)) continue;
      let changed = false;
      for (const space of spaces) {
        const held = account.file.spaces.find((s) => s.space === space);
        if (!held?.deliver || held.proof) continue;
        const tag = deliverTag(b64u.decode(held.auths[0]), guest);
        const guests = (account.file.guests?.[space] ?? []).filter((g) => g.until > now.toISOString() && g.tag !== tag);
        (account.file.guests ??= {})[space] = [...guests, { tag, until }].slice(-MAX_GUESTS);
        changed = true;
      }
      if (!changed) continue;
      this.#save(account);
      // A guest connected already hears that the space is theirs now.
      account.network.announce();
    }
  }

  /** Keep a blob, if it is what it says and there's room. */
  #keep(account: Account, hash: string, data: Uint8Array): boolean {
    if (account.over || data.length > MAX_BLOB || blobHash(data) !== hash) return false;
    if (!account.blobs.has(hash)) {
      account.blobs.put(data);
      account.blobBytes += data.length;
      this.measure(account.file.id);
    }
    return true;
  }

  /** Blobs as peers on the network see them: they get what's here, and bring only what was asked for. */
  #fromPeers(account: Account): BlobSource {
    return {
      get: (hash) => account.blobs.get(hash),
      wanted: () => [...account.asked],
      receive: (hash, data) => {
        if (!account.asked.delete(hash) || !this.#keep(account, hash, data)) return;
        for (const session of account.sessions) session.pushBlob(hash, data);
      },
    };
  }

  /** Blobs as the person's browser sees them: what it hands over is kept, and what isn't here is looked for. */
  #fromOwner(account: Account): BlobSource {
    return {
      get: (hash) => {
        const data = account.blobs.get(hash);
        if (!data && !account.over && account.asked.size < MAX_ASKED && !account.asked.has(hash)) {
          account.asked.add(hash);
          account.network.want?.([hash]);
        }
        return data;
      },
      wanted: () => [],
      receive: (hash, data) => void this.#keep(account, hash, data),
    };
  }

  /** A part of a large file kept: counted, and handed to the browser if it asked for it. */
  #fileKept(account: Account, root: string, part: { outboard: Uint8Array } | { i: number; data: Uint8Array }): void {
    const size = 'outboard' in part ? part.outboard.length : part.data.length;
    const asked = account.filesAsked.get(root);
    const which = 'outboard' in part ? ('o' as const) : part.i;
    if (!asked?.delete(which)) {
      // What its person's browser handed over: the account's own, on its quota.
      account.fileBytes += size;
      if (account.fileBytes % (8 * 1024 * 1024) < size) this.measure(account.file.id);
      return;
    }
    if (!asked.size) account.filesAsked.delete(root);
    for (const session of account.sessions) {
      if ('outboard' in part) session.pushOutboard(root, part.outboard);
      else session.pushChunk(root, part.i, part.data);
    }
  }

  /** Large files as the person's browser sees them: what it hands over is kept (checked), and what isn't here is fetched for it. */
  #filesForOwner(account: Account): FileSource {
    const files = account.files;
    const fetch = (root: string, part: number | 'o'): void => {
      if (account.over) return;
      const asked = account.filesAsked.get(root) ?? new Set<number | 'o'>();
      if (asked.has(part) || asked.size >= 256) return;
      asked.add(part);
      account.filesAsked.set(root, asked);
      files.want(root, part === 'o' ? [] : [part]);
    };
    return {
      outboard: (root) => {
        const got = files.outboard(root);
        if (!got) fetch(root, 'o');
        return got;
      },
      chunk: (root, i) => {
        const got = files.chunk(root, i);
        if (!got) fetch(root, i);
        return got;
      },
      receiveOutboard: (root, packed, from) => files.receiveOutboard(root, packed, from),
      receiveChunk: (root, i, data, from) => files.receiveChunk(root, i, data, from),
      receiveNone: () => {},
      peerIn: (peer) => void account.owners.add(peer),
      peerOut: (peer) => void account.owners.delete(peer),
    };
  }

  #held(account: Account): HeldSpace[] {
    return account.file.spaces.map((s) => ({ space: s.space, keys: s.auths.map((a) => b64u.decode(a)), blind: true as const, ...(s.proof ? { proof: true as const } : {}) }));
  }

  #save(account: Account): void {
    writeJson(join(account.dir, 'account.json'), account.file);
  }

  /** This node's VAPID keys, made once and kept in its folder. Loaded when first needed: Web Push is Node's crypto. */
  async #vapidKeys(): Promise<VapidKeys> {
    if (this.#vapid) return this.#vapid;
    const path = join(this.#dir, 'vapid.json');
    if (existsSync(path)) return (this.#vapid = JSON.parse(readFileSync(path, 'utf8')) as VapidKeys);
    const { makeVapidKeys } = await import('./webpush.ts');
    this.#vapid = makeVapidKeys();
    writeJson(path, this.#vapid);
    return this.#vapid;
  }

  /** Within the limits: a sender (its key) to an address, and the address in all, per hour. */
  #mayPush(address: string, from: string): boolean {
    const hour = Date.now() - 3600_000;
    const recent = (key: string) => (this.#pushed.get(key) ?? []).filter((t) => t > hour);
    const all = recent(address);
    const theirs = recent(`${address} ${from}`);
    if (all.length >= PUSH_PER_ADDRESS || theirs.length >= PUSH_PER_SENDER) return false;
    this.#pushed.set(address, [...all, Date.now()]);
    this.#pushed.set(`${address} ${from}`, [...theirs, Date.now()]);
    return true;
  }

  /**
   * Push to an address: what a sender sealed to that browser's push key, as it is, with `from` (the sender's key) so
   * the browser can say who and the limits can count. A subscription the push service says is gone goes from here too.
   */
  async push(address: string, message: { from: string; sealed: unknown }): Promise<'sent' | 'unknown' | 'limit' | 'failed'> {
    const id = this.#pushes.get(address);
    const account = id && this.#accounts.get(id);
    const subscription = account && account.file.push?.[address];
    if (!account || !subscription || !this.#options.push) return 'unknown';
    const payload = Buffer.from(JSON.stringify({ from: message.from, to: address, sealed: message.sealed }));
    if (payload.length > MAX_PUSH) return 'failed';
    if (!this.#mayPush(address, message.from)) return 'limit';
    const { sendPush } = await import('./webpush.ts');
    const sent = await sendPush(subscription, payload, await this.#vapidKeys(), this.#options.push.subject, { fetch: this.#options.push.fetch }).catch(() => ({ ok: false, gone: false, status: 0 }));
    // What a push service said no to, for whoever runs this node (never what was in it).
    if (!sent.ok) console.warn(`weave-storage: push to ${new URL(subscription.endpoint).host} not taken: ${sent.status}${'why' in sent && sent.why ? ` ${sent.why}` : ''}`);
    if (sent.gone) {
      delete account.file.push![address];
      this.#pushes.delete(address);
      this.#save(account);
    }
    return sent.ok ? 'sent' : 'failed';
  }

  /** A new invitation: for one account, or for `accounts` of them (one link to share). Only its hash is kept. */
  invite(accounts = 1): string {
    return StorageNode.inviteIn(this.#dir, accounts);
  }

  /** An invitation written straight into a node's folder, from another process while it runs: it reads the file when one is used. */
  static inviteIn(dir: string, accounts = 1): string {
    if (!Number.isInteger(accounts) || accounts < 1) throw new Error('an invitation is for one account or more');
    mkdirSync(dir, { recursive: true });
    const code = randomBytes(18).toString('base64url');
    const hash = tokenHash(code);
    writeJson(join(dir, 'invites.json'), [...readInvites(dir), accounts === 1 ? hash : { hash, left: accounts }]);
    return code;
  }

  /** The invitations not used up: how many for one account, and per shared one (by the start of its hash) how many are left. */
  static invitesIn(dir: string): { single: number; shared: Array<{ id: string; left: number }> } {
    const invites = readInvites(dir);
    return {
      single: invites.filter((i) => typeof i === 'string').length,
      shared: invites.flatMap((i) => (typeof i === 'string' ? [] : [{ id: i.hash.slice(0, 8), left: i.left }])),
    };
  }

  /** Open sign-up, or not (undefined): new accounts without an invitation, so many a day, a few from one address. */
  static openIn(dir: string, settings?: OpenSignup): OpenSignup | undefined {
    mkdirSync(dir, { recursive: true });
    const path = join(dir, 'open.json');
    if (!settings) rmSync(path, { force: true });
    else {
      if (![settings.perDay, settings.perAddress].every((n) => Number.isInteger(n) && n > 0)) throw new Error('new accounts a day, and from one address, are whole numbers above 0');
      writeJson(path, settings);
    }
    return StorageNode.openSettingsIn(dir);
  }

  /** Whether this folder's node takes new accounts without an invitation: read each time, another process may change it. */
  static openSettingsIn(dir: string): OpenSignup | undefined {
    const path = join(dir, 'open.json');
    if (!existsSync(path)) return undefined;
    const read = JSON.parse(readFileSync(path, 'utf8')) as Partial<OpenSignup>;
    return typeof read.perDay === 'number' && typeof read.perAddress === 'number' ? { perDay: read.perDay, perAddress: read.perAddress } : undefined;
  }

  /** Whether new accounts come without an invitation here: what `GET /open` says, so a page asks for none. */
  get open(): boolean {
    return !!StorageNode.openSettingsIn(this.#dir);
  }

  /** Today's count of accounts made without an invitation (it survives a restart; the addresses don't). */
  #openToday(): { day: string; count: number; byAddress: Map<string, number> } {
    const day = new Date().toISOString().slice(0, 10);
    if (this.#opened.day !== day) {
      const path = join(this.#dir, 'opened.json');
      const kept = existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as { day?: string; count?: number }) : {};
      this.#opened = { day, count: kept.day === day && typeof kept.count === 'number' ? kept.count : 0, byAddress: new Map() };
    }
    return this.#opened;
  }

  /** A new account without an invitation, from this address: undefined if it may, else why not. */
  #takeOpen(address: string): string | undefined {
    const settings = StorageNode.openSettingsIn(this.#dir);
    if (!settings) return 'that invitation is not valid';
    const today = this.#openToday();
    if (today.count >= settings.perDay) return 'Weave on the web has made all the new accounts it may today: try again tomorrow, or come with an invitation';
    const fromHere = today.byAddress.get(address) ?? 0;
    if (fromHere >= settings.perAddress) return 'enough new accounts from here today: try again tomorrow';
    today.count++;
    today.byAddress.set(address, fromHere + 1);
    writeJson(join(this.#dir, 'opened.json'), { day: today.day, count: today.count });
    return undefined;
  }

  /** The token `GET /stats` asks for, made new (only its hash is kept): `weave-storage stats-token`. */
  static statsTokenIn(dir: string): string {
    mkdirSync(dir, { recursive: true });
    const token = randomBytes(32).toString('base64url');
    writeJson(join(dir, 'stats-token.json'), { hash: tokenHash(token) });
    return token;
  }

  /** Whether this is the stats token. */
  statsToken(token: string): boolean {
    const path = join(this.#dir, 'stats-token.json');
    if (!existsSync(path)) return false;
    const { hash } = JSON.parse(readFileSync(path, 'utf8')) as { hash?: string };
    const given = Buffer.from(tokenHash(token));
    return typeof hash === 'string' && hash.length === given.length && timingSafeEqual(Buffer.from(hash), given);
  }

  /** What this node holds, in numbers. */
  stats(): StorageStats {
    const now = Date.now();
    const days = (iso: string | undefined) => (iso ? (now - Date.parse(iso.length === 10 ? `${iso}T00:00:00Z` : iso)) / DAY_MS : Infinity);
    const quota = this.#options.quota ?? QUOTA;
    const stats: StorageStats = {
      at: new Date(now).toISOString(),
      accounts: this.#accounts.size,
      created: { day: 0, week: 0 },
      seen: { day: 0, week: 0, month: 0 },
      storage: { used: 0, largest: 0, quota, over: 0 },
      disk: { free: 0, size: 0 },
      invites: StorageNode.invitesIn(this.#dir),
    };
    for (const account of this.#accounts.values()) {
      const used = this.#usedBy(account);
      stats.storage.used += used;
      stats.storage.largest = Math.max(stats.storage.largest, used);
      if (used > (account.file.quota ?? quota)) stats.storage.over++;
      const made = days(account.file.created);
      if (made < 1) stats.created.day++;
      if (made < 7) stats.created.week++;
      // By the day it was last seen, counted from that day's start: today and yesterday are within a day.
      const seen = days(account.file.seen);
      if (seen < 2) stats.seen.day++;
      if (seen < 8) stats.seen.week++;
      if (seen < 31) stats.seen.month++;
    }
    const disk = statfsSync(this.#dir);
    stats.disk = { free: disk.bavail * disk.bsize, size: disk.blocks * disk.bsize };
    const open = StorageNode.openSettingsIn(this.#dir);
    if (open) stats.open = { ...open, today: this.#openToday().count };
    return stats;
  }

  /** It connected today: the day is kept, once a day. */
  #seen(account: Account): void {
    const day = new Date().toISOString().slice(0, 10);
    if (account.file.seen === day) return;
    account.file.seen = day;
    this.#save(account);
  }

  #takeInvite(code: string): boolean {
    const hash = Buffer.from(tokenHash(code));
    const invites = readInvites(this.#dir);
    const at = invites.findIndex((i) => hashOf(i).length === hash.length && timingSafeEqual(Buffer.from(hashOf(i)), hash));
    if (at < 0) return false;
    const taken = invites[at];
    if (typeof taken !== 'string' && taken.left > 1) invites[at] = { ...taken, left: taken.left - 1 };
    else invites.splice(at, 1);
    writeJson(join(this.#dir, 'invites.json'), invites);
    return true;
  }

  #usedBy(account: Account): number {
    let used = 0;
    for (const name of readdirSync(account.dir)) if (name.startsWith('log.sqlite')) used += statSync(join(account.dir, name)).size;
    return used + account.blobBytes + account.fileBytes;
  }

  /** Look at what an account uses: over its quota it stops collecting, under it again it goes on. */
  measure(id: Did): { used: number; quota: number; over: boolean } {
    const account = this.#accounts.get(id)!;
    const quota = account.file.quota ?? this.#options.quota ?? QUOTA;
    const used = this.#usedBy(account);
    const over = used > quota;
    if (over !== account.over) {
      account.over = over;
      for (const [topic, announce] of topicsOf(account.file.spaces)) void (over ? account.network.leave(topic) : account.network.join(topic, announce ? undefined : { announce: false })).catch(() => {});
      account.network.announce();
    }
    return { used, quota, over };
  }

  async #hold(account: Account, spaces: HeldRecord[]): Promise<void> {
    const before = topicsOf(account.file.spaces);
    const after = topicsOf(spaces);
    account.file.spaces = spaces;
    // Guests of a space no longer held go with it.
    if (account.file.guests) {
      for (const space of Object.keys(account.file.guests)) if (!spaces.some((s) => s.space === space)) delete account.file.guests[space];
    }
    this.#save(account);
    if (!account.over) {
      for (const topic of before.keys()) if (!after.has(topic)) await account.network.leave(topic).catch(() => {});
      for (const [topic, announce] of after) if (before.get(topic) !== announce) await account.network.join(topic, announce ? undefined : { announce: false }).catch(() => {});
    }
    account.network.announce();
    for (const session of account.sessions) session.announce();
  }

  async #delete(account: Account): Promise<void> {
    this.#accounts.delete(account.file.id);
    for (const hash of Object.keys(account.file.boxes)) this.#boxes.delete(hash);
    for (const address of Object.keys(account.file.push ?? {})) this.#pushes.delete(address);
    for (const session of account.sessions) session.close();
    await account.network.destroy().catch(() => {});
    account.store.close();
    account.files.close();
    rmSync(account.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }

  /**
   * The relay, for a ticket (once, within a minute): the DHT a browser's connections to websites go through, and the
   * account's place among the relayed connections, given back by `done`. Undefined: no ticket, or too many open.
   */
  relayFor(ticket: string): { dht: HyperDHT; done(): void } | undefined {
    const hash = tokenHash(ticket);
    const t = this.#tickets.get(hash);
    if (!t?.again) this.#tickets.delete(hash);
    const dht = this.#options.network.dht?.();
    if (!t || t.until <= Date.now() || !dht) return undefined;
    const open = this.#relays.get(t.id) ?? 0;
    if (open >= MAX_RELAYS) return undefined;
    this.#relays.set(t.id, open + 1);
    let given = false;
    return {
      dht,
      done: () => {
        if (given) return;
        given = true;
        const left = (this.#relays.get(t.id) ?? 1) - 1;
        if (left > 0) this.#relays.set(t.id, left);
        else this.#relays.delete(t.id);
      },
    };
  }

  /**
   * Serve a WebSocket just accepted. Who may connect is anyone: what they get depends on what they prove. `address`: where
   * it comes from, for the limit on new accounts without an invitation (never kept).
   */
  async accept(socket: TextSocket, address = '?'): Promise<void> {
    const stream = await wsPeerStream(socket, false);
    let account: Account | undefined;
    let tries = 0;
    let busy: Promise<void> = Promise.resolve();
    const timer = setTimeout(() => channel.close(), CONTROL_MS);
    timer.unref?.();
    stream.on('close', () => clearTimeout(timer));

    const no = (why: string) => {
      channel.send({ t: 'no', why });
      if (++tries >= MAX_TRIES) channel.close();
    };
    const proved = (id: unknown, sig: unknown, message = signinMessage): id is Did => {
      if (!isText(id, 200) || !isText(sig, 200)) return false;
      try {
        return verify(b64u.decode(sig), message(stream.handshakeHash), publicKeyFromDid(id));
      } catch {
        return false;
      }
    };
    // A planner signs as their Weave identity, over this connection, with a message of its own.
    const planner = (m: Record<string, unknown>): Did | undefined => (proved(m.id, m.sig, planMessage) ? m.id : undefined);

    const handle = async (m: Record<string, unknown>): Promise<void> => {
      switch (m.t) {
        case 'open': {
          const id = isText(m.token, 128) ? this.#boxes.get(tokenHash(m.token)) : undefined;
          const data = id && this.#accounts.get(id)?.file.boxes[tokenHash(m.token as string)];
          // Nothing tells a wrong token from an account that isn't here; it still counts as a try.
          if (!data) tries++;
          channel.send({ t: 'ok', ...(data ? { data } : {}) });
          if (tries >= MAX_TRIES) channel.close();
          return;
        }
        case 'register': {
          if (!proved(m.id, m.sig)) return no('that proof is not from this key');
          if (this.#accounts.has(m.id)) return no('that account exists');
          if (!isText(m.invite, 200)) return no('that invitation is not valid');
          const refused = m.invite === OPEN_INVITE ? this.#takeOpen(address) : this.#takeInvite(m.invite) ? undefined : 'that invitation is not valid';
          if (refused) return no(refused);
          account = await this.#start({ id: m.id, created: new Date().toISOString(), seen: new Date().toISOString().slice(0, 10), spaces: [], boxes: {} });
          this.#save(account);
          return channel.send({ t: 'ok', holder: account.file.holder!.did });
        }
        case 'signin': {
          if (!proved(m.id, m.sig) || !this.#accounts.has(m.id)) return no('no such account, or the wrong key');
          account = this.#accounts.get(m.id)!;
          this.#seen(account);
          return channel.send({ t: 'ok', ...(account.file.holder ? { holder: account.file.holder.did } : {}) });
        }
        // Onboarding links: anyone with a code may look and take; only a planner, as themselves, puts and revokes.
        case 'plan.get': {
          const plan = this.plans.get(m.code);
          return plan ? channel.send({ t: 'ok', ...plan }) : no('this invite link no longer works');
        }
        case 'plan.take': {
          const taken = this.plans.take(m.code, m.check, m.account === true, () => this.invite());
          return channel.send({ t: 'ok', ...taken });
        }
        case 'plan.admit': {
          if (!proved(m.id, m.sig, admitMessage)) return no('that proof is not from this key');
          const { by, spaces } = this.plans.admit(m.code, m.pass);
          this.#admit(by, spaces, m.id);
          return channel.send({ t: 'ok' });
        }
        case 'plan.hello': {
          this.plans.hello(m.code, m.check, m.box);
          return channel.send({ t: 'ok' });
        }
        case 'plan.hellos': {
          const by = planner(m);
          if (!by) return no('that proof is not from this key');
          return channel.send({ t: 'ok', hellos: this.plans.hellos(by, m.code) });
        }
        case 'plan.put': {
          const by = planner(m);
          if (!by) return no('that proof is not from this key');
          return channel.send({ t: 'ok', code: this.plans.put(by, m) });
        }
        case 'plan.revoke': {
          const by = planner(m);
          if (!by) return no('that proof is not from this key');
          this.plans.revoke(by, m.code);
          return channel.send({ t: 'ok' });
        }
        case 'plan.list': {
          const by = planner(m);
          if (!by) return no('that proof is not from this key');
          return channel.send({ t: 'ok', plans: this.plans.list(by) });
        }
      }
      if (!account) return no('sign in first');
      const mine = account;
      switch (m.t) {
        case 'hold': {
          const spaces = validHold(m.spaces);
          if (!spaces) return no('that is not a list of spaces');
          // The person's word that this node's holder key holds for them: kept if it is what it says.
          if (m.vouch !== undefined) {
            const vouch = fieldsOf(m.vouch);
            if (!isDid(vouch.key) || !isText(vouch.sig, 200) || !mine.file.holder) return no('that is not a word for the holder');
            let good = false;
            try {
              good = verify(b64u.decode(vouch.sig), holdMessage(mine.file.holder.did), publicKeyFromDid(vouch.key));
            } catch {
              good = false;
            }
            if (!good) return no('that is not a word for the holder');
            const changed = mine.file.vouch?.key !== vouch.key;
            mine.file.vouch = { key: vouch.key, sig: vouch.sig };
            // Whose public side peers get includes the person it holds for: told again.
            if (changed) mine.network.refreshPublic?.();
          }
          await this.#hold(mine, spaces);
          return channel.send({ t: 'ok' });
        }
        case 'box': {
          if (!isText(m.token, 128) || !isText(m.data, MAX_BOX)) return no('that is not a box');
          const hash = tokenHash(m.token);
          const taken = this.#boxes.get(hash);
          if (taken && taken !== mine.file.id) return no('that token is taken');
          if (!mine.file.boxes[hash] && Object.keys(mine.file.boxes).length >= MAX_BOXES) return no('too many boxes');
          mine.file.boxes[hash] = m.data;
          this.#boxes.set(hash, mine.file.id);
          this.#save(mine);
          return channel.send({ t: 'ok' });
        }
        case 'unbox': {
          if (!isText(m.token, 128)) return no('that is not a token');
          const hash = tokenHash(m.token);
          if (mine.file.boxes[hash] !== undefined) {
            delete mine.file.boxes[hash];
            this.#boxes.delete(hash);
            this.#save(mine);
          }
          return channel.send({ t: 'ok' });
        }
        // A ticket for the relay (/dht): a browser's way to its websites, which it opens next to this connection.
        case 'relay': {
          if (!this.#options.network.dht) return no('this storage node relays nothing');
          const ticket = randomBytes(24).toString('base64url');
          const now = Date.now();
          for (const [hash, t] of this.#tickets) if (t.until <= now) this.#tickets.delete(hash);
          // For hours (a visit Weave hands over, at most 12): good again for each connection in that time.
          const hours = typeof m.hours === 'number' && m.hours > 0 ? Math.min(12, m.hours) : undefined;
          this.#tickets.set(tokenHash(ticket), { id: mine.file.id, until: now + (hours ? hours * 3600_000 : TICKET_MS), ...(hours ? { again: true } : {}) });
          return channel.send({ t: 'ok', ticket });
        }
        // Web Push (docs/web-push.md): this node's key to subscribe with, a browser's subscription in (an address out),
        // an address dropped, and a push to one of this account's own addresses (a test, or its own node telling it).
        case 'push.key': {
          if (!this.#options.push) return no('this storage node sends no pushes');
          return channel.send({ t: 'ok', key: (await this.#vapidKeys()).publicKey });
        }
        case 'push.subscribe': {
          if (!this.#options.push) return no('this storage node sends no pushes');
          const { isPushEndpoint } = await import('./webpush.ts');
          if (!isText(m.endpoint, 1024) || !isText(m.p256dh, 200) || !isText(m.auth, 100) || !isPushEndpoint(m.endpoint, this.#options.push.endpoints)) return no("that isn't a browser's push subscription");
          const push = (mine.file.push ??= {});
          // The same browser again: the address it has. A place's own address (scoped) is always a new one.
          const again = !m.scoped && Object.entries(push).find(([, s]) => s.endpoint === m.endpoint && !s.scoped);
          if (again) return channel.send({ t: 'ok', address: again[0] });
          if (Object.keys(push).length >= MAX_PUSH_ADDRESSES) return no('this account has as many push addresses as it may: drop one first');
          const address = randomBytes(18).toString('base64url');
          push[address] = { endpoint: m.endpoint, p256dh: m.p256dh, auth: m.auth, created: new Date().toISOString(), ...(m.scoped ? { scoped: true as const } : {}) };
          this.#pushes.set(address, mine.file.id);
          this.#save(mine);
          return channel.send({ t: 'ok', address });
        }
        case 'push.drop': {
          if (isText(m.address, 64) && mine.file.push?.[m.address]) {
            delete mine.file.push[m.address];
            this.#pushes.delete(m.address);
            this.#save(mine);
          }
          return channel.send({ t: 'ok' });
        }
        case 'push.self': {
          if (!isText(m.address, 64) || !mine.file.push?.[m.address]) return no('that is no push address of this account');
          // A test a few seconds later (`after`, up to 30): time to put Weave away, so the phone shows it.
          const after = typeof m.after === 'number' && m.after > 0 ? Math.min(30, m.after) : 0;
          if (after) {
            const address = m.address;
            setTimeout(() => void this.push(address, { from: mine.file.id, sealed: m.sealed }), after * 1000).unref?.();
            return channel.send({ t: 'ok' });
          }
          const sent = await this.push(m.address, { from: mine.file.id, sealed: m.sealed });
          return sent === 'sent' ? channel.send({ t: 'ok' }) : no(sent === 'limit' ? 'too many pushes in the last hour' : "the push service didn't take it");
        }
        case 'push.forward': {
          // A browser's node telling someone (stage 3): only this node's own addresses for now (the CSP keeps the page
          // here, and a storage node posting anywhere it's told would be a door into other networks).
          if (!isText(m.address, 64)) return no('which address?');
          const sent = await this.push(m.address, { from: mine.file.id, sealed: m.sealed });
          return sent === 'sent' ? channel.send({ t: 'ok' }) : no(sent === 'unknown' ? 'no such push address here' : sent === 'limit' ? 'too many pushes in the last hour' : "the push service didn't take it");
        }
        case 'usage': {
          const { used, quota, over } = this.measure(mine.file.id);
          return channel.send({ t: 'ok', used, quota, ...(over ? { over: true } : {}) });
        }
        case 'delete': {
          await this.#delete(mine);
          account = undefined;
          return channel.send({ t: 'ok' });
        }
        case 'sync': {
          const { used, quota } = this.measure(mine.file.id);
          if (used > quota * HARD_LIMIT) return no('this account is over its quota');
          clearTimeout(timer);
          channel.send({ t: 'ok' });
          const session = new PeerSession2(mine.replica, channel.release(), { access: { spaces: () => this.#held(mine) }, blobs: this.#fromOwner(mine), files: this.#filesForOwner(mine) });
          mine.sessions.add(session);
          stream.on('close', () => mine.sessions.delete(session));
          return;
        }
      }
      no('what is that?');
    };

    const channel: LineChannel = new LineChannel(
      stream,
      (line) => {
        // One at a time, in order: `sync` must not overtake what came before it.
        busy = busy.then(async () => {
          let message: unknown;
          try {
            message = JSON.parse(line);
          } catch {
            return channel.close();
          }
          if (!message || typeof message !== 'object') return channel.close();
          await handle(message as Record<string, unknown>).catch((error: Error) => no(String(fieldsOf(message).t ?? '').startsWith('plan.') ? error.message : 'that failed'));
        });
      },
      MAX_LINE,
    );
  }

  async close(): Promise<void> {
    if (this.#closing) return;
    this.#closing = true;
    for (const account of this.#accounts.values()) {
      for (const session of account.sessions) session.close();
      await account.network.destroy().catch(() => {});
      account.store.close();
      account.files.close();
    }
    this.#accounts.clear();
    await this.#options.network.close?.();
  }
}
