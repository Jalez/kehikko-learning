import { createHash, randomBytes } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { dirname, isAbsolute, relative, sep } from 'node:path'

import { findQuote, flatten, nodeOf, normaliseQuote, resolveSource, rollUp, rooted, spaceSaid, uncitable, type SubtreeNode } from 'kehikot-module-protocol'
import { z } from 'zod'

import { citedText, dataFile, makeDir, onTree, put, rootOf, type TreeAt } from '../store.ts'
import { wrote as fileGone } from './news.ts'
import { history, kept, record, type Spot } from './history.ts'
import { emptyQuiz, idOf, keyOf, parseQuiz, quizProblems, serialiseQuiz, writable, type Question, type Quiz } from './format.ts'
import { idsOfKey, keyOfIds, ROOT_KEY } from './key.ts'
import { migrate, type Answers, type Stored } from './migrate.ts'
import { orderTag, shownOrder, toFile, toShown } from './order.ts'
import { ANSWERS, ORDER, QUESTIONS, moveIntoTree, settleMoves } from './tree.ts'
import type { Asked, Attempt, Cited, HistoryEntry, QuizFile, Standing } from './types.ts'

export type { TreeAt }

/**
 * One project's questions and answers, as two kinds of file in
 * `<project>/.kehikot/learning/`:
 *
 * - `<epic>.md` — that epic's questions, their options, which one is right,
 *   the explanations and the sources. Written by an agent through the MCP door
 *   or by a person in any editor; `format.ts` is the only reader and writer.
 * - `answers.json` — what a reader answered, by epic and question id. Kept out
 *   of the Markdown on purpose: an answer is a record of what a person did,
 *   not material to edit, and only `score` adds to it.
 *
 * ## On the tree of spaces
 *
 * Once the host has moved the project to the tree, the questions are kept per
 * SPACE, at every depth and Root included: each space's `questions.md` (and
 * its undo trail) in its own `modules/learning/`, and `answers.json` and
 * `order.json` in Root's, keyed by space (`quiz/key.ts`). Every function here
 * takes the tree (`TreeAt`, from the host's `spaces.tree`; null before the
 * move) and a key. A key's OWN file is what is written, edited and undone; a
 * READ of a key is its whole subtree, nested like the tree, in the tree's
 * order — the space's own questions, then each sub-space's — and what a space
 * adds up to is rolled up with the protocol's `rollUp`. Root shows everything.
 * Before the move, a key is an epic and its subtree is itself.
 *
 * Every string that reaches this store comes from outside the process, so each
 * is bounded, once, by the numbers below; the doors interpolate them into
 * their own sentences rather than restating them.
 */
export const MAX_EPIC = 80
/** A space's key: its ids joined with `/` (`quiz/key.ts`). */
export const MAX_KEY = 600
export const MAX_QUESTION = 600
export const MAX_OPTION = 240
export const MIN_OPTIONS = 2
export const MAX_OPTIONS = 8
export const MAX_WHY = 1200
export const MAX_PATH = 480
export const MAX_QUOTE = 2000
export const MAX_ID = 64
/** Per epic. A file that grows without bound is a page that stops loading. */
export const MAX_QUESTIONS = 2000
/** How many attempts at one question are kept. The OLDEST go: the interesting one is the latest. */
export const MAX_ATTEMPTS = 12

/**
 * What an epic slug looks like — and so what a quiz file may be called. SHAPE,
 * not membership: no dot, slash or backslash, so no character in it can leave
 * the folder.
 */
export const SLUG = /^[a-z0-9-]+$/

const answersSchema = z.record(z.record(z.array(z.object({ chose: z.number().int(), right: z.boolean(), at: z.string(), of: z.string().optional() }))))

const NO_TREE =
  'This project keeps its data in its tree of spaces, and no Kehikot host said what that tree is, so no question was '
  + 'read and nothing was written. Open the project in Kehikot.'

/**
 * Where a project's questions are, settled once per call: its resolved root, and on the tree the
 * project's rooted tree (the flat folder moved in first, once, and Root's keys following the host's
 * moves). `tree` is null before the move.
 */
interface Where {
  root: string
  tree: SubtreeNode | null
}

function whereOf(projectPath: string | null | undefined, at: TreeAt | null): { where: Where } | { trouble: string | null; nowhere: boolean } {
  const root = rootOf(projectPath)
  if (root === null) {
    const { trouble } = dataFile(projectPath, ANSWERS)
    return { trouble, nowhere: trouble === null }
  }
  if (!onTree(root)) return { where: { root, tree: null } }
  if (!at) return { trouble: NO_TREE, nowhere: false }
  const moved = moveIntoTree(root, at)
  if (moved) return { trouble: moved, nowhere: false }
  settleMoves(root)
  return { where: { root, tree: rooted(at.tree) } }
}

/** The folder Root's files are in: Root's on the tree, the flat one before it. */
const rootSpace = (where: Where): string[] | undefined => (where.tree ? [] : undefined)

/** Where one key's own questions are, or null when the key names no space here (not a key, or a space the tree has not got). */
function spotOf(where: Where, key: string): (Spot & { file: string; node: SubtreeNode | null }) | null {
  if (!where.tree) return SLUG.test(key) ? { key, file: `${key}.md`, node: null } : null
  const ids = idsOfKey(key)
  const node = ids ? nodeOf(where.tree, ids) : null
  return node ? { key: keyOfIds(node.ids), space: node.ids, file: QUESTIONS, node } : null
}

/**
 * Every key a READ of `key` covers, in the order it shows them: the key itself, then each space under
 * it, pre-order in the tree's order (the protocol's `flatten`). Before the move, the key alone.
 */
function keysUnder(where: Where, key: string): string[] {
  const own = spotOf(where, key)
  if (!own) return []
  return own.node ? flatten(own.node).map((one) => keyOfIds(one.node.ids)) : [own.key]
}

/** What a question from a sub-space is shown under: the sub-space's names below the viewed space. Null for the viewed space's own. */
function underOf(where: Where, view: string, key: string): string | null {
  if (key === view || !where.tree) return null
  const node = spotOf(where, key)?.node
  const top = spotOf(where, view)?.node
  return node && top ? spaceSaid(node.path.slice(top.depth)) : null
}

