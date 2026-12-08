import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

import { ProposalsUnreadable, bookOf, emptyBook, type ProposalDoorOptions, type ProposalKeeper, type ProposalSite } from 'kehikot-module-protocol/proposals'
import { PROPOSALS_FOLDER, fileKeeper } from 'kehikot-module-protocol/proposals/store'

import { digestSettled, digestSite } from './digest.ts'
import { ID } from './manifest.ts'
import { poke } from './quiz/live.ts'
import { changed, folderOf } from './quiz/news.ts'
import { readQuiz, writeProposed } from './quiz/questions.ts'
import { dataFile, knownTree, onTree } from './store.ts'

/**
 * Proposed changes to an epic's questions: an agent proposes, the person accepts
 * or declines at the page (protocol 2.71.0, `kehikot-module-protocol/proposals`).
 * The book is `<project>/.kehikot/learning/proposals/all.json`; the text is the
 * epic's quiz file, read whole (the key included — a proposal is drawn only on
 * this app's own page, behind its ticket, like the editor), and an accepted
 * proposal is written through the undo trail, so Undo takes it back.
 */
export const PROPOSALS: ProposalDoorOptions = {
  what: 'the questions of an epic',
  file: { name: 'epic', description: 'The epic whose questions it is about, as quizzes lists them.' },
  module: ID,
}

const flatKeeper = fileKeeper(ID)

/**
 * On the tree of spaces the book is in Root's folder (`.kehikot/modules/learning/proposals/all.json`,
 * moved there with the rest); the protocol's `fileKeeper` knows only the flat folder, so this keeps the
 * same book in the same shape there. Before the move, the protocol's keeper as it was.
 */
const keeper: ProposalKeeper = {
  read(project) {
    if (!onTree(project)) return flatKeeper.read(project)
    return readBook(bookFile(project)).book
  },
  write(project, book) {
    if (!onTree(project)) return flatKeeper.write(project, book)
    const path = bookFile(project)
    const { raw, book: had } = readBook(path)
    const { odd: _odd, ...rest } = { ...raw, ...book }
    const proposals = [...book.proposals, ...(had.odd ?? [])]
    if (!proposals.length) {
      if (existsSync(path)) unlinkSync(path)
      return
    }
    mkdirSync(dirname(path), { recursive: true })
    const scratch = `${path}.${process.pid}.tmp`
    writeFileSync(scratch, `${JSON.stringify({ ...rest, proposals }, null, 2)}\n`)
    renameSync(scratch, path)
  },
}

function bookFile(project: string): string {
  const { path, trouble } = dataFile(project, `${PROPOSALS_FOLDER}/all.json`, [])
  if (path === null) throw new Error(trouble ?? 'A proposals book needs a project.')
  return path
}

function readBook(path: string): { raw: object; book: ReturnType<typeof emptyBook> } {
  if (!existsSync(path)) return { raw: {}, book: emptyBook() }
  let value: unknown
  try {
    value = JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    throw new ProposalsUnreadable(path, 'it is not JSON.')
  }
  if (!value || typeof value !== 'object' || !Array.isArray((value as { proposals?: unknown }).proposals)) {
    throw new ProposalsUnreadable(path, 'it is JSON, and not a list of proposals.')
  }
  return { raw: value, book: bookOf(value) }
}

export const SITE: ProposalSite = {
  keeper,
  /* The protocol calls these with a project and a key only: the tree is the one a door was last handed. */
  text(project, epic) {
    const read = readQuiz(project, epic, knownTree(project))
    return 'file' in read && read.file.version !== null ? read.file.text : null
  },
  write(project, epic, text, proposal) {
    const wrote = writeProposed(project, epic, text, `accepted a proposal by ${proposal.by.name}: ${proposal.why}`, knownTree(project))
    if (wrote) return { ok: false, why: wrote }
    poke(project)
    return { ok: true }
  },
  /* A page open on the project is told the questions changed, so it reads the proposals again: it never asks on a clock. */
  onChanged(project) {
    changed(folderOf(project))
  },
  /* The filer hears once, when the person has answered all its proposals on those questions (`digest.ts`). */
  onSettled: digestSettled,
}

digestSite(SITE)
