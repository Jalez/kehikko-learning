import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { KEHIKOT_DIR } from 'kehikot-module-protocol'
import { proposalRevision, type ShownProposal } from 'kehikot-module-protocol/proposals'

import { TICKET, answerAt as answer } from '../doors.ts'

/**
 * A proposed change is found again as the words it quoted, never inside longer ones (protocol 2.115.2), through this
 * module's own accept path: "want" is not found in "wanted", and accepting it never writes "wantsed".
 */

const EPIC = 'modes-are-modules'
let dir = ''
let n = 0
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'learning-words-')))
  delete process.env.LEARNING_PROJECT
  delete process.env.KEHIKOT_PROJECT
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const fileOf = (at: string) => join(at, KEHIKOT_DIR, 'learning', `${EPIC}.md`)
const text = (at: string): string => readFileSync(fileOf(at), 'utf8')
const named = (at: string) => ({ project: at, epic: EPIC })

function rpc(name: string, args: Record<string, unknown>): string {
  const reply = answer('POST', '/mcp', new URLSearchParams(), { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, null)
  return (reply?.body as { result?: { content?: { text?: string }[] } }).result?.content?.[0]?.text ?? ''
}
/** A project of its own, with one question whose why says "want". */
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
    why: 'Two agents want a say in it.',
    path: 'chapters/bridge.tex',
    quote: 'the manifest is the smallest half of this program',
  })
  expect(text(at)).toContain('want a say')
  return at
}
const open = (at: string): ShownProposal[] =>
  (answer('GET', '/api/proposals', new URLSearchParams(named(at)), null, TICKET)?.body as { proposals: ShownProposal[] }).proposals
const decide = (at: string, id: string, body: Record<string, unknown>) => answer('POST', '/api/proposal', new URLSearchParams(), { ...named(at), id, ...body }, TICKET)

describe('a quote is found as the words it was (protocol 2.115.2)', () => {
  test('accepting a proposal quoting "want" never matches inside "wanted"', () => {
    const at = begin()
    expect(rpc('propose_change', { ...named(at), find: 'want', replace: 'wants', why: 'w' })).toMatch(/^Filed as /)
    /* The words change under it: "want" is now only the start of "wanted". */
    const changed = text(at).replace('want', 'wanted')
    writeFileSync(fileOf(at), changed)
    const [one] = open(at)
    const reply = decide(at, one!.id, { decision: 'accept', seen: proposalRevision(one!) })
    expect(text(at)).toBe(changed)
    expect(text(at)).not.toContain('wantsed')
    expect(reply?.status).not.toBe(200)
  })

  test('one damaged entry in the book does not lose the others', () => {
    const at = begin()
    rpc('propose_change', { ...named(at), find: 'want', replace: 'wish', why: 'w' })
    const file = join(at, KEHIKOT_DIR, 'learning', 'proposals', 'all.json')
    const book = JSON.parse(readFileSync(file, 'utf8')) as { proposals: unknown[] }
    book.proposals.push({ id: 'odd', note: 'not a proposal' })
    writeFileSync(file, JSON.stringify(book))
    rpc('propose_change', { ...named(at), find: 'say', replace: 'voice', why: 'w' })
    const after = JSON.parse(readFileSync(file, 'utf8')) as { proposals: { id: string }[] }
    expect(after.proposals.map((p) => p.id)).toContain('odd')
    expect(after.proposals.length).toBe(3)
    expect(open(at).map((p) => p.replace).sort()).toEqual(['voice', 'wish'])
  })
})
