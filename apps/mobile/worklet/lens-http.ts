import { rangeOf } from '@weave/core';
import { lensCsp } from '@weave/node/phone';
import type { Pipe } from './phone.ts';

/** A file of a client service's view, as the node gives it (lensFile). */
export type LensFile = { type: string; data: string; net?: string[] };

/** The bytes from..to (inclusive) of a large file (wfile:), as the node has or fetches them (fileRange). */
export type FileBytes = (ref: string, size: number, from: number, to: number) => Promise<Buffer>;

/** A large file goes to its player so many bytes at a time, as the player takes them. */
const FILE_PIECE = 256 * 1024;

/**
 * One request for a file of a client service's view on the worker's local port: GET /lens/<release>/<file>, answered
 * with the file (`file` asks the node for it: the computer's, or this phone's own), sandboxed (lensCsp: its hosts only
 * if its member allowed them), and the connection closed. `open` holds the connections open now.
 *
 * With `bytes` (a phone with a node of its own) the port also serves large files to the screen's players:
 * GET /f/<root>?k=<key>&s=<size>&t=<type>, by the Range asked for (sendFile).
 */
export function serveLensRequest(local: Pipe, open: Set<Pipe>, file: (release: string, path: string) => Promise<LensFile>, bytes?: FileBytes): void {
  open.add(local);
  let head = '';
  let answered = false;
  const answer = (status: string, type: string, body: Buffer, net?: string[]) => {
    answered = true;
    const lines = [`HTTP/1.1 ${status}`, `content-type: ${type}`, `content-length: ${body.length}`, `content-security-policy: ${lensCsp(net)}`, 'x-content-type-options: nosniff', 'cache-control: no-cache', 'connection: close'];
    local.end(Buffer.concat([Buffer.from(`${lines.join('\r\n')}\r\n\r\n`), body]));
  };
  const end = () => {
    open.delete(local);
    local.destroy();
  };
  local.on('error', end);
  local.on('close', end);
  local.on('data', (chunk: Buffer) => {
    if (answered) return;
    head += chunk.toString('latin1');
    if (head.length > 8192) return answer('431 Request Header Fields Too Large', 'text/plain', Buffer.alloc(0));
    if (!head.includes('\r\n\r\n')) return;
    answered = true;
    const large = bytes && /^GET \/f\/([A-Za-z0-9_-]{43})\?(\S*) HTTP\/1\.[01]\r\n/.exec(head);
    if (large) return void sendFile(local, large[1], large[2], /\r\nrange:[ \t]*([^\r\n]*)/i.exec(head)?.[1], bytes);
    const at = /^GET \/lens\/([A-Za-z0-9_-]{1,100})\/([^ ?#]*)\S* HTTP\/1\.[01]\r\n/.exec(head);
    let path: string | undefined;
    try {
      path = at ? decodeURIComponent(at[2]) : undefined;
    } catch {
      path = undefined;
    }
    if (!at || path === undefined) return answer('404 Not Found', 'text/plain', Buffer.from('Not here'));
    file(at[1], path).then(
      (found) => answer('200 OK', found.type, Buffer.from(found.data, 'base64'), found.net),
      (error: Error) => answer('404 Not Found', 'text/plain; charset=utf-8', Buffer.from(error.message)),
    );
  });
}

/**
 * A large file for a player of the screen, as the desktop's weave-file: gives it: the range asked for (206), or all of
 * it without one (200: saving it), read from the node a piece at a time and only as fast as the player takes it, so a
 * video is never whole in the worker. The key is in the address: who doesn't have it gets nothing from this port. The
 * screen is another origin than this port, so the answer says any origin may read it.
 */
async function sendFile(local: Pipe, root: string, query: string, asked: string | undefined, bytes: FileBytes): Promise<void> {
  const fields: Record<string, string> = {};
  try {
    for (const pair of query.split('&')) fields[pair.slice(0, Math.max(0, pair.indexOf('=')))] = decodeURIComponent(pair.slice(pair.indexOf('=') + 1));
  } catch {
    // an address nobody here made: it fails below
  }
  const key = fields.k ?? '';
  const size = Number(fields.s);
  const type = /^[\w.+-]+\/[\w.+-]+$/.test(fields.t ?? '') ? fields.t : 'application/octet-stream';
  const say = (status: string, more: string[], body = '') =>
    local.write(Buffer.from(`${[`HTTP/1.1 ${status}`, ...more, 'access-control-allow-origin: *', 'x-content-type-options: nosniff', 'cache-control: no-store', 'connection: close'].join('\r\n')}\r\n\r\n${body}`));
  if (!/^[A-Za-z0-9_-]{43}$/.test(key) || !Number.isSafeInteger(size) || size < 0) {
    say('404 Not Found', ['content-type: text/plain', 'content-length: 8'], 'Not here');
    return void local.end();
  }
  const range = rangeOf(asked, size, size);
  if (!range) {
    say('416 Range Not Satisfiable', [`content-range: bytes */${size}`, 'content-length: 0']);
    return void local.end();
  }
  // The player went (it seeks by asking anew), or took what was written: either ends the wait below.
  let gone = false;
  let wake: (() => void) | undefined;
  local.on('close', () => {
    gone = true;
    wake?.();
  });
  local.on('drain', () => wake?.());
  let started = false;
  try {
    for (let at = range.from; at <= range.to && !gone; ) {
      const to = Math.min(range.to, at + FILE_PIECE - 1);
      const piece = await bytes(`wfile:${root}.${key}`, size, at, to);
      if (gone) return;
      if (!started) {
        const length = `content-length: ${range.to - range.from + 1}`;
        if (asked) say('206 Partial Content', [`content-type: ${type}`, `content-range: bytes ${range.from}-${range.to}/${size}`, length, 'accept-ranges: bytes']);
        else say('200 OK', [`content-type: ${type}`, length, 'accept-ranges: bytes']);
        started = true;
      }
      if (local.write(piece) === false) await new Promise<void>((taken) => (wake = taken));
      wake = undefined;
      at = to + 1;
    }
    if (!gone) local.end();
  } catch (error) {
    // Before the first piece the player hears why; after it the answer just ends short.
    if (started) return local.destroy();
    const why = Buffer.from((error as Error).message);
    say('504 Gateway Timeout', ['content-type: text/plain; charset=utf-8', `content-length: ${why.length}`]);
    local.end(why);
  }
}
