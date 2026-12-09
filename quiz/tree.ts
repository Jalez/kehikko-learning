import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { moduleFolder, nodeOf, relocateKehikotPath, spaceOfHeld, spaceOfKehikotPath, treeModuleFolder } from 'kehikot-module-protocol'
import { copyIntoTree, movedIntoTree, readMoves, type TreeCopy } from 'kehikot-module-protocol/serve'

import { ID } from '../manifest.ts'
import { dataFile, put, type TreeAt } from '../store.ts'
import { idsOfKey, keyOfIds } from './key.ts'
import { migrate, type Answers } from './migrate.ts'

/**
 * Learning on the tree of spaces: the one-time move of the flat folder into it, and following the
 * host's moves of a space's folder in the two files Root keeps for every space (`answers.json`,
 * `order.json`, keyed by space).
 *
 * Each space's `questions.md` and `history.json` are in its own folder, so a space the host moves
 * takes them with it. Only Root's two files name a space, by key, and `settleMoves` re-keys them
 * through the host's moves log, once per move.
 */

/** Each space's questions, in its own `modules/learning/`. */
export const QUESTIONS = 'questions.md'
export const ANSWERS = 'answers.json'
/** Each space's salt for the order its options are shown in: `{ "<key>": "<hex>" }`. */
export const ORDER = 'order.json'
const HISTORY = 'history.json'
const PROPOSALS = 'proposals'
/** Root's record of the last host move its keys follow: `{ "through": "<the move's at>" }`. */
const SETTLED = 'keys.json'

const FOLDER = moduleFolder(ID)
const SLUG = /^[a-z0-9-]+$/

function json(path: string | null): unknown {
  if (path === null || !existsSync(path)) return null
  return JSON.parse(readFileSync(path, 'utf8'))
}

const record = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {})

/**
 * The flat folder moved into the tree, once, on the first read that knows the tree: each epic's
 * `<epic>.md` to `questions.md` in the space that holds the epic now (`spaceOfHeld`), its entries of
 * `history.json` beside it, and `answers.json`, `order.json` and the proposals to Root, re-keyed by
 * space. An old `questions.json` is moved into Markdown first, in the flat folder, as before. Through
 * the protocol's one move (staged, read back, switched by `moved.json` last); the flat folder is kept.
 * An epic no space holds any more is not moved: its file stays in the flat folder, for the person.
 * A sentence when it was refused, else null.
 */
export function moveIntoTree(root: string, at: TreeAt): string | null {
  if (movedIntoTree(root, ID)) return null
  const flatAnswers = dataFile(root, ANSWERS)
  let answers: Answers = {}
  try {
    answers = record(json(flatAnswers.path)) as Answers
  } catch (e) {
    return `${flatAnswers.path} could not be read (${(e as Error).message.split('\n')[0]}), so nothing was moved into the tree of spaces. Fix or move it.`
  }
  if (flatAnswers.path !== null) {
    const unmoved = migrate(root, answers, flatAnswers.path)
    if (unmoved) return unmoved
  }

  const dir = dataFile(root, 'x.md').path
  const folder = dir === null ? null : join(dir, '..')
  const epics = folder !== null && existsSync(folder)
    ? readdirSync(folder).filter((name) => name.endsWith('.md') && SLUG.test(name.slice(0, -3))).map((name) => name.slice(0, -3))
    : []
  const placed = new Map<string, string[]>()
  for (const epic of epics) {
    const held = spaceOfHeld(at.holds, epic)
    if (held && nodeOf(at.tree, held)) placed.set(epic, held)
  }
  const rekeyed = (value: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(value).flatMap(([epic, one]) => (placed.has(epic) ? [[keyOfIds(placed.get(epic)!), one]] : [])))

  const pieces: TreeCopy[] = [...placed].map(([epic, ids]) => ({ from: `${epic}.md`, to: { space: ids, path: QUESTIONS } }))
  let history: { epic?: unknown }[] = []
  let order: Record<string, unknown> = {}
  try {
    const trail = record(json(dataFile(root, HISTORY).path)).entries
    history = Array.isArray(trail) ? trail : []
    order = record(json(dataFile(root, ORDER).path))
  } catch {
    /* A trail or an order that cannot be read is not moved: neither is anybody's work. */
  }
  for (const [epic, ids] of placed) {
    const mine = history.filter((one) => one.epic === epic).map((one) => ({ ...one, epic: keyOfIds(ids) }))
    if (mine.length) pieces.push({ from: HISTORY, text: `${JSON.stringify({ entries: mine }, null, 1)}\n`, to: { space: ids, path: HISTORY } })
  }
  if (Object.keys(answers).length) pieces.push({ from: ANSWERS, text: `${JSON.stringify(rekeyed(answers), null, 1)}\n`, to: { space: [], path: ANSWERS } })
  if (Object.keys(order).length) pieces.push({ from: ORDER, text: `${JSON.stringify(rekeyed(order), null, 1)}\n`, to: { space: [], path: ORDER } })
  if (folder !== null && existsSync(join(folder, PROPOSALS))) pieces.push({ from: PROPOSALS, to: { space: [], path: PROPOSALS } })
  const done = copyIntoTree(root, ID, pieces)
  return done.outcome === 'refused' ? done.why : null
}

/** Where a key names now, after the host's moves (`readMoves`, oldest first): the protocol's relocation of the space's folder. */
export function keyNow(key: string, moves: Parameters<typeof relocateKehikotPath>[1]): string {
  const ids = idsOfKey(key)
  if (!ids || !moves?.length) return key
  const now = spaceOfKehikotPath(relocateKehikotPath(treeModuleFolder(ids, FOLDER), moves))
  return now ? keyOfIds(now.ids) : key
}

/**
 * Root's two files follow every move the host made of a space's folder since they last did: each key
 * re-keyed through those moves (answers to the same question merged, oldest first), and the last
 * move followed is recorded, so a move is followed once — a space made later where one moved from is
 * a new space and keeps its own name. Written only when there was a move to follow.
 */
export function settleMoves(root: string): void {
  const moves = readMoves(root).filter((one) => one.done)
  if (!moves.length) return
  const settled = dataFile(root, SETTLED, [])
  let through = ''
  try {
    through = String(record(json(settled.path)).through ?? '')
  } catch {
    through = ''
  }
  const fresh = moves.filter((one) => one.at > through)
  if (!fresh.length || settled.path === null) return
  for (const name of [ANSWERS, ORDER]) {
    const file = dataFile(root, name, [])
    let value: Record<string, unknown>
    try {
      value = record(json(file.path))
    } catch {
      /* Not written over: whoever reads it says so. */
      continue
    }
    const next: Record<string, unknown> = {}
    for (const [key, one] of Object.entries(value)) {
      const now = keyNow(key, fresh)
      const had = next[now]
      next[now] = name === ANSWERS && had ? mergeAnswers(record(had), record(one)) : one
    }
    if (file.path !== null && JSON.stringify(next) !== JSON.stringify(value)) put(file.path, `${JSON.stringify(next, null, 1)}\n`)
  }
  put(settled.path, `${JSON.stringify({ through: fresh.at(-1)!.at }, null, 1)}\n`)
}

function mergeAnswers(one: Record<string, unknown>, two: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...one }
  for (const [id, attempts] of Object.entries(two)) {
    out[id] = [...(Array.isArray(out[id]) ? (out[id] as unknown[]) : []), ...(Array.isArray(attempts) ? attempts : [])]
  }
  return out
}
