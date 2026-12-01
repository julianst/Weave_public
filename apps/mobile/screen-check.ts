// The phone app's screens over a node of the phone's own, in a real Chrome: node apps/mobile/screen-check.ts
//
// What the worker's test can't reach: the desktop's screens over the bridge, from no account to a group with a message
// in it, and a widget another person sends, whose component runs on the screen. It builds the screens and the worker
// (build.ts --web --own), runs dev-web.ts --own on a throwaway home, and Chrome headless at a phone's size on a
// throwaway profile. The other person is a computer's node in this process; both are on a DHT of this check's own, so
// neither touches the public one. CHROME says which browser, if it isn't where Chrome usually is. `--shot file.png`
// keeps a picture of the end.

import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import createTestnet from 'hyperdht/testnet.js';
import { closeOpenStores, linkHandovers, loadConfig, resolveHome, saveConfig, WeaveNode } from '@weave/node';
import { buildComponent } from '../../packages/node/test/helpers/components.ts';
import { folderWith, releaseFolder } from '../../packages/node/test/helpers/release.ts';
import { KIND_ARTIFACT_MIRROR, parseManifest, type Json } from '@weave/core';
import { packFolder, storeFiles } from '../../packages/node/src/weavereleases.ts';

const PORT = 8796;
const DEBUG = 9336;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const CHROMES = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome'];
const here = import.meta.dirname;
const shot = process.argv.includes('--shot') ? process.argv[process.argv.indexOf('--shot') + 1] : undefined;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function until<T>(what: string, ready: () => Promise<T | undefined | false>, timeoutMs = 30_000): Promise<T> {
  const start = Date.now();
  for (;;) {
    const value = await ready().catch(() => undefined);
    if (value) return value;
    if (Date.now() - start > timeoutMs) throw new Error(`timed out: ${what}`);
    await sleep(150);
  }
}

const passed = (step: string, detail: unknown = true) => console.log(`ok  ${step}`, detail === true ? '' : JSON.stringify(detail));

const chrome = CHROMES.find((path) => path && existsSync(path));
if (!chrome) throw new Error('no Chrome here: say where with CHROME');

