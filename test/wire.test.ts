import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { AskFailed, resetServerStanding, serverStanding } from 'kehikot-module-protocol/client'

import { TICKET, answerAt as door } from '../doors.ts'
import { answer, files, openEpic, retake } from '../src/store/ask.ts'
import { headerOf, streams } from './events.ts'

/**
 * The page's store against the real doors, with `fetch` as the only thing
 * faked: the ticket header the two halves now share, what a refusal and a stopped server come to,
 * the save's conflict, and whether the watch says it is attached.
 */

const realFetch = globalThis.fetch
const EPIC = 'modes-are-modules'
let dir = ''
let down = false
/** What the page carried on each request: the method, the path and its ticket header. */
let carried: { method: string; path: string; ticket: string | null; keepalive: boolean }[] = []
/** The ticket the doors are told the request carried, when a test wants another than the page's. */
let forged: string | null | undefined

function added(): string {
  const reply = door('POST', '/mcp', new URLSearchParams(), {
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: {
      name: 'add_quiz',
      arguments: {
        project: dir,
        epic: EPIC,
        question: 'What does a manifest settle?',
        options: ['Which tab the page gets', 'What colour the container is', 'Who owns the repository'],
        answer: 0,
        why: 'The manifest is the only half a host reads.',
        path: 'chapters/bridge.tex',
        quote: 'the manifest is the smallest half of this program',
      },
    },
  }, null)
  const text = (reply?.body as { result: { content: { text: string }[] } }).result.content[0]!.text
  return /Question ([0-9a-f]{8}) written/.exec(text)![1]!
}

beforeEach(() => {
  resetServerStanding()
  down = false
  carried = []
  forged = undefined
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'learning-wire-')))
  mkdirSync(join(dir, 'chapters'))
  writeFileSync(join(dir, 'chapters', 'bridge.tex'), 'So the manifest is the smallest half of this program, and the only half a host reads.')
  const island = document.createElement('script')
  island.id = 'ticket'
  island.type = 'application/json'
  island.textContent = JSON.stringify(TICKET)
  document.body.appendChild(island)
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    if (down) throw new TypeError('Load failed')
    const at = new URL(String(url), 'http://127.0.0.1')
    const method = (init.method ?? 'GET').toUpperCase()
    const ticket = (init.headers as Record<string, string> | undefined)?.['x-module-ticket'] ?? null
    carried.push({ method, path: at.pathname, ticket, keepalive: init.keepalive === true })
    const said = door(method, at.pathname, at.searchParams, init.body ? JSON.parse(String(init.body)) : null, forged === undefined ? ticket : forged)
    return new Response(JSON.stringify(said?.body ?? null), { status: said?.status ?? 404 })
  }) as unknown as typeof fetch
})

afterEach(() => {
  globalThis.fetch = realFetch
  document.getElementById('ticket')?.remove()
  rmSync(dir, { recursive: true, force: true })
})