/** One key's quiz, open. */
interface Held {
  quiz: Quiz
  /** The file as it is on disk, or null when there is none: what an undo puts back. */
  text: string | null
  /** Every key's answers, so a write puts the others back untouched. */
  all: Answers
  /** The resolved project root: what every source path is relative to. */
  root: string
  where: Where
  /** Where this key's own file is. */
  spot: Spot & { file: string }
}

/**
 * Three states, and collapsing any two of them destroys something.
 *
 * `nowhere` is no project open: an ordinary state with a screen of its own,
 * and NOT an empty store, because a caller handed one would go on to write it.
 * `trouble` is a project that was named and could not be used, or a file that
 * will not parse — which is never treated as empty either: everything here was
 * written by somebody, and a program that read a broken file as "nothing here"
 * would write over the recoverable original on the next save.
 */
type Opened = { held: Held; trouble: null; nowhere: false } | { held: null; trouble: string | null; nowhere: boolean }

/** What every reader here answers with, beyond its own material. */
export interface Read {
  trouble: string | null
  nowhere: boolean
}

function open(projectPath: string | null | undefined, epic: string, at: TreeAt | null): Opened {
  const found = whereOf(projectPath, at)
  if (!('where' in found)) return { held: null, ...found }
  const { where } = found
  const answers = dataFile(where.root, ANSWERS, rootSpace(where))
  if (answers.path === null) return { held: null, trouble: answers.trouble, nowhere: answers.trouble === null }
  const refused = (trouble: string): Opened => ({ held: null, trouble, nowhere: false })

  let all: Answers = {}
  if (existsSync(answers.path)) {
    try {
      all = answersSchema.parse(JSON.parse(readFileSync(answers.path, 'utf8')))
    } catch (e) {
      return refused(
        `${answers.path} could not be read (${e instanceof Error ? (e.message.split('\n')[0] ?? '') : String(e)}), so no `
        + 'question is being shown and nothing will be written over it. Every answer in that file is recoverable: fix '
        + 'or move it.',
      )
    }
  }
  /* On the tree an old `questions.json` was moved with the rest (`moveIntoTree`). */
  if (!where.tree) {
    const unmoved = migrate(where.root, all, answers.path)
    if (unmoved) return refused(unmoved)
  }

  /* A file that is not there is an empty quiz and not trouble: it is what an
     epic nobody has written a question about looks like. */
  const spot = spotOf(where, epic) ?? { key: epic, file: '', node: null }
  let text: string | null = null
  if (spot.file) {
    const file = dataFile(where.root, spot.file, spot.space)
    if (file.trouble) return refused(file.trouble)
    if (file.path !== null && existsSync(file.path)) text = readFileSync(file.path, 'utf8')
  }
  return { held: { quiz: text === null ? emptyQuiz() : parseQuiz(text), text, all, root: where.root, where, spot }, trouble: null, nowhere: false }
}

/**
 * Write one file, making the folder first. `makeDir` is called here and nowhere
 * on the read path, so opening a container against a repository leaves no
 * `.kehikot` in it until somebody writes something. A sentence when it could
 * not be done. `space`: the space's folder on the tree; `undefined`, the flat folder.
 */
function save(projectPath: string | null | undefined, name: string, text: string, space?: readonly string[]): string | null {
  const { dir, trouble } = makeDir(projectPath, space)
  if (trouble) return trouble
  const { path, trouble: after } = dir === null ? { path: null, trouble: null } : dataFile(projectPath, name, space)
  if (after) return after
  if (path === null) return NOWHERE
  put(path, text)
  return null
}

const saveAnswers = (held: Held) => save(held.root, ANSWERS, `${JSON.stringify(held.all, null, 1)}\n`, rootSpace(held.where))

/** Write a key's own quiz file. */
const saveQuiz = (held: Held, text: string) => (held.spot.file ? save(held.root, held.spot.file, text, held.spot.space) : NOWHERE)

/** Each question's source, looked for in its file. One read per file. */
function citer(held: Held): (question: Question) => Cited | null {
  const files = new Map<string, string | null>()
  return (question) => {
    const source = held.quiz.sources.find((one) => one.label === question.label)
    if (!source) return null
    if (!files.has(source.path)) files.set(source.path, citedText(held.root, source.path))
    return resolveSource(source, files.get(source.path) ?? null)
  }
}

/**
 * What an attempt was made against: the options, in order, and which one was
 * the key. Kept with each attempt (`of`), never sent to a page — four guesses
 * at the key would reproduce it.
 */
function stamp(question: Question): string {
  return idOf(JSON.stringify([question.options, question.correct]))
}

/**
 * The attempts that still say something about this question.
 *
 * A quiz file can be edited after it was answered. An answer is kept while the
 * question's OPTIONS AND KEY are what they were when it was given — rewording
 * the question, its explanation or its source keeps it — and stops counting
 * the moment either changes: "you chose 2 and were wrong" about options that
 * have since been reordered, or a key that has since moved, is a sentence about
 * a different question, and it would put a stale "correct" on screen. The
 * question is then simply unanswered again, key withheld again; the old
 * attempts stay in `answers.json`, and count once more if the edit is undone.
 *
 * Attempts from before this was recorded carry no `of`, and are kept while
 * they are at least consistent with the key as it is now.
 */
function counted(question: Question, stored: Stored[] = []): Attempt[] {
  const now = stamp(question)
  const key = keyOf(question)
  return stored
    .filter((one) => (one.of === undefined ? one.chose < question.options.length && one.right === (one.chose === key) : one.of === now))
    .map(({ chose, right, at }) => ({ chose, right, at }))
}

/* ------------------------------------------------------------------------ *
 * The one rule this module exists to enforce
 * ------------------------------------------------------------------------ */

