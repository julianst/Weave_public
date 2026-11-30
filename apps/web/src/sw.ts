/*
 * The page without a network (docs/web-stage2.md, step 8). The node's data is in the browser already; what a start needs
 * besides is the page's own files. Those are looked for on the network first, so an update is there at the next reload
 * and nothing stale gets stuck; the cache answers when there's no network. The large files that change only with a
 * release (the services, SQLite, the avatars) come from the cache first. BUILD changes with each build, and old caches go.
 */

import { rangeOf, rangeStream } from '@weave/core';

/** What's used of a service worker's scope (the project's types are a page's). */
interface WorkerEvent {
  request: Request;
  waitUntil(work: Promise<unknown>): void;
  respondWith(answer: Promise<Response>): void;
}

declare const self: { addEventListener(type: string, listener: (event: WorkerEvent) => void): void; skipWaiting(): Promise<void>; clients: { claim(): Promise<void> } };
declare const BUILD: string;

const CACHE = `weave-${BUILD}`;
const SHELL = ['/', '/app.js', '/worker.js', '/service.js', '/preopen.js', '/styles.css', '/sqlite3.wasm', '/shipped-web.json', '/manifest.json', '/icon.png', '/icon-192.png', '/lens-frame'];
// The transpiler of lenses and widgets (and its bindgen) too: fetched the first time one is shown, then kept.
const LARGE = /^\/(services|avatar3d)\/|^\/sqlite3\.wasm$|^\/lens-transpile\.js$|^\/js-component-bindgen-component\.core2?\.wasm$/;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((name) => name.startsWith('weave-') && name !== CACHE).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  );
});

async function fromNetwork(cache: Cache, request: Request): Promise<Response> {
  // By its address alone: a browser may bring its own If-Modified-Since along, and a 304 handed to the page is an
  // empty page. Asked this way the browser revalidates by itself, and an unchanged file comes back whole.
  const response = await fetch(request.url, { cache: 'no-cache', credentials: 'same-origin' });
  if (response.status === 304) return (await cache.match(request, { ignoreSearch: true })) ?? fetch(request.url, { cache: 'reload', credentials: 'same-origin' });
  if (response.ok) await cache.put(request, response.clone());
  return response;
}

async function answer(request: Request, path: string): Promise<Response> {
  const cache = await caches.open(CACHE);
  if (LARGE.test(path)) return (await cache.match(request)) ?? fromNetwork(cache, request);
  try {
    return await fromNetwork(cache, request);
  } catch (error) {
    // Any address of the page is the page: it finds its way by the part after the #.
    const kept = await cache.match(request, { ignoreSearch: true });
    const page = request.mode === 'navigate' ? await cache.match('/') : undefined;
    if (kept ?? page) return (kept ?? page)!;
    throw error;
  }
}

/*
 * Web Push (docs/web-push.md): what a sender sealed to this browser's push key, opened here with it, shown. iOS takes
 * away a page's pushes if one comes and nothing is shown, so even one that doesn't open shows something.
 */
interface PushWorker {
  registration: { showNotification(title: string, options: NotificationOptions & { data?: unknown }): Promise<void> };
  clients: { matchAll(o: { type: 'window'; includeUncontrolled: boolean }): Promise<Array<{ url: string; visibilityState?: string; focused?: boolean; focus(): Promise<unknown>; navigate(url: string): Promise<unknown>; postMessage(m: unknown): void }>>; openWindow(url: string): Promise<unknown> };
  addEventListener(type: 'push', listener: (event: { data?: { json(): unknown }; waitUntil(work: Promise<unknown>): void }) => void): void;
  addEventListener(type: 'notificationclick', listener: (event: { notification: { data?: { open?: unknown }; close(): void }; waitUntil(work: Promise<unknown>): void }) => void): void;
}
const pushing = self as unknown as PushWorker;

pushing.addEventListener('push', (event) => {
  event.waitUntil(
    (async () => {
      const { loadBadge, loadKeyFor, loadPushKey, openNotice, saveBadge } = await import('./pushkey.ts');
      // Only what opens with a key this browser still has is shown: an address it took back (from someone who no longer
      // runs a place, or a place gone quiet) has no key any more, whatever the relay still sends, and what doesn't open
      // with the key of the address it came to was never sealed to it. Nothing else is shown, not even a plain line.
      let notice: { title: string; text?: string; open?: unknown; tag?: string };
      try {
        const message = event.data?.json() as { from?: string; to?: string; sealed?: unknown } | undefined;
        const first = await loadPushKey();
        // A place's own address has its own key (stage 3); the browser's first address is for its own tests.
        const key = message?.to ? ((await loadKeyFor(message.to)) ?? (first?.address === message.to ? first : undefined)) : first;
        if (!key || !message?.sealed) throw new Error(`no key here for ${message?.to ?? 'that address'}`);
        notice = openNotice(key, message.sealed as Parameters<typeof openNotice>[1]);
        if (typeof notice?.title !== 'string') throw new Error('not a notice');
      } catch (error) {
        console.warn('weave: a push not shown:', (error as Error).message);
        return;
      }
      // Weave open where it's seen: its node tells it itself (and on a computer shows its own); none on top of it.
      const windows = await pushing.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const seen = windows.filter((w) => w.focused || w.visibilityState === 'visible');
      if (seen.length) return seen.forEach((w) => w.postMessage({ type: 'weave-push', notice }));
      await pushing.registration.showNotification(notice.title, { body: notice.text ?? '', icon: '/icon-192.png', badge: '/icon-192.png', tag: notice.tag, data: { open: notice.open } }).catch((error: Error) => windows.forEach((w) => w.postMessage({ type: 'weave-push-failed', why: error.message })));
      // One more on Weave's icon, counted on from what the app said last.
      const count = (await loadBadge().catch(() => 0)) + 1;
      await saveBadge(count).catch(() => undefined);
      await (self as unknown as { navigator: { setAppBadge?(n: number): Promise<void> } }).navigator.setAppBadge?.(count).catch(() => undefined);
    })(),
  );
});