describe('a write', () => {
  test('carries the page’s ticket in the shared header, which the doors accept', async () => {
    const id = added()
    /* The right option, at whatever position this page was shown it: the file's order is not sent. */
    const opened = await openEpic(dir, EPIC)
    const shown = 'error' in opened ? -1 : opened.questions[0]!.options.indexOf('Which tab the page gets')
    carried = []
    const scored = await answer(dir, EPIC, id, shown, 'error' in opened ? null : opened.order)
    expect('error' in scored).toBe(false)
    expect((scored as { right: boolean }).right).toBe(true)
    expect(carried).toEqual([{ method: 'POST', path: '/api/answer', ticket: TICKET, keepalive: false }])
    expect(serverStanding()).toBe('up')
  })

  test('refused for its own reasons is the server’s own sentence, and the page is not called stale', async () => {
    added()
    const out = await answer(dir, EPIC, 'no-such-question', 0, null)
    expect(out).toMatchObject({ kind: 'refused' })
    expect((out as { error: string }).error.length).toBeGreaterThan(10)
    expect(serverStanding()).toBe('up')
  })

  test('from a page older than its server is marked, and nothing is recorded', async () => {
    const id = added()
    forged = 'a-ticket-from-before-the-restart'
    expect(await answer(dir, EPIC, id, 0, null)).toMatchObject({ kind: 'stale' })
    expect(serverStanding()).toBe('stale')
    forged = undefined
    const opened = await openEpic(dir, EPIC)
    expect('error' in opened ? null : opened.questions[0]?.attempts).toHaveLength(0)
  })

  test('retake goes through the same door', async () => {
    const id = added()
    const opened = await openEpic(dir, EPIC)
    const order = 'error' in opened ? null : opened.order
    expect('error' in (await answer(dir, EPIC, id, 1, order))).toBe(false)
    const out = await retake(dir, EPIC)
    expect('error' in out ? null : out.questions[0]?.attempts).toHaveLength(0)
    expect(carried.at(-1)).toMatchObject({ path: '/api/retake', ticket: TICKET })
    /* It answers with the new order's name, and an answer still naming the old one is marked as such. */
    expect('error' in out ? null : out.order).not.toBe(order)
    expect(await answer(dir, EPIC, id, 1, order)).toMatchObject({ kind: 'refused', dealt: true })
    expect('error' in (await answer(dir, EPIC, id, 1, 'error' in out ? null : out.order))).toBe(false)
  })
})

describe('a read', () => {
  test('of the questions carries the page’s ticket and is still answered without the key', async () => {
    added()
    const opened = await openEpic(dir, EPIC)
    /* A read carries the ticket since protocol 2.152.0; this answer holds no key either way. */
    expect(carried).toEqual([{ method: 'GET', path: '/api/questions', ticket: TICKET, keepalive: false }])
    expect('error' in opened ? null : opened.questions).toHaveLength(1)
    expect(JSON.stringify(opened)).not.toContain('only half a host reads.')
    expect('error' in opened ? null : opened.questions[0]?.answer).toBeNull()
  })

  test('with nothing answering is one sentence and a standing — not an uncaught "Failed to fetch"', async () => {
    down = true
    expect(await openEpic(dir, EPIC)).toEqual({ error: 'This app’s own server is not answering.', kind: 'down' })
    expect(serverStanding()).toBe('down')
    down = false
    await openEpic(dir, EPIC)
    expect(serverStanding()).toBe('up')
  })
})

describe('the editor’s doors', () => {
  test('carry the ticket on the READS too, because those are answered with the key', async () => {
    added()
    const file = await files.read(dir, EPIC)
    expect(file.text).toContain('- [x] Which tab the page gets')
    await files.history(dir, EPIC)
    expect(carried).toEqual([
      { method: 'GET', path: '/api/quiz', ticket: TICKET, keepalive: false },
      { method: 'GET', path: '/api/history', ticket: TICKET, keepalive: false },
    ])
  })

  test('a read from a page older than its server is thrown as stale, with no file in it', async () => {
    added()
    forged = null
    const failed = await files.read(dir, EPIC).catch((caught: unknown) => caught)
    expect(failed).toBeInstanceOf(AskFailed)
    expect((failed as AskFailed).kind).toBe('stale')
    expect(JSON.stringify((failed as AskFailed).body)).not.toContain('[x]')
  })

  test('the trail and an undo from such a page are thrown in the sentence the editor has always drawn', async () => {
    added()
    forged = null
    for (const ask of [() => files.history(dir, EPIC), () => files.undo(dir, EPIC, 'no-such-entry')]) {
      const failed = await ask().catch((caught: unknown) => caught)
      expect((failed as AskFailed).kind).toBe('stale')
      expect((failed as AskFailed).message).toBe('This page is older than its server — reloading…')
    }
  })

  test('a save is sent keepalive, and the file having moved comes back as a conflict, not a failure', async () => {
    added()
    const file = await files.read(dir, EPIC)
    const mine = `${file.text}\n`
    const saved = await files.save(dir, EPIC, mine, file.version, 'sitting')
    expect(saved.ok).toBe(true)
    expect(carried.at(-1)).toEqual({ method: 'POST', path: '/api/quiz', ticket: TICKET, keepalive: true })
    /* Against the version from before that save: the file has moved since. */
    const refused = await files.save(dir, EPIC, `${mine}\n`, file.version, 'sitting')
    expect(refused.ok).toBe(false)
    expect(refused.ok ? null : refused.theirs.text).toBe(saved.ok ? saved.file.text : '')
    expect(serverStanding()).toBe('up')
  })

  test('a file with something wrong in it is still saved, and is not read as a refusal', async () => {
    added()
    const file = await files.read(dir, EPIC)
    const broken = `${file.text}\n## A question with no options\n`
    const saved = await files.save(dir, EPIC, broken, file.version, 'sitting')
    expect(saved.ok).toBe(true)
    expect((await files.read(dir, EPIC)).text).toContain('A question with no options')
  })

  test('a save with nothing answering is thrown as down', async () => {
    down = true
    const failed = await files.save(dir, EPIC, 'x', null, 's').catch((caught: unknown) => caught)
    expect((failed as AskFailed).kind).toBe('down')
    expect((failed as Error).message).toBe('This app’s own server is not answering.')
  })
})

