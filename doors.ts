import { DONE_OUTPUT_SCHEMA, PLACE_PARAM, doneAnswer, doorContext, doorSpaceOf, linesOf, spaceArgument, type DoneState } from 'kehikot-module-protocol'
import { DOOR_PROJECT_SAYS, askHost, establishBuild, mintTicket, refuseTicket, resolveDoorProject, streams, type Reply, type Stream } from 'kehikot-module-protocol/serve'

import { manifestSchema, type Manifest } from 'kehikot-module-protocol'

import { ID, MANIFEST as DECLARED, VERSION } from './manifest.ts'
import { isSkillPath, serveFrom, skillAt, skillDeclarations } from './skills.ts'

/** The manifest as served: the one in manifest.ts with the skills this module offers, for the origin it is on. */
export const MANIFEST: Manifest = manifestSchema.parse({ ...DECLARED, declares: { ...DECLARED.declares, skills: skillDeclarations() } })

/** The paths `answer` owns, mounted the same way by the dev server and by serve.ts: the doors, and each skill's SKILL.md. */
export const ours = (path: string): boolean => path === '/healthz' || path === '/mcp' || path.startsWith('/api/') || isSkillPath(path)

/** Say the origin this process really serves on, once it is listening: the skills' text and version follow. */
export function servingAt(origin: string): void {
  serveFrom(origin)
  const skills = MANIFEST.declares?.skills
  if (skills) skills.splice(0, skills.length, ...skillDeclarations())
}
import {
  MAX_EPIC,
  MAX_ID,
  MAX_KEY,
  MAX_OPTION,
  MAX_OPTIONS,
  MAX_PATH,
  MAX_QUESTION,
  MAX_QUESTIONS,
  MAX_QUOTE,
  MAX_WHY,
  MIN_OPTIONS,
  change,
  epicsOf,
  fileOf,
  questionStates,
  quizHistory,
  readQuiz,
  scoreShown,
  shownEpic,
  standings,
  undoQuiz,
  withKey,
  withKeyUnder,
  writeQuiz,
  type Keyed,
  type QuestionState,
  type TreeAt,
} from './quiz/questions.ts'
import { ROOT_KEY, keyOfIds } from './quiz/key.ts'
import { onTree, rememberTree } from './store.ts'
import { answerProposalTool, decideProposal, decisionOf, isProposalTool, openProposals, proposalTools, settledProposals, shown } from 'kehikot-module-protocol/proposals'

import { placeToken, rememberFiler } from './digest.ts'
import { PROPOSALS, SITE } from './proposals.ts'
import { poke, watchQuizzes } from './quiz/live.ts'
import { questionsStream } from './quiz/news.ts'
import { MAX_PROJECT, usablePath } from './quiz/projects.ts'
import type { QuizChange } from './quiz/types.ts'

/**
 * Every door this app answers on that is not the page itself.
 *
 * A module is ONE ORIGIN: the page is Vite's, so the manifest, the health
 * check, the MCP door and this app's own store are Vite's too. Hence no
 * listener here. `answer()` takes a method, a path, a query and a body and
 * returns a status and a document, and the protocol's `doors()` in
 * `vite.config.ts` adapts a node request to it.
 *
 * ## The one thing to know before changing anything here
 *
 * There are two ways out of this file for a question, and they carry different
 * things. `shownEpic` produces `Asked`, which has no answer key in it until the
 * reader has answered, and whose options are SHUFFLED — file order would give
 * the key away by position, so the page speaks only in shown positions and
 * `scoreShown` turns the one it posts back into the file's (`quiz/order.ts`).
 * `withKey` carries the key, in file order. Everything the PAGE can reach
 * uses the first — with ONE exception, `/api/quiz`, which hands the editor the
 * Markdown file itself, key and all, behind the page's ticket and only when a
 * person has pressed Edit (see `readQuiz`). Until that press the page holds no
 * answer it has not earned. The second is reachable only through the MCP door, which
 * prints the key only under an explicit `reveal: true` or once a reader has
 * answered. See `asked` in `quiz/questions.ts`; `grep -n withKey doors.ts` is
 * meant to stay a short list.
 */

/* Nothing here trusts its caller: a string has a length before it has a meaning. */

function str(value: unknown, max: number): string {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value).slice(0, max)
  if (typeof value !== 'string') return ''
  return value.trim().slice(0, max)
}

/** One line: what a heading, an option or a source line can hold. */
const line = (value: unknown, max: number) => str(value, max).replace(/\s+/g, ' ')

function whole(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.trunc(value)
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return Math.trunc(parsed)
  }
  return Number.NaN
}

/**
 * The ticket a write from the page has to carry. Minted once per process and
 * printed into the page this server serves; it dies with this process.
 *
 * It separates "this app's own page pressed something" from "something else on
 * this machine guessed the port and posted". It is not what protects the
 * ANSWER KEY — that is behind not being sent at all. What it buys is that a
 * stray script cannot fill somebody's history with attempts they never made.
 */
export const TICKET = mintTicket()

/**
 * What this process is built from: this module's version, the checkout's commit and when the
 * process started. `doors()` says it in the manifest, at `/healthz`, in the page and on every
 * answer, which is how a page notices that the server answering it is not the one that served it.
 * Nothing in it is read from a project, so nothing in it can be about a question.
 */
export const BUILD = establishBuild({ version: VERSION, dir: import.meta.dirname })

/** What an agent is called when it does not say. */
const AGENT = process.env.LEARNING_AGENT ?? process.env.KEHIKOT_AGENT ?? 'an agent'

/* ------------------------------------------------------------------ *
 * The tree of spaces
 * ------------------------------------------------------------------ */

/** How the project's tree of spaces is asked for: of the host (`spaces.tree`, under `spaces:read`). The tests put a stand-in here. */
export type TreeAsker = (project: string) => Promise<TreeAt | null>

const viaHost: TreeAsker = async (project) => {
  const asked = await askHost('spaces.tree', {}, { module: ID, project })
  return asked.ok ? { tree: asked.data.tree, holds: asked.data.holds ?? [] } : null
}

let asker: TreeAsker = viaHost

/** The tests put a stand-in here; `null` puts the host back. */
export function setTreeAsker(next: TreeAsker | null): void {
  asker = next ?? viaHost
}

/**
 * The project's tree of spaces, when the host has moved the project to it; null before that, when the
 * questions are kept per epic and no tree is needed. Asked once per request, and handed to every read
 * and write (`quiz/questions.ts`).
 */
export async function treeAt(project: string | null | undefined): Promise<TreeAt | null> {
  if (!project || !onTree(project)) return null
  try {
    const at = await asker(project)
    rememberTree(project, at)
    return at
  } catch {
    return null
  }
}

/**
 * The key a door call is about. On the tree: the protocol's one rule for a door's space (`doorSpaceOf`:
 * `space`, else the older `epic`), Root when neither is given. Before it: the epic, or null for none.
 */
