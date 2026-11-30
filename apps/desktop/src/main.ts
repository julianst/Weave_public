import { existsSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, nativeImage, nativeTheme, protocol, screen, shell, Tray } from 'electron';
import { errorToWire, rangeOf, rangeStream } from '@weave/core';
import { lensCsp, machinePolicy, resolveHome, type Backend } from '@weave/node/client';
import { newSession, openSession, pasteBack, rememberFront, showSession, startPasteHelper, watchFront, type Delivered, type Front } from './claudeapp.ts';
import { hasCommand, macMenu } from './command.ts';
import { createIdentity, enrollIdentity, ensureDaemon, hasIdentity, restartDaemon, restoreIdentity, stopOwnDaemon, type RunningDaemon } from './daemon.ts';
import { RENDERER_METHODS, type RendererMethod } from './methods.ts';
import { loadOverlay, overlayOpens, saveOverlay } from './overlay.ts';
import { Updater } from './update.ts';
import type { UpdateAction } from './updatestate.ts';
import { loadLanguage, setLanguage, t } from './texts.ts';

// --home <dir>         Weave home to open (default: $WEAVE_HOME or ~/.weave)
// --route <hash>       start on a view, e.g. "#/groups"
// --screenshot <file>  render, save a PNG of the window and quit (for checks)
// weave:post:…         open at that post (how the OS hands over a clicked link)
// weave:project:…      open that project (also weave:group:…, weave:community:…)
const { values } = parseArgs({
  args: process.argv.slice(app.isPackaged ? 1 : 2),
  strict: false,
  options: { home: { type: 'string' }, route: { type: 'string' }, screenshot: { type: 'string' } },
});
// Relative paths are relative to where `npm run` was called, not to apps/desktop.
const homeArg = values.home as string | undefined;
const home = resolveHome(homeArg && resolve(process.env.INIT_CWD ?? process.cwd(), homeArg));
loadLanguage(home);

let daemon: RunningDaemon | undefined;
/** Why the daemon couldn't be started or reached, for the window to say. */
let connectError: string | undefined;
let window: BrowserWindow | undefined;
let watching = new AbortController();
let quitting = false;

// New versions (update.ts): the daemon gets and checks them, this installs them on Restart to update.
const updater = new Updater(
  home,
  () => daemon?.client,
  () => (daemon ? stopOwnDaemon(daemon) : Promise.resolve()),
  (view) => window?.webContents.send('weave:update', view),
);
ipcMain.handle('weave:update', () => updater.view);
ipcMain.handle('weave:update-action', async (_event, action: UpdateAction) => {
  // Restart to update quits for real: the window closes instead of hiding to the tray.
  if (action === 'restart' && updater.view.state === 'ready') quitting = true;
  await updater.act(action);
});
ipcMain.handle('weave:update-auto', (_event, on: boolean) => updater.setAuto(on === true));

// weave:post:… and weave:project:… (group, community) links: the OS starts the app with one (registered by the installer,
// see `protocols` in package.ts), or hands it to the app that's already open. A company's enrollment link
// (weave:enroll:…, clicked in its invitation) is longer: it carries the company and its sign-in.
const LINK = /^weave:[a-z]+:[A-Za-z0-9_-]{1,6000}$/;
const linkIn = (argv: string[]) => argv.find((arg) => LINK.test(arg));
let pendingLink = linkIn(process.argv);
let loaded = false;

function openLink(link: string): void {
  pendingLink = link;
  if (!window || !loaded) return; // sent once the window has loaded
  pendingLink = undefined;
  showWindow();
  window.webContents.send('weave:link', link);
}

// One window for your own Weave home, so a clicked link reaches it. Windows on
// other homes (--home, for testing with several people) stay separate.
const primary = homeArg || process.env.WEAVE_HOME || values.screenshot ? true : app.requestSingleInstanceLock();
if (!primary) app.quit();
app.on('second-instance', (_event, argv) => {
  const link = linkIn(argv);
  if (link) openLink(link);
  else showWindow();
});
// macOS hands links over as an event, also before the app is ready.
app.on('open-url', (event, url) => {
  event.preventDefault();
  if (LINK.test(url)) openLink(url);
});

