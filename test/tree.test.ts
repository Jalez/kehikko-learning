import { journey } from '../behaviour/journey.ts'
import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { answerAt, setTreeAsker, treeAt } from '../doors.ts'
import { SITE } from '../proposals.ts'
import { change, epicsOf, forEpic, questionStates, quizHistory, readQuiz, score, scoreShown, shownEpic, standings, undoQuiz, withKeyUnder, writeQuiz, type Op, type TreeAt } from '../quiz/questions.ts'

/**
 * Learning on the tree of spaces: each space's questions in its own folder, at every depth and Root
 * included; a read of a space is its own questions and every space's under it, nested like the tree;
 * answers and the shown order in Root's folder; the flat folder moved in once, and kept.
 */

let dir = ''
let P = ''
const PAPER = 'So the manifest is the smallest half of this program, and the only half a host reads.'

/** Root → auth → login → otp (depth 3), and billing beside auth. */
const TREE: TreeAt = {
  tree: [
    { id: 'auth', name: 'Auth', children: [{ id: 'login', name: 'Login', children: [{ id: 'otp', name: 'OTP', children: [] }] }] },
    { id: 'billing', name: 'Billing', children: [] },
  ],
  holds: [],
}
const SPACES = [['auth'], ['auth', 'login'], ['auth', 'login', 'otp'], ['billing']]

const spaceDir = (ids: string[]) => join(P, '.kehikot', ...ids.flatMap((id) => ['spaces', id]))
const ours = (ids: string[], name: string) => join(spaceDir(ids), 'modules', 'learning', name)

/** What the host makes when it moves a project to the tree: Root's switch, and a folder per space. */
function moveProjectToTree(spaces = SPACES): void {
  mkdirSync(join(P, '.kehikot', 'modules', 'host'), { recursive: true })
  writeFileSync(join(P, '.kehikot', 'modules', 'host', 'space.json'), '{}')
  for (const ids of spaces) mkdirSync(spaceDir(ids), { recursive: true })
}

beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'learning-tree-')))
  P = join(dir, 'project')
  mkdirSync(join(P, 'chapters'), { recursive: true })
  writeFileSync(join(P, 'chapters', 'bridge.tex'), PAPER)
})

afterEach(() => {
  setTreeAsker(null)
  rmSync(dir, { recursive: true, force: true })
})

function add(epic: string, question: string, at: TreeAt | null = TREE, over: Partial<Extract<Op, { op: 'add' }>> = {}): string {
  const out = change(
    {
      op: 'add',
      project: P,
      epic,
      question,
      options: ['Which tab the page gets', 'What colour the container is'],
      answer: 0,
      why: 'Because.',
      path: 'chapters/bridge.tex',
      quote: 'the manifest is the smallest half',
      ...over,
    },
    at,
  )
  if (!out.ok) throw new Error(out.error)
  return out.id
}

