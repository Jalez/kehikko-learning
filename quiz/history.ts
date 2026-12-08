import { existsSync, readFileSync } from 'node:fs'

import { dataFile, makeDir, put } from '../store.ts'
import type { HistoryEntry } from './types.ts'

/**
 * The undo trail: what an epic's quiz file held before each write, so a person
 * can put it back. The module that shows slides keeps the same trail for a deck,
 * and this is that shape, in `history.json` beside the quiz
 * files — it belongs in `kehikot-module-protocol` with the rest of what the two
 * share.
 *
 * Every write to a quiz file is recorded: an agent's `add_quiz`, `reword_quiz`
 * and `drop_quiz`, an undo, and an edit made in the page. A page edit is saved
 * every few keystrokes, so one SITTING at the editor is one entry — the file as
 * it was when the sitting began — rather than one per save.
 *
 * `before` is the whole file, key and all. It is on disk beside the file it
 * came from and no door serves it: the list a page is sent has no `before`.
 *
 * On the tree of spaces the trail FOLLOWS ITS FILE: each space's `history.json`
 * is beside its `questions.md`, so a space the host moves takes its trail with
 * it, and every entry in a space's trail is that space's (the key an entry was
 * written under is not compared there: it is the space's old name after a move).
 * Before the tree, one trail for the project, told apart by key.
 */

const FILE = 'history.json'
/** Where one set of questions is kept: its key, and its space's folder on the tree (`undefined`: the flat folder). */
export interface Spot {
  key: string
  space?: readonly string[]
}

/** How many entries each epic keeps. */
export const HISTORY_PER_EPIC = 50

/** One entry as kept: `before` is the file's text before the write, null when the write created it. */
export interface Kept extends HistoryEntry {
  before: string | null
  /** The editor sitting a page edit belongs to. */
  session?: string
}

function load(projectPath: string | null | undefined, spot: Spot): { path: string; entries: Kept[] } | null {
  const { path } = dataFile(projectPath, FILE, spot.space)
  if (path === null) return null
  if (!existsSync(path)) return { path, entries: [] }
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as { entries?: unknown }
    return { path, entries: Array.isArray(parsed.entries) ? (parsed.entries as Kept[]) : [] }
  } catch {
    /* A trail that cannot be read is not written over, and is not a reason to refuse the write it would have recorded. */
    return null
  }
}

/** The entries of one set of questions in a trail: on the tree, the whole of its space's trail. */
const mineOf = (entries: Kept[], spot: Spot): Kept[] => (spot.space ? entries : entries.filter((one) => one.epic === spot.key))

/** Remember what a set of questions' file held before a write. Never throws: the write it records has its own answer. */
export function record(
  projectPath: string | null | undefined,
  spot: Spot,
  before: string | null,
  by: { agent: string; summary: string; session?: string },
): void {
  if (makeDir(projectPath, spot.space).dir === null) return
  const trail = load(projectPath, spot)
  if (!trail) return
  const epic = spot.key
  const mine = mineOf(trail.entries, spot)
  if (by.session && mine.at(-1)?.session === by.session) return
  const entry: Kept = {
    id: crypto.randomUUID().slice(0, 8),
    epic,
    at: new Date().toISOString(),
    agent: by.agent.trim().slice(0, 80) || 'an agent',
    summary: by.summary.replace(/\s+/g, ' ').trim().slice(0, 300) || 'an edit',
    before,
    ...(by.session ? { session: by.session } : {}),
  }
  const drop = new Set(mine.slice(0, Math.max(0, mine.length + 1 - HISTORY_PER_EPIC)).map((one) => one.id))
  put(trail.path, `${JSON.stringify({ entries: [...trail.entries.filter((one) => !drop.has(one.id)), entry] }, null, 1)}\n`)
}

/** A set of questions' trail, newest first, without the previous texts; each entry under the key it is asked by now. */
export function history(projectPath: string | null | undefined, spot: Spot): HistoryEntry[] {
  return mineOf(load(projectPath, spot)?.entries ?? [], spot)
    .reverse()
    .map(({ id, at, agent, summary }) => ({ id, epic: spot.key, at, agent, summary }))
}

/** One entry, with what the file held before it. */
export function kept(projectPath: string | null | undefined, spot: Spot, id: string): Kept | null {
  return mineOf(load(projectPath, spot)?.entries ?? [], spot).find((one) => one.id === id) ?? null
}