function keyFrom(args: Record<string, unknown>, at: TreeAt | null): string | null {
  if (!at) return str(args.epic, MAX_EPIC) || null
  const space = doorSpaceOf(args, at.tree)
  if (!space.ok) throw new Error(`${space.why} Nothing was read or written.`)
  return keyOfIds(space.ids)
}

/** Whether a call named a space at all (`space` or `epic`). */
const named = (args: Record<string, unknown>) => Boolean(str(args.epic, MAX_EPIC)) || (args.space !== undefined && args.space !== null && args.space !== '')

/* ------------------------------------------------------------------ *
 * The agent's door
 * ------------------------------------------------------------------ */

const PROJECT_PROPERTY = {
  project: {
    type: 'string',
    description:
      'The absolute path of the project this is about — the folder you are working in, the same one the canvas is '
      + 'standing in. Questions are kept INSIDE it, one Markdown file per epic at .kehikot/learning/<epic>.md, so this '
      + 'is not a label but the place the file is. Required unless LEARNING_PROJECT is set in this app’s environment.',
  },
} as const

/**
 * The space a call is about, on the tree of spaces: the protocol's `space` argument. A space's questions
 * are its own and every space's under it, at any depth; Root's are the whole project's.
 */
const SPACE_PROPERTY = {
  space: {
    ...spaceArgument.space,
    description:
      `${spaceArgument.space.description} In a project Kehikot keeps as a tree of spaces, each space has its own questions file; `
      + 'reading a space reads its own questions and every space\'s under it. add_quiz writes into exactly this space.',
  },
} as const

/** The states `quiz_state` can be narrowed to. `unknown` is not one: it is what an id nothing has is called. */
const STATES = ['answered', 'unanswered', 'not_asked'] as const

/**
 * The five tools, which are the whole of what an agent can do here.
 *
 * **There is no tool that answers a question.** That omission is the module:
 * an agent writes the questions; a PERSON answers them, because the entire
 * value of the record is that it says what a person understood. And `quizzes`
 * withholds the key by default for the same reason the page does — an agent
 * standing beside a reader with the answer key will, being helpful, tell them.
 * `quiz_state` never carries it at all.
 */