describe('each space keeps its own questions', () => {
  test('at Root, at depth 1 and at depth 3, each in its own folder', () => {
    moveProjectToTree()
    add('/', 'Root one')
    add('auth', 'Auth one')
    add('auth/login/otp', 'OTP one')
    expect(readFileSync(join(P, '.kehikot', 'modules', 'learning', 'questions.md'), 'utf8')).toContain('Root one')
    expect(readFileSync(ours(['auth'], 'questions.md'), 'utf8')).toContain('Auth one')
    expect(readFileSync(ours(['auth', 'login', 'otp'], 'questions.md'), 'utf8')).toContain('OTP one')
    /* The history follows its file. */
    expect(existsSync(ours(['auth', 'login', 'otp'], 'history.json'))).toBe(true)
    expect(existsSync(join(P, '.kehikot', 'learning'))).toBe(false)
  })

  test('a read is the space and its whole subtree, in the tree’s order; Root reads everything', () => {
    moveProjectToTree()
    add('auth/login/otp', 'OTP one')
    add('billing', 'Billing one')
    add('auth', 'Auth one')
    add('/', 'Root one')
    expect(forEpic(P, '/', TREE).questions.map((q) => q.question)).toEqual(['Root one', 'Auth one', 'OTP one', 'Billing one'])
    const auth = forEpic(P, 'auth', TREE).questions
    expect(auth.map((q) => [q.question, q.under])).toEqual([['Auth one', undefined], ['OTP one', 'Login › OTP']])
    expect(forEpic(P, 'auth/login/otp', TREE).questions.map((q) => [q.question, q.under])).toEqual([['OTP one', undefined]])
  })

  journey('UC-LEARNING-5',
    ["Given two branches contain questions", async () => {
      moveProjectToTree()
      const otp = add('auth/login/otp', 'OTP one')
      add('auth', 'Auth one')
      add('billing', 'Billing one')
      return otp
    }],
    ["When I answer a nested question correctly", async (otp) => {
      expect('scored' in score(P, 'auth/login/otp', otp, 0, TREE)).toBe(true)
    }],
    ["Then the score rolls up through its ancestors", async () => {
      const rows = standings(P, TREE, '/').standings
      expect(rows.map((row) => [row.epic, row.depth, row.questions, row.answered, row.right])).toEqual([
        ['/', 0, 3, 1, 1],
        ['auth', 1, 2, 1, 1],
        ['auth/login', 2, 1, 1, 1],
        ['auth/login/otp', 3, 1, 1, 1],
        ['billing', 1, 1, 0, 0],
      ])
      const under = withKeyUnder(P, 'auth', TREE).spaces
      expect(under.map((one) => [one.key, one.depth, one.total.questions, one.total.right])).toEqual([
        ['auth', 0, 2, 1],
        ['auth/login', 1, 1, 1],
        ['auth/login/otp', 2, 1, 1],
      ])
      expect(questionStates(P, 'auth', TREE).states.map((one) => [one.epic, one.state])).toEqual([
        ['auth', 'unanswered'],
        ['auth/login/otp', 'answered'],
      ])
    }],
  )

  journey('UC-LEARNING-4',
    ["Given Root shows a nested question", async () => {
      moveProjectToTree()
      const otp = add('auth/login/otp', 'OTP one')
      const shown = shownEpic(P, '/', TREE)
      expect(shown.order).not.toBeNull()
      return { otp, shown }
    }],
    ["When I answer from Root", async ({ otp, shown }) => {
      const out = scoreShown(P, '/', otp, 0, shown.order!, TREE)
      return out
    }],
    ["Then the answer belongs to its space and retaking the branch clears it", async (out) => {
      expect('scored' in out).toBe(true)
      const answers = JSON.parse(readFileSync(join(P, '.kehikot', 'modules', 'learning', 'answers.json'), 'utf8'))
      expect(Object.keys(answers)).toEqual(['auth/login/otp'])
      expect(Object.keys(JSON.parse(readFileSync(join(P, '.kehikot', 'modules', 'learning', 'order.json'), 'utf8')))).toEqual(['auth/login/otp'])
      /* A retake of a space is a retake of its subtree. */
      expect(change({ op: 'retake', project: P, epic: 'auth' }, TREE)).toMatchObject({ ok: true, said: '1 answer forgotten for auth' })
    }],
  )

  journey('UC-LEARNING-12',
    ["Given I read a nested quiz", async () => {
      moveProjectToTree()
      add('auth/login/otp', 'OTP one')
      const read = readQuiz(P, 'auth/login/otp', TREE)
      if (!('file' in read)) throw new Error(read.error)
      return read
    }],
    ["When I edit its Markdown", async (read) => {
      const wrote = writeQuiz(P, 'auth/login/otp', `${read.file.text}\n`, read.file.version, 's1', TREE)
      return { read, wrote }
    }],
    ["Then its history lets me undo the edit in that space", async ({ read, wrote }) => {
      expect('file' in wrote).toBe(true)
      const trail = quizHistory(P, 'auth/login/otp', TREE)
      if (!('entries' in trail)) throw new Error(trail.error)
      expect(trail.entries.map((one) => one.epic)).toEqual(['auth/login/otp', 'auth/login/otp'])
      expect('file' in undoQuiz(P, 'auth/login/otp', trail.entries[0]!.id, TREE)).toBe(true)
      expect(epicsOf(P, read.file.text.match(/id: (\w+)/)![1]!, TREE)).toEqual(['auth/login/otp'])
    }],
  )

  test('without the tree from the host, or into a space that is not there, nothing is read or written', () => {
    moveProjectToTree()
    expect(forEpic(P, 'auth', null).trouble).toContain('no Kehikot host said what that tree is')
    expect(() => add('auth', 'x', null)).toThrow()
    expect(() => add('nowhere', 'x')).toThrow(/not a space/)
    /* A space the tree has and the disk has not: its folder is the host's to make. */
    moveProjectToTree([])
    const tree: TreeAt = { tree: [...TREE.tree, { id: 'gone', name: 'Gone', children: [] }], holds: [] }
    expect(() => add('gone', 'x', tree)).toThrow(/no folder/)
    expect(existsSync(spaceDir(['gone']))).toBe(false)
  })
})

