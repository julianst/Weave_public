// Builds the phone app's web side and its worker:
//   dist/web     the screen: the desktop's renderer with the phone's bridge (Capacitor's webDir)
//   dist/web/worklet.<platform>.bundle   the worker, packed for Bare with its native addons linked
//   plugin/<platform>/addons            those addons, built for the phone (bare-link)
// `--test` packs only dist/worklet/test.cjs, the worker for plain Bare on this computer (tests).
// `--web` builds the screens and that test worker, for the browser preview (dev-web.ts).
// `--own` builds all of it with a node of the phone's own in the worker (build-node.ts), and screens that start as a computer's.

import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { build } from 'esbuild';
import { buildOwnWorker } from './build-node.ts';
import { fetchBareKit } from './fetch-bare-kit.ts';

const test = process.argv.includes('--test');
const web = process.argv.includes('--web');
// The phone's own node in the worker (worklet/own.ts, packed by build-node.ts), in place of the one that uses a computer's.
const own = process.argv.includes('--own');
// bare-pack and bare-link are Node scripts: run them with this Node, the same on every system.
const require = createRequire(import.meta.url);
const run = (name: string, args: string[]) => execFileSync(process.execPath, [join(dirname(require.resolve(name)), 'bin.js'), ...args], { stdio: 'inherit' });

// The worker: our code bundled, its Bare modules (hyperdht and its addons) left for bare-pack.
const worker = (entry: string, out: string) =>
  build({
    entryPoints: [entry],
    outfile: out,
    bundle: true,
    platform: 'neutral',
    format: 'cjs',
    target: 'es2022',
    mainFields: ['module', 'main'],
    external: ['hyperdht', 'bare-*'],
  });

if (test) {
  await worker('worklet/test.ts', 'dist/worklet/test.cjs');
  console.log('test worker built');
  process.exit(0);
}

// The screens are the desktop's, so the phone shows Weave's version (the repository's), not this package's.
const version = (JSON.parse(readFileSync('../../package.json', 'utf8')) as { version: string }).version;
mkdirSync('dist/web', { recursive: true });
// Weave's own services a screen can run, transpiled into the app as Weave Web has them (its build.ts): the worker's
// node is told which (shipped-web.json, built into it). They come from packages/shipped/dist, built before this.
let shipped = '{}';
if (own) {
  const { buildServices } = (await import('../web/build.ts')) as { buildServices(dist: string): Promise<string[]> };
  console.log('services in the app:', (await buildServices('dist/web')).join(', ') || 'none (packages/shipped is not built)');
  shipped = readFileSync('dist/web/shipped-web.json', 'utf8');
}
await Promise.all([
  own ? buildOwnWorker({ shipped }) : worker('worklet/main.ts', 'dist/worklet/main.cjs'),
  build({
    entryPoints: ['src/main.ts'],
    outfile: 'dist/web/app.js',
    bundle: true,
    platform: 'browser',
    format: 'esm',
    target: ['chrome120', 'safari17'],
    jsx: 'automatic',
    minify: true,
    sourcemap: true,
    define: { 'process.env.NODE_ENV': '"production"', WEAVE_VERSION: JSON.stringify(version), WEAVE_OWN_NODE: String(own) },
    loader: { '.svg': 'text', '.png': 'dataurl' },
  }),
  build({
    entryPoints: ['../desktop/src/renderer/styles.css'],
    outfile: 'dist/web/styles.css',
    bundle: true,
    minify: true,
    loader: { '.woff': 'dataurl', '.woff2': 'dataurl' },
  }),
]);
// With a node of its own, components run in the screen's Workers (below): where a WebView holds a Worker to its page's
// policy, the page allows them WebAssembly and their glue, imported from a blob: address, as Weave Web's page does.
const page = readFileSync('../desktop/src/renderer/index.html', 'utf8');
const SCRIPTS = "script-src 'self';";
if (!page.includes(SCRIPTS)) throw new Error("the screens' page names its scripts' sources another way now: see build.ts");
// Its players get a large file from the worker's local port, by range (worklet/lens-http.ts), and saving one fetches it there.
const MEDIA = "media-src 'self' blob: weave-file:; connect-src 'self';";
if (!page.includes(MEDIA)) throw new Error("the screens' page names its players' sources another way now: see build.ts");
const LOCAL = "media-src 'self' blob: http://127.0.0.1:*; connect-src 'self' http://127.0.0.1:*;";
writeFileSync('dist/web/index.html', own ? page.replace(SCRIPTS, "script-src 'self' 'wasm-unsafe-eval' blob:;").replace(MEDIA, LOCAL) : page);

if (own) {
  // The node's WebAssembly components run on the screen (worklet/host/runtime.ts), each in Weave Web's Worker for them,
  // which transpiles a component from its bytes: jco's bindgen, with its core modules next to it.
  const webSrc = join('..', 'web', 'src');
  await build({ entryPoints: { service: join(webSrc, 'service.ts') }, outdir: 'dist/web', bundle: true, format: 'esm', platform: 'browser', target: 'es2022', minify: true, logLevel: 'warning' });
  await build({ entryPoints: { 'lens-transpile': join(webSrc, 'transpile.ts') }, outdir: 'dist/web', bundle: true, format: 'esm', platform: 'browser', target: 'es2022', minify: true, logLevel: 'warning', external: ['node:*'] });
  const bindgen = join(dirname(require.resolve('@bytecodealliance/jco-transpile')), '..', 'vendor');
  for (const core of ['js-component-bindgen-component.core.wasm', 'js-component-bindgen-component.core2.wasm']) copyFileSync(join(bindgen, core), join('dist/web', core));
}

if (web) {
  if (own) await buildOwnWorker({ test: true, shipped });
  else await worker('worklet/test.ts', 'dist/worklet/test.cjs');
  console.log('phone screens and test worker built');
  process.exit(0);
}

// bare-kit itself, for the native projects (downloaded once).
await fetchBareKit();

// Pack the worker per platform; its addons are linked into the native projects, not carried in the bundle.
// The bundle's base is the repository root: npm hoists the worker's modules to its node_modules, and
// from apps/mobile they would be packed as /../../node_modules/…, which the phone can't load.
const packed = own ? 'dist/worklet/own-main.cjs' : 'dist/worklet/main.cjs';
for (const platform of ['android', 'ios']) {
  run('bare-pack', ['--preset', platform, '--linked', '--base', '../..', '--out', `dist/web/worklet.${platform}.bundle`, packed]);
  run('bare-link', ['--preset', platform, '--out', `plugin/${platform}/addons`, packed]);
}
console.log('mobile app built');