/**
 * A question, as a page is allowed to know it.
 *
 * **The key lives in the Markdown file, on disk, and it crosses the wire
 * exactly once per question: in the reply to the request that submitted an
 * answer.** The answering page is never sent the file (the editor is, on a
 * person's press: see `readQuiz`). That is not the obvious build — a
 * quiz could be handed everything and simply not draw the key — and it is
 * worthless here, because an agent reading the page (which agents in this
 * workspace do, routinely) would hold the key to every question on screen and
 * would use it while being helpful.
 *
 * So this is a projection, not a filter: `answer` and `why` are `null` until
 * the question has an attempt against it, at which point the key is the
 * reader's and is shown. `score()` grades server-side, so the browser never
 * holds the material to grade with.
 *
 * **A `Question` never leaves this process. An `Asked` is what leaves. The
 * only function that makes one is here.**
 */
export function asked(question: Question, attempts: Attempt[], source: Cited | null): Asked {
  const answered = attempts.length > 0
  return {
    id: question.id,
    question: question.question,
    options: question.options,
    source,
    attempts,
    answer: answered ? keyOf(question) : null,
    why: answered ? question.why : null,
  }
}

/* ------------------------------------------------------------------------ *
 * Reading
 * ------------------------------------------------------------------------ */

/** What the order falls back to when `order.json` cannot be written: stable for as long as this process lives. */
const PROCESS_SALT = randomBytes(16).toString('hex')

/**
 * The secret half of a key's shown order, kept in `order.json` beside the
 * answers (Root's, on the tree) and never sent anywhere.
 *
 * Minted the first time the key's questions are served to the page, so the
 * order is the same on every poll, after a reload and across a restart of this
 * server; `fresh` replaces it, which is what a retake does — the positions
 * somebody learned on the last pass are not the positions on the next.
 *
 * It is the one thing here written on a read, and only into a folder that
 * already holds the quiz file it is about. A file that is missing or unreadable
 * is minted again: nothing in it is anybody's work.
 */
function saltOf(where: Where, epic: string, fresh = false): string {
  const { path } = dataFile(where.root, ORDER, rootSpace(where))
  let all: Record<string, string> = {}
  try {
    if (path !== null && existsSync(path)) all = z.record(z.string()).parse(JSON.parse(readFileSync(path, 'utf8')))
  } catch {
    all = {}
  }
  if (!fresh && all[epic]) return all[epic]
  const salt = randomBytes(16).toString('hex')
  return save(where.root, ORDER, `${JSON.stringify({ ...all, [epic]: salt }, null, 1)}\n`, rootSpace(where)) === null ? salt : PROCESS_SALT
}

/** One question with its options in the shown order, and every index in it moved to match. */
function shown(one: Asked, salt: string): Asked {
  const order = shownOrder(`${salt}\n${one.id}`, one.options)
  return {
    ...one,
    options: order.map((file) => one.options[file]!),
    attempts: one.attempts.map((attempt) => ({ ...attempt, chose: toShown(order, attempt.chose) })),
    answer: one.answer === null ? null : toShown(order, one.answer),
  }
}

/** One key's own askable questions, as a page may know them, each with the key it is kept under. */
function askedOf(held: Held): Asked[] {
  const cite = citer(held)
  const answers = held.all[held.spot.key] ?? {}
  return held.quiz.questions
    .filter((question) => keyOf(question) !== null)
    .map((question) => asked(question, counted(question, answers[question.id]), cite(question)))
}

/** A read of every key under `epic` (`keysUnder`), each opened once, in the order a view shows them; or why not. */
function openUnder(projectPath: string | null | undefined, epic: string, at: TreeAt | null): { opened: Held[]; where: Where | null } & Read {
  const first = open(projectPath, epic, at)
  if (!first.held) return { opened: [], where: null, trouble: first.trouble, nowhere: first.nowhere }
  const { where } = first.held
  const opened: Held[] = []
  for (const key of keysUnder(where, epic)) {
    const one = key === first.held.spot.key ? first : open(projectPath, key, at)
    if (!one.held) return { opened: [], where, trouble: one.trouble, nowhere: false }
    opened.push(one.held)
  }
  if (!opened.length) opened.push(first.held)
  return { opened, where, trouble: null, nowhere: false }
}

/** The name the dealing of a view's questions is told by: every salt of a key with questions in it, in the view's order. */
const dealingOf = (salts: string[]): string | null => (salts.length ? orderTag(salts.join('\n')) : null)

/**
 * One key's questions AS THE PAGE IS SENT THEM: `forEpic`, with each
 * question's options shuffled (`quiz/order.ts`). The page never sees file
 * order, nor anything it could be worked out from — the options are simply in
 * another order, and `attempts[].chose` and `answer` are positions in it.
 *
 * `order` names this dealing (`orderTag`), for the page to send back with an
 * answer; null when there is nothing to answer.
 */
export function shownEpic(projectPath: string | null | undefined, epic: string, at: TreeAt | null = null): ReturnType<typeof forEpic> & { order: string | null } {
  const { opened, where, trouble, nowhere } = openUnder(projectPath, epic, at)
  if (!where) return { questions: [], problems: [], trouble, nowhere, order: null }
  const questions: Asked[] = []
  const salts: string[] = []
  for (const held of opened) {
    const mine = askedOf(held)
    if (!mine.length) continue
    const salt = saltOf(where, held.spot.key)
    salts.push(salt)
    const under = underOf(where, epic, held.spot.key)
    questions.push(...mine.map((one) => ({ ...shown(one, salt), ...(under ? { under } : {}) })))
  }
  return { questions, problems: problemsOf(where, epic, opened), trouble, nowhere, order: dealingOf(salts) }
}

/** What is wrong with the files of a view: the key's own as they are, a sub-space's under its file's name. */
function problemsOf(where: Where, epic: string, opened: Held[]): string[] {
  return opened.flatMap((held) => {
    const problems = quizProblems(held.quiz)
    return held.spot.key === epic ? problems : problems.map((problem) => `${fileIn(where, held.spot)}: ${problem}`)
  })
}

/**
 * One key's questions, as a page is allowed to know them, in the order the
 * files have them: the key's own, then each space's under it. A question that
 * cannot be asked — no option ticked, or two — is left out, and `problems` says
 * so, in sentences that name no option.
 */
