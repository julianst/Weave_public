import { Socket as BareSocket } from 'bare-ws';

/*
 * `WebSocket` for the node on Bare, which has none: the web's, as far as the node uses it (a storage node's line, for
 * the links someone follows or makes): open, message, error and close as events, send and close. bare-ws's socket is a
 * stream with a program's options (the page's origin as a header), so a program's second argument is taken as Node's.
 */

interface Stream {
  on(event: 'open' | 'close', listener: () => void): Stream;
  on(event: 'error', listener: (error: Error) => void): Stream;
  on(event: 'message', listener: (data: Uint8Array, binary: boolean) => void): Stream;
  write(data: string | Uint8Array): boolean;
  end(): void;
  destroy(): void;
}

type Listener = (event: { type: string; data?: unknown; error?: Error }) => void;

export class WebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  readyState = WebSocket.CONNECTING;
  #stream: Stream;
  #listeners = new Map<string, Set<Listener>>();
  #early: Array<{ type: string; data?: unknown }> = [];

  constructor(url: string | URL, options?: { headers?: Record<string, string> } | string[]) {
    const headers = options && !Array.isArray(options) ? options.headers : undefined;
    this.#stream = new (BareSocket as unknown as new (url: string, options: object) => Stream)(String(url), headers ? { headers } : {});
    this.#stream
      .on('open', () => {
        this.readyState = WebSocket.OPEN;
        this.#emit({ type: 'open' });
      })
      .on('message', (data, binary) => this.#emit({ type: 'message', data: binary ? data : Buffer.from(data).toString('utf8') }))
      .on('error', (error) => this.#emit({ type: 'error', error }))
      .on('close', () => {
        this.readyState = WebSocket.CLOSED;
        this.#emit({ type: 'close' });
      });
  }

  addEventListener(type: string, listener: Listener): void {
    let set = this.#listeners.get(type);
    if (!set) this.#listeners.set(type, (set = new Set()));
    set.add(listener);
    // What came before anyone listened for it (the other end's first words can come in with the answer that opens the
    // connection, before whoever waited for "open" got to listen): to the first who does, in order.
    if (type === 'message' && this.#early.length) for (const event of this.#early.splice(0)) listener(event);
  }

  removeEventListener(type: string, listener: Listener): void {
    this.#listeners.get(type)?.delete(listener);
  }

  send(data: string | Uint8Array): void {
    if (this.readyState !== WebSocket.OPEN) throw new Error('the WebSocket is not open');
    this.#stream.write(data);
  }

  close(): void {
    if (this.readyState >= WebSocket.CLOSING) return;
    const connecting = this.readyState === WebSocket.CONNECTING;
    this.readyState = WebSocket.CLOSING;
    // Not open yet: there is no one to say goodbye to.
    if (connecting) this.#stream.destroy();
    else this.#stream.end();
  }

  #emit(event: { type: string; data?: unknown; error?: Error }): void {
    if (event.type === 'message' && !this.#listeners.get('message')?.size) return void this.#early.push(event);
    for (const listener of this.#listeners.get(event.type) ?? []) listener(event);
  }
}