function tools() {
  return [
    {
      name: 'quizzes',
      description:
        'The questions written about a paper, and how they were answered. With no epic it answers with every epic in '
        + 'the project and what each adds up to; with an epic it prints that epic’s questions in the order its file has '
        + 'them, whether each one’s source still holds, and anything wrong with the file. The questions are a Markdown '
        + 'file a person may have edited by hand (.kehikot/learning/<epic>.md), so read this BEFORE writing questions, '
        + 'and AFTER a reader has been through them: a question somebody got wrong is the part of your explanation '
        + 'that did not work. Do not read the file itself to a reader — it holds the answers.',
      inputSchema: {
        type: 'object',
        properties: {
          ...PROJECT_PROPERTY,
          ...SPACE_PROPERTY,
          epic: { type: 'string', description: 'The epic whose paper the questions are about, as list_epics spells it. Before the tree of spaces; on it, `space`.' },
          reveal: {
            type: 'boolean',
            description:
              'Print the correct option and the explanation for questions nobody has answered yet. Defaults to false, '
              + 'and leave it false unless you are checking your own work: the answer is withheld from the reader’s '
              + 'container until they have chosen, and an assistant who has read the key is an assistant who will give it '
              + 'away. Questions that HAVE been answered always print their key — the reader has already seen it.',
          },
        },
      },
    },
    {
      name: 'add_quiz',
      description:
        'Write one multiple-choice question about a passage of a paper, at the end of the epic’s quiz file. If you '
        + 'have just explained something from a chapter, the question that would check whether it landed belongs here, '
        + 'written now, while you still have the passage open. Cite it — the file and the exact words — so that what '
        + 'the question is about is a fact rather than a claim. Write wrong options somebody could plausibly pick, and '
        + 'say in the explanation why the others are wrong: that is what the reader reads when they get it wrong.',
      inputSchema: {
        type: 'object',
        properties: {
          ...PROJECT_PROPERTY,
          ...SPACE_PROPERTY,
          epic: {
            type: 'string',
            description:
              'Before the tree of spaces (on it, give `space`): the epic whose paper this is about, as list_epics spells it — lower-case letters, digits and hyphens. '
              + 'It is the slug and not the title, and it is the name of the file.',
          },
          question: { type: 'string', description: `What the reader is asked, on one line. Up to ${MAX_QUESTION} characters.` },
          options: {
            type: 'array',
            items: { type: 'string', maxLength: MAX_OPTION },
            minItems: MIN_OPTIONS,
            maxItems: MAX_OPTIONS,
            description:
              `Between ${MIN_OPTIONS} and ${MAX_OPTIONS} options. They must all differ. This is the order the file keeps and `
              + 'that `answer` counts in, NOT the order a reader sees: the page shuffles them, so never refer to an option '
              + 'by its position or a letter ("the second option", "B", "both A and C") in an option, the question or the '
              + 'explanation — quote its words instead. An "All of the above" or "None of the above" is kept last.',
          },
          answer: {
            type: 'integer',
            minimum: 0,
            description: 'Which option is correct, counting from 0. Index into options, not the text of one.',
          },
          why: {
            type: 'string',
            description:
              `The explanation, shown once the reader has chosen. Up to ${MAX_WHY} characters. Say why the other options `
              + 'are wrong, not only why this one is right — naming each by what it says, never by its position: the '
              + 'reader saw them in another order.',
          },
          path: {
            type: 'string',
            description:
              'The file the passage is in: its absolute path, or a path relative to the PROJECT root (the folder you '
              + 'passed as project). Written relative to the project. If you read the document through another '
              + 'module\'s door, which may spell files relative to the paper\'s own folder, give the absolute path.',
          },
          quote: {
            type: 'string',
            description:
              `The exact words in that file the question rests on, up to ${MAX_QUOTE} characters: the file's own text, `
              + 'markup and all; line breaks and runs of spaces need not match. Refused unless the words are in the '
              + 'file exactly once, so quote a sentence or two — enough to occur once. No byte offsets: the words are '
              + 'found again on every read, and say so when the paper has changed under them.',
          },
          agent: { type: 'string', description: 'Your own name, so the history a person undoes from says who wrote this.' },
        },
        required: ['question', 'options', 'answer', 'path', 'quote'],
      },
    },
    {
      name: 'reword_quiz',
      description:
        'Sharpen a question that already exists, keeping its id — and every answer given to it, unless you change '
        + 'its options or its key, which makes it a question nobody has answered yet. For fixing wording, a '
        + 'misleading option, a key you got wrong — or a source that no longer resolves, which `quizzes` marks: give '
        + '`quote` (and `path` if the file moved) to cite it again. To ask a different thing, write a different '
        + 'question — one changed enough that the old answers no longer mean anything has rewritten somebody’s history. '
        + 'Recorded in the history, so the person can undo it.',
      inputSchema: {
        type: 'object',
        properties: {
          ...PROJECT_PROPERTY,
          id: { type: 'string', description: 'The question id, as the quizzes tool prints it' },
          ...SPACE_PROPERTY,
          epic: { type: 'string', description: 'The epic the question is about. Needed only when two epics hold the same id.' },
          question: { type: 'string', description: 'The new wording. Omit to leave it alone.' },
          options: {
            type: 'array',
            items: { type: 'string', maxLength: MAX_OPTION },
            description:
              'The full new set of options, replacing the old, in the file’s order (a reader sees them shuffled). Omit to leave them alone.',
          },
          answer: { type: 'integer', minimum: 0, description: 'The new correct index. Omit to leave it alone.' },
          why: { type: 'string', description: 'The new explanation. Omit to leave it alone.' },
          path: { type: 'string', description: 'Where the cited file now is — absolute, or relative to the project root. Omit to keep it.' },
          quote: { type: 'string', description: 'The exact words to cite instead, occurring once in the file. Omit to keep the quote.' },
          agent: { type: 'string', description: 'Your own name, so the history a person undoes from says who wrote this.' },
        },
        required: ['id'],
      },
    },
    {
      name: 'drop_quiz',
      description:
        'Take one question out of the file. It is recorded in the history, so the person can undo it from the '
        + 'editor in the page; nothing on this door can. A question that turned out to be about nothing is dropped; a question somebody keeps getting '
        + 'wrong is not — that one is telling you something.',
      inputSchema: {
        type: 'object',
        properties: {
          ...PROJECT_PROPERTY,
          id: { type: 'string', description: 'The question id' },
          ...SPACE_PROPERTY,
          epic: { type: 'string', description: 'The epic the question is about. Needed only when two epics hold the same id.' },
          agent: { type: 'string', description: 'Your own name, so the history a person undoes from says who wrote this.' },
        },
        required: ['id'],
      },
    },
    {
      name: 'quiz_state',
      description:
        'Whether questions have been answered, and nothing else about them: one line and one record per question, '
        + 'with its id, its state and, once a reader has answered, whether the last answer was right, how many attempts '
        + 'count and when the last was made. Never the question, its options or which option is correct. Ask it instead '
        + 'of `quizzes` when the question is "has this been answered yet?": give `id` or `ids` to ask about those, and '
        + 'an id nothing has comes back as `unknown`, which is not `unanswered`. Given both, they are asked about '
        + 'together, each id once. An `ids` that is given narrows even when it is empty: `ids: []` answers for no '
        + 'question, and only with neither `id` nor `ids` is every question listed. Give `state` to list only the '
        + 'questions in that state. The same answer is in `structuredContent`, for a program, with `done`: true when '
        + 'every question asked about is answered. It reads and writes nothing.',
      inputSchema: {
        type: 'object',
        properties: {
          ...PROJECT_PROPERTY,
          ...SPACE_PROPERTY,
          epic: {
            type: 'string',
            description:
              'The epic whose questions are meant, as list_epics spells it. Omit it to look in every epic of the '
              + 'project: an id is unique in an epic’s file, not in a project, so one id can then come back twice.',
          },
          id: { type: 'string', maxLength: MAX_ID, description: 'One question id, as the quizzes tool prints it. Asked about together with ids.' },
          ids: {
            type: 'array',
            items: { type: 'string', maxLength: MAX_ID },
            maxItems: MAX_QUESTIONS,
            description:
              `Several question ids, up to ${MAX_QUESTIONS} in one call; more are refused, not cut short. An empty array `
              + 'answers for no question. With neither id nor ids, every question is listed.',
          },
          state: {
            type: 'string',
            enum: [...STATES],
            description:
              'List only questions in this state. `not_asked` is a question the file does not tick exactly one option '
              + 'for, which no page shows. An id that was asked for and is unknown is always reported.',
          },
        },
      },
      outputSchema: {
        type: 'object',
        properties: {
          ...DONE_OUTPUT_SCHEMA.properties,
          /* The protocol's items, with this module's own facts on each, as `questions` has them. */
          items: {
            ...DONE_OUTPUT_SCHEMA.properties.items,
            items: {
              type: 'object',
              properties: {
                ...DONE_OUTPUT_SCHEMA.properties.items.items.properties,
                epic: { type: ['string', 'null'] },
                right: { type: ['boolean', 'null'] },
                attempts: { type: 'integer' },
                at: { type: ['string', 'null'] },
              },
              required: ['id', 'state'],
            },
          },
          project: { type: 'string' },
          epic: { type: ['string', 'null'], description: 'The epic that was asked about, or null for every epic.' },
          state: { type: ['string', 'null'], description: 'The state the list was narrowed to, or null.' },
          done: {
            type: 'boolean',
            description:
              'True when at least one question was asked about and every one of them is answered. Judged before '
              + '`state` narrows the list, so it means the same whatever is listed; an unknown, unanswered or '
              + 'not_asked question makes it false.',
          },
          questions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                epic: { type: ['string', 'null'], description: 'Null only for an unknown id asked about with no epic.' },
                state: { type: 'string', enum: [...STATES, 'unknown'] },
                right: { type: ['boolean', 'null'], description: 'The verdict on the last attempt. Null unless answered.' },
                attempts: { type: 'integer' },
                at: { type: ['string', 'null'], description: 'When the last attempt was made (ISO). Null unless answered.' },
              },
              required: ['id', 'epic', 'state', 'right', 'attempts', 'at'],
            },
          },
        },
        required: ['project', 'epic', 'state', 'done', 'items', 'questions'],
      },
    },
  ].map((tool) => ({ ...tool, annotations: ANNOTATIONS[tool.name as keyof typeof ANNOTATIONS] }))
}

/**
 * What each tool says it does, in MCP's own words (`toolEffect` reads them). `quizzes` and
 * `quiz_state` only read; `add_quiz` appends and removes nothing; `reword_quiz` overwrites the words
 * of a question; `drop_quiz` removes one. The two that change a file say `openWorldHint: false`:
 * they touch one file of this project and nothing else.
 */
const ANNOTATIONS = {
  quizzes: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  quiz_state: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  add_quiz: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  reword_quiz: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  drop_quiz: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
} as const

/* ------------------------------------------------------------------ *
 * The answers, in words
 * ------------------------------------------------------------------ */

/** The refusal for a call that did not say which project it meant. */
function noProjectText(name: string): string {
  return (
    `${name} needs a project: the absolute path of the folder this is about. Questions are kept INSIDE the project `
    + 'they are about, in .kehikot/learning/, so the path is not a label — it is where the files are, and there is '
    + 'no central store to fall back to or to list. There is no default that would be right: a guess would write '
    + `somebody’s questions into a folder they will never open. A path may not be empty, longer than ${MAX_PROJECT} `
    + 'characters, or contain a control character. Nothing was written.'
  )
}