export function forEpic(projectPath: string | null | undefined, epic: string, at: TreeAt | null = null): { questions: Asked[]; problems: string[] } & Read {
  const { opened, where, trouble, nowhere } = openUnder(projectPath, epic, at)
  if (!where) return { questions: [], problems: [], trouble, nowhere }
  const questions = opened.flatMap((held) => {
    const under = underOf(where, epic, held.spot.key)
    return askedOf(held).map((one) => (under ? { ...one, under } : one))
  })
  return { questions, problems: problemsOf(where, epic, opened), trouble, nowhere }
}

/** A key's own file, relative to the project root. */
function fileIn(where: Where, spot: Spot & { file: string }): string {
  const { path } = dataFile(where.root, spot.file, spot.space)
  return path ? relative(where.root, path).split(sep).join('/') : spot.file
}

/** Where a key's own questions are, relative to the project root: what a person is told to open. */
export function fileOf(projectPath: string | null | undefined, epic: string, at: TreeAt | null = null): string {
  const found = whereOf(projectPath, at)
  const spot = 'where' in found ? spotOf(found.where, epic) : null
  return spot && 'where' in found ? fileIn(found.where, spot) : `${epic}.md`
}

/** Every key with questions of its own in this project: each epic's file before the move, every space of the tree on it. */
function epics(where: Where): string[] {
  if (where.tree) return keysUnder(where, ROOT_KEY)
  const { path } = dataFile(where.root, ANSWERS)
  if (path === null || !existsSync(dirname(path))) return []
  return readdirSync(dirname(path))
    .filter((name) => name.endsWith('.md') && SLUG.test(name.slice(0, -3)))
    .map((name) => name.slice(0, -3))
    .sort()
}

/** What a key's questions add up to: its own, before anything under it. */
function tally(questions: { attempts: Attempt[] }[]): { questions: number; answered: number; right: number } {
  const last = questions.map((question) => question.attempts.at(-1))
  return { questions: questions.length, answered: last.filter(Boolean).length, right: last.filter((one) => one?.right).length }
}

/**
 * What each key in one project adds up to. Before the move, each epic with
 * questions; on the tree, every space under `epic` (Root by default), in the
 * tree's order with its depth under it, each adding up to its own questions
 * and everything under it (the protocol's `rollUp`). A space with nothing
 * under it at all is left out.
 */
export function standings(projectPath: string | null | undefined, at: TreeAt | null = null, epic: string = ROOT_KEY): { standings: Standing[] } & Read {
  /* Opened once first, so a project still holding the old `questions.json` is
     moved before its files are listed. */
  const first = open(projectPath, epic, at)
  if (!first.held) return { standings: [], trouble: first.trouble, nowhere: first.nowhere }
  const { where } = first.held
  const own = (key: string) => {
    const held = key === first.held!.spot.key ? first.held : open(projectPath, key, at).held
    return held ? tally(askedOf(held)) : tally([])
  }
  if (!where.tree) {
    const rows: Standing[] = []
    for (const key of epics(where)) {
      const sum = own(key)
      if (sum.questions) rows.push({ epic: key, ...sum })
    }
    return { standings: rows, trouble: null, nowhere: false }
  }
  const top = spotOf(where, epic)?.node
  if (!top) return { standings: [], trouble: null, nowhere: false }
  const rows: Standing[] = []
  rollUp<ReturnType<typeof tally>, ReturnType<typeof tally>>(
    top,
    (node) => own(keyOfIds(node.ids)),
    (mine, children, node) => {
      const sum = [mine, ...children].reduce((a, b) => ({ questions: a.questions + b.questions, answered: a.answered + b.answered, right: a.right + b.right }))
      if (sum.questions) rows.push({ epic: keyOfIds(node.ids), name: node.depth ? spaceSaid(node.path) : node.name, depth: node.depth - top.depth, ...sum })
      return sum
    },
  )
  /* `rollUp` combines bottom-up; a view lists them top-down, in the tree's order. */
  const order = keysUnder(where, epic)
  rows.sort((a, b) => order.indexOf(a.epic) - order.indexOf(b.epic))
  return { standings: rows, trouble: null, nowhere: false }
}

/** One question with everything about it, key included. */
export interface Keyed {
  question: Question
  /** Null for a question that cannot be asked. */
  key: number | null
  attempts: Attempt[]
  source: Cited | null
}

/**
 * One key's OWN questions WITH the key, for the one caller entitled to it.
 *
 * Not reachable from anything the page can call. `doors.ts` uses it for the
 * MCP `quizzes` tool, which prints the key only under `reveal: true` or once a
 * reader has answered. A separate function rather than a flag on `forEpic`, so
 * that `grep -n withKey doors.ts` is the whole audit.
 */
export function withKey(projectPath: string | null | undefined, epic: string, at: TreeAt | null = null): { questions: Keyed[]; problems: string[] } & Read {
  const { held, trouble, nowhere } = open(projectPath, epic, at)
  if (!held) return { questions: [], problems: [], trouble, nowhere }
  return { questions: keyedOf(held), problems: quizProblems(held.quiz), trouble, nowhere }
}

function keyedOf(held: Held): Keyed[] {
  const cite = citer(held)
  const answers = held.all[held.spot.key] ?? {}
  return held.quiz.questions.map((question) => ({
    question,
    key: keyOf(question),
    attempts: counted(question, answers[question.id]),
    source: cite(question),
  }))
}

/** One space of a subtree read with the key: its own questions, and what it and everything under it add up to. */
export interface KeyedSpace {
  key: string
  /** What a person calls it: Root, or its names root first. */
  name: string
  /** How deep it is under the space that was read: 0 for that space. */
  depth: number
  file: string
  questions: Keyed[]
  problems: string[]
  /** Its own questions and every space's under it, rolled up (`rollUp`). */
  total: { questions: number; answered: number; right: number }
}

/**
 * `withKey` for a key and every space under it, in the order a view shows them, each with its
 * rolled-up total: what the MCP `quizzes` tool prints for a space. Before the move, the epic alone.
 */
