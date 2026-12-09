import { MANIFEST_KIND, MODULE_FOLDERS, PROTOCOL, manifestSchema, moduleFolder, type Manifest } from 'kehikot-module-protocol'
import pkg from './package.json'
/* This module's introduction (protocol 2.57.0): slides the host shows in its introduction dialog. Also
   read as a file from the repository, so a person can watch it before the module runs or is installed. */
import intro from './intro.json'

/** "How to use" (protocol 2.52.0). Each string one line of plain text. */
export const HELP = {
  summary: 'Multiple-choice questions about the paper you are reading, each tied to the exact words it asks about, with what you answered kept so you can come back to it.',
  sections: [
    {
      title: 'What it shows',
      points: [
        'The questions written about the open epic’s paper, one card at a time: what is asked, the options, and once answered, whether you were right and why.',
        'Each question’s source: the words in the paper it rests on. Press it to point the paper at them; if the paper changed and the words are gone, it says so.',
        'The bottom row says which question of how many you are on, with the one before and after, and the score: asked, answered and right.',
        'With parts picked in the bar, only the questions about those parts.',
      ],
    },
    {
      title: 'How to use it',
      points: [
        'Pick an option to answer. The explanation shows right away, and the answer is kept per question.',
        'The header’s scope keeps the questions about This document or This passage, or Anywhere in the paper. Only the choices that apply now are offered.',
        'Ask again forgets what you answered for this paper, so the questions are asked afresh.',
        'Edit opens the questions as Markdown beside what they will ask: the ticked option is the right one, and Why: starts the explanation. It saves as you type; History and Undo put back an earlier version. Done goes back to answering.',
      ],
    },
    {
      title: 'What agents can do',
      points: [
        'Write a question about a passage with add_quiz, quoting the paper’s exact words; it is refused unless the words are in the file exactly once.',
        'Sharpen one with reword_quiz, keeping its answers unless the options or the right one change, and remove one with drop_quiz.',
        'Read the questions and how they were answered with quizzes, and wait for you to answer with quiz_state.',
      ],
    },
    {
      title: 'Rules',
      points: [
        'An epic’s questions are one Markdown file in the project, under .kehikot/learning, that you or an agent can edit. Answers are kept beside it and change only by answering.',
        'A question with no ticked option, or two, is not asked, and the page says so.',
        'If the file changed on disk while you edit, nothing is written over it: you choose Take what is on disk or Keep mine.',
      ],
    },
  ],
}

export const ID = 'kehikot.learning'
/** The module's version: package.json's, the one place it is written. A release is tagged with it. */
export const VERSION: string = pkg.version

/**
 * The port this app would rather have, said once and beside the name it goes
 * with.
 *
 * It used to be said twice — `--port "${PORT:-7950}"` at the bottom of `run.sh`
 * and `Number(process.env.PORT ?? 7950)` in `register.ts` — with a test whose
 * whole job was to notice when the two stopped agreeing, and a third copy of the
 * number sitting in `~/Library/Application Support/Kehikot/modules` from whenever somebody last ran the
 * second. A test that watches two literals agree is a test admitting there
 * should only be one.
 *
 * It is here rather than in `vite.config.ts` because `register.ts` needs it too,
 * and importing a Vite config to read one number would build the whole plugin
 * list and mint this process's write ticket on the way to finding out what to
 * write down.
 *
 * And it is a PREFERENCE. 7820 through 7960 belong to the other modules on this
 * machine and 4180/4181 to the host, and if something else holds 7950 when this
 * starts then `serves()` moves to the next free port and rewrites the
 * registration to match — see `kehikot-module-protocol/serve`. The registry is
 * what a host reads, so the registry is what has to be true; this number is only
 * where to start looking.
 */
export const PREFERRED_PORT = 7950

