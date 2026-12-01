// Weave Web as static files for Cloudflare Pages (docs/web-stage2.md, step 10): the page from elsewhere than its storage
// node, so a storage node taken over can't change the code browsers run.
//
//   node apps/web/pages.ts [https://storage.martl.io]
//
// Writes apps/web/dist/pages/ (what's uploaded, with Pages' _headers) and apps/web/dist/pages-hashes.json: the SHA-256
// of every file it serves, which the watcher (watch.ts) compares with what the page's address serves.

import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { build } from 'esbuild';
import { buildRooms, buildServices, buildWeb, connectSrc, framesFrom, lensFrameCsp, serviceCsp } from './build.ts';

const storage = new URL(process.argv[2] ?? 'https://storage.martl.io').origin;
const dist = join(import.meta.dirname, 'dist');
const out = join(dist, 'pages');

rmSync(out, { recursive: true, force: true });
await buildWeb(out, { minify: true, avatars: true, storage, rooms: 'https://{label}.weave-rooms.net' });
// Websites' tabs, for the Worker at *.weave-rooms.net (rooms-wrangler.toml).
await buildRooms(dist, { web: 'https://web.martl.io', storage, minify: true });
const services = await buildServices(out);
if (services.length < 2) throw new Error(`only ${services.join(', ') || 'no services'} in the page: build packages/shipped first`);

// Headers for every file. The CSP is said here too, not only in the page's <meta>: a Worker takes its CSP from its own
// response. Caching is left to Pages, which has each file asked again (an unchanged one is a 304).
const csp = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "font-src 'self' data:",
  `connect-src ${connectSrc(storage)}`,
  `frame-src ${framesFrom('https://{label}.weave-rooms.net')}`,
  "manifest-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');
writeFileSync(
  join(out, '_headers'),
  [
    '/*',
    '  Strict-Transport-Security: max-age=31536000; includeSubDomains',
    `  Content-Security-Policy: ${csp}`,
    '  X-Content-Type-Options: nosniff',
    // An invitation or a link's secret is in the address when someone arrives.
    '  Referrer-Policy: no-referrer',
    // By invitation for now: not for search engines.
    '  X-Robots-Tag: noindex, nofollow',
    // The page's files keep their names across deploys (app.js, worker.js): asked again each time (an unchanged one is a
    // short 304), or a browser runs the last deploy for hours.
    '  Cache-Control: no-cache',
    '',
    // Lenses' and widgets' views: sandboxed, framed by the page only (build.ts, lensFrameCsp), in place of the page's CSP.
    // Pages serves lens-frame.html at /lens-frame (and sends .html on there): both get it.
    '/lens-frame',
    '  ! Content-Security-Policy',
    `  Content-Security-Policy: ${lensFrameCsp}`,
    '',
    '/lens-frame.html',
    '  ! Content-Security-Policy',
    `  Content-Security-Policy: ${lensFrameCsp}`,
    '',
    // The services' Worker imports the glue it transpiles for a release's pure component (blob:): it alone (serviceCsp).
    '/service.js',
    '  ! Content-Security-Policy',
    `  Content-Security-Policy: ${serviceCsp(storage)}`,
    '',
    // What iPhones read to give the site's links to the app: JSON, though the file's name has no ending.
    '/.well-known/apple-app-site-association',
    '  Content-Type: application/json',
    '',
  ].join('\n'),
);

// The phone app opens the links to join (/j/<code>) itself where it is installed: iOS asks the site whether the app may
// (its team and its id, as it is signed), and the app names the site (apps/mobile, App.entitlements).
mkdirSync(join(out, '.well-known'), { recursive: true });
writeFileSync(
  join(out, '.well-known', 'apple-app-site-association'),
  `${JSON.stringify({ applinks: { details: [{ appIDs: ['5G4B2JCG46.app.weave.companion'], components: [{ '/': '/j/*' }] }] } }, null, 2)}\n`,
);

// Onboarding links' pages (/j/<code>, idea bZFDCQNT): a Pages Function that puts the link's open preview into the page's
// head. It's built into apps/web/functions/ (ignored by git): wrangler takes its project root by the nearest
// package.json, apps/web, and its Functions from functions/ there (web-18 had them in dist/ and took none). With this CSP, since a
// Function's response doesn't get _headers. Not in pages-hashes.json: it serves the same page, with tags as text only.
const functions = join(import.meta.dirname, 'functions');
rmSync(functions, { recursive: true, force: true });
await build({
  // Routes by place: /j/<code>, /play/<code> (a game's own app) and /play/<code>/manifest.
  entryPoints: {
    'j/[code]': join(import.meta.dirname, 'src', 'functions', 'j.ts'),
    'play/[code]': join(import.meta.dirname, 'src', 'functions', 'play.ts'),
    'play/[code]/manifest': join(import.meta.dirname, 'src', 'functions', 'play-manifest.ts'),
    // Lenses' and widgets' views with the hosts their member allowed (a lens's "net"): the CSP from the address.
    'lens-frame': join(import.meta.dirname, 'src', 'functions', 'lens-frame.ts'),
  },
  outdir: functions,
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2022',
  minify: true,
  logLevel: 'warning',
  define: { STORAGE: JSON.stringify(storage), CSP: JSON.stringify(csp) },
});

const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? files(join(dir, name)) : [join(dir, name)]));
const hashes: Record<string, string> = {};
for (const file of files(out)) {
  const path = `/${relative(out, file).split(sep).join('/')}`;
  if (path === '/_headers' || path.endsWith('/.component')) continue;
  hashes[path === '/index.html' ? '/' : path] = createHash('sha256').update(readFileSync(file)).digest('hex');
}
writeFileSync(join(dist, 'pages-hashes.json'), `${JSON.stringify(hashes, null, 2)}\n`);
// And the websites' tabs' own files, as any website's name serves them.
const rooms: Record<string, string> = {};
for (const file of files(join(dist, 'rooms'))) rooms[`/${relative(join(dist, 'rooms'), file).split(sep).join('/')}`] = createHash('sha256').update(readFileSync(file)).digest('hex');
writeFileSync(join(dist, 'rooms-hashes.json'), `${JSON.stringify(rooms, null, 2)}\n`);
console.log(`${Object.keys(hashes).length} files for ${storage}, in ${out}`);