/** One project, epic by epic, for an agent that did not name an epic. */
function standingsText(project: string, at: TreeAt | null): string {
  const { standings: rows, trouble, nowhere } = standings(project, at)
  if (nowhere) return noProjectText('quizzes')
  if (trouble) return trouble
  if (!rows.length) {
    return (
      `No questions have been written about anything in ${project}. add_quiz writes the first — cite a passage of the `
      + 'paper the epic is aimed at.'
    )
  }
  return [
    `Questions in ${project}:`,
    ...rows.map(
      (row) =>
        `  ${row.epic} — ${row.questions} question${row.questions === 1 ? '' : 's'}, `
        + `${row.answered} answered, ${row.right} right`,
    ),
    '',
    'Give an epic to read its questions.',
  ].join('\n')
}

/** Where a question's words are, or the sentence about why they are not — said to the agent, who can fix it. */
function sourceText({ source }: Keyed): string {
  if (!source) return '  the question names NO source in the file. reword_quiz with path and quote cites one.'
  const quote = `“${source.quote.length > 160 ? `${source.quote.slice(0, 160)}…` : source.quote}”`
  if (source.status === 'unreadable') {
    return `  the source does NOT resolve: ${source.path} is not a readable file inside this project. reword_quiz with path says where it is now. ${quote}`
  }
  if (source.status === 'adrift') {
    return `  the source does NOT resolve: ${source.path} no longer has these words — the paper changed under this question. reword_quiz with quote cites it again. ${quote}`
  }
  const where = `  cites ${source.path}, ${source.at ? linesOf(source.at) : ''}: ${quote}`
  return source.status === 'ambiguous' ? `${where}\n  these words occur ${source.count} times there; reword_quiz with a longer quote says which.` : where
}

/**
 * One epic's questions, in words.
 *
 * `reveal` decides whether the key is printed for a question nobody has
 * answered yet. One that HAS been answered prints its key regardless: the
 * reader has already been shown it, and reading what did and did not land is
 * what this tool is for.
 */
function epicText(project: string, epic: string, reveal: boolean, tree: TreeAt | null): string {
  const { questions, problems, trouble, nowhere } = withKey(project, epic, tree)
  if (nowhere) return noProjectText('quizzes')
  if (trouble) return trouble
  if (!questions.length) {
    return (
      `No questions have been written about ${epic} in ${project}. add_quiz writes the first. If you have just `
      + 'explained a passage of that paper, this is the moment.'
    )
  }
  const answered = questions.filter((one) => one.attempts.length).length
  const right = questions.filter((one) => one.attempts.at(-1)?.right).length
  const head =
    `${questions.length} question${questions.length === 1 ? '' : 's'} about ${epic} in ${project} — ${answered} answered, `
    + `${right} right. They are ${fileOf(project, epic, tree)}, which a person may edit by hand.`
  const wrong = problems.length ? `\n\nWrong with the file:\n${problems.map((problem) => `  - ${problem}`).join('\n')}` : ''
  return `${head}\n\n${questionLines(questions, reveal).join('\n\n')}${wrong}`
}

/**
 * A space's questions in words, on the tree of spaces: the space's own, then each space's under it,
 * nested like the tree, each heading saying what that space and everything under it add up to (rolled
 * up). Root's is the whole project.
 */
function subtreeText(project: string, key: string, reveal: boolean, tree: TreeAt | null): string {
  const { spaces, trouble, nowhere } = withKeyUnder(project, key, tree)
  if (nowhere) return noProjectText('quizzes')
  if (trouble) return trouble
  const top = spaces[0]
  if (!top || !top.total.questions) {
    return (
      `No questions have been written about ${top?.name ?? key} or any space under it in ${project}. add_quiz with `
      + 'space writes the first. If you have just explained a passage of that paper, this is the moment.'
    )
  }
  const blocks = spaces.flatMap((one) => {
    if (!one.total.questions && !one.questions.length && !one.problems.length) return []
    const pad = '  '.repeat(one.depth)
    const sum = `${one.total.questions} question${one.total.questions === 1 ? '' : 's'}, ${one.total.answered} answered, ${one.total.right} right`
    const head = `${pad}${'#'.repeat(Math.min(one.depth + 2, 6))} ${one.name} (space ${one.key}) — ${sum}${one.depth || spaces.length > 1 ? ' with everything under it' : ''}. Its own questions are ${one.file}.`
    const wrong = one.problems.length ? [`Wrong with ${one.file}:\n${one.problems.map((problem) => `  - ${problem}`).join('\n')}`] : []
    return [head, ...questionLines(one.questions, reveal), ...wrong]
  })
  return blocks.join('\n\n')
}

/** Each question in words, numbered, in its file's order. */
function questionLines(questions: Keyed[], reveal: boolean): string[] {
  return questions.map((one, at) => {
    const { question, key, attempts } = one
    const last = attempts.at(-1)
    const shown = reveal || last !== undefined
    return [
      `${at + 1}. ${question.id} — ${question.question}`,
      ...question.options.map((option, index) => `     [${index}] ${option}`),
      key === null
        ? '  NOT ASKED: the file does not tick exactly one option for it'
        : shown
          ? `  answer: ${key}. ${question.options[key] ?? ''}`
          : '  answer: withheld — nobody has answered this one yet',
      last
        ? `  the reader chose ${last.chose} (${question.options[last.chose] ?? '?'}) and was ${last.right ? 'right' : 'WRONG'}, ${last.at}`
          + (attempts.length > 1 ? ` — ${attempts.length} attempts in all` : '')
        : '  not answered yet',
      sourceText(one),
      ...(shown && key !== null && question.why ? [`  why: ${question.why}`] : []),
    ].join('\n')
  })
}

/** One question's state as `quiz_state` says it: a `QuestionState`, or an id nothing has. */
type Stated = QuestionState | { id: string; epic: string | null; state: 'unknown'; right: null; attempts: 0; at: null }

/**
 * Whether questions were answered, for a caller that will not read prose: the
 * records, and the same thing as one line each whose second word is the state.
 * It reads through `questionStates`, which holds no key to give away.
 */