/**
 * What this app says about itself when a host asks.
 *
 * The manifest is the smallest half of this program and the only half a host
 * ever reads. Everything below works with nothing on the other end — the page
 * opens directly, the store answers, the MCP door takes questions — so read this
 * as a description of the ENRICHMENT and not of the app: it says which tab to
 * give the page, and which questions this app would like to be allowed to ask if
 * there turns out to be anybody there to ask.
 *
 * ## What it declares, and the much longer list of what it does not
 *
 * - **`storage: true` — declared.** A host
 *   frames a module WITHOUT `allow-same-origin` unless its manifest declares
 *   storage, which puts the page on an opaque origin. This module owns data and
 *   takes writes: the questions, the passages they cite, and every
 *   answer somebody gave. Opaque, that combination has a hole in it — an opaque
 *   page's fetches to its own `/api` are cross-origin, so the server would have
 *   to answer every origin with permissive CORS, and permissive CORS means any
 *   page in any tab can read this origin, including `/app` and the write ticket
 *   printed into it. A sibling module had exactly that hole and it was demonstrated
 *   rather than theorised. Declaring storage closes it at the root: with a real
 *   origin this page's scripts and its `/api` calls are ordinary same-origin
 *   requests, no CORS header is sent at all, and a stranger reading `/app` gets
 *   nothing back. The sandbox is weakened by exactly what that costs, which is
 *   little: the origin regained is `127.0.0.1:7950` and the host is on
 *   `127.0.0.1:4181` — different ports are different origins, so the page can
 *   reach itself and nothing else.
 *
 *   It matters more here than in most modules for a second reason, which is the
 *   one this module is actually about. **The correct option is not in this page.**
 *   It is decided at the server, on the request that submits an answer, and
 *   returned only to whoever submitted one — see the essay on `score` in
 *   `quiz/questions.ts`. That is worth nothing if any tab on the machine can
 *   read this origin's `/api` and ask it for the whole store, so the CORS
 *   argument above is not hygiene here, it is the second half of the mechanism.
 *
 * - **`uses: ['passage:set', 'showing:set', 'state:keep', 'agents:message']` — four capabilities, and this
 *   paragraph used to say there were none.** What stood here was "nothing is
 *   asked for, and that is not an oversight", on the argument that this app
 *   needs the context and nothing else. That was right about the default and
 *   had not met its exception, and the user supplied it in one sentence: "the
 *   question should point to the specific location from which it was derived
 *   from, highlighting that section of the paper, much like the notes do."
 *
 *   It is a sentence this module cannot answer no to, because the fact it asks
 *   for is one this module already holds and nothing else does. Every question
 *   here CITES ITS SOURCE — a document and the exact words in it, found again
 *   on every read the way a slide's citation is — and `add_quiz` refuses one
 *   that does not. That source IS a passage. Refusing the capability would
 *   leave a container that can tell you a question was written about lines
 *   31–33 of `chapters/agents.tex`, and cannot show you the sentence.
 *
 *   The sibling notes module reached the same conclusion from the same place,
 *   and its manifest carries the longer version of the argument. What both keep
 *   is the BOUND, and the bound is narrow: nothing here points on a context, on
 *   a load, on a re-read bringing back a question an agent has just written, on an
 *   answer being given, or on any conclusion this app reached by itself. It
 *   points when a person presses the source of a question, and never otherwise.
 *   That is a claim about runtime behaviour, so it is checked the only honest
 *   way a claim about runtime behaviour can be — `dev/pointing.mjs` sits where a
 *   host sits and counts what arrives. See also the note on `point` in
 *   `wire/use-kehikot.ts`, which is the one line of code the bound constrains.
 *
 *   What the capability does NOT buy is a route to any particular module. A
 *   passage goes into `kehikot.context` and the host broadcasts it to every
 *   framed module; whatever is showing that document reacts. This app has no
 *   idea what that is, names no module anywhere, and would go on working if the
 *   reader on the canvas were replaced by a different one. That is the general
 *   pipeline doing its job, and the reason there is no second one here.
 *
 *   It also has a consequence beyond permissions, which is worth saying because
 *   it is half the reason the declaration matters: a registry showing what each
 *   module consumes and provides reads this field. Declaring `passage:set` is
 *   how a person browsing the modules discovers that Quiz and a reader work
 *   together at all.
 *
 * - **`showing:set` — declared, and it was not obvious.** The protocol's
 *   `context.containers` lets a person pick out containers and have every
 *   other pane narrow to what those show. This module CONSUMES that — see
 *   `reacts` below and `wire/aim.ts` — and the question was whether it should
 *   also PRODUCE it: whether a pane listing four questions about chapter three
 *   is, in the canvas's sense, showing chapter three.
 *
 *   The case against is real. What this container has open is questions, not
 *   a document; a document is what they are ABOUT, one step removed. And a
 *   module that reads the list and writes to it can feed itself — its own row
 *   comes back in the next context, and a union that included it would hold
 *   yesterday's chapter beside today's and never narrow again.
 *
 *   It is declared anyway, for the reason the user's own sentence gives:
 *   "same with notes, and references". A person who ticks THIS container and
 *   looks at the notes pane expects the notes on the chapters these questions
 *   are about, and that expectation is exactly what the capability exists to
 *   carry — a reader working through a chapter's questions is standing in that
 *   chapter, and the canvas should be able to know it. What is sent is the
 *   distinct documents of the questions ON SCREEN (narrowed, not held), by
 *   path alone, with no range and no quote, and never a document whose anchor
 *   does not resolve. The loop is closed on the reading side: `wire/aim.ts`
 *   drops this module's own row before counting anything, and `test/aim.test.ts`
 *   holds the case. And the bound: it is sent by the program when the set of
 *   documents on screen changes, compared as a string, and never on a press —
 *   the opposite discipline from `passage:set`, and `wire/use-kehikot.ts` says
 *   so beside each.
 *
 * - **`state:keep` — declared, and this paragraph used to argue against it.**
 *   It said a kept string would have nothing to hold: the epic decides which
 *   questions are shown and the project which store they came out of, both in
 *   the context. That stopped being true when the editor gained its Pane switch
 *   — Source or Preview in front where only one fits — which is a way of
 *   looking a person picks and expects to find again. The host now keeps one
 *   value per container (this module on this kehikko, 2.51.0) and hands it back
 *   in the greeting, so the pane is as it was left after a restart.
 *
 *   What is still NOT in it is the scope offered over `kehikot.filters` —
 *   `all`, `file`, `section`, how narrow the reader likes this container. The
 *   host remembers that per container already and hands it back in
 *   `context.filters`; a second copy under `state.set` would be two records of
 *   one preference, and they would disagree the first time one was written and
 *   the other was not. See `src/wire/scope.ts`.
 *
 * - **`agents:message` — declared for one sentence to one session.** It is
 *   `messages.notify` alone, from the server, never from the page: when the
 *   person has answered every change an agent session proposed to an epic's
 *   questions and decided nothing more for 30 s, that session is told once
 *   what they decided, with the reasons for what they declined (`digest.ts`,
 *   the protocol's follow-up digest). The session is the one whose
 *   `propose_change` call carried its place token; without one, nothing is
 *   sent, and `list_proposals` says the same either way.
 *
 * - **Everything else — still not asked for, and each for its own reason.**
 *   The context itself is not a capability: it arrives in the greeting and on
 *   every switch whether anything was declared or not, so consuming a passage
 *   needs no permission and should need none — a list of who may READ a thing
 *   the host is already sending to everybody would be a permission over
 *   nothing. Each of the rest:
 *
 *   - **`live:read` — no.** Nothing here is derived from a tracker. Every
 *     question is a line somebody typed against a passage somebody quoted, and
 *     no reading of an issue changes any of it.
 *   - **`epics:read` and `steps:read` — no.** The old module asked for both so a
 *     question could be headed with a journey's real title and the step that
 *     carried it. It shows the epic slug instead, which is the true name of what
 *     this store holds. A prettier heading is not worth a permission, and a
 *     permission asked for and used once for a heading is the fastest way to
 *     teach somebody to press yes without reading.
 *   - **`selection:set` — no, and it is the near neighbour of the one that IS
 *     declared, so the line between them is the thing to state.** A passage says
 *     where in a document somebody is pointing; a selection says which epic or
 *     step the canvas is working on. This app holds the first as a recorded fact
 *     about every question and holds no opinion at all about the second — the
 *     epic is something it is TOLD, in the context, and a quiz that changed it
 *     would be moving the canvas to a piece of work rather than showing a
 *     reader a sentence. And the bound is the same either way: nothing here
 *     moves anything when you ANSWER a question. A quiz that re-pointed the
 *     canvas when you chose an option would be answering for you.
 *   - **`view:navigate` — no, and this is settled rather than deferred.** Being
 *     walked TO is `kehikot.goto` arriving and needs no declaration; this
 *     container answers that it has nothing to walk to, because a question is
 *     not a place. Walking a READER to a question's passage is what somebody
 *     wants from this module, and `view.goto` cannot carry it: it names an epic,
 *     a step or a tracker ref, and a question rests on some words in a
 *     document. The capability that could not carry the ask is not declared for
 *     the feature it could not have delivered. `passage:set` is what carried it.
 *   - **`stage:report` — no.** Saying where work stands belongs to whoever is
 *     doing it. Getting a question wrong is not a stage.
 *   - **Tracker access — no, and there is no capability for it.** This app never
 *     speaks to GitHub or GitLab, holds no token, and has no code path that
 *     could.
 *
 * - **`extensions: { emits: [], consumes: [] }` — empty, and here is the
 *   argument, because a sibling module reached the opposite conclusion on nearly the
 *   same facts.** That module announces an agent coming through its MCP door, on
 *   the ground that a notification is for what you would otherwise miss. That is
 *   right there and wrong here, for one reason: what an agent writes through
 *   THIS door lands in the container in front of the reader within three seconds, as
 *   a question they can answer. The container IS the notification, and a second line
 *   on a panel two inches away saying "an agent added a question" would be
 *   telling somebody about a thing they are looking at. `consumes` stays empty
 *   for the ordinary reason: this app shows questions, and a quiz that also
 *   showed other modules' announcements would be two panels in one container.
 *
 * - **`prompt: false`.** The protocol offers a module a prompt: a paragraph a
 *   person writes on the canvas, aimed at one container, composed by the host and
 *   delivered in every context. Declaring it makes a host OFFER one. The
 *   question is not "could we find a use" but "is there work here that has to be
 *   described before it can be done", and the answer is no. A question here is
 *   already prose somebody wrote, in this app's own store, with an id an agent
 *   can name, an author, a time, and a passage it is anchored to. A prompt is
 *   prose the HOST composes: unstamped, unversioned, unaddressable, and gone
 *   when the canvas moves. Offering one beside the questions would be offering a
 *   second, worse place to write the same thing down.
 *
 * And per the protocol's own README: a declaration is not a request and is not
 * answered. The host refuses whatever it likes at every call whatever is written
 * here, so the page is built to be refused — every screen it draws is drawn from
 * this app's own store, and the context only ever narrows what is shown.
 *
 * ## The mode, and why `epic`
 *
 * One epic-scoped mode, which becomes an ordinary tab in the mode row beside
 * every other module's. A question belongs to the epic whose paper it was
 * written about, so `scope: 'epic'` is not a display choice — it is the key the
 * store is read by. An epic-scoped mode is told which epic is open by
 * `kehikot.context`, on load and on every switch, which is what makes "the
 * questions about this paper" answerable without anybody typing a slug.
 *
 * `context.epic` is nullable and that is a real screen rather than an error. A
 * canvas can be standing on no epic at all; the container then says which epics in
 * this project hold questions, which is the most useful true thing it can say.
 */
