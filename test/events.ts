import { stream } from '../doors.ts'

/**
 * The module's own stream door, called in-process: what `run` and Vite would serve, without a
 * socket. The protocol reads a page's stream with `fetch` since 2.152.0 (`StreamSource`, so the
 * stream carries the page's ticket as `ask` does), so a stream is a `GET` whose answer is a held
 * `text/event-stream`. `test/setup.ts` puts this in front of whatever `fetch` a test installs: a
 * `GET` the stream door answers is answered here, and every other request goes to the test's own.
 * A test that wants to drive a line by hand sets `streams.byHand`.
 *
 * It makes no timer: a stream opens as the door answers, and news arrives when the server publishes.
 */
export class DoorStream {
  static opened: DoorStream[] = []
  /** `EventSource`'s numbers: 1 while the page holds it, 2 once the page let go. */
  readyState = 1
  constructor(
    public url: string,
    public ticket: string | null,
  ) {
    DoorStream.opened.push(this)
  }
}

/** For a test that drives its stream by hand: given every `GET`, it answers, or says `null` to go on. */
export const streams: { byHand: ((url: string, init: RequestInit) => Response | null) | null } = { byHand: null }

const encoder = new TextEncoder()

/** One header of a request as `fetch` was handed it. */
export const headerOf = (init: RequestInit, name: string): string | null => {
  const headers = init.headers
  if (!headers) return null
  if (headers instanceof Headers) return headers.get(name)
  if (Array.isArray(headers)) return headers.find(([key]) => key.toLowerCase() === name)?.[1] ?? null
  return (headers as Record<string, string>)[name] ?? null
}

/** The stream door's answer to `url`, as a `fetch` answer; null when it is not a stream door. */
export function doorStream(url: string, init: RequestInit = {}): Response | null {
  const at = new URL(url, 'http://127.0.0.1')
  const ticket = headerOf(init, 'x-module-ticket')
  let controller: ReadableStreamDefaultController<Uint8Array> | null = null
  const body = new ReadableStream<Uint8Array>({
    start: (given) => void (controller = given),
  })
  let open = true
  const live = stream(
    'GET',
    at.pathname,
    at.searchParams,
    (event) => {
      if (open) controller?.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
    },
    ticket,
  )
  if (!live) return null
  if ('reply' in live) {
    void body.cancel().catch(() => {})
    return new Response(JSON.stringify(live.reply.body ?? null), { status: live.reply.status })
  }
  const opened = new DoorStream(url, ticket)
  init.signal?.addEventListener('abort', () => {
    if (!open) return
    open = false
    opened.readyState = 2
    live.close()
    try {
      controller?.close()
    } catch {
      /* Already closed. */
    }
  })
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } })
}

/**
 * `globalThis.fetch`, with the stream door in front: a test still assigns its own `fetch` as ever,
 * and it is kept behind this one.
 */
export function serveDoorStreams(): void {
  const original: typeof fetch = globalThis.fetch
  let installed: typeof fetch = original
  const streaming = ((input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = input instanceof Request ? input.url : String(input)
    if ((init.method ?? 'GET').toUpperCase() === 'GET') {
      const answered = streams.byHand ? streams.byHand(url, init) : doorStream(url, init)
      if (answered) return Promise.resolve(answered)
    }
    return installed(input, init)
  }) as typeof fetch
  Object.defineProperty(globalThis, 'fetch', {
    configurable: true,
    get: () => streaming,
    /* A test that kept `globalThis.fetch` (this one) and puts it back is putting back the original. */
    set: (given: typeof fetch) => {
      installed = given === streaming ? original : given
    },
  })
}