function stateAnswer(project: string, args: Record<string, unknown>, tree: TreeAt | null): { said: string; structuredContent: unknown } {
  const given = (value: unknown) => value !== undefined && value !== null
  if (given(args.ids) && !Array.isArray(args.ids)) {
    throw new Error('quiz_state was given ids that are not an array. Give one id as id, several as an ARRAY in ids, or neither to list every question.')
  }
  const only = args.state === undefined || args.state === null || args.state === '' ? null : STATES.find((one) => one === args.state)
  if (only === undefined) {
    throw new Error(
      `quiz_state was given a state that is not one of ${STATES.join(', ')}. Omit it to list every question whatever its state.`,
    )
  }
  /* On the tree a space is its own questions and every space's under it; none named is Root, the whole project. */
  const epic = named(args) ? keyFrom(args, tree) : null
  const several = (args.ids as unknown[] | null | undefined) ?? []
  if (several.length > MAX_QUESTIONS) {
    throw new Error(
      `quiz_state was given ${several.length} ids and answers for at most ${MAX_QUESTIONS} in one call. Ask about them in several calls.`,
    )
  }
  const narrowed = given(args.id) || given(args.ids)
  const asked = [...(given(args.id) ? [args.id] : []), ...several].map((id) => str(id, MAX_ID + 1))
  /* An id is one word (`ID_LINE` in quiz/format.ts), and each line of the answer relies on it. */
  if (asked.some((id) => !id || id.length > MAX_ID || /\s/.test(id))) {
    throw new Error(
      `quiz_state was given an id that is not a question’s id: it is blank, has whitespace in it, is longer than ${MAX_ID} `
      + 'characters or is not a string. Give each id as the quizzes tool prints it, or omit id and ids to list every question.',
    )
  }
  const ids = [...new Set(asked)]

  const { states, trouble, nowhere } = questionStates(project, epic, tree)
  if (nowhere) throw new Error(noProjectText('quiz_state'))
  if (trouble) throw new Error(trouble)

  const wanted: Stated[] = narrowed
    ? ids.flatMap((id): Stated[] => {
        const found = states.filter((one) => one.id === id)
        return found.length ? found : [{ id, epic, state: 'unknown', right: null, attempts: 0, at: null }]
      })
    : states
  const questions = wanted.filter((one) => only === null || one.state === only || one.state === 'unknown')
  /* "Is this done?", as one word a caller can wait on. Over everything asked about, not over what
     `state` left of it: narrowed to `answered`, a list is all answered and says nothing. */
  const answered = wanted.filter((one) => one.state === 'answered').length
  const done = wanted.length > 0 && answered === wanted.length
  const unknown = questions.filter((one) => one.state === 'unknown').map((one) => `"${one.id}"`)

  const where = epic ? `about ${epic} in ${project}` : `in ${project}`
  const lines = questions.map((one) =>
    one.state === 'answered'
      ? `  ${one.id} answered ${one.right ? 'right' : 'wrong'}, ${one.attempts} attempt${one.attempts === 1 ? '' : 's'}, last ${one.at}, in ${one.epic}`
      : `  ${one.id} ${one.state}${one.epic && one.state !== 'unknown' ? `, in ${one.epic}` : ''}`,
  )
  const said = [
    questions.length
      ? `${questions.length} question${questions.length === 1 ? '' : 's'} ${where}${only ? `, only those ${only}` : ''} — id, then its state:`
      : narrowed && !ids.length
        ? `quiz_state was given no ids to ask about, so this answers for no question ${where}. Omit id and ids to list every question.`
        : states.length
          ? `None of the ${narrowed ? 'questions asked about' : `${states.length} question${states.length === 1 ? '' : 's'}`} ${where} is ${only}.`
          : `No questions have been written ${where}.`,
    ...lines,
    wanted.length
      ? `Done: ${done ? 'yes' : 'no'} — ${answered} of the ${wanted.length} asked about ${wanted.length === 1 ? 'is' : 'are'} answered.`
      : 'Done: no — no question was asked about.',
    ...(unknown.length
      ? [
          '',
          `There is no question ${unknown.join(', ')} ${where}: unknown is not unanswered. Questions are addressed by `
          + 'the id the quizzes tool prints beside each one.',
        ]
      : []),
  ].join('\n')
  /* The protocol's "is this done?" answer (`mcp.subjects`): each question's state in the one vocabulary. `questions` stays, with the
     module's own words, for a caller written before `items` existed. */
  const DONE_STATE: Record<Stated['state'], DoneState> = { answered: 'done', unanswered: 'waiting', not_asked: 'unavailable', unknown: 'unknown' }
  const items = doneAnswer(
    questions.map((one) => ({ id: one.id, state: DONE_STATE[one.state], epic: one.epic, right: one.right, attempts: one.attempts, at: one.at })),
  ).items
  return { said, structuredContent: { project, epic, state: only, done, items, questions } }
}

/**
 * Every write, bounded and then handed to the one function that decides. The
 * refusal sentence always comes from the store, so the page and this door
 * cannot tell somebody two different things about the same rule.
 */
function call(name: string, args: Record<string, unknown>, project: string, tree: TreeAt | null): string {
  const agent = str(args.agent, 80) || AGENT

  if (name === 'add_quiz') {
    const epic = named(args) ? keyFrom(args, tree) : null
    if (!epic) {
      throw new Error(
        'add_quiz needs an epic: the one whose paper this question is about, as list_epics spells it. A question '
        + 'belongs to an epic here, because that is how a reader finds it — the container shows the questions for '
        + 'whatever is open on the canvas.',
      )
    }
    const question = line(args.question, MAX_QUESTION)
    if (!question) throw new Error('add_quiz needs a question: the thing the reader is actually asked.')

    /* A non-array is refused rather than split: an option containing a comma
       would become two. */
    if (!Array.isArray(args.options)) {
      throw new Error(
        `add_quiz needs options: an ARRAY of between ${MIN_OPTIONS} and ${MAX_OPTIONS} strings. A single string is not `
        + 'a list of options, however it is punctuated.',
      )
    }
    const answer = whole(args.answer)
    if (!Number.isFinite(answer)) {
      throw new Error(
        'add_quiz needs answer: which option is correct, as a whole number counting from 0. It is an index into '
        + 'options and not the text of one.',
      )
    }
    const path = line(args.path, MAX_PATH)
    const quote = str(args.quote, MAX_QUOTE)
    if (!path || !quote) {
      throw new Error(
        'add_quiz needs the passage this question is about: path and quote. That source is what makes "this question '
        + 'is about that paragraph" a fact rather than a vibe, and it is the one thing this module refuses to do '
        + 'without. Nothing was written.',
      )
    }
    const out = change({
      op: 'add',
      project,
      epic,
      question,
      options: args.options.slice(0, MAX_OPTIONS + 1).map((option) => line(option, MAX_OPTION)),
      answer,
      why: str(args.why, MAX_WHY),
      path,
      quote,
      agent,
    }, tree)
    if (!out.ok) throw new Error(out.error)
    return `${out.said}.\n\n${epicText(project, epic, false, tree)}`
  }

  const id = str(args.id, MAX_ID)
  if (!id) {
    throw new Error(
      `${name} needs the id of the question, which the quizzes tool prints beside each one. It is not the words of the `
      + 'question and it is not its position in the list — both of those move, and an id does not.',
    )
  }
  /* An id is unique in a file, so the epic is asked for only when it has to be. A space named is
     looked in with every space under it. */
  const within = named(args) ? keyFrom(args, tree) : null
  const found = within === null ? epicsOf(project, id, tree) : epicsOf(project, id, tree, within)
  const held = within !== null && !found.length ? [within] : found
  if (held.length !== 1) {
    throw new Error(
      held.length
        ? `there is a question "${id}" about each of ${held.join(', ')}. Say which with epic. Nothing was written.`
        : `there is no question "${id}" in this project. Questions are addressed by the id the quizzes tool prints beside each one.`,
    )
  }
  const epic = held[0]!

  if (name === 'drop_quiz') {
    const out = change({ op: 'drop', project, epic, id, agent }, tree)
    if (!out.ok) throw new Error(out.error)
    return `${out.said}.`
  }

  /* reword_quiz. `undefined` means "leave it", so a caller that sends only
     `why` changes only the explanation. An empty string is a caller asking to
     blank a field: refused for `question`, allowed for `why`. */
  if (args.options !== undefined && !Array.isArray(args.options)) {
    throw new Error('reword_quiz was given options that are not an array. Omit them to leave the options alone.')
  }
  const out = change({
    op: 'reword',
    project,
    epic,
    id,
    agent,
    ...(args.question === undefined ? {} : { question: line(args.question, MAX_QUESTION) }),
    ...(args.why === undefined ? {} : { why: str(args.why, MAX_WHY) }),
    ...(args.answer === undefined ? {} : { answer: whole(args.answer) }),
    ...(Array.isArray(args.options) ? { options: args.options.slice(0, MAX_OPTIONS + 1).map((option) => line(option, MAX_OPTION)) } : {}),
    ...(args.path === undefined ? {} : { path: line(args.path, MAX_PATH) }),
    ...(args.quote === undefined ? {} : { quote: str(args.quote, MAX_QUOTE) }),
  }, tree)
  if (!out.ok) throw new Error(out.error)
  return `${out.said}.\n\n${epicText(project, epic, false, tree)}`
}