async function connect(restart = false): Promise<void> {
  watching.abort();
  watching = new AbortController();
  const signal = watching.signal;
  try {
    daemon = await (restart ? restartDaemon : ensureDaemon)(home, app.getVersion());
    connectError = undefined;
  } catch (error) {
    connectError = (error as Error).message;
    throw error;
  }
  daemon.client
    .watch((item) => {
      window?.webContents.send('weave:event', item);
      mentions?.webContents.send('weave:event', item);
      // An agent pointed to a post: the panel comes up beside the work.
      if (item.kind === 'weave.mention') showMentions(false);
    }, signal)
    .catch((error: Error) => console.error('weave: event stream ended:', error.message))
    .finally(() => {
      // The daemon went away (restarted, crashed): find or start it again, and tell the window to refresh.
      if (signal.aborted || quitting) return;
      setTimeout(
        () =>
          void connect().then(() => {
            window?.webContents.send('weave:event', null);
            mentions?.webContents.send('weave:event', null);
          }, () => {}),
        1000,
      );
    });
}

/** The daemon can't be reached: it was restarted on another port, or stopped. */
const unreachable = (error: unknown) => /ECONNREFUSED|ECONNRESET|socket hang up/.test(String((error as Error)?.message ?? error) + String((error as { code?: string })?.code ?? ''));

ipcMain.handle('weave:state', () => {
  // A company's device management may name its enrollment link, or allow only company accounts here.
  const managed = machinePolicy();
  return { home: home.dir, hasIdentity: hasIdentity(home), connected: daemon !== undefined, ...(connectError && !daemon ? { error: connectError } : {}), ...(managed.enroll ? { enrollLink: managed.enroll } : {}), ...(managed.companyOnly ? { companyOnly: true } : {}) };
});

// The window's Try again (and Restart, for a daemon that holds the home but doesn't answer).
ipcMain.handle('weave:reconnect', async (_event, restart: boolean) => {
  try {
    await connect(restart === true);
  } catch {
    // connectError says why; the window shows it.
  }
});

ipcMain.handle('weave:enroll', async (_event, link: string) => {
  if (hasIdentity(home)) throw new Error('this computer already has an identity');
  const who = await enrollIdentity(home, link);
  if (!daemon) await connect();
  return who;
});

ipcMain.handle('weave:init', async (_event, name: string) => {
  const words = hasIdentity(home) ? undefined : await createIdentity(home, name);
  if (!daemon) await connect();
  return words;
});

ipcMain.handle('weave:restore', async (_event, words: string, backup?: string) => {
  if (hasIdentity(home)) throw new Error('this computer already has an identity');
  await restoreIdentity(home, words, typeof backup === 'string' && backup.trim() ? backup.trim() : undefined);
  if (!daemon) await connect();
});

// Answered as {result} or {error, name?, values?}, never thrown: a thrown error reaches the renderer as
// "Error invoking remote method…" without its name, and the renderer shows a named error in its language (bridge.ts).
ipcMain.handle('weave:call', async (_event, method: RendererMethod, args: unknown[]) => {
  if (!RENDERER_METHODS.includes(method)) return { error: `not allowed: ${method}` };
  if (!daemon) return { error: 'not connected to a Weave daemon' };
  const run = () => (daemon!.client[method] as (...a: unknown[]) => Promise<unknown>).apply(daemon!.client, args) as ReturnType<Backend[RendererMethod]>;
  try {
    return { result: await run() };
  } catch (error) {
    if (!unreachable(error)) return errorToWire(error);
    try {
      await connect();
      return { result: await run() };
    } catch (again) {
      return errorToWire(again);
    }
  }
});

