import type { ProposalDoorOptions, ProposalSite } from 'kehikot-module-protocol/proposals'
import { fileKeeper } from 'kehikot-module-protocol/proposals/store'

import { digestSettled, digestSite } from './digest.ts'
import { ID } from './manifest.ts'
import { poke } from './quiz/live.ts'
import { changed, folderOf } from './quiz/news.ts'
import { readQuiz, writeProposed } from './quiz/questions.ts'
import { knownTree } from './store.ts'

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

/**
 * The protocol's keeper, in Root's folder on the tree of spaces (`.kehikot/modules/learning/proposals/all.json`,
 * moved there with the rest by this module's move, or once by the keeper when the move left it) and in the flat
 * folder before the host moved the project (protocol 2.144.0).
 */
const keeper = fileKeeper(ID, { space: [] })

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