export function withKeyUnder(projectPath: string | null | undefined, epic: string, at: TreeAt | null = null): { spaces: KeyedSpace[] } & Read {
  const { opened, where, trouble, nowhere } = openUnder(projectPath, epic, at)
  if (!where) return { spaces: [], trouble, nowhere }
  const byKey = new Map(opened.map((held) => [held.spot.key, held]))
  const totals = new Map<string, KeyedSpace['total']>()
  const top = spotOf(where, epic)?.node
  const tallied = (key: string) => tally(byKey.get(key) ? keyedOf(byKey.get(key)!).filter((one) => one.key !== null) : [])
  if (top) {
    rollUp<KeyedSpace['total'], KeyedSpace['total']>(top, (node) => tallied(keyOfIds(node.ids)), (mine, children, node) => {
      const sum = [mine, ...children].reduce((a, b) => ({ questions: a.questions + b.questions, answered: a.answered + b.answered, right: a.right + b.right }))
      totals.set(keyOfIds(node.ids), sum)
      return sum
    })
  }
  const spaces = opened.map((held): KeyedSpace => {
    const node = held.spot.space ? spotOf(where, held.spot.key)?.node : null
    return {
      key: held.spot.key,
      name: node ? (node.depth ? spaceSaid(node.path) : node.name) : held.spot.key,
      depth: node && top ? node.depth - top.depth : 0,
      file: fileIn(where, held.spot),
      questions: keyedOf(held),
      problems: quizProblems(held.quiz),
      total: totals.get(held.spot.key) ?? tallied(held.spot.key),
    }
  })
  return { spaces, trouble: null, nowhere: false }
}

/**
 * Which keys' files hold a question with this id: under `within` (a key, and every space under it) or,
 * with none, anywhere in the project. An id is unique in a file, not in a project.
 */
export function epicsOf(projectPath: string | null | undefined, id: string, at: TreeAt | null = null, within: string | null = null): string[] {
  const found = whereOf(projectPath, at)
  if (!('where' in found)) return []
  const { where } = found
  const keys = within === null ? epics(where) : keysUnder(where, within)
  return keys.filter((key) => open(projectPath, key, at).held?.quiz.questions.some((one) => one.id === id))
}

/**
 * Where one question stands, for a caller that asked only that. Not a word of
 * the question, no option and no key: `right` is the verdict on the last
 * attempt, which the reader has already been shown.
 */
export interface QuestionState {
  id: string
  epic: string
  /** `not_asked`: the file does not tick exactly one option for it, so no page shows it. */
  state: 'answered' | 'unanswered' | 'not_asked'
  /** Null until it is answered. */
  right: boolean | null
  /** How many attempts still count (see `counted`). */
  attempts: number
  /** When the last of them was made, as it was recorded. */
  at: string | null
}

/**
 * Every question of one key and every space under it — or, with no key, of
 * every key in the project — and whether it has been answered, in the order
 * the files have them.
 */
export function questionStates(projectPath: string | null | undefined, epic: string | null, at: TreeAt | null = null): { states: QuestionState[] } & Read {
  const first = open(projectPath, epic ?? '', at)
  if (!first.held) return { states: [], trouble: first.trouble, nowhere: first.nowhere }
  const { where } = first.held
  const states: QuestionState[] = []
  for (const one of epic === null ? epics(where) : keysUnder(where, epic)) {
    const { held, trouble } = one === first.held.spot.key ? first : open(projectPath, one, at)
    if (!held) return { states: [], trouble, nowhere: false }
    const answers = held.all[one] ?? {}
    for (const question of held.quiz.questions) {
      const attempts = keyOf(question) === null ? [] : counted(question, answers[question.id])
      const last = attempts.at(-1)
      states.push({
        id: question.id,
        epic: one,
        state: keyOf(question) === null ? 'not_asked' : last ? 'answered' : 'unanswered',
        right: last?.right ?? null,
        attempts: attempts.length,
        at: last?.at ?? null,
      })
    }
  }
  return { states, trouble: null, nowhere: false }
}

/* ------------------------------------------------------------------------ *
 * Writing
 * ------------------------------------------------------------------------ */

/**
 * What a caller may ask this store to do. One union and one function, so the
 * page and the MCP door are two callers of the same rules. The bounds are
 * applied at the doors, where a string arrives; the RULES are here.
 */
export type Op =
  | { op: 'add'; project: string | null; epic: string; question: string; options: string[]; answer: number; why: string; path: string; quote: string; agent?: string }
  | {
      op: 'reword'
      project: string | null
      epic: string
      id: string
      question?: string
      options?: string[]
      answer?: number
      why?: string
      /** A new source, in whole or in part: what is left out is kept. */
      path?: string
      quote?: string
      agent?: string
    }
  | { op: 'drop'; project: string | null; epic: string; id: string; agent?: string }
  | { op: 'retake'; project: string | null; epic: string }

export type Done = { ok: true; said: string; id: string } | { ok: false; error: string }

const no = (error: string): Done => ({ ok: false, error })

const NOWHERE =
  'no project is open, so there is nowhere to put this. Questions live inside the project they are about, in '
  + '.kehikot/learning/, so this app needs to be told which folder that is before it can write anything. '
  + 'Nothing was recorded.'

/** Why these options and this key are not a question, or null when they are. */
function unaskable(options: string[], answer: number): string | null {
  if (options.length < MIN_OPTIONS || options.length > MAX_OPTIONS) {
    return (
      `a question needs between ${MIN_OPTIONS} and ${MAX_OPTIONS} options and this one has ${options.length}. `
      + 'One option is not a choice, and a reader who cannot be wrong has not been asked anything.'
    )
  }
  if (options.some((option) => !option)) return 'one of the options is empty. An option a reader cannot read is not one they can rule out.'
  /* Refused rather than deduplicated: dropping one would silently move the key. */
  if (new Set(options).size !== options.length) {
    return 'two of the options are the same. Whichever the reader picks, one of two identical strings would be marked wrong.'
  }
  if (!Number.isInteger(answer) || answer < 0 || answer >= options.length) {
    return (
      `the answer must be the index of the correct option, counting from 0, so between 0 and ${options.length - 1} `
      + `for this question. It was ${JSON.stringify(answer)}.`
    )
  }
  return null
}