/** Bring the window back (from the tray, minimized or behind others): a notification was clicked. */
function showWindow(): void {
  // While quitting the window is already gone, and a second start or a link may still come in.
  if (!window || window.isDestroyed()) return;
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

ipcMain.handle('weave:show', () => showWindow());

// A token for one of your agents on a machine (Sessions, "Connect a machine"): never through weave:call, and only
// after the person says yes in a dialog of this app's own, so a page or script in the window can't mint one quietly.
ipcMain.handle('weave:connect-agent', async (_event, input: { agent?: unknown; machine?: unknown }) => {
  const agent = typeof input?.agent === 'string' ? input.agent : '';
  const machine = typeof input?.machine === 'string' ? input.machine.trim().slice(0, 80) : '';
  if (!agent || !machine) return { error: 'name the agent and the machine' };
  if (!daemon) return { error: 'not connected to a Weave daemon' };
  const answer = await dialog.showMessageBox({
    type: 'question',
    buttons: [t('connect.agent.yes'), t('connect.agent.no')],
    defaultId: 1,
    cancelId: 1,
    message: t('connect.agent.ask', { agent, machine }),
    detail: t('connect.agent.detail'),
  });
  if (answer.response !== 0) return { cancelled: true };
  try {
    return { result: await daemon.client.agentToken({ name: agent, machine }) };
  } catch (error) {
    return errorToWire(error);
  }
});

let mentions: BrowserWindow | undefined;
/** The panel is open as far as you're concerned (until you close it), though hidden while another app is in front. */
let mentionsWanted = false;
/** Whether the panel comes up by itself on this device (overlay.ts). */
let overlay = loadOverlay(home.dir);
/** The app in front, where Weave can tell (Windows); undefined elsewhere. */
let front: Front | undefined;
let stopWatchingFront: (() => void) | undefined;

/** The panel belongs beside the Claude app: it hides when you go to another app, and comes back with Claude. */
function frontChanged(now: Front): void {
  front = now;
  if (!mentions || mentions.isDestroyed()) return;
  if (now === 'claude' && mentionsWanted && !mentions.isVisible()) mentions.showInactive();
  else if (now === 'other' && mentions.isVisible()) mentions.hide();
}

/**
 * The Mentions panel: a small window that stays on top beside your work (Claude
 * Code), with the posts agents point to. Opened by hand (focus) it comes now.
 * By itself, without taking the focus, when a session or a mention comes up:
 * the first time on this device with its introduction, after that only while
 * Show the overlay is on (Sessions page), and only beside the Claude app (or
 * Weave): with another app in front it waits until you're back in Claude.
 * Closing it only hides it, until it's opened again.
 */
function showMentions(focus = true): void {
  if (!overlayOpens(overlay, focus)) return;
  const intro = !overlay.introduced;
  if (intro) saveOverlay(home.dir, (overlay = { ...overlay, introduced: true }));
  mentionsWanted = true;
  stopWatchingFront ??= watchFront(frontChanged);
  // Opened by you: now. By itself: only where it belongs.
  const now = focus || front !== 'other';
  if (mentions) {
    if (focus) mentions.show();
    else if (now && !mentions.isVisible()) mentions.showInactive();
    return;
  }
  const area = screen.getPrimaryDisplay().workArea;
  const panel = new BrowserWindow({
    width: 380,
    height: 600,
    x: area.x + area.width - 380 - 16,
    y: area.y + 16,
    minWidth: 300,
    minHeight: 240,
    title: t('main.mentions.title'),
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    show: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0c111d' : '#f4f5f7',
    webPreferences: { preload: join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  mentions = panel;
  panel.setAlwaysOnTop(true, 'floating');
  panel.on('close', (event) => {
    if (quitting) return;
    event.preventDefault();
    mentionsWanted = false;
    panel.hide();
  });
  panel.on('closed', () => (mentions = undefined));
  // Links open in the browser, never inside the panel.
  panel.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  panel.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith('file:')) return;
    event.preventDefault();
    if (/^https?:\/\//.test(url)) void shell.openExternal(url);
  });
  panel.once('ready-to-show', () => (focus ? panel.show() : now && panel.showInactive()));
  void panel.loadFile(join(__dirname, 'renderer', 'index.html'), { hash: intro ? '/overlay?intro=1' : '/overlay' });
}

ipcMain.handle('weave:mentions', (_event, action: string) => {
  if (action !== 'hide') return showMentions();
  mentionsWanted = false;
  mentions?.hide();
});

/** Show the overlay (Sessions page): on, it comes up now and whenever a session or a mention does; off, it goes. */
ipcMain.handle('weave:overlay', (_event, on?: unknown) => {
  if (typeof on === 'boolean' && on !== overlay.on) {
    saveOverlay(home.dir, (overlay = { introduced: true, on }));
    if (on) showMentions();
    else {
      mentionsWanted = false;
      mentions?.hide();
    }
  }
  return overlay.on;
});

/**
 * Ctrl+click on a work item: the Claude app comes to the item's latest session
 * with the item and its starting prompt in the text box (it goes on top of that
 * session's stack), or to a new session in a folder known for its project
 * (asked once). The side panel shows that session. Nothing is sent.
 */
ipcMain.handle('weave:work-on', async (_event, post: string, choice?: { session?: { provider?: unknown; id?: unknown }; new?: unknown }): Promise<{ how: 'session' | 'new' | 'cancelled'; delivered?: Delivered; where?: string }> => {
  if (typeof post !== 'string' || !daemon) throw new Error('not connected to Weave');
  const client = daemon.client;
  // A worker you picked (it must take the item), a new session, or where the item was last.
  const picked = typeof choice?.session?.id === 'string' ? { provider: typeof choice.session.provider === 'string' ? choice.session.provider : 'claude-code', id: choice.session.id } : undefined;
  if (picked) await client.assign({ post, session: picked });
  const target = await client.workTarget({ post, ...(picked ? { session: picked } : {}) });
  const session = choice?.new === true ? undefined : target.session;
  if (picked && !session?.host) throw new Error("Weave hasn't seen that session in the Claude app yet: open it there once, with Follow Claude Code on");
  if (session?.provider === 'claude-code' && session.host) {
    await client.workOn({ session: { provider: session.provider, id: session.id, host: session.host, ...(session.folder ? { folder: session.folder } : {}) }, post: target.post.id });
    showMentions(false);
    mentions?.webContents.send('weave:panel-session', session.id);
    return { how: 'session', delivered: await openSession(session.host, target.text), where: session.title ?? session.id };
  }
  let folder = target.folders[0];
  if (!folder) {
    const where = target.post.space ? `${t(`word.${target.post.space.kind === 'direct' ? 'chat' : target.post.space.kind}`)} ${target.post.space.name}` : t('main.this.post');
    const options = { title: t('main.folder.for', { where }), properties: ['openDirectory' as const, 'createDirectory' as const] };
    const picked = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options);
    if (picked.canceled || !picked.filePaths[0]) return { how: 'cancelled' };
    folder = picked.filePaths[0];
    if (target.post.space) await client.rememberFolder({ space: target.post.space.id, folder });
  }
  // Weave gives the new session its item as soon as the Claude app says which session it is.
  await client.expectSession({ post: target.post.id, folder });
  return { how: 'new', delivered: await newSession(folder, target.text), where: folder };
});

let picker: BrowserWindow | undefined;

/**
 * The address book picker's shortcuts, each opening it on its tab (on macOS ⌘F1…); WEAVE_PICKER_SHORTCUT=off
 * for none. Posts are a Tab away: Ctrl+F4 closes the document in too many apps to take it.
 */
type PickerTab = 'all' | 'people' | 'projects' | 'posts';
const PICKER_SHORTCUTS: Array<[string, PickerTab]> =
  process.env.WEAVE_PICKER_SHORTCUT === 'off'
    ? []
    : [
        ['CommandOrControl+F1', 'all'],
        ['CommandOrControl+F2', 'people'],
        ['CommandOrControl+F3', 'projects'],
      ];

/**
 * The address book picker: from anywhere (typing in the Claude app, say), the
 * shortcut brings up a search over people, projects and posts. Enter pastes a
 * link to the pick where you were typing, so it names exactly that person or
 * post. Losing the focus or Escape puts it away.
 */
/** Puts the "Pasted" / "Copied to clipboard" note away; a new search cancels it. */
let pickerNote: ReturnType<typeof setTimeout> | undefined;

async function showPicker(tab: PickerTab = 'all'): Promise<void> {
  clearTimeout(pickerNote);
  if (picker?.isVisible()) {
    picker.webContents.send('weave:picker-open', tab);
    return void picker.focus();
  }
  await rememberFront(); // before the picker takes the focus
  if (picker) {
    picker.webContents.send('weave:picker-open', tab);
    const at = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    picker.setPosition(Math.round(at.x + (at.width - picker.getSize()[0]) / 2), Math.round(at.y + at.height / 5));
    picker.show();
    picker.focus();
    return;
  }
  const at = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const width = 560;
  const box = new BrowserWindow({
    width,
    height: 44,
    useContentSize: true,
    x: Math.round(at.x + (at.width - width) / 2),
    y: Math.round(at.y + at.height / 5),
    title: t('main.addressbook.title'),
    thickFrame: false,
    frame: false,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    show: false,
    // Transparent, so the panel's rounded corners show what's behind them.
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    webPreferences: { preload: join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  picker = box;
  box.setAlwaysOnTop(true, 'floating');
  box.on('blur', () => box.hide());
  box.on('close', (event) => {
    if (quitting) return;
    event.preventDefault();
    box.hide();
  });
  box.on('closed', () => (picker = undefined));
  box.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  box.webContents.on('will-navigate', (event, url) => url.startsWith('file:') || event.preventDefault());
  box.once('ready-to-show', () => {
    box.show();
    box.focus();
  });
  void box.loadFile(join(__dirname, 'renderer', 'index.html'), { hash: `/picker?tab=${tab}` });
}

/** A pick: the picker goes away and the link is pasted where you were (or left on the clipboard). */
ipcMain.handle('weave:pick', async (_event, text: string): Promise<'pasted' | 'clipboard'> => {
  if (typeof text !== 'string' || !text || text.length > 4000) throw new Error('nothing to paste');
  picker?.hide();
  if (process.platform === 'darwin') app.hide(); // the app you were in comes back to the front
  const delivered = await pasteBack(text);
  // A moment's note where the bar was, without taking the focus back.
  if (picker) {
    picker.webContents.send('weave:picker-done', delivered);
    picker.showInactive();
    clearTimeout(pickerNote);
    pickerNote = setTimeout(() => picker?.hide(), 1400);
  }
  return delivered;
});

ipcMain.handle('weave:picker', () => picker?.hide());

/** The picker is a search bar that grows with its results: its page says how tall it is. */
ipcMain.handle('weave:picker-fit', (_event, height: number) => {
  if (!picker || typeof height !== 'number' || !Number.isFinite(height)) return;
  const [width] = picker.getContentSize();
  picker.setContentSize(width, Math.max(32, Math.min(Math.round(height), 480)));
});

/** From the sessions pane: bring a session to the front in the Claude app. */
ipcMain.handle('weave:show-session', (_event, host: string) => showSession(String(host)));

/** The panel's links open in the main window: Weave comes to the front there. */
ipcMain.handle('weave:route', (_event, hash: string) => {
  if (typeof hash !== 'string' || !hash.startsWith('#/') || hash.length > 2000) return;
  showWindow();
  window?.webContents.send('weave:route', hash);
});

/** The buttons of the app's own title bar. Close hides to the tray like the system's close would. */
ipcMain.handle('weave:window', (_event, action: string) => {
  if (!window) return;
  if (action === 'minimize') window.minimize();
  else if (action === 'maximize') window.isMaximized() ? window.unmaximize() : window.maximize();
  else if (action === 'close') window.close();
  return { maximized: window.isMaximized(), focused: window.isFocused() };
});

/** Something needs the person: flash the taskbar button until they look, unless they already are. */
ipcMain.handle('weave:attention', () => {
  if (window && !window.isFocused()) window.flashFrame(true);
});

// Notifications on Windows carry the app's name only with an app user model id. The taskbar shows the icon of
// whichever shortcut has that id: a development run (electron.exe) gets its own, so a shortcut to it never lends
// the installed Weave Electron's icon.
if (process.platform === 'win32') app.setAppUserModelId(app.isPackaged ? 'org.weave.desktop' : 'org.weave.desktop.dev');

let tray: Tray | undefined;

/** A tray icon, so closing the window keeps Weave running (and notifying) in the background. */
function createTray(): void {
  const icon = nativeImage.createFromPath(join(__dirname, 'icon.png'));
  if (icon.isEmpty()) return; // no icon, no tray: closing the window quits as before
  tray = new Tray(icon.resize({ width: 16, height: 16 }));
  tray.setToolTip('Weave');
  tray.setContextMenu(trayMenu());
  tray.on('click', showWindow);
}

/** The tray's menu, in the language of the moment. */
const trayMenu = () =>
  Menu.buildFromTemplate([
    { label: t('tray.open'), click: showWindow },
    { label: t('tray.mentions'), click: () => showMentions() },
    { label: t('tray.addressbook'), ...(PICKER_SHORTCUTS[0] ? { accelerator: PICKER_SHORTCUTS[0][0] } : {}), click: () => void showPicker() },
    { type: 'separator' },
    { label: t('tray.quit'), click: () => app.quit() },
  ]);

// The window changed the language: menus and titles follow.
ipcMain.handle('weave:language', (_event, setting: unknown) => {
  if (!setLanguage(setting)) return;
  tray?.setContextMenu(trayMenu());
  if (process.platform === 'darwin' && hasCommand()) Menu.setApplicationMenu(Menu.buildFromTemplate(macMenu()));
  mentions?.setTitle(t('main.mentions.title'));
});

/** A folder on this computer, picked by the person (for a project app's local copy). */
// A new Claude Code session from the Sessions page: it gets its job and projects once the Claude app says which session it is.
ipcMain.handle('weave:new-session', async (_event, input: { folder?: unknown; role?: unknown; projects?: unknown; text?: unknown }): Promise<Delivered> => {
  if (!daemon) throw new Error('not connected to Weave');
  const folder = typeof input?.folder === 'string' ? input.folder.trim() : '';
  if (!folder) throw new Error('say which folder the session works in');
  const role = input.role === 'driver' || input.role === 'worker' ? input.role : undefined;
  const projects = Array.isArray(input.projects) ? input.projects.filter((p): p is string => typeof p === 'string') : [];
  if (role) await daemon.client.expectSession({ folder, role, projects });
  for (const space of projects) await daemon.client.rememberFolder({ space, folder });
  return newSession(folder, typeof input.text === 'string' ? input.text.trim() : '');
});

ipcMain.handle('weave:pick-folder', async (_event, title: string) => {
  const options = { title: String(title ?? t('main.choose.folder')).slice(0, 80), properties: ['openDirectory' as const] };
  const result = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options);
  return result.canceled ? undefined : result.filePaths[0];
});

// A backup file to restore from (onboarding): the person picks it; only its path leaves this dialog.
ipcMain.handle('weave:pick-file', async (_event, title: string) => {
  const options = { title: String(title ?? '').slice(0, 80), properties: ['openFile' as const], filters: [{ name: 'Weave backup', extensions: ['weavebackup'] }] };
  const result = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options);
  return result.canceled ? undefined : result.filePaths[0];
});

// A file Weave got for the person (an artifact's), shown in its folder: only those, in the home's files folder.
ipcMain.handle('weave:reveal', (_event, path: string) => {
  const files = join(home.dir, 'files');
  const target = resolve(String(path ?? ''));
  if (target.startsWith(files + sep) && existsSync(target)) shell.showItemInFolder(target);
});

/** Only the apps rooms share: the host's own port, or a room tunnel on this computer. */
const APP_ADDRESS = /^http:\/\/(localhost|[a-z0-9-]+\.weave\.localhost):\d+\//;

/** A shared app in its own window: no address bar, its own storage, and a question before it uses the microphone or camera. */
ipcMain.handle('weave:open-app', (_event, url: string, title: string) => {
  if (typeof url !== 'string' || !APP_ADDRESS.test(url)) throw new Error('not an app address');
  const name = String(title ?? 'App').slice(0, 80);
  const appWindow = new BrowserWindow({
    width: 1100,
    height: 760,
    title: name,
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, partition: `persist:app-${new URL(url).hostname}` },
  });
  const session = appWindow.webContents.session;
  session.setPermissionRequestHandler((_contents, permission, callback) => {
    if (permission !== 'media') return callback(false);
    void dialog
      .showMessageBox(appWindow, { type: 'question', buttons: ['Allow', 'Deny'], defaultId: 0, cancelId: 1, message: `${name} wants to use your microphone or camera.` })
      .then(({ response }) => callback(response === 0));
  });
  appWindow.webContents.setWindowOpenHandler(({ url: target }) => {
    if (/^https?:\/\//.test(target)) void shell.openExternal(target);
    return { action: 'deny' };
  });
  appWindow.on('page-title-updated', (event) => event.preventDefault()); // keep "App · Room" as the title
  // Electron shows a blank page when a load fails (the host's app stopped, the tunnel dropped): say so, and retry.
  appWindow.webContents.on('did-fail-load', (_event, code, description, failedUrl, isMainFrame) => {
    if (!isMainFrame || code === -3 || !APP_ADDRESS.test(failedUrl)) return; // -3: a load that was replaced
    void appWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(appErrorPage(name, failedUrl, description))}`);
  });
  void appWindow.loadURL(url);
});

/** What an app window shows when its app can't be reached; it tries again by itself every few seconds. */
function appErrorPage(name: string, url: string, reason: string): string {
  const html = (text: string) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  return `<!doctype html><meta charset="utf-8"><title>${html(name)}</title>
<style>body{font:15px system-ui,sans-serif;background:#0d0e12;color:#e6e6e6;display:grid;place-items:center;height:100vh;margin:0;text-align:center}
p{max-width:28em;line-height:1.5}small{color:#8a8f98}button{font:inherit;padding:.5em 1.4em;margin-top:.5em;cursor:pointer}</style>
<div><h2>Can't reach ${html(name)}</h2>
<p>The app may not be running on the host's computer yet, or the connection to the host dropped. Weave tries again every few seconds.</p>
<button id="retry">Try again</button><p><small>${html(reason)}</small></p></div>
<script>const go=()=>location.replace(${JSON.stringify(url).replace(/</g, '\\u003c')});document.getElementById('retry').onclick=go;setTimeout(go,4000);</script>`;
}

async function createWindow(): Promise<void> {
  window = new BrowserWindow({
    width: 1240,
    height: 820,
    minWidth: 760,
    minHeight: 520,
    // The Clean look's canvas, light or dark like the system, so the window doesn't flash while it loads.
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0c111d' : '#f4f5f7',
    title: 'Weave',
    // Weave's icon on the window itself, also where the executable has Electron's (a development run, Linux).
    ...(process.platform !== 'darwin' ? { icon: join(__dirname, 'icon.png') } : {}),
    show: !values.screenshot,
    autoHideMenuBar: true,
    // The app draws its own title bar (with working buttons); macOS keeps its traffic lights over it.
    ...(process.platform === 'darwin' ? { titleBarStyle: 'hidden' as const, trafficLightPosition: { x: 10, y: 8 } } : { frame: false }),
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  window.on('focus', () => window?.flashFrame(false));
  // The title bar shows Maximize or Restore, and dims when the window isn't active.
  const state = () => window?.webContents.send('weave:window-state', { maximized: !!window?.isMaximized(), focused: !!window?.isFocused() });
  for (const change of ['maximize', 'unmaximize', 'focus', 'blur', 'enter-full-screen', 'leave-full-screen'] as const) window.on(change as 'maximize', state);
  // With a tray icon, closing only hides the window: Weave keeps running and notifying. Quit from the tray.
  window.on('close', (event) => {
    if (tray && !quitting) {
      event.preventDefault();
      window?.hide();
    }
  });
  window.on('closed', () => {
    window = undefined;
    loaded = false;
  });
  if (!values.screenshot) createTray();
  // Links in messages open in the system browser, never inside the app; Weave links open here.
  // The one non-web link the app itself makes: a Store build's updates, in the Microsoft Store.
  const STORE_UPDATES = 'ms-windows-store://downloadsandupdates';
  const external = (url: string) =>
    LINK.test(url) ? openLink(url) : /^https?:\/\//.test(url) ? void shell.openExternal(url) : url === STORE_UPDATES && process.windowsStore && void shell.openExternal(url);
  window.webContents.setWindowOpenHandler(({ url }) => {
    external(url);
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file:')) {
      event.preventDefault();
      external(url);
    }
  });
  window.webContents.on('did-finish-load', () => {
    loaded = true;
    if (pendingLink) openLink(pendingLink);
  });
  await window.loadFile(join(__dirname, 'renderer', 'index.html'), { hash: ((values.route as string | undefined) ?? '').replace(/^#/, '') });

  if (values.screenshot) {
    await new Promise((resolve) => setTimeout(resolve, 2500));
    const image = await window.webContents.capturePage();
    writeFileSync(values.screenshot as string, image.toPNG());
    app.quit();
  }
}

/**
 * Boards' client services' views: weave-lens://lens/<release>/<file>, each file from the node (lensFile), shown
 * sandboxed in the board view's frame (lensCsp: no network, or the hosts its member allowed). Standard, so a view's relative addresses resolve.
 */
protocol.registerSchemesAsPrivileged([
  { scheme: 'weave-lens', privileges: { standard: true, secure: true } },
  // Large files (blob v2) for the players: streamed, by range, so a video seeks without being here whole.
  { scheme: 'weave-file', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true } },
]);

/** A player's range is read from the node so many bytes at a time, as it plays. */
const FILE_PIECE = 1024 * 1024;

/**
 * A large file for a player: weave-file://f/<root>?k=<key>&s=<size>&t=<type>, by the Range it asks for (206), from the
 * node (fileRange, which fetches the chunks from peers as needed). The key stays in this app: the address is only
 * ever shown to the renderer's own players.
 */
async function fileResponse(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const root = url.pathname.split('/')[1] ?? '';
  const key = url.searchParams.get('k') ?? '';
  const size = Number(url.searchParams.get('s'));
  const type = url.searchParams.get('t') ?? 'application/octet-stream';
  if (request.method !== 'GET' || !daemon || !/^[A-Za-z0-9_-]{43}$/.test(root) || !/^[A-Za-z0-9_-]{43}$/.test(key) || !Number.isSafeInteger(size) || size < 0) return new Response('Not here', { status: 404 });
  const range = rangeOf(request.headers.get('range'), size, size);
  if (!range) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } });
  const client = daemon.client;
  try {
    // All of what it asked for, read a piece at a time as the player takes it.
    const body = await rangeStream(async (from, to) => new Uint8Array(Buffer.from((await client.fileRange({ ref: `wfile:${root}.${key}`, size, from, to })).data, 'base64')), range.from, range.to, FILE_PIECE);
    return new Response(body, {
      status: 206,
      headers: { 'content-type': type, 'content-range': `bytes ${range.from}-${range.to}/${size}`, 'content-length': String(range.to - range.from + 1), 'accept-ranges': 'bytes', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
    });
  } catch (error) {
    return new Response((error as Error).message, { status: 504, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  }
}

async function lensResponse(request: Request): Promise<Response> {
  const [, release, ...path] = new URL(request.url).pathname.split('/').map(decodeURIComponent);
  if (request.method !== 'GET' || !daemon || !release) return new Response('Not here', { status: 404 });
  try {
    const file = await daemon.client.lensFile({ release, path: path.join('/') });
    return new Response(Buffer.from(file.data, 'base64'), { headers: { 'content-type': file.type, 'content-security-policy': lensCsp(file.net), 'x-content-type-options': 'nosniff', 'cache-control': 'no-cache' } });
  } catch (error) {
    return new Response((error as Error).message, { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  }
}

app.whenReady().then(async () => {
  if (!primary) return;
  protocol.handle('weave-lens', lensResponse);
  protocol.handle('weave-file', fileResponse);
  // macOS: the app menu offers to install the `weave` command (Windows' installer puts it on the PATH).
  if (process.platform === 'darwin' && hasCommand()) Menu.setApplicationMenu(Menu.buildFromTemplate(macMenu()));
  // The installer registers the installed app; a development build leaves the link handler alone.
  if (app.isPackaged && !app.isDefaultProtocolClient('weave')) app.setAsDefaultProtocolClient('weave');
  if (hasIdentity(home)) {
    try {
      await connect();
    } catch (error) {
      console.error('weave:', (error as Error).message);
    }
  }
  await createWindow();
  if (!values.screenshot) updater.start();
  for (const [shortcut, tab] of PICKER_SHORTCUTS) {
    if (globalShortcut.register(shortcut, () => void showPicker(tab))) startPasteHelper();
    else console.error(`weave: ${shortcut} is taken by another app, so the address book can't use it`);
  }
});

app.on('window-all-closed', () => app.quit());

// Quitting (tray, menu, OS shutdown) closes the window for real.
app.on('before-quit', () => {
  quitting = true;
});

// The daemon this app started stops properly first (closing the node), then the app quits for real.
let daemonStopped = false;
app.on('will-quit', (event) => {
  quitting = true;
  globalShortcut.unregisterAll();
  stopWatchingFront?.();
  watching.abort();
  updater.stop();
  if (daemonStopped || !daemon?.child || daemon.child.exitCode !== null) return;
  event.preventDefault();
  daemonStopped = true;
  void stopOwnDaemon(daemon).finally(() => app.quit());
});
