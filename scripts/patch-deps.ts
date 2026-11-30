// Changes to what npm installed, applied after every install (the root's postinstall): each one small, said here, and
// loud when the text it changes is no longer there, so a new version of the package is looked at and not run unpatched.
//
//   node scripts/patch-deps.ts            applies them (again is fine)
//   node scripts/patch-deps.ts --check    only says whether they are applied; exits 1 if one isn't
//
// hyperdht, lib/connect.js: two nodes behind one public address (the same network, or one computer) have two ways to
// each other, straight over the local network and by punching through their firewalls, and hyperdht runs both at once.
// Each side takes the one that finished first for itself and tells the other nothing: when they take different ones,
// each sends where the other doesn't listen, and the connection ends in "connection timed out" some 13 seconds later.
// Weave asks again, and a later try may get through; a person's phone beside their computer waited a minute and more.
// Here the local way goes first and alone: only if its ping isn't answered (a network that keeps its devices apart)
// does the punching start, a few seconds later than it would have.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const root = join(import.meta.dirname, '..');
const MARK = '// weave: patched (scripts/patch-deps.ts)';

interface Patch {
  pkg: string;
  file: string;
  /** Versions looked at; another one is patched too if the text is there, and named. */
  seen: string[];
  from: string;
  to: string;
}

const PATCHES: Patch[] = [
  {
    pkg: 'hyperdht',
    file: 'lib/connect.js',
    seen: ['6.35.0', '6.37.0'],
    from: `      c.dht.ping(addr).then(onlanconnect, onlanerror)
      if (!remoteHolepunchable) return
`,
    to: `      ${MARK}: the local way first and alone, the punching only if its ping isn't answered
      const lanAnswered = await c.dht.ping(addr).then(
        () => true,
        () => false
      )
      if (lanAnswered) {
        onlanconnect()
        return
      }
      onlanerror()
      if (!remoteHolepunchable) return
`,
  },
];

/** Every copy of a package the workspaces resolve: the root's, and one of a workspace's own if npm nested it. */
function copiesOf(pkg: string): string[] {
  const from = [root, join(root, 'packages', 'net'), join(root, 'apps', 'mobile'), join(root, 'apps', 'desktop'), join(root, 'apps', 'server')];
  const found = new Set<string>();
  for (const dir of from) {
    if (!existsSync(dir)) continue;
    try {
      found.add(dirname(createRequire(join(dir, 'x.js')).resolve(`${pkg}/package.json`)));
    } catch {
      // not installed for this workspace
    }
  }
  return [...found];
}

const check = process.argv.includes('--check');
let wrong = 0;
for (const patch of PATCHES) {
  const copies = copiesOf(patch.pkg);
  // Before the workspaces' packages are there (an install of the root alone), there is nothing to patch yet.
  if (!copies.length) console.log(`patch-deps: ${patch.pkg} isn't installed here`);
  for (const dir of copies) {
    const path = join(dir, patch.file);
    const version = (JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { version: string }).version;
    const source = readFileSync(path, 'utf8');
    const eol = source.includes('\r\n') ? '\r\n' : '\n';
    const from = patch.from.replaceAll('\n', eol);
    if (source.includes(MARK)) continue;
    if (!source.includes(from)) {
      console.error(`patch-deps: ${patch.pkg} ${version} (${path}) no longer has the lines this patch changes. Look at what it does there now, and change or drop the patch in scripts/patch-deps.ts.`);
      wrong++;
      continue;
    }
    if (check) {
      console.error(`patch-deps: ${patch.pkg} ${version} (${path}) isn't patched: run node scripts/patch-deps.ts`);
      wrong++;
      continue;
    }
    writeFileSync(path, source.replace(from, patch.to.replaceAll('\n', eol)));
    console.log(`patch-deps: patched ${patch.pkg} ${version}${patch.seen.includes(version) ? '' : ' (a version not looked at yet: the lines were the same)'}`);
  }
}
if (wrong) process.exit(1);