/** An absolute path under the project, spelled the way a source line spells it. Anything else as it came. */
function inProject(root: string, path: string): string {
  if (!isAbsolute(path)) return path
  const rel = relative(root, path)
  return !rel || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel) ? path : rel.split(sep).join('/')
}

/**
 * The label of the source for these words in this file, added to the quiz's
 * `Sources:` when it is not there. Refused unless the words are in the file
 * exactly once — the rule slide decks keep for a citation — so a source cannot be written
 * that already points nowhere.
 */
function cite(held: Held, given: string, quoted: string): { label: string } | { error: string } {
  const path = inProject(held.root, given)
  const quote = normaliseQuote(quoted)
  const why = uncitable({ path, quote })
  if (why) return { error: `${why} Nothing was written.` }
  const file = citedText(held.root, path)
  if (file === null) {
    return {
      error:
        `"${path}" is not a readable file inside this project. The path is taken relative to the project root, or `
        + 'absolute. If you read the file through another module\'s door, that door may have spelled it relative to '
        + 'something else, such as the paper\'s own folder: give the absolute path instead. Nothing was written.',
    }
  }
  const { count } = findQuote(file, quote)
  if (count === 0) {
    return { error: `those words are not in ${path}. Quote the file's own text (LaTeX markup included); only whitespace may differ. Nothing was written.` }
  }
  if (count > 1) return { error: `those words occur ${count} times in ${path}. Quote more of the sentence so they occur once. Nothing was written.` }
  const same = held.quiz.sources.find((one) => one.path === path && normaliseQuote(one.quote) === quote)
  if (same) return { label: same.label }
  const label = String(1 + Math.max(0, ...held.quiz.sources.map((one) => Number(one.label)).filter(Number.isFinite)))
  held.quiz.sources.push({ label, path, quote })
  return { label }
}

/** Take a source out of the list once no question names it. */
function uncite(quiz: Quiz, label: string | null): void {
  if (label === null || quiz.questions.some((one) => one.label === label)) return
  quiz.sources = quiz.sources.filter((one) => one.label !== label)
}

export function change(op: Op, at: TreeAt | null = null): Done {
  const { held, trouble, nowhere } = open(op.project, op.epic, at)
  /* Nothing is written while there is no project, and nothing is written while
     a file is unreadable. */
  if (nowhere) return no(NOWHERE)
  if (!held) return no(trouble ?? NOWHERE)
  if (!held.spot.file) {
    return no(
      held.where.tree
        ? `"${op.epic.slice(0, MAX_KEY)}" is not a space of this project: give its path of ids ("auth/sign-in"), or "/" for Root. Nothing was written.`
        : `"${op.epic.slice(0, MAX_EPIC)}" is not an epic slug. A slug is lower-case letters, digits and hyphens — it is `
          + 'what list_epics prints, not the title of the epic.',
    )
  }
  const { quiz, all } = held

  if (op.op === 'retake') {
    /* A retake of a space is a retake of everything it shows: its own questions and every space's under it. */
    const keys = keysUnder(held.where, held.spot.key)
    const forgotten = keys.reduce((sum, key) => sum + Object.values(all[key] ?? {}).filter((attempts) => attempts.length).length, 0)
    for (const key of keys) delete all[key]
    const wrote = forgotten ? saveAnswers(held) : null
    if (wrote) return no(wrote)
    /* A new pass, a new order: where the right option sat last time says nothing about this time. */
    for (const key of keys) {
      const one = key === held.spot.key ? held : open(op.project, key, at).held
      if (one?.text != null) saltOf(held.where, key, true)
    }
    return { ok: true, said: `${forgotten} answer${forgotten === 1 ? '' : 's'} forgotten for ${op.epic}`, id: op.epic }
  }

  const written = (said: string, id: string): Done => {
    if (!writable(quiz)) {
      return no(
        'that text has a line the quiz file would read as structure: one starting "## " or "- ", or one that is '
        + 'exactly "Why:", "Sources:" or "---". Reword it. Nothing was written.',
      )
    }
    const wrote = saveQuiz(held, serialiseQuiz(quiz))
    if (wrote) return no(wrote)
    /* Recorded with what the file held before, so the person can undo it. */
    record(held.root, held.spot, held.text, { agent: op.agent ?? 'an agent', summary: said })
    return { ok: true, said, id }
  }

  if (op.op === 'add') {
    if (quiz.questions.length >= MAX_QUESTIONS) {
      return no(`there are already ${MAX_QUESTIONS} questions about ${op.epic}, which is as many as this app holds. Drop some first.`)
    }
    if (!op.question) return no('a question needs the thing the reader is actually asked.')
    const bad = unaskable(op.options, op.answer)
    if (bad) return no(bad)
    const source = cite(held, op.path, op.quote)
    if ('error' in source) return no(source.error)
    const id = crypto.randomUUID().replace(/-/g, '').slice(0, 8)
    /* On the end, which is where a new thing belongs. */
    quiz.questions.push({ id, question: op.question, label: source.label, options: op.options, correct: [op.answer], why: op.why })
    return written(`Question ${id} written about ${op.epic}`, id)
  }

  const question = quiz.questions.find((one) => one.id === op.id)
  if (!question) {
    return no(
      `there is no question "${op.id}" about ${op.epic} in this project. Questions are addressed by the id the `
      + 'quizzes tool prints beside each one.',
    )
  }

  if (op.op === 'drop') {
    quiz.questions = quiz.questions.filter((one) => one !== question)
    uncite(quiz, question.label)
    /* Its answers are left in `answers.json`, under an id nothing has: they
       count for nothing while the question is gone and are there again if the
       drop is undone. */
    const answers = counted(question, all[op.epic]?.[op.id]).length
    return written(`Question ${op.id} (“${question.question.slice(0, 60)}”) dropped, with ${answers} answer(s) to it`, op.id)
  }

  /* reword. The id and the answers survive: this is for sharpening a question,
     and one changed so much that the old answers mean nothing is a different
     question, which is what `add` is for. */
  const options = op.options ?? question.options
  const bad = unaskable(options, op.answer ?? (question.correct.length === 1 ? question.correct[0]! : Number.NaN))
  if (bad) return no(bad)
  if (op.question !== undefined && !op.question) return no('a question cannot be reworded to nothing.')
  let moved = ''
  if (op.path !== undefined || op.quote !== undefined) {
    const old = quiz.sources.find((one) => one.label === question.label)
    const source = cite(held, op.path ?? old?.path ?? '', op.quote ?? old?.quote ?? '')
    if ('error' in source) return no(source.error)
    const was = question.label
    question.label = source.label
    uncite(quiz, was)
    moved = ` and now cites ${quiz.sources.find((one) => one.label === source.label)?.path}`
  }
  question.question = op.question ?? question.question
  question.options = options
  question.correct = [op.answer ?? question.correct[0]!]
  question.why = op.why ?? question.why
  return written(`Question ${op.id} reworded${moved}`, op.id)
}