/* A status and a document — the protocol's `Reply`. Nothing here writes bytes; `doors()` does that. */
export type { Reply }

const ok = (body: unknown): Reply => ({ status: 200, body })
const bad = (why: string, status = 400): Reply => ({ status, body: { ok: false, error: why } })

interface Rpc {
  id?: number | string
  method?: string
  params?: { name?: string; arguments?: Record<string, unknown> }
}

function mcp(rpc: Rpc, place: string | null = null, tree: TreeAt | null = null): Reply {
  const reply = (result: unknown) => ok({ jsonrpc: '2.0', id: rpc.id ?? null, result })
  const text = (s: string, isError = false) =>
    reply({ content: [{ type: 'text', text: s }], ...(isError ? { isError } : {}) })

  if (rpc.method === 'initialize') {
    return reply({
      protocolVersion: '2025-06-18',
      capabilities: { tools: {} },
      serverInfo: { name: ID, version: VERSION },
      instructions:
        'Multiple-choice questions about passages of a paper, and what a reader answered. You write them; a person '
        + 'answers them, and there is deliberately no tool here that answers one. Each epic’s questions are one Markdown '
        + 'file in the project (.kehikot/learning/<epic>.md) that a person may edit by hand; every question cites the '
        + 'file and the exact words it rests on. The correct option is withheld from the reader’s container until '
        + 'they have chosen, and from you unless you ask for it — do not give it away.',
    })
  }
  /* A notification carries no id and is answered with nothing. */
  if (typeof rpc.method === 'string' && rpc.method.startsWith('notifications/')) {
    return { status: 202, body: null }
  }
  if (rpc.method === 'tools/list') return reply({ tools: [...tools(), ...proposalTools(PROPOSALS)] })

  if (rpc.method === 'tools/call') {
    const name = String(rpc.params?.name ?? '')
    const args = (rpc.params?.arguments ?? {}) as Record<string, unknown>

    /* Whether this is a tool at all is settled BEFORE the project is: a caller
       who misremembered the tool's name should be told that. */
    if (name !== 'quizzes' && name !== 'add_quiz' && name !== 'reword_quiz' && name !== 'drop_quiz' && name !== 'quiz_state' && !isProposalTool(name)) {
      const shown = name.length > 60 ? `${name.slice(0, 60)}…` : name
      return text(`no tool "${shown}" here`, true)
    }

    try {
      /* `project`, or `projectPath` as a few callers spell it; the one spelling the schema advertises is `project`. */
      const given = doorContext(args).project
      const project = given ? usablePath(given) : null
      if (!project) return text(noProjectText(name), true)

      if (name === 'quizzes') {
        /* On the tree: the space named (Root when none), nested with everything under it. */
        if (tree) return text(subtreeText(project, keyFrom(args, tree) ?? ROOT_KEY, args.reveal === true, tree))
        const epic = str(args.epic, MAX_EPIC)
        if (!epic) return text(standingsText(project, tree))
        return text(epicText(project, epic, args.reveal === true, tree))
      }
      if (name === 'quiz_state') {
        const { said, structuredContent } = stateAnswer(project, args, tree)
        return reply({ content: [{ type: 'text', text: said }], structuredContent })
      }
      /* Proposed changes (protocol 2.71.0): propose_change, list_proposals, read_proposal, withdraw_proposal. */
      if (isProposalTool(name)) {
        const said = answerProposalTool(SITE, PROPOSALS, name, { ...args, project }, { place })
        /* Whose it is, so the session hears once what became of its proposals (`digest.ts`). */
        if (typeof said === 'string' && name === 'propose_change') rememberFiler(said, place)
        return text(typeof said === 'string' ? said : '')
      }
      const said = call(name, args, project, tree)
      /* An editor open on this project hears of an agent's write at once. */
      poke(project)
      return text(said)
    } catch (e) {
      /* A refusal is an answer, and the sentence is the useful half. So it
         comes back as a tool error the agent reads, not a transport failure. */
      return text(e instanceof Error ? e.message : String(e), true)
    }
  }

  return {
    status: 404,
    body: { jsonrpc: '2.0', id: rpc.id ?? null, error: { code: -32601, message: String(rpc.method) } },
  }
}

/**
 * Every door but the page, as one function.
 *
 * `null` means "this path is not ours", and the caller passes it on to Vite.
 */
