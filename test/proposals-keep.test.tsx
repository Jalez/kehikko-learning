import { journey } from '../behaviour/journey.ts'
import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { KEHIKOT_DIR } from 'kehikot-module-protocol'
import { mailbox, resetServerStanding } from 'kehikot-module-protocol/client'
import { PROPOSAL_SAYS, proposalRevision, type ShownProposal } from 'kehikot-module-protocol/proposals'

import { TICKET, answerAt as answer } from '../doors.ts'
import { App } from '../src/app.tsx'

/**
 * Proposed changes to an epic's questions lose no text unseen (protocol 2.115.0), through this module's
 * own doors: the place token off the door's URL reaches the library, and the page's whole answer does.
 */

const EPIC = 'modes-are-modules'
const ONE = 'p'.repeat(43)
const TWO = 'q'.repeat(43)
const LINES = '- [x] Which tab the page gets\n- [ ] What colour the container is\n- [ ] Who owns the repository'
const REWORDED = LINES.replace('colour', 'shade')
const AGAIN = LINES.replace('Who owns', 'Who forked')
const BOTH = AGAIN.replace('Which tab', 'What tab')
const ONLY = '- [ ] What shade the container is'
const LOST = 'Who owns the repository'
const CHANGE = '"colour" -> "shade"'

let dir = ''
let n = 0
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'learning-keeps-')))
  delete process.env.LEARNING_PROJECT
  delete process.env.KEHIKOT_PROJECT
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

/** A project of its own, with one question. */
function begin(): string {
  const at = join(dir, `p${++n}`)
  mkdirSync(join(at, 'chapters'), { recursive: true })
  writeFileSync(join(at, 'chapters', 'bridge.tex'), 'So the manifest is the smallest half of this program, and the only half a host reads.')
  rpc('add_quiz', {
    project: at,
    epic: EPIC,
    question: 'What does a manifest settle?',
    options: ['Which tab the page gets', 'What colour the container is', 'Who owns the repository'],
    answer: 0,
    why: 'The manifest is the only half a host reads.',
    path: 'chapters/bridge.tex',
    quote: 'the manifest is the smallest half of this program',
  })
  expect(text(at)).toContain(LINES)
  return at
}
const fileOf = (at: string) => join(at, KEHIKOT_DIR, 'learning', `${EPIC}.md`)
const text = (at: string): string => readFileSync(fileOf(at), 'utf8')
const put = (at: string, to: string) => writeFileSync(fileOf(at), to)
const named = (at: string) => ({ project: at, epic: EPIC })

function rpc(name: string, args: Record<string, unknown>, place: string | null = null): string {
  const query = new URLSearchParams(place ? { 'kehikot-place': place } : {})
  const reply = answer('POST', '/mcp', query, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, null)
  return (reply?.body as { result?: { content?: { text?: string }[] } }).result?.content?.[0]?.text ?? ''
}
const tool = async (name: string, args: Record<string, unknown>, place: string | null = null) => rpc(name, args, place)
const propose = (at: string, find: string, replace: string, extra: Record<string, unknown> = {}, place: string | null = null) =>
  tool('propose_change', { ...named(at), find, replace, why: 'w', ...extra }, place)
const open = async (at: string): Promise<ShownProposal[]> =>
  (answer('GET', '/api/proposals', new URLSearchParams(named(at)), null, TICKET)?.body as { proposals: ShownProposal[] }).proposals
const decide = async (at: string, id: string, body: Record<string, unknown>) => answer('POST', '/api/proposal', new URLSearchParams(), { ...named(at), id, ...body }, TICKET)
const tokenIn = (said: string) => /Token: ([0-9a-f]+)/.exec(said)![1]!