/* ------------------------------------------------------------------------ *
 * Answering
 * ------------------------------------------------------------------------ */

/** What the reader is told back, and the only place the key ever leaves. */
export interface Scored {
  right: boolean
  /** The key. Sent because they have now earned it, and never before. */
  answer: number
  why: string
  attempt: Attempt
  /** The question as the page may now know it — with the key filled in. */
  asked: Asked
}

/**
 * Grade one answer, here, where the key is, and file it in `answers.json`.
 * The Markdown is not touched.
 *
 * An index outside the options is refused rather than scored as wrong:
 * "wrong" is a thing a reader did and `chose: 47` is a thing a program did.
 */
export function score(
  projectPath: string | null | undefined,
  epic: string,
  id: string,
  chose: number,
  at: TreeAt | null = null,
): { scored: Scored } | { error: string } {
  const { held, trouble, nowhere } = open(projectPath, epic, at)
  if (nowhere) return { error: NOWHERE }
  if (!held) return { error: trouble ?? NOWHERE }
  const question = held.quiz.questions.find((one) => one.id === id)
  const key = question ? keyOf(question) : null
  if (!question || key === null) {
    return { error: `there is no question "${id.slice(0, MAX_ID)}" to answer about ${epic.slice(0, MAX_EPIC)} in this project.` }
  }
  if (!Number.isInteger(chose) || chose < 0 || chose >= question.options.length) {
    return {
      error:
        `that is not one of the options. This question has ${question.options.length}, numbered from 0, and the `
        + `answer given was ${JSON.stringify(chose)}. Nothing was recorded.`,
    }
  }
  const attempt: Attempt = { chose, right: chose === key, at: new Date().toISOString() }
  const mine = (held.all[held.spot.key] ??= {})
  mine[id] = [...(mine[id] ?? []), { ...attempt, of: stamp(question) }].slice(-MAX_ATTEMPTS)
  const attempts = counted(question, mine[id])
  const wrote = saveAnswers(held)
  if (wrote) return { error: wrote }
  return { scored: { right: attempt.right, answer: key, why: question.why, attempt, asked: asked(question, attempts, citer(held)(question)) } }
}

/** The refusal for an answer whose position is in an order that is no longer the one being shown. */
const DEALT =
  'These questions have been asked again since this page read them, so their options are in a new order and the one '
  + 'you pressed may not be where it was. Nothing was recorded. Look at the options again and choose.'

/** And for one that did not say which order its position is in. */
const UNDEALT =
  'that answer did not say which order the options were shown in, so it cannot be told which option was meant. '
  + 'Nothing was recorded.'

/**
 * `score`, for an answer that came from the page — where `chose` is a position
 * in the SHOWN order. It is turned into the file's index here, graded and
 * filed in file order, and the reply is turned back, so the key and the choice
 * point at the options the reader is looking at.
 *
 * `dealing` is the order the page was showing when the option was pressed, as
 * `shownEpic` named it. If that is not the dealing now — a retake in another
 * tab — the answer is refused with `dealt` and nothing is recorded: the same
 * position is very likely another option by now.
 */
export function scoreShown(
  projectPath: string | null | undefined,
  epic: string,
  id: string,
  chose: number,
  dealing: string,
  at: TreeAt | null = null,
): { scored: Scored } | { error: string; dealt?: true } {
  const { opened, where } = openUnder(projectPath, epic, at)
  /* The page shows a key's whole subtree: the question is in whichever of those files holds it. */
  const holding = opened.filter((held) => held.quiz.questions.some((one) => one.id === id && keyOf(one) !== null))
  if (holding.length > 1) {
    return {
      error:
        `there is a question "${id.slice(0, MAX_ID)}" in each of ${holding.map((held) => held.spot.key).join(', ')}, so it cannot be told which `
        + 'was answered. Nothing was recorded. Answer it from inside its own space.',
    }
  }
  const held = holding[0]
  const question = held?.quiz.questions.find((one) => one.id === id)
  /* Nothing to translate against: `score` says why, in its own words. */
  if (!where || !held || !question) return score(projectPath, epic, id, chose, at)
  /* The view's dealing: every salt of a key with questions, in the order the page was sent them. */
  const salts = opened.filter((one) => askedOf(one).length).map((one) => saltOf(where, one.spot.key))
  /* A position from another dealing is not read in this one: refused, never guessed at. */
  if (dealing !== dealingOf(salts)) return dealing ? { error: DEALT, dealt: true } : { error: UNDEALT }
  const salt = saltOf(where, held.spot.key)
  const order = shownOrder(`${salt}\n${id}`, question.options)
  /* A position that is not one is passed on as it came, and refused there. */
  const out = score(projectPath, held.spot.key, id, toFile(order, chose) ?? chose, at)
  if ('error' in out) return out
  const under = underOf(where, epic, held.spot.key)
  const asked = { ...shown(out.scored.asked, salt), ...(under ? { under } : {}) }
  return { scored: { ...out.scored, answer: asked.answer ?? -1, attempt: asked.attempts.at(-1) ?? out.scored.attempt, asked } }
}