describe('the watch', () => {
  /** A stream a test drives by hand: what the page asked with, and the server's end of it. */
  type Line = { url: string; ticket: string | null; send: (text: string) => void; end: () => void; aborted: () => boolean }
  let lines: Line[] = []
  const encoder = new TextEncoder()
  const settle = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms))

  beforeEach(() => {
    lines = []
    streams.byHand = (url, init) => {
      if (!url.startsWith('/api/watch')) return null
      let controller: ReadableStreamDefaultController<Uint8Array> | null = null
      const body = new ReadableStream<Uint8Array>({ start: (given) => void (controller = given) })
      lines.push({
        url,
        ticket: headerOf(init, 'x-module-ticket'),
        send: (text) => controller?.enqueue(encoder.encode(text)),
        end: () => controller?.close(),
        aborted: () => init.signal?.aborted === true,
      })
      return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } })
    }
  })
  afterEach(() => {
    streams.byHand = null
  })

  test('carries the ticket in the address and in its header, says attached and not attached, and hands over each change', async () => {
    const said: string[] = []
    const heard: unknown[] = []
    const stop = files.watch(dir, (change) => heard.push(change), (attachment) => said.push(attachment))
    expect(said).toEqual(['connecting'])
    await settle()
    const line = lines[0]!
    const at = new URL(line.url, 'http://127.0.0.1')
    expect(at.pathname).toBe('/api/watch')
    expect(at.searchParams.get('project')).toBe(dir)
    /* The door reads the address's; the protocol's stream also sends the header (2.152.0). */
    expect(at.searchParams.get('ticket')).toBe(TICKET)
    expect(line.ticket).toBe(TICKET)
    expect(said).toEqual(['connecting', 'attached'])

    /* A short reconnection time, so the line comes back within the test. */
    line.send('retry: 50\n\n')
    line.send(`data: ${JSON.stringify({ epic: EPIC, version: 'v2' })}\n\n`)
    line.send('data: not json\n\n')
    line.send(`data: ${JSON.stringify({ nothing: 'of ours' })}\n\n`)
    await settle()
    expect(heard).toEqual([{ epic: EPIC, version: 'v2' }])

    /* The server went away: said out loud, where this used to be silent. */
    line.end()
    await settle()
    expect(said.at(-1)).toBe('detached')
    /* The stream opens again by itself after the reconnection time, and says so. */
    await settle(120)
    expect(lines).toHaveLength(2)
    expect(said.at(-1)).toBe('attached')

    stop()
    expect(lines[1]!.aborted()).toBe(true)
  })
})