describe('no proposal loses text unseen (protocol 2.115.0)', () => {
  test('1. proposing again with a fragment is refused, the rest of the words named, and the first waits as it was', async () => {
    const at = begin()
    await propose(at, LINES, REWORDED, {}, ONE)
    const said = await propose(at, LINES, ONLY, {}, ONE)
    expect(said).toMatch(/^Not revised:/)
    expect(said).toContain(LOST)
    const [one, ...more] = await open(at)
    expect(more).toEqual([])
    expect(one!.replace).toBe(REWORDED)
    expect((await decide(at, one!.id, { decision: 'accept', seen: proposalRevision(one!) }))?.status).toBe(200)
    expect(text(at)).toContain(REWORDED)
    /* And when it is meant, it is said. */
    const other = begin()
    const token = tokenIn(await propose(other, LINES, REWORDED))
    expect(await propose(other, LINES, ONLY, { token, deletes: true })).toMatch(/^Revised /)
  })

  test('2. a rewrite of the whole text with a fragment is refused, and listed as what it changes when it is one', async () => {
    const at = begin()
    const before = text(at)
    expect(await propose(at, before, ONLY, { whole: true })).toMatch(/^Not filed: that rewrite of the whole text drops/)
    expect(await open(at)).toEqual([])
    expect(await propose(at, before, before.replace(LINES, REWORDED), { whole: true })).toMatch(/^Filed as /)
    const list = await tool('list_proposals', named(at))
    expect(list).toContain('in the whole text')
    expect(list).toContain(CHANGE)
    const [one] = await open(at)
    await decide(at, one!.id, { decision: 'accept', seen: proposalRevision(one!) })
    expect(text(at)).toBe(before.replace(LINES, REWORDED))
  })

  test('3. what list_proposals lists, filed again as it is listed, deletes nothing', async () => {
    const at = begin()
    await propose(at, LINES, REWORDED, {}, ONE)
    const listed = (await tool('list_proposals', named(at))).split('\n')[1]!.split('\t')[2]!
    expect(listed).toContain(CHANGE)
    expect(listed).not.toContain('…')
    for (const back of [listed, listed.split(' -> ')[1]!, listed.split(' -> ')[1]!.replaceAll('"', '')]) {
      expect(await propose(at, LINES, back, {}, ONE)).toMatch(/^Not revised:/)
    }
    expect((await open(at)).map((p) => p.replace)).toEqual([REWORDED])
  })

  test('4. read_proposal has both texts exactly, also when one holds a line like its marker', async () => {
    const at = begin()
    const marked = `${LINES}\n--- with ---\n`
    put(at, text(at).replace(LINES, `${LINES}\n--- with ---\n`))
    await propose(at, LINES, REWORDED)
    await propose(at, marked, marked.replace(LINES, REWORDED))
    const [plain, json] = await open(at)
    expect(await tool('read_proposal', { ...named(at), id: plain!.id })).toContain(`--- replaces ---\n${LINES}\n--- with ---\n${REWORDED}\n--- end ---`)
    const said = await tool('read_proposal', { ...named(at), id: json!.id })
    const strings = said.split('\n').filter((one) => one.startsWith('"')).map((one) => JSON.parse(one) as string)
    expect(strings).toEqual([marked, marked.replace(LINES, REWORDED)])
  })

  test('5. another agent’s proposal is never overwritten: nameless, of the same name, or in another place', async () => {
    for (const [extra, first, second] of [[{}, null, null], [{ agent: 'claude' }, null, null], [{ agent: 'claude' }, ONE, TWO]] as const) {
      const at = begin()
      await propose(at, LINES, REWORDED, extra, first)
      const said = await propose(at, LINES, ONLY, extra, second)
      expect(said).toMatch(/^Filed as /)
      expect(said).toContain('is pending over the same words')
      expect((await open(at)).map((p) => p.replace)).toEqual([REWORDED, ONLY])
      expect(tokenIn(said)).toBeString()
    }
    /* The session the host stamped revises its own, whatever it is called now; and nothing the page reads says the stamp. */
    const at = begin()
    await propose(at, LINES, REWORDED, { agent: 'claude' }, ONE)
    expect(await propose(at, LINES, AGAIN, { agent: 'codex' }, ONE)).toMatch(/^Revised /)
    const listed = await open(at)
    expect(listed.map((p) => p.replace)).toEqual([AGAIN])
    expect(JSON.stringify(listed)).not.toContain('filerHash')
    expect(JSON.stringify(listed)).not.toContain(ONE)
  })

  test('6. an answer to a version revised since it was drawn writes nothing: accept, by hunk, edited, decline', async () => {
    for (const answering of [{ decision: 'accept' }, { decision: 'accept', hunks: [0] }, { decision: 'accept', final: 'mine' }, { decision: 'decline', reason: 'r' }] as const) {
      const at = begin()
      await propose(at, LINES, REWORDED, {}, ONE)
      const [drawn] = await open(at)
      const before = text(at)
      await propose(at, LINES, AGAIN, {}, ONE)
      const refused = await decide(at, drawn!.id, { ...answering, seen: proposalRevision(drawn!) })
      expect(refused).toMatchObject({ status: 409, body: { ok: false, error: PROPOSAL_SAYS.revised, stale: true } })
      expect(text(at)).toBe(before)
      const [now] = await open(at)
      expect(now).toMatchObject({ status: 'pending', replace: AGAIN })
      expect((await decide(at, now!.id, { decision: 'accept', seen: proposalRevision(now!) }))?.status).toBe(200)
      expect(text(at)).toContain(AGAIN)
    }
  })

  test('6. a page from before, that does not say what it saw, accepts what was never revised and nothing that was', async () => {
    const at = begin()
    await propose(at, LINES, REWORDED, {}, ONE)
    const [one] = await open(at)
    await propose(at, LINES, AGAIN, {}, ONE)
    expect(await decide(at, one!.id, { decision: 'accept' })).toMatchObject({ status: 409, body: { error: PROPOSAL_SAYS.unseen } })
    expect(text(at)).toContain(LINES)
    const fresh = begin()
    await propose(fresh, LINES, REWORDED)
    expect((await decide(fresh, (await open(fresh))[0]!.id, { decision: 'accept' }))?.status).toBe(200)
  })

  journey('UC-LEARNING-19',
    ["Given a revision has two changes", async () => {
      const both = begin()
      await propose(both, LINES, BOTH)
      const [two] = await open(both)
      return { both, two }
    }],
    ["When I accept only the second", async ({ both, two }) => {
      expect((await decide(both, two!.id, { decision: 'accept', hunks: [1], seen: proposalRevision(two!) }))?.status).toBe(200)
      return both
    }],
    ["Then the selected text lands and I can also supply my own wording", async (both) => {
      expect(text(both)).toContain(AGAIN)
      const own = begin()
      await propose(own, LINES, REWORDED)
      const [one] = await open(own)
      expect((await decide(own, one!.id, { decision: 'accept', final: AGAIN, seen: proposalRevision(one!) }))?.status).toBe(200)
      expect(text(own)).toContain(AGAIN)
    }],
  )

  test('an answer that is neither is refused', async () => {
    const at = begin()
    await propose(at, LINES, REWORDED)
    expect((await decide(at, (await open(at))[0]!.id, { decision: 'withdraw' }))?.status).toBe(400)
  })
})