pushing.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const open = event.notification.data?.open ?? '#/';
  event.waitUntil(
    (async () => {
      const windows = await pushing.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const there = windows[0];
      if (there) {
        await there.focus();
        there.postMessage({ type: 'weave-open', open });
        return;
      }
      // A place as a notice says it (stage 3): the app finds its way there once it's open.
      if (typeof open !== 'string') return void (await pushing.clients.openWindow(`/?open=${encodeURIComponent(JSON.stringify(open))}`));
      await pushing.clients.openWindow(`/${open.startsWith('#') ? open : `#${open}`}`);
    })(),
  );
});

// ---------------------------------------------------------------- large files for players (blob v2)
// A video in a chat plays from /f/<root>?k=<key>&s=<size>&t=<type>: answered here, by the Range the player asks for,
// from the node in the page's Worker (over a port the page hands over), never from the network and never cached. The
// key is in the address only between the page and this worker.

/** A player's range is read from the node so many bytes at a time, as it plays. */
const FILE_PIECE = 1024 * 1024;
/** Each page's port to its node's Worker, by the page's client id. */
const filePorts = new Map<string, MessagePort>();
const portWaiters = new Map<string, Array<() => void>>();
const asked = new Map<number, { resolve(bytes: ArrayBuffer): void; reject(error: Error): void }>();
let askedCount = 0;

interface PortMessage {
  data?: { weave?: string };
  ports: readonly MessagePort[];
  source?: { id?: string } | null;
}
(self as unknown as { addEventListener(type: 'message', listener: (event: PortMessage) => void): void }).addEventListener('message', (event) => {
  const port = event.ports[0];
  const client = event.source?.id;
  if (event.data?.weave !== 'files-port' || !port || !client) return;
  port.onmessage = ({ data }: MessageEvent<{ id: number; bytes?: ArrayBuffer; error?: string }>) => {
    const waiting = asked.get(data.id);
    asked.delete(data.id);
    if (data.bytes) waiting?.resolve(data.bytes);
    else waiting?.reject(new Error(data.error ?? 'no bytes'));
  };
  filePorts.set(client, port);
  for (const done of portWaiters.get(client) ?? []) done();
  portWaiters.delete(client);
});

/** The page's port: the one it gave, or asked for again (this worker was stopped in between and lost it). */
async function portOf(clientId: string): Promise<MessagePort | undefined> {
  const known = filePorts.get(clientId);
  if (known) return known;
  const clients = (self as unknown as { clients: { get(id: string): Promise<{ postMessage(message: unknown): void } | undefined> } }).clients;
  const page = clientId ? await clients.get(clientId) : undefined;
  if (!page) return [...filePorts.values()].at(-1);
  const given = new Promise<void>((resolve) => portWaiters.set(clientId, [...(portWaiters.get(clientId) ?? []), resolve]));
  page.postMessage({ type: 'weave-files-port?' });
  await Promise.race([given, new Promise((resolve) => setTimeout(resolve, 3000))]);
  return filePorts.get(clientId);
}

async function fileAnswer(request: Request, url: URL, clientId: string): Promise<Response> {
  const root = url.pathname.slice(3);
  const key = url.searchParams.get('k') ?? '';
  const size = Number(url.searchParams.get('s'));
  const type = url.searchParams.get('t') ?? 'application/octet-stream';
  if (!/^[A-Za-z0-9_-]{43}$/.test(root) || !/^[A-Za-z0-9_-]{43}$/.test(key) || !Number.isSafeInteger(size) || size < 0) return new Response('Not here', { status: 404 });
  const range = rangeOf(request.headers.get('range'), size, size);
  if (!range) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } });
  const port = await portOf(clientId);
  if (!port) return new Response('Weave is not open in this tab', { status: 503 });
  const read = (from: number, to: number): Promise<Uint8Array> => {
    const id = ++askedCount;
    return new Promise<ArrayBuffer>((resolve, reject) => {
      asked.set(id, { resolve, reject });
      port.postMessage({ id, ref: `wfile:${root}.${key}`, size, from, to });
    }).then((bytes) => new Uint8Array(bytes));
  };
  try {
    // All of what it asked for, read a piece at a time as the player takes it.
    const body = await rangeStream(read, range.from, range.to, FILE_PIECE);
    return new Response(body, {
      status: 206,
      headers: { 'content-type': type, 'content-range': `bytes ${range.from}-${range.to}/${size}`, 'content-length': String(range.to - range.from + 1), 'accept-ranges': 'bytes', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
    });
  } catch (error) {
    return new Response((error as Error).message, { status: 504, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  }
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/dev/')) return;
  if (url.pathname.startsWith('/f/')) return event.respondWith(fileAnswer(event.request, url, (event as unknown as { clientId?: string }).clientId ?? ''));
  event.respondWith(answer(event.request, url.pathname));
});
