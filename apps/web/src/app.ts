import type { ErrorAnswer } from '@weave/core';
import type { FeedItem } from '@weave/node/client';
import type { AppState, Bridge, WebProgress } from '../../desktop/src/renderer/bridge.ts';
import { sha256 } from '@noble/hashes/sha2.js';
import { ed25519 } from '@noble/curves/ed25519.js';
import { deviceAsked, Diagnose, frameMeter } from './diagnose.ts';
import { askPasskey, makePasskey, passkeyLabel } from './passkey.ts';
import { b64u, openPlan, parseOnboardLink, planCheck, type OnboardPlan } from '@weave/core';
import { clearPushKey, loadPushKey, makePushKey, saveBadge, savePushKey, sealNotice } from './pushkey.ts';
import { StorageClient } from '@weave/net/browser';
import { joinLinkFor } from '../../desktop/src/renderer/joinlink.ts';

declare const ROOMS_BASE: string;

/**
 * A website's tab or frame asks for its pass, and later for new relay tickets: answered to it alone (by its window and
 * its origin), for this website alone. `failed`: it says it can't run here (a frame without its service worker).
 */
function answerWebsite(room: { id: string }, origin: string, window: () => Window | null, failed?: (why: string) => void): () => void {
  const answer = async ({ origin: from, source, data }: MessageEvent<{ type?: string; key?: string; error?: string }>) => {
    const to = window();
    if (from !== origin || !to || source !== to) return;
    const reply = (message: Record<string, unknown>) => to.postMessage(message, origin);
    if (data?.type === 'weave-website-failed') return failed?.(data.error ?? 'the website could not start here');
    if (data?.type === 'weave-website') {
      const pass = await ask('websitePass', { room: room.id, key: data.key });
      if ('error' in pass) return reply({ type: 'weave-website-pass', error: pass.error });
      const ticket = await own<string>('relayTicket').catch((error: Error) => ({ error: error.message }));
      if (typeof ticket !== 'string') return reply({ type: 'weave-website-pass', error: ticket.error });
      return reply({ type: 'weave-website-pass', ...(pass.result as object), ticket });
    }
    if (data?.type === 'weave-website-ticket') {
      const ticket = await own<string>('relayTicket').catch((error: Error) => ({ error: error.message }));
      return reply(typeof ticket === 'string' ? { type: 'weave-website-ticket', ticket } : { type: 'weave-website-ticket', error: ticket.error });
    }
  };
  const listen = (event: MessageEvent) => void answer(event);
  addEventListener('message', listen);
  return () => removeEventListener('message', listen);
}

/** A website's own origin: {label} in ROOMS_BASE (build.ts) is a name made from its id, lower case, as DNS has them. */
function websiteOrigin(id: string): string {
  const bytes = sha256(new TextEncoder().encode(`weave/website/v1 ${id}`));
  const alphabet = 'abcdefghijklmnopqrstuvwxyz234567';
  let label = '';
  for (let i = 0, bits = 0, value = 0; i < bytes.length && label.length < 26; i++) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5 && label.length < 26) label += alphabet[(value >>> (bits -= 5)) & 31];
  }
  return ROOMS_BASE.replace('{label}', label);
}

/*
 * Weave in a browser: the desktop's renderer, as it is, with a bridge to the node in the Worker where it would have one to
 * the daemon (docs/web-stage2.md, step 8). The renderer takes whatever stands in `window.weave`, so this sets it first and
 * loads the renderer after.
 */

declare const STORAGE_ORIGIN: string;
/** The storage node: where the build said (build.ts), or the page's own origin (dev.ts, a node that serves its page). */
const STORAGE_AT = STORAGE_ORIGIN || location.origin;
const STORAGE = `${STORAGE_AT.replace(/^http/, 'ws')}/storage`;
const INVITE_KEY = 'weave.invite';
/** What the storage node takes as the invitation where it needs none (packages/node/src/storagenode.ts, OPEN_INVITE). */
const OPEN_INVITE = 'open';
/** Whether it needs none: asked before the screens start. */
let openSignup = false;

/*
 * One tab at a time has the account (the Worker's Web Lock). A tab that finds it taken says so and can take it over: it
 * reloads asking for it, the tab that has it lets go and reloads to say it's elsewhere now, and the lock comes here.
 */
const TAKEN = 'weave.taken';
const TAKE = 'weave.take';
const tabs = new BroadcastChannel('weave-tabs');
const taken = sessionStorage.getItem(TAKEN) !== null;
const taking = sessionStorage.getItem(TAKE) !== null;
sessionStorage.removeItem(TAKEN);
sessionStorage.removeItem(TAKE);

const worker = new Worker('/worker.js', { type: 'module' });

/*
 * What is said here, kept for the person to send to themselves (diagnose.ts), where they turned that on: the page's
 * console and errors, the node's (its Worker passes them on), a view's (lens-frame.html). A mark says the page is open
 * and where, so the next page knows when this one ended without closing.
 */