export function answerAt(
  method: string,
  path: string,
  query: URLSearchParams,
  body: Record<string, unknown> | null,
  ticket: string | null,
  tree: TreeAt | null = null,
): Reply | null {
  /* Alive, and saying nothing about anybody's questions: a health check has no project. */
  if (path === '/healthz') {
    return ok({ ok: true, id: ID, version: VERSION })
  }

  /* Each skill's SKILL.md, with this module's real origin filled in (protocol 2.5.0). */
  const skill = method === 'GET' ? skillAt(path) : null
  if (skill) return { status: 200, body: null, raw: { bytes: skill.text, type: 'text/markdown; charset=utf-8' } }

  if (path === '/mcp') {
    if (method !== 'POST') return bad('the MCP door takes POST', 405)
    if (!body || typeof body.method !== 'string') {
      return { status: 400, body: { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'not a request' } } }
    }
    /* The calling session's place token, when its door URL carries one: who to tell about its proposals. */
    return mcp(body as Rpc, placeToken(query.get(PLACE_PARAM)), tree)
  }

  /*
   * One epic's questions, or one project's epics.
   *
   * Ungated, like every read here: this answer CONTAINS NO ANSWER KEY.
   * `shownEpic` returns `Asked`, whose `answer` and `why` are null for anything
   * nobody has answered yet, and whose options are not in the file's order. `order` names that
   * order and says nothing of it (`orderTag`). `file` says where a person edits them, and what
   * is wrong with the file rides in `trouble`, in sentences that name no option.
   */
  if (path === '/api/questions' && method === 'GET') {
    const project = usablePath(query.get('project'))
    if (!project) {
      return bad(
        'that did not say which project. Questions are kept inside the project they are about, in '
        + '.kehikot/learning/, so without a path there is no file to open — and this app will not guess one, '
        + 'because a guess is one project’s questions shown under another project’s name.',
      )
    }
    /* The key: an epic before the tree of spaces, a space on it (`quiz/key.ts`); its questions are its
       own and every space's under it. */
    const epic = str(query.get('epic'), MAX_KEY)
    const { standings: rows, trouble: unusable } = standings(project, tree, epic || ROOT_KEY)
    if (!epic) return ok({ ok: true, project, epic: null, standings: rows, questions: [], trouble: unusable })
    const { questions, problems, trouble, order } = shownEpic(project, epic, tree)
    const wrong = problems.length ? `${fileOf(project, epic, tree)}: ${problems.join(' ')}` : null
    return ok({ ok: true, project, epic, file: fileOf(project, epic, tree), standings: rows, questions, order, trouble: trouble ?? wrong })
  }

  /*
   * The editor's doors, and the one place the page is handed the file.
   *
   * `GET /api/quiz` answers with an epic's Markdown WHOLE — every tick and every
   * explanation. It is behind the ticket even though it is a read, because it
   * is the only read here that carries a key: nothing that is not this app's
   * own page gets it, and the page asks only when a person presses Edit. While
   * the editor is open the page does hold the answers; that is the trade, and
   * the person at the editor is the author. `POST /api/quiz` saves what they
   * typed (409 with what is there now when the file moved under them),
   * `/api/history` lists the writes that can be undone and `/api/undo` undoes one.
   */
  /*
   * Proposed changes to an epic's questions (protocol 2.71.0): how many are open, what is open
   * (measured against the file as it is now), and the person's answer. Behind the ticket like the
   * editor's doors: an open proposal quotes the file, key and all, so the page reads the list only
   * when the person presses Review, as it reads the file only on Edit; the count it reads freely.
   */
  if (path === '/api/proposals' || path === '/api/proposals/count' || path === '/api/proposal') {
    const refused = refuseTicket(ticket, TICKET, 'that did not come from this app’s own page')
    if (refused) return refused
    const from = method === 'GET' ? { project: query.get('project'), epic: query.get('epic') } : (body ?? {})
    const project = usablePath(from.project)
    const epic = str(from.epic, MAX_KEY)
    if (!project || !epic) return bad('that did not say which project and which epic.')
    /* The count alone carries no word of the file: what the page reads with the questions. */
    if (path === '/api/proposals/count' && method === 'GET') return ok({ ok: true, open: openProposals(SITE, project, epic).length })
    if (path === '/api/proposals' && method === 'GET') {
      return ok({ ok: true, proposals: openProposals(SITE, project, epic).map(shown), settled: settledProposals(SITE, project, epic).slice(0, 20).map(shown) })
    }
    if (path === '/api/proposal' && method === 'POST') {
      /* The whole answer, the version of the proposal the person saw with it (protocol 2.115.0): refused when it was revised since. */
      const decision = decisionOf(body)
      if (!decision) return bad('a proposal is accepted or declined, and this said neither.')
      const answered = decideProposal(SITE, project, str(body?.id, 80), decision)
      if (!answered.ok) return { status: answered.stale ? 409 : 400, body: { ok: false, error: answered.why, stale: answered.stale } }
      return ok({ ok: true, proposal: answered.proposal })
    }
    return bad('that was not a request this door takes.')
  }

  if (path === '/api/quiz' || path === '/api/history' || path === '/api/undo') {
    /* `refuseTicket` marks the refusal, so a page that is merely older than this process — the
       server restarted under it — is told so by its `ask()` instead of being called a stranger. */
    const refused = refuseTicket(ticket, TICKET, 'that did not come from this app’s own page')
    if (refused) return refused
    const from = method === 'GET' ? { project: query.get('project'), epic: query.get('epic') } : (body ?? {})
    const project = usablePath(from.project)
    const epic = str(from.epic, MAX_KEY)
    if (!project || !epic) return bad('that did not say which project and which epic.')
    const reads = method === 'GET'
    const out =
      path === '/api/quiz' && reads
        ? readQuiz(project, epic, tree)
        : path === '/api/quiz' && method === 'POST' && typeof body?.text === 'string'
          ? writeQuiz(project, epic, body.text, typeof body.base === 'string' ? body.base : null, str(body.session, 64), tree)
          : path === '/api/history' && reads
            ? quizHistory(project, epic, tree)
            : path === '/api/undo' && method === 'POST'
              ? undoQuiz(project, epic, str(body?.id, MAX_ID), tree)
              : { error: 'that was not a request this door takes.' }
    if ('error' in out) return { status: out.status ?? 400, body: { ok: false, error: out.error, ...(out.theirs ? { file: out.theirs } : {}) } }
    /* A write of ours: an editor open on this project hears of it at once. */
    if (!reads) poke(project)
    return ok({ ok: true, ...out })
  }

  if (method === 'POST' && path.startsWith('/api/')) {
    if (path !== '/api/answer' && path !== '/api/retake') {
      return bad(`there is no "${path}" here — the page posts to /api/answer or /api/retake.`, 404)
    }

    /* The gate on every write from the page. An agent's door is `/mcp` and is
       deliberately above this check: an MCP client has no page to have been
       handed a ticket. */
    const refused = refuseTicket(ticket, TICKET, 'that press did not come from this app’s own page')
    if (refused) return refused
    if (!body) return bad('that was not a request')

    const project = usablePath(body.project)
    if (!project) {
      return bad(
        'that did not say which project the question is in. Questions are kept inside the project, in '
        + '.kehikot/learning/, so without a path there is no file to write to and nothing was recorded.',
      )
    }
    const epic = str(body.epic, MAX_KEY)
    if (!epic) return bad('that did not say which epic the question is about, so nothing was recorded.')

    /*
     * The one place the answer key crosses the wire.
     *
     * The page posts an id, the POSITION it showed the chosen option at and
     * the name of the order it was showing them in;
     * `scoreShown` turns that into the file's index and scores it HERE, against the
     * file, and replies with the verdict, the key and the explanation. This
     * route is the only one that records an attempt, it is behind the ticket,
     * and the MCP door has no equivalent.
     */
    if (path === '/api/answer') {
      const id = str(body.id, MAX_ID)
      if (!id) return bad('that answer did not say which question it was to.')
      const chose = whole(body.chose)
      if (!Number.isFinite(chose)) {
        return bad('that answer did not say which option was chosen, so nothing was recorded.')
      }
      /* Which dealing of the options that position is in, as the questions named it (`orderTag`).
         409 when it is no longer the one being shown: the page reads the questions again. */
      const out = scoreShown(project, epic, id, chose, str(body.order, MAX_ID), tree)
      if ('error' in out) return bad(out.error, out.dealt ? 409 : 400)
      return ok({ ok: true, ...out.scored })
    }

    /*
     * Forget one epic's answers so the questions can be asked again. A
     * question with no attempts is one whose key is withheld again: retake
     * genuinely puts the answers back out of reach, on the wire as well.
     */
    const out = change({ op: 'retake', project, epic }, tree)
    if (!out.ok) return bad(out.error)
    const { questions, trouble, order } = shownEpic(project, epic, tree)
    return ok({ ok: true, said: out.said, questions, order, trouble })
  }

  /* An unknown path under `/api/` is ours to refuse rather than Vite's to try
     and serve as a source file. Anything else is not ours at all. */
  if (path.startsWith('/api/')) return bad('not here', 404)
  return null
}