execFileSync(process.execPath, ['build.ts', '--web', '--own'], { cwd: here, stdio: 'ignore' });
const data = mkdtempSync(join(tmpdir(), 'weave-phone-own-'));
const profile = mkdtempSync(join(tmpdir(), 'weave-phone-chrome-'));
// Lena, on a computer: a group to join, and later a widget sent into it.
const testnet = await createTestnet(3);
const lenaDir = mkdtempSync(join(tmpdir(), 'weave-phone-lena-'));
const lena = WeaveNode.init('Lena', lenaDir);
lena.config = { ...loadConfig(resolveHome(lenaDir)), bootstrap: testnet.bootstrap };
saveConfig(resolveHome(lenaDir), lena.config);
await lena.createGroup('Climb');
await lena.say({ space: 'Climb', text: 'the rope is in the van' });
await lena.goOnline();
const server = spawn(process.execPath, [join(here, 'dev-web.ts'), '--own', '--data', data, '--port', String(PORT), '--bootstrap', `${testnet.bootstrap[0].host}:${testnet.bootstrap[0].port}`], { stdio: process.env.SERVER_LOG ? 'inherit' : 'ignore' });
const browser = spawn(chrome, ['--headless=new', `--remote-debugging-port=${DEBUG}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--window-size=390,844', 'about:blank'], { stdio: 'ignore' });

// A second phone, for a person who has Weave on a computer already.
const second = mkdtempSync(join(tmpdir(), 'weave-phone-second-'));
let secondServer: ChildProcess | undefined;
let linkServer: Server | undefined;

let failed: unknown;
try {
  await until('the server', () => fetch(ORIGIN).then((r) => r.ok));
  const target = await until('Chrome', async () => ((await (await fetch(`http://127.0.0.1:${DEBUG}/json`)).json()) as Array<{ type: string; webSocketDebuggerUrl: string }>).find((t) => t.type === 'page'));
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve) => socket.addEventListener('open', resolve));
  let next = 1;
  const wrong: string[] = [];
  const waiting = new Map<number, { resolve(value: Record<string, unknown>): void; reject(error: Error): void }>();
  socket.addEventListener('message', ({ data: raw }) => {
    const message = JSON.parse(String(raw)) as { id?: number; method?: string; params?: Record<string, unknown>; result?: Record<string, unknown>; error?: { message: string } };
    // What the page says went wrong, for the step that fails after it.
    if (message.method === 'Runtime.exceptionThrown') wrong.push(JSON.stringify((message.params as { exceptionDetails?: { exception?: { description?: string }; text?: string } }).exceptionDetails?.exception?.description ?? message.params).slice(0, 700));
    if (message.method === 'Runtime.consoleAPICalled' && (message.params as { type: string }).type === 'error') wrong.push(JSON.stringify((message.params as { args: Array<{ value?: unknown; description?: string }> }).args.map((a) => a.value ?? a.description)).slice(0, 700));
    const call = message.id === undefined ? undefined : waiting.get(message.id);
    if (message.error) call?.reject(new Error(message.error.message));
    else call?.resolve(message.result ?? {});
  });
  const send = (method: string, params: Record<string, unknown> = {}) =>
    new Promise<Record<string, unknown>>((resolve, reject) => {
      const id = next++;
      waiting.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
  const run = async <T>(expression: string): Promise<T> => {
    const answer = (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true })) as { result: { value: T }; exceptionDetails?: { exception?: { description?: string }; text: string } };
    if (answer.exceptionDetails) throw new Error(answer.exceptionDetails.exception?.description ?? answer.exceptionDetails.text);
    return answer.result.value;
  };
  const text = () => run<string>('document.body.innerText');

  await send('Runtime.enable');
  await send('Page.enable');
  // The lines between the screen and its worker, kept in the page for a step that fails.
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__lines = []; const F = window.fetch; window.fetch = (u, o) => { if (String(u) === '/worker') window.__lines.push('> ' + String(o && o.body).slice(0, 300)); return F(u, o); }; const E = window.EventSource; window.EventSource = class extends E { constructor(u) { super(u); this.addEventListener('message', (m) => window.__lines.push('< ' + String(m.data).slice(0, 300))); this.addEventListener('open', () => window.__lines.push('open')); } };` });
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send('Page.navigate', { url: ORIGIN });
  await until('the bridge', () => run<boolean>('typeof window.weave === "object" && typeof window.weave.state === "function"'));

  // No account yet, and nothing to pair with: the screens are a computer's, asking for an account.
  const first = await run<{ home: string; hasIdentity: boolean; connected: boolean; phone: boolean }>('window.weave.state().then((s) => ({ ...s, phone: !!window.weave.phone }))');
  if (first.hasIdentity || first.phone) throw new Error(`started as ${JSON.stringify(first)}`);
  passed('the app starts without an account, and without pairing', first);
  const welcome = await until('the first screen', async () => (await text()).trim());
  passed('the first screen shows', welcome.split('\n').filter(Boolean).slice(0, 3));

  // A new account, made by the node in the worker: its words come back, once.
  const words = await run<string>('window.weave.init("Phone")');
  if (words.trim().split(/\s+/).length !== 24) throw new Error(`init gave ${JSON.stringify(words).slice(0, 80)}`);
  passed('a new account, with its 24 words');

  // The node answers the screens' calls, and its events come back to them.
  await run('window.__seen = []; window.weave.onEvent((item) => window.__seen.push(item.kind))');
  const me = await run<{ name: string; did: string }>('window.weave.call("whoami").then((a) => a.result)');
  await run('window.weave.call("createGroup", "Friends")');
  await run('window.weave.call("createProject", { name: "Gartenplan" })');
  await run('window.weave.call("say", { space: "Friends", text: "hello from the phone\'s own node" })');
  const chat = await run<string[]>('window.weave.call("messages", "Friends").then((all) => all.result.map((m) => m.text))');
  if (me.name !== 'Phone' || !chat.includes("hello from the phone's own node")) throw new Error(`whoami ${JSON.stringify(me)}, chat ${JSON.stringify(chat)}`);
  passed('the node answers: who am I, a group, a message', { name: me.name, chat });
  const seen = await until('the node\'s events', async () => {
    const kinds = await run<string[]>('window.__seen');
    return kinds.length ? kinds : undefined;
  });
  passed('its events reach the screen', seen);

  // Opened again: the account is there, and the screens show it.
  if (wrong.length) throw new Error(`the page said: ${wrong.join(' | ')}; lines: ${(await run<string[]>('window.__lines.slice(-40)')).join('\n')}`);
  await send('Page.navigate', { url: ORIGIN });
  await until('the bridge again', () => run<boolean>('typeof window.weave === "object"'));
  const again = await run<{ home: string; hasIdentity: boolean; connected: boolean }>('window.weave.state()');
  if (!again.hasIdentity || !again.connected || again.home !== 'Phone') throw new Error(`came back as ${JSON.stringify(again)}`);
  passed('opened again, the account is there', again);
  // The home's key is sealed with the key the app holds in the phone's keystore: not in the folder, and no warning.
  const homeKey = await run<{ keystore: string; keystoreWarning?: string }>('window.weave.call("status").then((a) => a.result)');
  const vault = JSON.parse(readFileSync(join(data, 'home', 'vault.json'), 'utf8')) as { key?: string; device?: boolean; sealed?: unknown };
  if (homeKey.keystore !== 'keychain' || homeKey.keystoreWarning || vault.key || !vault.device || !vault.sealed) throw new Error(`the home's key: ${JSON.stringify({ homeKey: { keystore: homeKey.keystore, warning: homeKey.keystoreWarning }, vault: Object.keys(vault) })}`);
  passed("the home's key is sealed with the one the app keeps in the phone's keystore", Object.keys(vault));
  // A call that isn't a phone's answers with its error, as a computer's bridge does, for the screens to throw.
  const refused = await run<{ error?: string }>('window.weave.call("pairPhone")');
  if (!/isn't on a phone/.test(refused.error ?? '')) throw new Error(`pairPhone answered ${JSON.stringify(refused)}`);
  passed('what a phone can\'t do says so', refused.error);
  const shown = await until('the project on the screen', async () => {
    const all = await text();
    return all.includes('Gartenplan') ? all : undefined;
  }).catch(async (error: Error) => {
    if (shot) writeFileSync(shot, Buffer.from(((await send('Page.captureScreenshot', { format: 'png' })) as { data: string }).data, 'base64'));
    throw new Error(`${error.message}; the screen says: ${JSON.stringify((await text()).slice(0, 600))}; the page said: ${wrong.join(' | ') || 'nothing'}; lines: ${(await run<string[]>('window.__lines.slice(-40)')).join('\n')}`);
  });
  if (wrong.length) throw new Error(`the page said: ${wrong.join(' | ')}`);
  passed('the screens show its places', shown.split('\n').filter(Boolean).slice(0, 4));

  // Lena's group, over the DHT: what she said arrives, and what the phone says reaches her.
  const call = <T>(method: string, ...args: unknown[]) => run<{ result?: T; error?: string }>(`window.weave.call(${[method, ...args].map((a) => JSON.stringify(a)).join(', ')})`);
  const joined = await call('joinSpace', await lena.invite('Climb'));
  if (joined.error) throw new Error(`joining Climb: ${joined.error}`);
  await until("Lena's message", async () => ((await call<Array<{ text: string }>>('messages', 'Climb')).result ?? []).some((m) => m.text === 'the rope is in the van'), 60_000);
  await call('say', { space: 'Climb', text: 'from the phone' });
  await until('Lena reading the phone', async () => (await lena.messages('Climb')).some((m) => m.text === 'from the phone'), 60_000);
  passed("it joins another person's group over the DHT, reads and is read");

  // A widget Lena sends into Climb, released in a project of hers: the phone's node fetches and checks it, and nothing
  // of it runs before it is approved. Then its component runs on the screen, in a Worker of its own, which transpiles
  // it from its bytes; it folds, and a vote from the phone reaches Lena.
  const component = readFileSync(await buildComponent(join(here, '..', '..', 'packages', 'node', 'test', 'helpers', 'wasm-widget-tally.js'), 'board'));
  await lena.createProject({ name: 'Games' });
  const manifest = { app: 'tally', name: 'Tally', widget: { component: 'tally.wasm', site: 'site', writes: ['tally.vote'], size: { height: 160 } } };
  const site = '<!doctype html><meta charset="utf-8"><main id="tally">…</main><script src="app.js"></script>';
  const script = "addEventListener('message', (e) => { if (e.data && e.data.weave === 'view') document.getElementById('tally').textContent = (e.data.state.votes || []).map((v) => v.by + ': ' + v.choice).join(', ') || 'no votes'; });";
  await releaseFolder(lena, { project: 'Games', tag: '1.0', folder: folderWith({ 'weave.app.json': JSON.stringify(manifest), 'tally.wasm': component, 'site/index.html': site, 'site/app.js': script }) });
  const widget = await lena.sendWidget({ space: 'Climb', project: 'Games', title: 'Lunch?' });
  type WidgetView = { approved: boolean; state?: { votes?: Array<{ choice: string }> }; problem?: string };
  const unapproved = await until('the widget', async () => (await call<WidgetView>('widgetView', { message: widget.id })).result, 60_000);
  if (unapproved.approved || unapproved.state !== undefined) throw new Error(`the widget ran before it was approved: ${JSON.stringify(unapproved)}`);
  const approved = await call<WidgetView>('approveWidget', { message: widget.id });
  if (approved.error || approved.result?.problem || !approved.result?.state) throw new Error(`the widget didn't run: ${approved.error ?? approved.result?.problem ?? 'no state'}; the page said: ${wrong.join(' | ') || 'nothing'}; lines: ${(await run<string[]>('window.__lines.slice(-12)')).join('\n')}`);
  passed('a widget runs once approved: its component on the screen, in a Worker of its own', approved.result.state);
  const voted = await call('widgetAction', { message: widget.id, action: 'vote', input: { choice: 'phone' } });
  if (voted.error) throw new Error(`the widget's action failed: ${voted.error}`);
  await until("Lena's node folding the vote", async () => JSON.stringify((await lena.widgetView({ message: widget.id })).state ?? null).includes('"phone"'), 60_000);
  passed('and a vote from the phone reaches the other person');

  // A board of Lena's project shown through a lens (the Kanban starter, released in another project of hers, which the
  // phone isn't in): the pin carries its files, the phone's node checks them, and its component folds the board on the
  // screen. A card added on the phone is a post Lena reads; the lens's view is served by the phone, sandboxed.
  const starter = join(here, '..', '..', 'packages', 'sdk', 'starters', 'js-board');
  const kanban = mkdtempSync(join(tmpdir(), 'weave-phone-kanban-'));
  cpSync(join(starter, 'weave.app.json'), join(kanban, 'weave.app.json'));
  cpSync(await buildComponent(join(starter, 'src', 'board.js'), 'board'), join(kanban, 'board.wasm'));
  cpSync(join(starter, 'site'), join(kanban, 'site'), { recursive: true });
  await lena.createProject({ name: 'Tools' });
  await lena.createProject({ name: 'Trip' });
  await lena.setBoard({ project: 'Trip', name: 'tasks', title: 'Tasks' });
  await releaseFolder(lena, { project: 'Tools', tag: '1.0', folder: kanban });
  await lena.setBoardLens({ space: 'Trip', board: 'tasks', from: { project: 'Tools' }, mode: 'require' });
  const inTrip = await call('joinSpace', await lena.invite('Trip'));
  if (inTrip.error) throw new Error(`joining Trip: ${inTrip.error}`);
  type Board = { state?: { columns: Array<{ name: string; cards: Array<{ title: string }> }> }; lens?: { release: string; site?: boolean; problem?: string } };
  const board = await until('the board through its lens', async () => {
    const seen = await call<Board>('boardView', { space: 'Trip', board: 'tasks' });
    return seen.result?.state ? seen.result : undefined;
  }, 90_000).catch(async (error: Error) => {
    throw new Error(`${error.message}; the board said: ${JSON.stringify(await call('boardView', { space: 'Trip', board: 'tasks' })).slice(0, 600)}; the page said: ${wrong.join(' | ') || 'nothing'}`);
  });
  if (board.lens?.problem) throw new Error(`the lens: ${board.lens.problem}`);
  passed('a board shows through its lens, folded on the screen', board.state!.columns.map((c) => c.name));
  const added = await call<{ view: Board }>('boardAction', { space: 'Trip', board: 'tasks', action: 'add', input: { title: 'Book the hut' } });
  if (added.error || added.result?.view.state?.columns[0].cards[0]?.title !== 'Book the hut') throw new Error(`adding a card: ${added.error ?? JSON.stringify(added.result).slice(0, 300)}`);
  await until('Lena reading the card', async () => (await lena.posts({ space: 'Trip', board: 'tasks' })).some((p) => p.title === 'Book the hut'), 60_000);
  passed('a card added on the phone is a post the other person reads');
  const base = await run<string>(`Promise.resolve(window.weave.lensBase(${JSON.stringify(board.lens!.release)}))`);
  const page = await fetch(base);
  const policy = page.headers.get('content-security-policy') ?? '';
  if (page.status !== 200 || !/^sandbox allow-scripts;.*connect-src 'none'/.test(policy) || !(await page.text()).includes('<main id="columns">')) throw new Error(`the lens's view at ${base}: ${page.status}, ${policy}`);
  if ((await fetch(`${base}app.js`)).status !== 200 || (await fetch(`${base}..%2Fboard.wasm`)).status !== 404) throw new Error("the lens's view serves the wrong files");
  passed("the lens's view is served on the phone, sandboxed, and nothing but its files", base.replace(/\/lens\/.*$/, '/lens/…'));

  // A large file (a video) reaches the screen's players by range, from the same port: asked for by the page itself,
  // as its policy and the port's answer let it.
  const film = Buffer.from(Array.from({ length: 300_000 }, (_, i) => (i * 7) & 255));
  const begun = await call<{ id: string }>('fileBegin', { size: film.length, type: 'video/mp4' });
  await call('fileAppend', { id: begun.result!.id, data: film.toString('base64') });
  const made = await call<{ ref: string; size: number }>('fileEnd', { id: begun.result!.id, name: 'film.mp4' });
  if (!made.result) throw new Error(`making a large file: ${made.error}`);
  const [fileRoot, fileKey] = made.result.ref.slice('wfile:'.length).split('.');
  const ranged = await run<{ status: number; range: string | null; bytes: number[] } | { error: string }>(
    `(async () => { const base = window.weave.fileBase(); if (!base) return { error: 'no fileBase' };
      try { const r = await fetch(base + ${JSON.stringify(`${fileRoot}?k=${fileKey}&s=${film.length}&t=video%2Fmp4`)}, { headers: { range: 'bytes=262140-262149' } });
        return { status: r.status, range: r.headers.get('content-range'), bytes: [...new Uint8Array(await r.arrayBuffer())] }; } catch (error) { return { error: String(error) }; } })()`,
  );
  if ('error' in ranged || ranged.status !== 206 || !Buffer.from(ranged.bytes).equals(film.subarray(262140, 262150))) throw new Error(`a large file by range on the screen: ${JSON.stringify(ranged)}`);
  passed("a large file is served to the screen's players by range", { status: ranged.status, bytes: ranged.bytes.length });

  // A weave: link tapped in another app: the phone hands it to the app (here the check says it, as the native side
  // would), and the screens go where it leads.
  const place = await call<{ id: string }>('createGroup', 'Linked');
  if (!place.result?.id) throw new Error(`a group to link to: ${JSON.stringify(place)}`);
  await run(`void window.dispatchEvent(new CustomEvent('weave-dev-link', { detail: ${JSON.stringify(`weave:group:${place.result.id}`)} }))`);
  await until('the screens following the link', async () => (await run<string>('location.hash')) === `#/g/${place.result!.id}`, 10_000).catch(async (error: Error) => {
    throw new Error(`${error.message}; the screens are at ${await run<string>('location.hash')}`);
  });
  passed('a link from another app opens its place', `#/g/…`);

  // A lens released on GitHub, as the photo book's is: its release names a file on GitHub and its fingerprint, no
  // blobs. A phone runs no fetcher that reaches GitHub, as a page doesn't: it gets the file as the blobs Lena's
  // computer kept when it fetched it (its mirror), carried along by the board's pin, and checks it against the
  // release. Published here as GitHub releases and her fetcher would have (the file never was on GitHub).
  const packed = packFolder(kanban);
  const { install: _install, ...plain } = packed.manifest;
  const kept = storeFiles(packed.files, (data) => void lena.blobs.put(data)).wasm!;
  const lensProject = await lena.createProject({ name: 'Lens' });
  const onGitHub = parseManifest({ ...plain, install: { tag: 'v1.0', source: { provider: 'github', ref: 'lena/kanban' }, assets: { wasm: { file: kept.file, sha256: kept.sha256, size: kept.size } } } });
  const release = await lena.publish({ kind: 'weave.app', body: onGitHub as unknown as Json, space: lensProject.id });
  await lena.publish({ kind: KIND_ARTIFACT_MIRROR, body: { release: release.id, platform: 'wasm', file: kept.file, size: kept.size, sha256: kept.sha256, parts: kept.parts } as unknown as Json, space: lensProject.id });
  await lena.setBoard({ project: 'Trip', name: 'photos', title: 'Photos' });
  await lena.setBoardLens({ space: 'Trip', board: 'photos', from: { project: 'Lens' }, mode: 'require' });
  const fromGitHub = await until('the board through the lens from GitHub', async () => {
    const seen = await call<Board>('boardView', { space: 'Trip', board: 'photos' });
    return seen.result?.state ? seen.result : undefined;
  }, 120_000).catch(async (error: Error) => {
    throw new Error(`${error.message}; the board said: ${JSON.stringify(await call('boardView', { space: 'Trip', board: 'photos' })).slice(0, 600)}; the page said: ${wrong.join(' | ') || 'nothing'}`);
  });
  if (fromGitHub.lens?.problem) throw new Error(`the lens from GitHub: ${fromGitHub.lens.problem}`);
  passed("a lens released on GitHub shows too: from the blobs the board's pin carries, checked against the release", fromGitHub.state!.columns.map((c) => c.name));

  // Weave's own services, which are in the app: the node finds them, and they run on the screen as the others do.
  // Unread counts what waits in a place: a message of Lena's to the phone's person, not opened yet.
  const mine = (await call<Array<{ name: string }>>('hintServices')).result?.map((s) => s.name) ?? [];
  if (!mine.includes('Unread') || !mine.includes('Spotlight')) throw new Error(`the node's own services: ${JSON.stringify(mine)}`);
  const climb = (await call<Array<{ id: string; name: string }>>('spaces')).result!.find((s) => s.name === 'Climb')!;
  await lena.say({ space: 'Climb', text: '@Phone who brings the chalk?' });
  const counted = await until('Unread counting it', async () => {
    const answers = (await call<Array<{ hints: unknown[] }>>('hints', { slot: 'place', subjects: [{ space: climb.id }] })).result ?? [];
    return answers[0]?.hints.length ? answers[0].hints : undefined;
  }, 60_000).catch(async (error: Error) => {
    throw new Error(`${error.message}; hints said: ${JSON.stringify(await call('hints', { slot: 'place', subjects: [{ space: climb.id }] })).slice(0, 500)}; the page said: ${wrong.join(' | ') || 'nothing'}; lines: ${(await run<string[]>('[...new Set(window.__lines.filter((l) => l.includes("hints:")))].slice(-14)')).join('\n')}`);
  });
  passed("Weave's own services are in the app: Unread counts what waits in a place", counted);

  if (shot) {
    const picture = (await send('Page.captureScreenshot', { format: 'png' })) as { data: string };
    writeFileSync(shot, Buffer.from(picture.data, 'base64'));
    passed('a picture of it', shot);
    // And of the screens a phone's own words are on, beside it: where the keys are.
    for (const [name, hash] of [['keys', '#/keys']] as const) {
      await run(`location.hash = ${JSON.stringify(hash)}`);
      await sleep(1500);
      writeFileSync(shot.replace(/\.png$/, `-${name}.png`), Buffer.from(((await send('Page.captureScreenshot', { format: 'png' })) as { data: string }).data, 'base64'));
    }
  }
  // Lena's own phone: linked with a link from her computer, as a browser is, without her words. What the computer
  // leaves for it waits at a storage node; the phone fetches it itself, and is her from then on.
  const handovers = linkHandovers(false);
  linkServer = createServer((req, res) => handovers(req, res, new URL(req.url ?? '/', 'http://here').pathname.slice('/link/'.length)));
  await new Promise<void>((done) => linkServer!.listen(0, '127.0.0.1', done));
  const linked = await lena.linkBrowser({ url: `http://127.0.0.1:${(linkServer.address() as AddressInfo).port}`, name: 'iPhone' });
  const SECOND = `http://127.0.0.1:${PORT + 1}`;
  secondServer = spawn(process.execPath, [join(here, 'dev-web.ts'), '--own', '--data', second, '--port', String(PORT + 1), '--bootstrap', `${testnet.bootstrap[0].host}:${testnet.bootstrap[0].port}`], { stdio: process.env.SERVER_LOG ? 'inherit' : 'ignore' });
  await until('the second phone', () => fetch(SECOND).then((r) => r.ok, () => false));
  await send('Page.navigate', { url: SECOND });
  await until('its bridge', () => run<boolean>('typeof window.weave === "object" && typeof window.weave.state === "function" && window.weave.ownPhone === true'));
  if (shot) {
    await sleep(1500);
    writeFileSync(shot.replace(/\.png$/, '-welcome.png'), Buffer.from(((await send('Page.captureScreenshot', { format: 'png' })) as { data: string }).data, 'base64'));
  }
  await run(`window.weave.restore(${JSON.stringify(`Here is the link: ${linked.link}`)})`);
  const hers = await run<{ home: string; hasIdentity: boolean }>('window.weave.state()');
  if (!hers.hasIdentity || hers.home !== 'Lena') throw new Error(`linked, the phone is ${JSON.stringify(hers)}`);
  const hersRead = await until("her group on her phone", async () => {
    const texts = await run<string[]>('window.weave.call("messages", "Climb").then((all) => (all.result ?? []).map((m) => m.text))');
    return texts.includes('the rope is in the van') ? texts.length : undefined;
  }, 60_000);
  await run('window.weave.call("say", { space: "Climb", text: "from my own phone" })');
  await until('her computer reading her phone', async () => (await lena.messages('Climb')).some((m) => m.text === 'from my own phone' && m.by.did === lena.identity.author), 60_000).catch(async (error: Error) => {
    // What each side knows of the other, for a run where it didn't arrive.
    const pick = (st: Record<string, unknown>) => ({ did: st.did, online: st.online, peers: st.peers, topics: (st.topics as unknown[] | undefined)?.length, logs: st.logs });
    const phone = await run<Record<string, unknown>>('window.weave.call("status").then((a) => a.result ?? a)');
    const there = await run<string[]>('window.weave.call("messages", "Climb").then((all) => (all.result ?? []).map((m) => m.text))');
    throw new Error(`${error.message}; the phone: ${JSON.stringify(pick(phone))}, its messages ${JSON.stringify(there)}; her computer: ${JSON.stringify(pick((await lena.status()) as unknown as Record<string, unknown>))}, its messages ${JSON.stringify((await lena.messages('Climb')).map((m) => m.text))}`);
  });
  const again2 = await run<{ error?: string }>(`window.weave.restore(${JSON.stringify(linked.link)}).then(() => ({}), (e) => ({ error: e.message }))`);
  if (!/account already/.test(again2.error ?? '')) throw new Error(`a second link answered ${JSON.stringify(again2)}`);
  passed("a phone linked from the person's computer is theirs: it reads their group and writes as them", { messages: hersRead });
  socket.close();
} catch (error) {
  failed = error;
} finally {
  browser.kill();
  server.kill();
  secondServer?.kill();
  linkServer?.close();
  await lena.close().catch(() => {});
  closeOpenStores();
  await testnet.destroy();
  await sleep(500);
  for (const dir of [data, profile, lenaDir, second, `${data}.device-key`, `${second}.device-key`]) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
if (failed) {
  console.error(failed);
  process.exit(1);
}
console.log('\nthe phone\'s own node carries the screens');
// The other person's node and its DHT may hold the process a while longer: nothing here is left to wait for.
process.exit(0);
