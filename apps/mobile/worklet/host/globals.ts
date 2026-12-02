import 'bare-encoding/global';
import 'bare-process/global';
import 'bare-abort-controller/global';
import 'bare-fetch/global';
import 'bare-form-data/global';
import { Buffer } from 'bare-buffer';
import { webcrypto } from 'bare-crypto';
import { ReadableStream, TransformStream, WritableStream } from 'bare-stream/web';
import { WebSocket } from './websocket.ts';

/*
 * What the node takes for granted of its surroundings, on Bare, which leaves all of it to modules: `process` and
 * `Buffer`, the system's random numbers as `crypto`, `fetch` with its requests and answers, `Blob`, the web's streams
 * (what a fetched file is read from), `AbortController`, and a clock for how long things took. Bare's timers are
 * Node's: they `unref` as they are. This is imported first.
 */

const scope = globalThis as unknown as Record<string, unknown> & { process: Record<string, unknown> };
scope.Buffer ??= Buffer;
scope.crypto ??= webcrypto;
scope.ReadableStream ??= ReadableStream;
scope.WritableStream ??= WritableStream;
scope.TransformStream ??= TransformStream;
const started = Date.now();
scope.performance ??= { now: () => Date.now() - started };
// Bare's URL has no `origin`, which the node reads off addresses (a link's page, its storage node): scheme and host.
if (!('origin' in URL.prototype)) {
  Object.defineProperty(URL.prototype, 'origin', {
    configurable: true,
    get(this: URL) {
      return `${this.protocol}//${this.host}`;
    },
  });
}
// A storage node's line (the links someone follows or makes) is a WebSocket, which Bare leaves to a module.
scope.WebSocket ??= WebSocket;
// What the node calls that Bare's process may not have.
scope.process.emitWarning ??= () => {};
scope.process.uptime ??= () => (Date.now() - started) / 1000;