describe('on the page', () => {
  const realFetch = globalThis.fetch
  afterEach(() => {
    cleanup()
    globalThis.fetch = realFetch
    document.getElementById('ticket')?.remove()
    document.documentElement.className = ''
  })

  test('6. Accept and Decline send the version on screen; one revised meanwhile is said, drawn anew, and then taken', async () => {
    resetServerStanding()
    mailbox.forget?.()
    const at = begin()
    await propose(at, LINES, REWORDED, {}, ONE)
    const island = document.createElement('script')
    island.id = 'ticket'
    island.type = 'application/json'
    island.textContent = JSON.stringify(TICKET)
    document.body.appendChild(island)
    const posted: Record<string, unknown>[] = []
    globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
      const to = new URL(String(url), 'http://127.0.0.1')
      const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null
      if (to.pathname === '/api/proposal') posted.push(body!)
      const ticket = (init.headers as Record<string, string> | undefined)?.['x-module-ticket'] ?? null
      const said = answer((init.method ?? 'GET').toUpperCase(), to.pathname, to.searchParams, body, ticket)
      return new Response(JSON.stringify(said?.body ?? null), { status: said?.status ?? 404 })
    }) as unknown as typeof fetch
    render(<App />)
    await act(async () => {
      window.postMessage({ type: 'kehikot.hello', protocol: 2, session: 's', state: null, context: { project: 'thesis', projectPath: at, epic: EPIC, theme: 'dark' } }, '*')
      await new Promise((resolve) => setTimeout(resolve, 40))
    })
    fireEvent.click(await screen.findByRole('button', { name: 'Review' }))
    await screen.findByText('shade')
    const [drawn] = await open(at)
    await propose(at, LINES, AGAIN, {}, ONE)
    fireEvent.click(screen.getByRole('button', { name: 'Accept' }))
    await screen.findByText(PROPOSAL_SAYS.revised)
    expect(posted[0]).toMatchObject({ decision: 'accept', seen: proposalRevision(drawn!) })
    expect(text(at)).toContain(LINES)
    await screen.findByText('forked')
    const [now] = await open(at)
    fireEvent.click(screen.getByRole('button', { name: 'Decline' }))
    await waitFor(() => expect(posted).toHaveLength(2))
    expect(posted[1]).toMatchObject({ decision: 'decline', seen: proposalRevision(now!) })
    await waitFor(async () => expect(await open(at)).toEqual([]))
    expect(text(at)).toContain(LINES)
  })
})