const diagnose = new Diagnose(
  (() => {
    try {
      return localStorage;
    } catch {
      return { getItem: () => null, setItem: () => {}, removeItem: () => {} };
    }
  })(),
);
/** This browser's name among its person's devices: it heads what is sent, and a message asking for the lines can name it. */
const deviceName = diagnose.device(navigator.userAgent);
/** The page before this one ended without closing: what it said is sent once the account is open. */
let endedBefore = false;
let diagnosing = false;
const whereNow = () => {
  const heap = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize;
  return `${location.hash || '#'}${heap ? ` (page heap ${Math.round(heap / 1e6)} MB)` : ''}`;
};
const startDiagnose = () => {
  if (diagnosing) return;
  diagnosing = true;
  for (const level of ['info', 'warn', 'error'] as const) {
    const said = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      said(...args);
      diagnose.line('page', level, args.map((a) => (a instanceof Error ? (a.stack ?? a.message) : typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
    };
  }
  window.addEventListener('error', (event) => diagnose.line('page', 'error', `error: ${event.message} at ${event.filename}:${event.lineno}:${event.colno}`));
  window.addEventListener('unhandledrejection', (event) => diagnose.line('page', 'error', `unhandled rejection: ${String((event.reason as { stack?: unknown; message?: unknown } | null)?.stack ?? (event.reason as { message?: unknown } | null)?.message ?? event.reason)}`));
  const nav = navigator as Navigator & { deviceMemory?: number; standalone?: boolean };
  const home = nav.standalone || matchMedia('(display-mode: standalone)').matches;
  endedBefore = diagnose.started(`${deviceName}: ${nav.userAgent}; screen ${screen.width}×${screen.height} at ${devicePixelRatio}; ${nav.hardwareConcurrency ?? '?'} cores; ${nav.deviceMemory ?? '?'} GB${home ? '; from the home screen' : ''}`);
  setInterval(() => document.visibilityState === 'visible' && diagnose.alive(whereNow()), 5000);
  window.addEventListener('hashchange', () => diagnose.alive(whereNow()));
  // Put away, a page may be taken by the system without a word: that is no crash.
  document.addEventListener('visibilitychange', () => (document.visibilityState === 'visible' ? diagnose.alive(whereNow()) : diagnose.closed()));
  window.addEventListener('pagehide', () => diagnose.closed());
  // How smoothly the page itself draws, said when it was bad. In Safari a view shares the page's thread: what holds
  // one up holds up the other.
  const frame = frameMeter((text) => diagnose.line('page', 'warn', `the page drew ${text}, at ${whereNow()}`));
  const drawn = (now: number) => {
    frame(now);
    requestAnimationFrame(drawn);
  };
  requestAnimationFrame(drawn);
};
if (diagnose.on) startDiagnose();

/*
 * A start that fails or hangs must say so: until the account's Worker answered there is nothing on the page but its
 * ground, and a person can't tell a slow start from a broken one. After a while with nothing shown, or when the start
 * threw, the page says how far it came and what went wrong, and offers to load again. Nothing here touches the account.
 */
let startStage = 'the account\'s worker starts';
let startError = '';
const startStuck = () => {
  const root = document.getElementById('root');
  if (!root || root.childElementCount) return;
  const de = navigator.language.startsWith('de');
  const box = document.createElement('div');
  box.style.cssText = 'max-width:420px;margin:18vh auto 0;padding:18px;background:#fff;color:#111;font:15px/1.45 system-ui,sans-serif;border-radius:10px';
  const say = (tag: string, text: string) => {
    const el = document.createElement(tag);
    el.textContent = text;
    el.style.margin = '0 0 10px';
    box.appendChild(el);
    return el;
  };
  say('b', de ? 'Weave startet nicht' : 'Weave doesn\'t start').style.display = 'block';
  say('p', de ? 'Dein Konto ist davon nicht berührt. Schließe Weave in anderen Tabs oder Fenstern und lade neu.' : 'Your account isn\'t touched by this. Close Weave in other tabs or windows and load again.');
  say('p', `${de ? 'Stand' : 'It came to'}: ${startStage}${startError ? `. ${de ? 'Fehler' : 'Error'}: ${startError}` : ''}`).style.cssText += ';font-size:13px;color:#555;word-break:break-word';
  const again = say('button', de ? 'Neu laden' : 'Load again');
  again.style.cssText = 'font:inherit;padding:8px 14px';
  again.onclick = () => location.reload();
  // This browser's copy of the account can't be read any more. The account itself is with the person's other devices
  // and the storage node: dropping the copy here and coming in again brings it back. Only on their word.
  if (/SQLITE_(CORRUPT|NOTADB)/.test(startError)) {
    say('p', de ? 'Die Kopie deines Kontos in diesem Browser ist beschädigt. Dein Konto selbst liegt weiter bei deinen anderen Geräten und am Speicherknoten. Du kannst die Kopie hier löschen und dich neu anmelden: mit deinem Passkey, deinen 24 Wörtern oder einem Link von deinem Computer. Was du nur hier geschrieben hast und was noch nicht bei den anderen angekommen war, geht dabei verloren.' : 'The copy of your account in this browser is damaged. Your account itself is still with your other devices and the storage node. You can delete the copy here and come in again: with your passkey, your 24 words or a link from your computer. What you wrote only here and what had not reached the others yet is lost with it.').style.marginTop = '14px';
    const drop = say('button', de ? 'Kopie hier löschen' : 'Delete the copy here');
    drop.style.cssText = 'font:inherit;padding:8px 14px';
    drop.onclick = async () => {
      if (!confirm(de ? 'Die Kopie deines Kontos in diesem Browser wirklich löschen? Das lässt sich nicht zurücknehmen.' : 'Really delete the copy of your account in this browser? This can’t be undone.')) return;
      (drop as HTMLButtonElement).disabled = true;
      const answer = await ask('forget');
      if ('error' in answer) return void say('p', `${de ? 'Das ging nicht' : 'That didn’t work'}: ${JSON.stringify(answer.error)}`);
      location.reload();
    };
  }
  root.replaceChildren(box);
};
const startFailed = (error: unknown) => {
  if (startError) return;
  startError = error instanceof Error ? error.message : String((error as { message?: unknown } | null)?.message ?? error);
  startStuck();
};
window.addEventListener('error', (event) => startFailed(event.error ?? event.message));
window.addEventListener('unhandledrejection', (event) => startFailed(event.reason));
worker.onerror = (event) => startFailed(`worker: ${event.message || 'it did not load'}`);
setTimeout(startStuck, 12_000);
/** Whether this tab has the account. */
let holding = false;
let shown = false;
let showElsewhere: () => void = () => {};
const elsewhere = new Promise<undefined>((resolve) => (showElsewhere = () => ((shown = true), resolve(undefined))));
let next = 1;
const waiting = new Map<number, (answer: { result?: unknown } | ErrorAnswer) => void>();
/** The services' Workers, by the node's key: the page starts them for it. */
const services = new Map<string, Worker>();
const listeners: Array<(item: FeedItem) => void> = [];

interface FromWorker {
  id: number;
  answer: { result?: unknown } | ErrorAnswer;
  event?: FeedItem | string;
  state?: string;
  detail?: string;
  /** Something the node said (event 'log'): kept where the person turned that on. */
  level?: string;
  text?: string;
  key?: string;
  base?: string;
  net?: string[];
  /** A release's pure component (a lens, a widget), transpiled in its Worker (service.ts); `base` is for Weave's own. */
  component?: Uint8Array;
  port?: MessagePort;
}

/**
 * How far this browser is (the app's progress bar): its storage node's connection, and how much came in since the page
 * opened. `linked`: this browser was just linked to a computer, whose content comes from there.
 */
const progress: WebProgress = { state: 'start', received: 0, at: 0, linked: false };
const progressListeners: Array<(p: WebProgress) => void> = [];
let progressSoon: ReturnType<typeof setTimeout> | undefined;
const progressed = (now = false) => {
  // At most a few times a second: a first sync brings thousands of events.
  if (progressSoon && !now) return;
  progressSoon = setTimeout(() => {
    progressSoon = undefined;
    for (const listen of progressListeners) listen({ ...progress });
  }, now ? 0 : 250);
};

worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
  if (data.event === 'service') {
    const service = new Worker('/service.js', { type: 'module' });
    services.set(data.key!, service);
    // What a component's Worker says of itself (its memory): written down where the person asked, with whose it is.
    const whose = data.key!.length > 28 ? `${data.key!.slice(0, 28)}…` : data.key!;
    service.onmessage = ({ data: said }: MessageEvent<{ event?: string; level?: string; text?: string }>) => {
      if (said?.event === 'log' && typeof said.text === 'string') diagnose.line('node', said.level ?? 'info', `weave: ${whose}: ${said.text}`);
    };
    return service.postMessage({ base: data.base, net: data.net, component: data.component, port: data.port }, [data.port!]);
  }
  if (data.event === 'service-stop') {
    services.get(data.key!)?.terminate();
    return void services.delete(data.key!);
  }
  if (data.event === 'log') return void diagnose.line('node', data.level ?? 'info', data.text ?? '');
  if (data.event === 'diagnose-asked') return void diagnoseAskedFor(data as unknown as { id: string; device: string; time: string });
  if (data.event === 'waiting') return taking ? tabs.postMessage('take') : showElsewhere();
  if (data.event === 'status' && data.state === 'start') return void (startStage = data.detail ?? startStage);
  if (data.event === 'status') {
    progress.state = data.state as WebProgress['state'];
    progress.detail = data.detail;
    progressed(true);
    return console.info('storage node:', data.state, data.detail ?? '');
  }
  if (typeof data.event === 'object') {
    progress.received++;
    progress.at = Date.now();
    progressed();
    return listeners.forEach((listen) => listen(data.event as FeedItem));
  }
  waiting.get(data.id)?.(data.answer);
  waiting.delete(data.id);
};

const ask = (method: string, ...args: unknown[]): Promise<{ result?: unknown } | ErrorAnswer> =>
  new Promise((resolve) => {
    const id = next++;
    waiting.set(id, resolve);
    worker.postMessage({ id, method, args });
  });

async function own<T>(method: string, ...args: unknown[]): Promise<T> {
  const answer = await ask(method, ...args);
  if ('error' in answer) throw new Error(answer.error);
  return answer.result as T;
}

/** An invitation to the storage node comes with the address the person was given, or from the page itself (dev.ts). */
function invitation(): string | undefined {
  return sessionStorage.getItem(INVITE_KEY) ?? document.querySelector<HTMLMetaElement>('meta[name="weave-invite"]')?.content ?? (openSignup ? OPEN_INVITE : undefined);
}

/*
 * An onboarding link (idea bZFDCQNT): /j/<code>#<secret>. It leaves the address bar at once, like an invitation; its plan
 * is fetched and opened here, so the welcome can say who invites to what. Making the account takes a use of the link,
 * which brings the storage node's invitation with it; then the plan's steps run (followOnboardLink, counted).
 * Someone with an account here gets the renderer's Join? dialog, once the account is open.
 */
const ONBOARD_KEY = 'weave.onboard';
if (/^\/j\/[A-Za-z0-9]{8}$/.test(location.pathname) && location.hash.length > 1) {
  sessionStorage.setItem(ONBOARD_KEY, `${location.origin}${location.pathname}${location.hash}`);
  history.replaceState(null, '', '/');
}
const onboardLink = sessionStorage.getItem(ONBOARD_KEY) ?? undefined;
/*
 * /play/<code>: a quick start kept as an app of its own (the home screen, the start menu). The address stays, since its
 * manifest is the game's (name, picture, start), and the renderer goes to the game (#/play/<code>) once the account is
 * open; nothing secret is in it.
 */
const playing = /^\/play\/([A-Za-z0-9]{8})$/.exec(location.pathname)?.[1];
if (playing && !location.hash.startsWith('#/play/')) history.replaceState(null, '', `${location.pathname}#/play/${playing}`);
/** A storage node over a socket of this page (its origin is the page's). */
async function storageClient(): Promise<StorageClient> {
  const ws = new WebSocket(STORAGE);
  await new Promise<void>((resolve, reject) => {
    ws.addEventListener('open', () => resolve());
    ws.addEventListener('error', () => reject(new Error("the storage node can't be reached")));
  });
  return StorageClient.connect({
    send: (text) => ws.send(text),
    close: () => ws.close(),
    onMessage: (handle) => ws.addEventListener('message', (e) => handle(String(e.data))),
    onClose: (handle) => ws.addEventListener('close', () => handle()),
  });
}
/** The link's plan, opened here; nothing when it no longer works (the welcome says so). */
const onboardPlan: { plan?: OnboardPlan; problem?: string } = {};
if (onboardLink) {
  const parts = parseOnboardLink(onboardLink);
  await Promise.race([
    (async () => {
      if (!parts) throw new Error('this link is not whole: ask for it again');
      const client = await storageClient();
      try {
        onboardPlan.plan = openPlan((await client.getPlan(parts.code)).sealed, parts.secret);
      } finally {
        client.close();
      }
    })().catch((error: Error) => void (onboardPlan.problem = error.message)),
    new Promise((resolve) => setTimeout(resolve, 8000)),
  ]);
}
/** The use's pass: shown once the account has its key, it lets it into the link's spaces at the storage node. */
let onboardPass: string | undefined;
/** Take a use of the link with a new account: the storage node's invitation comes back with it. */
async function takeOnboardInvite(): Promise<string> {
  const parts = parseOnboardLink(onboardLink!)!;
  const client = await storageClient();
  try {
    const { invite, pass } = await client.takePlan(parts.code, planCheck(parts.secret), true);
    if (!invite) throw new Error('the storage node gave no invitation with this link');
    onboardPass = pass;
    return invite;
  } finally {
    client.close();
  }
}
/** Run the link's steps with the account that's open now, and open what it says. */
let linkListener: ((link: string) => void) | undefined;
async function followOnboard(counted: boolean): Promise<void> {
  if (!onboardLink) return;
  sessionStorage.removeItem(ONBOARD_KEY);
  if (!counted) {
    // An account that was here already: the renderer asks first (its Join? dialog).
    linkListener?.(onboardLink);
    return;
  }
  const done = await own<{ open?: { kind: string; id: string } }>('followOnboardLink', onboardLink, STORAGE_AT, { counted: true, ...(onboardPass ? { pass: onboardPass } : {}) });
  // Kept as a quick start: its route opens the project and enters the game.
  const code = parseOnboardLink(onboardLink)?.code;
  if (!done.open || !code) return;
  // A newcomer: the renderer takes them there in focus (onboardlinks.tsx, inFocus).
  sessionStorage.setItem('weave.focus', code);
  location.hash = `#/play/${code}`;
}

// An invitation stays out of the address bar, the history and whatever is shared from it.
const arrived = new URLSearchParams(location.search).get('invite');
if (arrived) {
  sessionStorage.setItem(INVITE_KEY, arrived);
  history.replaceState(null, '', location.pathname + location.hash);
}

// A link from one of the person's computers (linkBrowser): its secret is after the #, which no server sees. It stays in
// this tab only, out of the address bar.
const LINK_KEY = 'weave.link';
/** Where to start after this browser was emptied on purpose (reset). */
const START_KEY = 'weave.start';
/** A tapped notification that opened Weave (the service worker's ?open=): where it leads, once unlocked. */
let openedFrom: Record<string, unknown> | undefined;
try {
  const asked = new URLSearchParams(location.search).get('open');
  if (asked) {
    const parsed = JSON.parse(asked) as unknown;
    if (parsed && typeof parsed === 'object') openedFrom = parsed as Record<string, unknown>;
    history.replaceState(null, '', location.pathname + location.hash);
  }
} catch {}
const linkSecret = /^#link=([\w-]+)/.exec(location.hash)?.[1];
if (linkSecret) {
  sessionStorage.setItem(LINK_KEY, linkSecret);
  history.replaceState(null, '', location.pathname + location.search);
}

tabs.onmessage = async ({ data }: MessageEvent<string>) => {
  if (data !== 'take' || !holding) return;
  holding = false;
  await Promise.race([own('close'), new Promise((resolve) => setTimeout(resolve, 2000))]);
  worker.terminate();
  sessionStorage.setItem(TAKEN, '');
  location.reload();
};

// A tab that was just let go of opens nothing: it says the account is elsewhere.
if (taken) {
  worker.terminate();
  showElsewhere();
}
const opening = taken ? new Promise<never>(() => {}) : own<{ exists: boolean; ways: string[] }>('open').then((lock) => {
  holding = true;
  // The other tab closed while this one said it was there: this one has it now.
  if (shown) location.reload();
  return lock;
});
const lock = await Promise.race([opening, elsewhere]);
startStage = 'the account is found, the page loads';
let open = false;
let passkey = !!lock?.ways.some((way) => way !== 'words');
let given: string | undefined;

// The page keeps working without a network. It needs a secure page; everything else stands without it.
void navigator.serviceWorker?.register('/sw.js').catch((error: Error) => console.warn('no offline start:', error.message));

/**
 * Large files play through the service worker (/f/, by range): it asks the node in the Worker for the bytes on a port of
 * their own, which the page hands both ends of: now, when the service worker changes, and when it asks again (stopped in
 * between, it lost it).
 */
const giveFilesPort = (): void => {
  const sw = navigator.serviceWorker?.controller;
  if (!sw) return;
  const channel = new MessageChannel();
  worker.postMessage({ weave: 'files-port' }, [channel.port1]);
  sw.postMessage({ weave: 'files-port' }, [channel.port2]);
};
navigator.serviceWorker?.addEventListener('controllerchange', giveFilesPort);
void navigator.serviceWorker?.ready.then(giveFilesPort).catch(() => {});

/** Send what was kept to the person themselves; how many messages that was. */
const sendDiagnose = async (): Promise<number> => {
  const text = diagnose.text();
  if (!text) return 0;
  const { messages } = await own<{ space: string; messages: number }>('diagnose', text, deviceName);
  diagnose.sent(text);
  return messages;
};

/**
 * A message in the person's own group asked for this browser's lines (worker.ts): sent, where they turned writing down
 * on, the device asked for is this one (or none was named), and the message isn't older than a day or answered already.
 */
function diagnoseAskedFor(asked: { id: string; device: string; time: string }): void {
  if (!diagnose.on || !deviceAsked(deviceName, asked.device) || Date.now() - Date.parse(asked.time) > 24 * 3600 * 1000 || !diagnose.answers(asked.id)) return;
  diagnose.line('page', 'info', `asked for by a message${asked.device ? ` naming ${asked.device}` : ''}, at ${whereNow()}`);
  void sendDiagnose().catch((error: Error) => console.warn('the lines asked for were not sent:', error.message));
}

const goOnline = async (invite?: string) => {
  open = true;
  await own('connect', STORAGE, invite);
  // The page before ended without closing: what it said goes to its person now, without their asking again.
  if (endedBefore) {
    endedBefore = false;
    void sendDiagnose().catch((error: Error) => console.warn('the lines kept here were not sent:', error.message));
  }
};

/** Ask for the account again, by a reload: the tab that has it lets go when this one waits for it. */
const takeOver = async (): Promise<void> => {
  sessionStorage.setItem(TAKE, '');
  location.reload();
};

const web: Bridge['web'] = {
  passkey: () => passkey,
  takeOver,
  openWebsite: (room) => {
    const origin = websiteOrigin(room.id);
    const tab = window.open(`${origin}/`, '_blank');
    if (!tab) throw new Error('the browser kept the website from opening a tab: allow pop-ups for Weave');
    answerWebsite(room, origin, () => tab);
  },
  visitWebsite: async (room) => {
    // A key for this visit (sodium's form: the seed, then the public key), its proofs for hours, a relay ticket for as
    // long: all the website needs while Weave isn't there. The way back is where this page is now.
    const seed = ed25519.utils.randomSecretKey();
    const publicKey = ed25519.getPublicKey(seed);
    const hex = Array.from(publicKey, (b) => b.toString(16).padStart(2, '0')).join('');
    const HOURS = 6;
    const pass = await ask('websitePass', { room: room.id, key: hex, hours: HOURS });
    if ('error' in pass) throw new Error(String(pass.error));
    const ticket = await own<string>('relayTicket', HOURS);
    const secret = new Uint8Array(64);
    secret.set(seed);
    secret.set(publicKey, 32);
    const visit = { ...(pass.result as object), ticket, secret: btoa(String.fromCharCode(...secret)), back: location.href };
    const handed = btoa(unescape(encodeURIComponent(JSON.stringify(visit)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    location.href = `${websiteOrigin(room.id)}/#weave=${handed}`;
  },
  websiteFrame: (room) => {
    const origin = websiteOrigin(room.id);
    let frame: Window | null = null;
    let failed: (why: string) => void = () => {};
    const stop = answerWebsite(room, origin, () => frame, (why) => failed(why));
    return {
      url: `${origin}/`,
      attach: (window, onFailed) => void ((frame = window), (failed = onFailed)),
      detach: () => stop(),
    };
  },
  linking: () => !lock?.exists && sessionStorage.getItem(LINK_KEY) !== null,
  linkWaiting: () => !!lock?.exists && sessionStorage.getItem(LINK_KEY) !== null,
  // A link pasted rather than opened: the app on an iPhone's home screen is a browser of its own, which a scanned code
  // never reaches (the camera opens Safari).
  // The code on the computer's screen, read here with the camera: what the camera app can't do for the home-screen app.
  scanLink: async () => {
    const { Html5Qrcode } = await import('html5-qrcode');
    const de = navigator.language.startsWith('de');
    const overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:1000;background:#000;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;padding:calc(16px + env(safe-area-inset-top)) 16px calc(16px + env(safe-area-inset-bottom))';
    const hint = document.createElement('p');
    hint.textContent = de ? 'Halte die Kamera auf den Code an deinem Computer.' : 'Point the camera at the code on your computer.';
    hint.style.cssText = 'color:#fff;font:15px system-ui,sans-serif;text-align:center;margin:0';
    const view = document.createElement('div');
    view.id = 'weave-scan';
    view.style.cssText = 'width:min(90vw,420px)';
    const cancel = document.createElement('button');
    cancel.textContent = de ? 'Abbrechen' : 'Cancel';
    cancel.style.cssText = 'padding:10px 20px;border:1px solid #555;border-radius:8px;background:#222;color:#fff;font:15px system-ui,sans-serif';
    overlay.append(hint, view, cancel);
    document.body.append(overlay);
    const scanner = new Html5Qrcode('weave-scan', { verbose: false });
    try {
      return await new Promise<string | undefined>((resolve, reject) => {
        cancel.onclick = () => resolve(undefined);
        scanner.start({ facingMode: 'environment' }, { fps: 10, qrbox: { width: 240, height: 240 } }, (text) => /#link=/.test(text) && resolve(text), () => {}).catch((error: unknown) => reject(new Error(`no camera: ${error instanceof Error ? error.message : String(error)}`)));
      });
    } finally {
      await scanner.stop().catch(() => {});
      overlay.remove();
    }
  },
  // Web Push (docs/web-push.md): this browser subscribes at its storage node, with a push key only it holds.
  push: {
    state: async () => {
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || typeof Notification === 'undefined') {
        // An iPhone has Web Push only for Weave on its home screen.
        return /iPhone|iPad/.test(navigator.userAgent) && !matchMedia('(display-mode: standalone)').matches ? 'home-screen' : 'unsupported';
      }
      if (Notification.permission === 'denied') return 'denied';
      const registration = await navigator.serviceWorker.ready;
      const [key, subscription] = await Promise.all([loadPushKey(), registration.pushManager.getSubscription()]);
      return key && subscription ? 'on' : 'off';
    },
    enable: async () => {
      if ((await Notification.requestPermission()) !== 'granted') throw new Error('the browser says no to notifications: allow them for Weave in its settings');
      const registration = await navigator.serviceWorker.ready;
      const serverKey = await own<string>('pushKey');
      const subscription = (await registration.pushManager.getSubscription()) ?? (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u.decode(serverKey) as BufferSource }));
      const keys = subscription.toJSON().keys ?? {};
      const address = await own<string>('pushSubscribe', { endpoint: subscription.endpoint, p256dh: keys.p256dh, auth: keys.auth });
      const kept = await loadPushKey();
      if (kept?.address !== address) await savePushKey(makePushKey(address));
      // Each place its own address, sealed to those who manage it (docs/web-push.md, stage 3).
      await own('pushPlaces', { endpoint: subscription.endpoint, p256dh: keys.p256dh, auth: keys.auth });
    },
    disable: async () => {
      await own('pushPlaces').catch(() => undefined);
      const kept = await loadPushKey();
      if (kept) await own('pushDrop', kept.address).catch(() => undefined);
      await (await (await navigator.serviceWorker.ready).pushManager.getSubscription())?.unsubscribe();
      await clearPushKey();
    },
    counted: async (total) => void (await saveBadge(total).catch(() => undefined)),
    relay: () => new URL(STORAGE_AT).host,
    // All anew: the subscription at the push service goes (whatever any relay still holds of it reaches nothing), and a
    // new one with new addresses and keys for every place takes its place.
    renew: async () => {
      await web!.push.disable();
      await web!.push.enable();
    },
    resume: async () => {
      if (typeof Notification === 'undefined' || Notification.permission !== 'granted' || !('serviceWorker' in navigator)) return;
      const subscription = await (await navigator.serviceWorker.ready).pushManager?.getSubscription();
      if (!subscription || !(await loadPushKey())) return;
      const keys = subscription.toJSON().keys ?? {};
      await own('pushPlaces', { endpoint: subscription.endpoint, p256dh: keys.p256dh, auth: keys.auth });
    },
    opened: () => {
      const kept = openedFrom;
      openedFrom = undefined;
      return kept;
    },
    test: async (notice) => {
      const kept = await loadPushKey();
      if (!kept) throw new Error('notifications are off on this device');
      // A few seconds later: time to put Weave away, so the phone shows it as it would any other.
      await own('pushSelf', kept.address, sealNotice(kept.did, notice), 5);
    },
  },
  // Empty this browser, and come back to the start (or straight to linking it with a computer).
  reset: async (then) => {
    if (then) sessionStorage.setItem(START_KEY, then);
    await own('forget');
    location.reload();
  },
  startWith: () => {
    const then = sessionStorage.getItem(START_KEY) ?? undefined;
    sessionStorage.removeItem(START_KEY);
    return then === 'link' ? 'link' : undefined;
  },
  pasteLink: (text) => {
    const secret = /#link=([\w-]+)/.exec(text)?.[1];
    if (!secret) throw new Error("that isn't a link from Keys & devices → Browsers on your computer");
    sessionStorage.setItem(LINK_KEY, secret);
  },
  link: async () => {
    const invite = given || invitation();
    if (!invite) throw new Error('Weave on the web is by invitation for now: give the invitation you were given');
    // A passkey opens this browser; with no words here, it's the way in.
    const made = await makePasskey(passkeyLabel('Weave'));
    // The handover waits at the storage node (/link/…), which is reached over its socket after.
    await own('link', STORAGE_AT, sessionStorage.getItem(LINK_KEY), made);
    sessionStorage.removeItem(LINK_KEY);
    passkey = true;
    progress.linked = true;
    await goOnline(invite);
  },
  needsInvite: () => !invitation() && !onboardPlan.plan,
  onboarding: () =>
    onboardPlan.plan
      ? {
          by: onboardPlan.plan.by.name ?? 'Someone',
          title: onboardPlan.plan.title,
          welcome: (onboardPlan.plan.steps.find((s) => s.do === 'welcome') as { text?: string } | undefined)?.text,
          // The same link for the Weave app, which the OS hands it to (weave:join:<the link, base64url>).
          app: joinLinkFor(onboardLink!),
        }
      : onboardPlan.problem
        ? { problem: onboardPlan.problem }
        : undefined,
  invite: (text) => void (given = /[?&]invite=([\w-]+)/.exec(text)?.[1] ?? text.trim()),
  progress: () => ({ ...progress }),
  onProgress: (listener) => {
    progressListeners.push(listener);
    return () => void progressListeners.splice(progressListeners.indexOf(listener), 1);
  },
  diagnose: {
    on: () => diagnose.on,
    set: (on) => {
      diagnose.set(on);
      if (on) startDiagnose();
    },
    size: () => diagnose.text().length,
    device: () => deviceName,
    said: (source, level, text) => diagnose.line(source, level, text),
    send: sendDiagnose,
  },
  ways: () => own<string[]>('ways'),
  laterWords: () => own<string | undefined>('laterWords'),
  wordsWritten: () => own<void>('wordsWritten'),
  addPasskey: async () => {
    await own('addWay', await makePasskey(passkeyLabel(((await ask('profile')) as { result?: { name?: string } }).result?.name ?? 'Weave')));
    passkey = true;
  },
  removeWay: async (id) => {
    await own('removeWay', id);
    passkey = (await own<string[]>('ways')).some((way) => way !== 'words');
  },
  forget: async () => {
    await own('forget');
    location.reload();
  },
  unlock: async (words) => {
    // Only this browser's passkeys: another account's, or another browser's, can't be picked by mistake.
    await own('unlock', words ? { words } : await askPasskey(lock?.ways.filter((way) => way !== 'words')));
    await goOnline();
    void followOnboard(false);
  },
  arrive: async (words) => {
    const arrived = await own<{ fromComputer?: boolean }>('arrive', STORAGE, words ? { words } : await askPasskey());
    if (arrived.fromComputer && words) {
      // Words of an account made on a computer: this browser comes as a device of its own, with an invitation, and a
      // passkey from now on. Its key events come from one of the person's devices, which has to be online.
      const invite = given || invitation();
      if (!invite) throw new Error('Weave on the web is by invitation for now: give the invitation you were given');
      const made = await makePasskey(passkeyLabel('Weave')).catch((error: Error) => (console.warn('no passkey:', error.message), undefined));
      await own('recover', STORAGE, words, invite, made);
      passkey = !!made;
      open = true;
      return;
    }
    await goOnline();
    void followOnboard(false);
  },
};

window.weave = {
  web,
  state: async (): Promise<AppState> => (lock ? { home: 'Weave', hasIdentity: lock.exists || open, connected: open, locked: lock.exists && !open } : { home: 'Weave', hasIdentity: true, connected: false, elsewhere: true }),
  /** A new person, with a passkey where the browser has one; where it hasn't, the words alone open the account. */
  init: async (name) => {
    // With an onboarding link, its use brings the invitation; the plan runs once the account is online.
    const viaLink = !given && !!onboardPlan.plan;
    const invite = viaLink ? await takeOnboardInvite() : given || invitation();
    if (!invite) throw new Error('Weave on the web is by invitation for now: open the link you were given');
    const made = await makePasskey(passkeyLabel(name)).catch((error: Error) => (console.warn('no passkey:', error.message), undefined));
    passkey = !!made;
    // With a passkey, the words wait (laterWords): the newcomer comes straight in.
    const { words } = await own<{ words?: string }>('create', name, made);
    await goOnline(invite);
    if (viaLink) await followOnboard(true).catch((error: Error) => console.warn('the link\'s steps:', error.message));
    return words;
  },
  restore: (words) => web.arrive(words),
  enroll: async () => {
    throw new Error("company accounts aren't on the web yet");
  },
  openApp: async (url) => void window.open(url, '_blank', 'noopener'),
  pickFolder: async () => undefined,
  show: async () => window.focus(),
  // Nowhere serves a view's files here: one sandboxed page builds each view from them (lens-frame.html, lens.tsx).
  // Without .html: Pages sends /lens-frame.html on to /lens-frame, and a frame mustn't land on a redirect.
  lensBase: () => '/lens-frame',
  attention: async () => {},
  // As the desktop's preload answers: {result}, or the error as it came, which the renderer throws.
  call: (method, ...args) => ask(method, ...args),
  onEvent: (listener) => void listeners.push(listener),
  onLink: (listener) => void (linkListener = listener),
};

// A notification tapped while Weave is open: the service worker says where it leads.
// One that came while Weave was in front isn't shown (the node here tells it): it's said to the page.
navigator.serviceWorker?.addEventListener('message', (event: MessageEvent<{ type?: string; open?: unknown; notice?: unknown }>) => {
  if (event.data?.type === 'weave-files-port?') return giveFilesPort();
  if (event.data?.type === 'weave-push') return void window.dispatchEvent(new CustomEvent('weave-push', { detail: event.data.notice }));
  if (event.data?.type === 'weave-push-failed') return void console.warn('a push could not be shown:', (event.data as { why?: string }).why);
  const open = event.data?.type === 'weave-open' ? event.data.open : undefined;
  // A place as a notice says it (stage 3): the app finds its way there.
  if (open && typeof open === 'object') return void window.dispatchEvent(new CustomEvent('weave-open', { detail: open }));
  if (typeof open === 'string' && open) location.hash = open.startsWith('#') ? open : `#${open}`;
});

// Whether the storage node takes new accounts without an invitation (`weave-storage open`): then nobody is asked for one.
try {
  const answer = await fetch(`${STORAGE_AT}/open`, { cache: 'no-store', signal: AbortSignal.timeout(3000) });
  openSignup = answer.ok && ((await answer.json()) as { open?: unknown }).open === true;
} catch {}

await import('../../desktop/src/renderer/main.tsx');