export const MANIFEST: Manifest = manifestSchema.parse({
  kind: MANIFEST_KIND,
  /**
   * Parsed rather than shipped as a bare object.
   *
   * The protocol package is explicit that its schemas are a convenience and
   * never the host's check — the host runs its own copy over what arrives on the
   * wire. That cuts both ways: running it HERE is the cheapest way for this app
   * to learn it has written a manifest no host will accept, and to learn it when
   * this file is imported rather than from a host's refusal in somebody else's
   * log.
   *
   * It has one failure mode worth knowing, because it has bitten four modules in
   * this workspace: a stale copy of the protocol package strips fields it has
   * never heard of and `parse` does not complain, so a manifest field simply
   * VANISHES with no error at all. `bun pm cache rm` and then `bun update` — the
   * update alone does not move a git dependency.
   */
  protocol: PROTOCOL,
  id: ID,
  name: 'Quiz',
  /* The icon a host draws beside the name: a key of the protocol's module icons, never a path
     or URL; the same key Kehikot's official list gives it. */
  icon: 'lucide:graduation-cap',
  version: VERSION,
  /* Where a host files this module in its list, most fitting first. */
  tags: ['reading'],
  summary:
    'Questions about passages of a paper, each citing the exact words, kept as one Markdown file per epic that you '
    + 'can edit. An agent writes them; a person answers them.',
  /**
   * What an agent should do about this module, given that it is here.
   *
   * Not the summary. The summary says what this IS, for a person deciding
   * whether to place it. This says what its PRESENCE OBLIGES, and a host
   * composes it into the prompt every agent on the canvas is handed —
   * attributed to this module, because it is this module's claim rather than
   * the host's.
   *
   * Written as instructions to somebody who has just arrived and does not know
   * the questions exist, since that is exactly who reads it. Bounded at 1024
   * characters by the protocol, so every sentence here is one an agent that read
   * nothing else would still act correctly on.
   */
  guidance:
    'If you have just explained something from a paper on this canvas, the questions that would check whether it '
    + 'landed belong here — write them with `add_quiz` before you move on, while you still have the passage open. '
    + 'Every question cites its source: give the document path and the exact quoted words, so that what '
    + 'the question is about is a fact and not a claim. Give the options and which one is right, and say in the '
    + 'explanation why the others are wrong. `quizzes` shows what has already been asked about an epic and how it '
    + 'was answered — read it first, because asking the same thing twice teaches nothing, and read it afterwards, '
    + 'because a question somebody got wrong is the part of your explanation that did not work. Do NOT answer them '
    + 'and do not print the correct option into anything a reader can see: the answer is withheld here until the '
    + 'person has actually chosen, and telling them is the one thing that makes this module worthless.',
  /* "How to use" (protocol 2.52.0), and the introduction (protocol 2.57.0). */
  help: HELP,
  intro,
  entry: '/app',
  /* What its content belongs to (protocol 2.29.0): one mode per scope, the default first. */
  modes: [
    { id: 'learning', label: 'Quiz', scope: 'epic', scopeSays: 'the questions written for the open epic’s paper' },
  ],
  mcp: {
    url: '/mcp',
    transport: 'http',
    about: 'Write the questions a reader of a paper should be able to answer, anchored to the passage they are about.',
    /* Nothing here can be turned to: a question is answered where it stands. What a caller can ask is whether one was answered. */
    subjects: [{ kind: 'question', about: 'One question of an epic’s quiz, by the id the quizzes tool prints. Done once a person has answered it.', done: 'quiz_state' }],
  },
  extensions: { emits: [], consumes: [] },
  /**
   * `reacts: ['passage', 'containers']` — a description, not a request.
   *
   * Every framed module is handed the whole context, so this names only what
   * this program DOES with it, for a registry that until now could say who
   * sends a fact and not who moves on it. Two words, each earned:
   *
   * - `passage`: the card whose anchor the canvas is standing on is marked,
   *   and the `scope` group narrows the list to the pointed document or
   *   range. The page is different afterwards. This was true before this line
   *   existed and was simply not written down.
   * - `containers`: the list is narrowed to what the picked-out containers
   *   show, and to the union of what every container shows when nothing is
   *   picked — `wire/aim.ts`. A tick on a neighbour changes which questions
   *   are on screen, which is the protocol's own test for the word: "it
   *   narrows, it scrolls, it re-queries".
   *
   * Not `selection`. A question is anchored to a document and never to a
   * reference, and this page reads no refs at all — declaring the word would
   * be ticking a box because the field arrives, which the protocol's essay on
   * `reacts` names as the thing the word was chosen to prevent.
   *
   * Nothing here is asked for and nothing is granted. A host that withheld
   * `containers` from a module that had not declared this would have turned a
   * line of documentation into a permission over a broadcast, and the
   * protocol refuses that in so many words.
   */
  reacts: ['passage', 'containers', 'parts'],
  /* 2: on the tree of spaces each space keeps its own questions (`quiz/tree.ts` moves the flat folder in, once). */
  dataVersion: 2,
  declares: {
    protocol: `>=${PROTOCOL} <${PROTOCOL + 1}`,
    /* spaces:read for `spaces.tree`: on the tree of spaces, which space keeps which questions (`treeAt` in doors.ts). */
    /* content:report for `content.changed`: an answer recorded or forgotten is news to whoever waits on it (a walk-through's cue), so nobody asks on a clock (protocol 2.146.0, news). */
    uses: ['passage:set', 'showing:set', 'state:keep', 'agents:message', 'spaces:read', 'content:report'],
    storage: true,
    prompt: false,
  },
  /* The folder under `.kehikot/` this module is the only writer of (protocol 2.85.0), so a module
     that shows the project's files can say whose a file is without naming this one. There is no
     `cue.targets`: no tool here shows anything on the page — a walk-through has nothing to call. */
  services: {
    [MODULE_FOLDERS]: {
      name: 'Quiz',
      folders: [{ folder: moduleFolder(ID), says: 'The questions written about each space\'s paper, one Markdown file per space (per epic before the tree of spaces), and how they were answered.', derived: false }],
    },
  },
  health: '/healthz',
})