describe('the move into the tree', () => {
  test('once, on the first read: each epic to the space that holds it now, answers and order re-keyed in Root, the flat folder kept', () => {
    const login = add('login', 'Login epic', null)
    add('auth', 'Auth epic', null)
    add('retired', 'Retired epic', null)
    expect('scored' in score(P, 'login', login, 0)).toBe(true)
    shownEpic(P, 'login')
    const flat = join(P, '.kehikot', 'learning')
    const before = readFileSync(join(flat, 'login.md'), 'utf8')

    moveProjectToTree()
    /* `login` was a top-level epic and has since been moved under auth: holds says so. */
    const at: TreeAt = { ...TREE, holds: [{ epic: 'login', path: ['auth', 'login'] }] }
    expect(forEpic(P, '/', at).questions.map((q) => q.question)).toEqual(['Auth epic', 'Login epic'])
    expect(readFileSync(ours(['auth', 'login'], 'questions.md'), 'utf8')).toBe(before)
    expect(JSON.parse(readFileSync(ours(['auth', 'login'], 'history.json'), 'utf8')).entries[0].epic).toBe('auth/login')
    const root = join(P, '.kehikot', 'modules', 'learning')
    expect(Object.keys(JSON.parse(readFileSync(join(root, 'answers.json'), 'utf8')))).toEqual(['auth/login'])
    expect(Object.keys(JSON.parse(readFileSync(join(root, 'order.json'), 'utf8')))).toEqual(['auth/login'])
    expect(existsSync(join(root, 'moved.json'))).toBe(true)
    /* The answer came along: the question still counts as answered. */
    expect(forEpic(P, 'auth/login', at).questions[0]!.attempts).toHaveLength(1)
    /* An epic no space holds stays in the flat folder, which is kept whole. */
    expect(readFileSync(join(flat, 'login.md'), 'utf8')).toBe(before)
    expect(existsSync(join(flat, 'retired.md'))).toBe(true)
  })

  test('a space the host moves takes its questions and history, and Root’s answers follow it once', () => {
    moveProjectToTree()
    const otp = add('auth/login/otp', 'OTP one')
    expect('scored' in score(P, 'auth/login/otp', otp, 0, TREE)).toBe(true)
    /* The host moves otp under billing: its folder, and the move in its log. */
    mkdirSync(join(spaceDir(['billing']), 'spaces'), { recursive: true })
    const { renameSync } = require('node:fs') as typeof import('node:fs')
    renameSync(spaceDir(['auth', 'login', 'otp']), spaceDir(['billing', 'otp']))
    writeFileSync(join(P, '.kehikot', 'modules', 'host', 'moves.json'), JSON.stringify({ version: 1, moves: [{ at: '2026-12-09T10:00:00.000Z', from: ['auth', 'login', 'otp'], to: ['billing', 'otp'], done: true }] }))
    const moved: TreeAt = {
      tree: [
        { id: 'auth', name: 'Auth', children: [{ id: 'login', name: 'Login', children: [] }] },
        { id: 'billing', name: 'Billing', children: [{ id: 'otp', name: 'OTP', children: [] }] },
      ],
      holds: [],
    }
    const read = forEpic(P, 'billing', moved).questions
    expect(read.map((q) => [q.question, q.under, q.attempts.length])).toEqual([['OTP one', 'OTP', 1]])
    const root = join(P, '.kehikot', 'modules', 'learning')
    expect(Object.keys(JSON.parse(readFileSync(join(root, 'answers.json'), 'utf8')))).toEqual(['billing/otp'])
    /* Followed once: a space made later where otp used to be is a new space, and answers written under its key stay its own. */
    writeFileSync(join(root, 'answers.json'), JSON.stringify({ 'billing/otp': {}, 'auth/login/otp': { x: [] } }))
    forEpic(P, 'billing', moved)
    expect(Object.keys(JSON.parse(readFileSync(join(root, 'answers.json'), 'utf8'))).sort()).toEqual(['auth/login/otp', 'billing/otp'])
  })
})

describe('the doors on the tree', () => {
  test('the tree is asked of the host, and quizzes reads a space nested with everything under it', async () => {
    moveProjectToTree()
    setTreeAsker(async () => TREE)
    expect(await treeAt(P)).toEqual(TREE)
    add('auth', 'Auth one')
    add('auth/login/otp', 'OTP one')
    const reply = answerAt('POST', '/mcp', new URLSearchParams(), { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'quizzes', arguments: { project: P, space: 'auth' } } }, null, TREE)
    const said = (reply?.body as { result: { content: { text: string }[] } }).result.content[0]!.text
    expect(said).toContain('## Auth (space auth) — 2 questions')
    expect(said).toContain('#### Auth › Login › OTP (space auth/login/otp) — 1 question')
    expect(said.indexOf('Auth one')).toBeLessThan(said.indexOf('OTP one'))
    const added = answerAt('POST', '/mcp', new URLSearchParams(), { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'add_quiz', arguments: { project: P, space: ['billing'], question: 'Billing one', options: ['a', 'b'], answer: 1, path: 'chapters/bridge.tex', quote: 'the only half a host reads' } } }, null, TREE)
    expect((added?.body as { result: { isError?: boolean } }).result.isError).toBeUndefined()
    expect(readFileSync(ours(['billing'], 'questions.md'), 'utf8')).toContain('Billing one')
  })
})

describe('the proposals book on the tree (protocol 2.144.0)', () => {
  test("moved with the rest to Root's folder, and the protocol's keeper reads it there, never the flat one again", () => {
    const flat = join(P, '.kehikot', 'learning', 'proposals')
    mkdirSync(flat, { recursive: true })
    const book = { proposals: [{ id: 'p-1' }] }
    writeFileSync(join(flat, 'all.json'), JSON.stringify(book))
    moveProjectToTree()
    readQuiz(P, 'auth', TREE)
    expect(JSON.parse(readFileSync(ours([], 'proposals/all.json'), 'utf8'))).toEqual(book)
    expect(SITE.keeper.read(P).odd).toHaveLength(1)
    rmSync(join(flat, 'all.json'))
    expect(SITE.keeper.read(P).odd).toHaveLength(1)
  })
})