/* ------------------------------------------------------------------------ *
 * The file itself, for the editor
 * ------------------------------------------------------------------------ */

/** The largest quiz file this module keeps, in characters. */
export const MAX_QUIZ_CHARS = 500_000

/** A refusal. `status` is the HTTP status; a conflict carries what is there now. */
export interface Refused {
  error: string
  status?: number
  /** On a conflict: the file as it is now. */
  theirs?: QuizFile
}

/** The opaque version of a file's text: what the editor sends back as `base`. */
export function versionOf(text: string): string
export function versionOf(text: string | null): string | null
export function versionOf(text: string | null): string | null {
  return text === null ? null : createHash('sha1').update(text).digest('hex').slice(0, 16)
}

function fileOfHeld(held: Held): QuizFile {
  const files = new Map<string, string | null>()
  const sources = held.quiz.sources.map((source) => {
    if (!files.has(source.path)) files.set(source.path, citedText(held.root, source.path))
    return resolveSource(source, files.get(source.path) ?? null)
  })
  return { text: held.text ?? '', version: versionOf(held.text), sources }
}

function opened(projectPath: string | null | undefined, epic: string, at: TreeAt | null): { held: Held } | Refused {
  const { held, trouble } = open(projectPath, epic, at)
  if (!held) return { error: trouble ?? NOWHERE }
  if (!held.spot.file) {
    return {
      error: held.where.tree
        ? `"${epic.slice(0, MAX_KEY)}" is not a space of this project, so there are no questions of its own to open.`
        : `"${epic.slice(0, MAX_EPIC)}" is not an epic slug, so there is no file of that name.`,
    }
  }
  return { held }
}

/**
 * One epic's quiz file, WHOLE — **the answer key included**.
 *
 * This is the one way the key reaches a page without being earned, and it
 * exists for the editor: a person who presses Edit is the author, and an
 * author sees what they wrote. `doors.ts` serves it only behind the page's
 * ticket and the page asks only on that press; `grep -n readQuiz doors.ts` is
 * the audit. An epic with no file yet is an empty text with no version.
 */
export function readQuiz(projectPath: string | null | undefined, epic: string, at: TreeAt | null = null): { file: QuizFile } | Refused {
  const out = opened(projectPath, epic, at)
  return 'held' in out ? { file: fileOfHeld(out.held) } : out
}

/**
 * Replace an epic's quiz file with what a person typed, exactly as typed: a
 * file with something wrong in it is saved and the problems are said, never
 * repaired or refused.
 *
 * Refused as a conflict — carrying what is there now — unless the file is
 * still at `base`, the version the editor last saw. So an agent's write, or an
 * edit in another editor, is never silently written over: the person is shown
 * both and chooses. `session` names the sitting at the editor, which the undo
 * trail records once (see `history.ts`).
 */
export function writeQuiz(
  projectPath: string | null | undefined,
  epic: string,
  text: string,
  base: string | null,
  session: string,
  at: TreeAt | null = null,
): { file: QuizFile } | Refused {
  const out = opened(projectPath, epic, at)
  if (!('held' in out)) return out
  const { held } = out
  if (text.length > MAX_QUIZ_CHARS) return { status: 413, error: `That is longer than ${MAX_QUIZ_CHARS} characters, which is more than this module keeps.` }
  if (base !== versionOf(held.text)) {
    return {
      status: 409,
      error: `The questions about ${epic} changed on disk since the editor read them. Nothing was written.`,
      theirs: fileOfHeld(held),
    }
  }
  const next = text.replace(/\r\n/g, '\n')
  if (next !== (held.text ?? '')) {
    const wrote = saveQuiz(held, next)
    if (wrote) return { error: wrote }
    record(held.root, held.spot, held.text, { agent: 'person', summary: 'edited in the page', session })
  }
  return readQuiz(projectPath, epic, at)
}

/**
 * Write an epic's file as an accepted proposal leaves it (protocol 2.71.0, `proposals.ts`): the
 * text the person accepted, recorded in the undo trail under the person's name with the proposal's
 * summary. Answers the trouble, or null when written.
 */
export function writeProposed(projectPath: string | null | undefined, epic: string, text: string, summary: string, at: TreeAt | null = null): string | null {
  const out = opened(projectPath, epic, at)
  if (!('held' in out)) return out.error
  if (text.length > MAX_QUIZ_CHARS) return `That is longer than ${MAX_QUIZ_CHARS} characters, which is more than this module keeps.`
  const wrote = saveQuiz(out.held, text.replace(/\r\n/g, '\n'))
  if (wrote) return wrote
  record(out.held.root, out.held.spot, out.held.text, { agent: 'person', summary })
  return null
}

/** An epic's undo trail, newest first. */
export function quizHistory(projectPath: string | null | undefined, epic: string, at: TreeAt | null = null): { entries: HistoryEntry[] } | Refused {
  const out = opened(projectPath, epic, at)
  return 'held' in out ? { entries: history(out.held.root, out.held.spot) } : out
}

/**
 * Put an epic's file back to how it was before entry `id`. The undo is itself
 * an entry (by `person`), so it can be undone in turn. Undoing the write that
 * created the file removes it.
 */
export function undoQuiz(projectPath: string | null | undefined, epic: string, id: string, at: TreeAt | null = null): { file: QuizFile } | Refused {
  const out = opened(projectPath, epic, at)
  if (!('held' in out)) return out
  const { held } = out
  const entry = kept(held.root, held.spot, id)
  if (!entry) return { status: 404, error: `There is no entry "${id.slice(0, 40)}" in the history of ${epic}.` }
  if (entry.before === null) {
    const { path } = dataFile(held.root, held.spot.file, held.spot.space)
    if (path !== null && existsSync(path)) {
      rmSync(path)
      fileGone(path)
    }
  } else {
    const wrote = saveQuiz(held, entry.before)
    if (wrote) return { error: wrote }
  }
  record(held.root, held.spot, held.text, { agent: 'person', summary: `undo: ${entry.summary}` })
  return readQuiz(projectPath, epic, at)
}