/**
 * The one door that stays open: `GET /api/watch?project&ticket`, server-sent
 * events of {@link QuizChange} — which epic's file changed, and the version it
 * is at now. `emit` is handed each as it happens; the answer is a refusal to
 * send instead of opening the stream, or the function to call when the page
 * goes away. `null`: not this door.
 *
 * It is what lets an open editor notice the disk without being refused a save
 * first. Behind the ticket like the editor's other doors — in the address,
 * because an `EventSource` cannot carry a header — though nothing it sends is
 * a word of any file.
 */
export function watchStream(
  method: string,
  path: string,
  query: URLSearchParams,
  emit: (change: QuizChange) => void,
): { reply: Reply } | { close: () => void } | null {
  if (method !== 'GET' || path !== '/api/watch') return null
  /* The ticket in the ADDRESS is the one that counts here: `doors()` also hands this function
     the header's, and an `EventSource` never sends one. */
  const refused = refuseTicket(query.get('ticket'), TICKET, 'that did not come from this app’s own page')
  if (refused) return { reply: refused }
  const named = query.get('project')
  if (!usablePath(named)) return { reply: bad('that did not say which project.') }
  /* Watching starts once the host has vouched for the folder: nothing is opened under a path it does not hold. */
  let closed = false
  let stop: () => void = () => {}
  void resolveDoorProject(named as string).then((at) => {
    if (closed || !at.ok) return
    const watched = watchQuizzes(at.path, emit)
    if (!('error' in watched)) stop = watched.close
  })
  return {
    close: () => {
      closed = true
      stop()
    },
  }
}

/**
 * The doors' one stream option: the editor's `/api/watch` above, and beside it the reading page's
 * `/api/questions/events` (`quiz/news.ts`), which says the questions changed so the page reads them
 * again instead of asking on a clock. The first that answers wins.
 */
export const stream: Stream = streams(watchStream, questionsStream)

/**
 * Every door, asked of the host first.
 *
 * `answerAt` works on a project path as written; this is the one that decides which path that is.
 * A project is its id, not its folder: a path a caller learnt may be a folder the project has left,
 * or a folder that is somebody else's now. So the project a caller names — in a tool call, in a
 * request from the page, or the environment's default — is put to the host (`resolveDoorProject`),
 * and `answerAt` is only ever given the path the host vouched for. A refusal is the shared sentence;
 * with no host to ask, nothing is read and nothing is written.
 */
export async function answer(
  method: string,
  path: string,
  query: URLSearchParams,
  body: Record<string, unknown> | null,
  ticket: string | null,
): Promise<Reply | null> {
  if (path === '/mcp' && method === 'POST' && body && body.method === 'tools/call') {
    const params = (body.params ?? {}) as { name?: unknown; arguments?: Record<string, unknown> }
    const args = { ...(params.arguments ?? {}) }
    const given = doorContext(args).project ?? process.env.LEARNING_PROJECT ?? process.env.KEHIKOT_PROJECT ?? null
    if (!TOOLS.has(String(params.name ?? '')) || !given) return answerAt(method, path, query, body, ticket)
    const at = await resolveDoorProject(given)
    if (!at.ok) {
      return ok({ jsonrpc: '2.0', id: body.id ?? null, result: { content: [{ type: 'text', text: at.why }], isError: true } })
    }
    delete args.projectPath
    const reply = answerAt(method, path, query, { ...body, params: { ...params, arguments: { ...args, project: at.path } } }, ticket, await treeAt(at.path))
    if (at.movedFrom) addToAnswer(reply, DOOR_PROJECT_SAYS.followed(at.movedFrom, at.path))
    return reply
  }

  if (path.startsWith('/api/') && path !== '/api/watch' && ticket === TICKET) {
    const reads = method === 'GET'
    const named = reads ? query.get('project') : body?.project
    if (typeof named === 'string' && named.trim()) {
      const at = await resolveDoorProject(named)
      if (!at.ok) return bad(at.why)
      let reply: Reply | null
      const tree = await treeAt(at.path)
      if (reads) {
        const asked = new URLSearchParams(query)
        asked.set('project', at.path)
        reply = answerAt(method, path, asked, body, ticket, tree)
      } else {
        reply = answerAt(method, path, query, { ...body, project: at.path }, ticket, tree)
      }
      if (at.movedFrom && reply && typeof reply.body === 'object' && reply.body) {
        reply = { ...reply, body: { ...reply.body, said: DOOR_PROJECT_SAYS.followed(at.movedFrom, at.path) } }
      }
      return reply
    }
  }
  /* A read that came without the page's ticket still reads a project on the tree with its tree. */
  const project = path.startsWith('/api/') ? usablePath(method === 'GET' ? query.get('project') : body?.project) : null
  return answerAt(method, path, query, body, ticket, await treeAt(project))
}

const TOOLS = new Set(['quizzes', 'add_quiz', 'reword_quiz', 'drop_quiz', 'quiz_state'])

/** Adds one line to the text of a tool answer that is already built. */
function addToAnswer(reply: Reply | null, line: string): void {
  const result = (reply?.body as { result?: { content?: { type: string; text: string }[] } } | null)?.result
  if (result?.content) result.content.push({ type: 'text', text: line })
}
