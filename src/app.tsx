import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { LIMITS } from 'kehikot-module-protocol'
import { Cover, coverFor, useFocus, useServerStanding, type CoverState } from 'kehikot-module-protocol/client/react'

import { ID } from '../manifest.ts'

import { ProposalView, proposalsFooter, proposalsFooterPress, useProposalWalk } from 'kehikot-module-protocol/client/proposals'
import type { ShownProposal } from 'kehikot-module-protocol/proposals'

import { answer, answerProposal, files, openEpic, proposals as readProposals, proposalsCount, questionsChanged, retake, type Asked, type Standing } from '@/store/ask.ts'
import { NO_PRESS, useKehikot, type GotoHandler, type PressHandler } from '@/wire/use-kehikot.ts'
import { FOOT, HEAD, quizFooter, quizHeader } from '@/view/footer.ts'
import { QuizEditor } from '@/view/editor.tsx'
import { QuizView } from '@/view/quiz.tsx'
import { NoEpic } from '@/view/nowhere.tsx'
import { ladder, partsOf, room, roughly, type Card, type Part } from '@/view/room.ts'
import { textWidth } from '@/view/text.ts'
import { useFrame } from '@/view/use-frame.ts'
import { NOUN, anchorOf, inHand, stillOn, standingOn } from '@/wire/focus.ts'
import { aimOf, aimOffer, inFront, inFrontOf, showing, whyEmpty, type Shown } from '@/wire/aim.ts'
import { keyOf, pointedQuestion, pointingAt, sourceLabel } from '@/wire/pointed.ts'
import { besideParts, narrow, offer, reachOf, scopeOf, whyUnscoped } from '@/wire/scope.ts'
import { containersFrom } from '@/wire/use-kehikot.ts'

/** Whether this page is in a frame. Unframed, it prints its own heading. */
const framed = typeof window !== 'undefined' && window.parent !== window

/*
 * Questions that arrive through the MCP door — or an answer from another tab, a retake, a file
 * edited by hand — are not looked for on a clock. The server says so over one held stream
 * (`questionsChanged`, `quiz/news.ts`), and the page reads `/api/questions` again when it does.
 *
 * Still no notifications extension, and the argument is in `manifest.ts`: what an agent writes
 * through this door lands in the container in front of the reader, as a question they can answer,
 * so the container IS the notification.
 *
 * A read never lands while an answer is in flight, and never replaces the list out from under a
 * card the reader is looking at with a version that has fewer attempts on it — see `refresh` below.
 */

/** What the host's cover says while this page reads an epic's questions (protocol 2.84.0). */
export const LOADING_QUESTIONS = 'Loading the questions…'

/** One project and epic, as one string: what a read was for. */
const pairOf = (project: string | null, epic: string | null): string => `${project ?? ''}\n${epic ?? ''}`

export function App() {
  const [questions, setQuestions] = useState<Asked[]>([])
  /*
   * The name of the order `questions` came in, sent back with every answer.
   *
   * State, set in the same breath as `questions` from the same reply, and
   * never a ref: a press has to carry the name of the order that was DRAWN
   * when it was made, and a ref would already hold the next one while the old
   * options were still on screen. "Ask these again" in another tab deals a new
   * order; an answer naming the old one is refused rather than read as some
   * other option — `orderTag` in `quiz/order.ts`.
   */
  const [order, setOrder] = useState<string | null>(null)
  /* What that refusal said, kept until the reader chooses again: the read that follows it would otherwise wipe it at once. */
  const [dealt, setDealt] = useState<string | null>(null)
  const [standings, setStandings] = useState<Standing[]>([])
  const [trouble, setTrouble] = useState<string | null>(null)
  const [file, setFile] = useState<string | null>(null)
  /*
   * Whether the editor is open — and so whether this page holds the answers.
   *
   * False until a person presses Edit, and the file is not asked for before
   * that: `QuizEditor` is what fetches it, and it is mounted only while this
   * is true. Leaving the paper closes it.
   */
  const [editing, setEditing] = useState<false | { at: { id: string; question: string } | null }>(false)
  const [busy, setBusy] = useState(false)
  /* Whether the open editor holds words that are not on disk. `QuizEditor` says; see `cover` below. */
  const [unsaved, setUnsaved] = useState(false)
  /* How this page's own server last answered: `down` when nothing did, `stale` when it has restarted under this page. */
  const server = useServerStanding()

  /*
   * This container shows questions about whatever paper is open. There is nothing in
   * it that a reference names, so `goto` is answered with a plain no rather than
   * a silence — the host's backstop would otherwise answer for us after half a
   * second, and "this app did not manage to say" reads as a fault where "there
   * is nothing here to walk to" is a fact.
   */
  const onGoto = useCallback<GotoHandler>((message, said) => {
    said(
      false,
      message.ref
        ? 'This container asks questions about a paper, so there is nothing here to walk to by reference.'
        : 'This container asks questions about whichever paper is open, so there is nothing here to walk to.',
    )
  }, [])

  const { where, epic, projectPath, project, passage, chosen, containers, parts: epicParts, resize, filters, point, show: tell, changed, header, footer, drawsFooter, press, pressed, keeps, ready, loading, agent } = useKehikot(
    ID,
    onGoto,
  )
  /*
   * The host draws the footer (protocol 2.38.0): the counter, the arrows, the score and what went
   * wrong are declared there, the parts, the retake and Edit in the header, and the page draws no
   * row of controls (`view/footer.ts`). With any other host, nothing changes.
   */
  const footed = where === 'hosted' && drawsFooter === true

  /*
   * The host's list of containers, inflated once from the string the wire
   * holds, and what the picks make of it. Memoised on the string and on the
   * header's choice, so a context that re-states the same canvas is the same
   * object and nothing below re-decides which questions are in front.
   *
   * `self` is this module's own id, so that its own row — which it writes,
   * with `tell` below — is never read back. `wire/aim.ts` says why that is
   * the difference between a pane that narrows and one that ratchets wider.
   */
  const onCanvas = useMemo<Shown[]>(() => containersFrom(containers), [containers])
  /* The parts of the epic ticked in the host's bar. Read before the aim,
     because a tick outranks the aim's guess at what is in front — see "The
     ticked parts say it first" in `wire/aim.ts`. */
  const focus = useFocus({ parts: epicParts, epic })
  const front = useMemo(
    () =>
      inFrontOf({
        self: ID,
        passage: passage ? { path: passage.path, from: passage.from, to: passage.to } : null,
        containers: onCanvas,
        aim: aimOf(chosen),
        focused: focus.focused,
      }),
    [onCanvas, passage, chosen, focus.focused],
  )

  /*
   * What this container can be narrowed by, said whenever the answer changes.
   *
   * ## The paragraph that used to be here said there was nothing, and half of it was right
   *
   * It argued that everything this page holds is already narrowed by something
   * nobody chooses, that `shown` and `part` are a reader's POSITION rather than a
   * filter, and that `only unanswered` should be refused because a quiz whose
   * list loses a card the moment it is answered takes away the one thing a reader
   * comes back for. The last of those still stands and is still not offered.
   *
   * What the rest of it got wrong is that "the ladder is a position" quietly
   * stood in for "there is nothing here to narrow by". There is, and the owner
   * had already asked for it: questions about all files, this file, or the
   * section being read. The rungs are offered as GRAIN — `all`, `file`,
   * `section` — so what the host remembers per container is how narrow the reader
   * likes it, which is a preference; which file and which section are read off
   * the passage the canvas is standing on every time, which is why the old
   * paragraph's worry about storing a position does not apply. `wire/scope.ts`
   * carries the whole argument, including why there is no `page` rung.
   *
   * ## Why this is an effect, and what it depends on
   *
   * The offer changes when the RUNGS change: nothing is pointed at on a canvas
   * that has just opened, and `this document` there is a control a person can
   * press that answers nothing. So it is re-sent when a document or a selection
   * appears or disappears — and NOT when the passage merely moves, because a
   * reader scrolling through a chapter changes which questions are shown without
   * changing what can be chosen. Two booleans, not the passage.
   */
  const reach = reachOf(projectPath, passage)
  const greeted = where !== 'listening'
  useEffect(() => {
    /* `null` means "nothing to say yet" and is not sent: an empty offer is a
       claim the host acts on by pruning this container's stored choice, and
       making that claim before the canvas has spoken erased the remembered
       scope on every load. See `offer`. */
    const groups = offer({ file: reach.file, section: reach.section }, greeted)
    if (!groups) return
    /* And the `aim` group, only when the host lists containers, with its own
       count in its own label — see `aimOffer` in `wire/aim.ts`. It depends on
       the list, so a tick on any container re-sends the offer with the count
       moved; that is a message per tick and not per context, because the
       string the list is held as does not change when the canvas merely
       re-states itself. */
    filters([...groups, ...aimOffer(onCanvas)])
  }, [filters, reach.file, reach.section, greeted, onCanvas])

  /* How narrow the reader asked for, as this context can honour it. A rung that
     has gone away degrades to `all` rather than emptying the container — the
     host keeps the choice, so it comes back the moment they highlight something
     again. */
  /* And as it can apply beside the picked parts: a scope standing on a document
     no picked part owns would leave nothing, so there the parts lead —
     `besideParts` in `wire/scope.ts`. The path is the canvas's own absolute
     spelling, which is what a part's files are matched against. */
  const scope = besideParts(scopeOf(chosen, reach), focus.focused, passage !== null && focus.inFocus({ file: passage.path }))

  /* How big the box actually is, and what therefore fits in it. Two lines here
     because the deciding is in `view/room.ts`, where it can be read as a table
     and asserted as one. */
  const frame = useFrame()
  const fits = room(frame)

  /*
   * Which question the reader is looking at, and which piece of it — the state
   * the ladder's lower two rungs need, and the only state in this app that is
   * about a screen rather than about the store.
   *
   * It is HERE rather than in `QuizView` because the rung depends on it: whether
   * one whole question fits is a fact about the question being shown, so
   * `ladder()` has to be told which one that is, and `ladder()` is also what
   * decides whether the document snaps. Two consumers, one owner.
   */
  const [shown, setShown] = useState(0)
  const [part, setPart] = useState<Part>('options')

  /**
   * Move to another question, and start it at its options.
   *
   * The reset is the whole reason this is a function rather than `setShown`
   * handed down bare. A reader who was looking at the passage of question 3 and
   * pressed "next" is not asking for the passage of question 4; they are asking
   * for the next question, and the next question is a thing to answer. Carrying
   * the part across was measured by `dev/ladder.mjs` as a screen with no options
   * on it after a page, which reads as a broken button.
   */
  const show = useCallback((at: number) => {
    /* Leaving a question that was only here because the reader was on it lets
       it go — and the list is then one shorter, so the question asked for is
       found again by its id rather than by the index it had. */
    const { list, kept } = leaving.current
    const target = list[at]?.id
    setHeld(null)
    setShown(kept && target && target !== kept ? standingOn(list.filter((one) => one.id !== kept), target) : at)
    setPart('options')
  }, [])

  /*
   * A different paper is a different place to be standing: starting a reader
   * halfway through one because that is where they were in the last is a
   * position they never chose.
   */
  useEffect(() => {
    setShown(0)
    setPart('options')
  }, [projectPath, epic])

  /*
   * And within one paper, three things change which questions are in front:
   * the reader's scope, what the canvas shows, and the picked parts. Each is
   * named by a value that changes only when the set of questions can —
   * `stood`, below, beside the list they decide, says where that leaves the
   * reader.
   *
   * `narrowedBy`: at `all` it is the constant string, so a reader scrolling
   * through a chapter — a new passage several times a second — is never
   * moved. Narrowed, it names the place being narrowed to, so moving to another
   * paragraph is the one case that genuinely does change which questions exist.
   */
  const narrowedBy = scope === 'all' ? 'all' : `${scope} ${passage ? keyOf(passage) : ''}`
  /* The aim is the paths in front, so a context that re-states the same canvas moves nobody. */
  const aimedAt = front.everything ? 'everything' : front.documents.map((one) => one.path).join('\n')

  /*
   * The font engine, asked once.
   *
   * `roughly` is the fallback and it is never good enough to lay out on — see
   * `view/text.ts`. It is reached only where there is no document, and there is
   * no document only where there is no measured frame, and an unmeasured frame
   * is answered with `list` before the estimate is consulted at all.
   */
  const measure = useMemo(() => textWidth() ?? roughly, [])

  /*
   * The questions this scope leaves on screen, and how many it does not.
   *
   * Everything below this line — the cards, the ladder, which question is being
   * shown — is about the narrowed list, because those are all statements about
   * what a reader is looking at. `questions` stays whole above it, because that
   * is what a press, an answer and a re-read all act on: narrowing is a view of
   * the store and never an edit to it.
   *
   * Nothing is drawn about the questions a narrowing leaves out: the ones on
   * screen are the message. Only an EMPTY pane says why — `emptied`, below.
   */
  /*
   * Two narrowings, in order: first what the canvas shows (the aim), then how
   * narrow the reader likes it (the scope). The aim decides which DOCUMENTS
   * are in front and matches by path alone; the scope is the reader's own
   * grain within the pointed document. `wire/aim.ts` argues for the split.
   */
  const aimed = useMemo(() => inFront(questions, projectPath, front), [questions, projectPath, front])
  const narrowed = useMemo(
    () => narrow(aimed.shown, projectPath, passage, scope),
    [aimed, projectPath, passage, scope],
  )

  /*
   * And third, the parts of the epic ticked in the host's bar: of what the
   * aim and the scope leave, only the questions whose source is a file a
   * ticked part owns. Nothing ticked, nothing changes. The rule, the count and
   * the sentence are the protocol's; `wire/focus.ts` says what anchors a
   * question.
   *
   * ## A tick never takes a question out of the reader's hands
   *
   * `hand` is the question they are in the middle of at the moment the ticks
   * change — one whose answer is on its way, or one they have opened a piece
   * of (`inHand` in `wire/focus.ts`, which says why the question that is
   * merely on screen is not one). If the new ticks put it outside, it is
   * `held`: still drawn, in its place, and nothing announces it. It goes when
   * they move to another question, or tick again.
   *
   * ## Where a change leaves the reader: on their question, while it is still shown
   *
   * `on` is where they stand, which follows the question and not the index.
   * When the picks, the aim or the scope change (`stood`), the question in
   * front stays in front if the new list still has it, with whatever piece of
   * it was open; only when it does not are they at the top of the new list, at
   * its options — which is how this pane is seen to follow a tick.
   *
   * All three are decided here, in one place, because one press makes more
   * than one of them change, and not at once. The first part picked turns the
   * aim from what the canvas shows to everything; the last one unpicked turns
   * it back, and the paper beside this says what it now shows a moment later,
   * in a context of its own. The aim used to send the reader to the top by
   * itself, after the picks had put them on their question, so the first pick
   * and the last always landed on the first question.
   */
  const [held, setHeld] = useState<string | null>(null)
  const on = useRef<string | null>(null)
  const hand = useRef<string | null>(null)
  /* Which question an answer in flight is to. */
  const answering = useRef<string | null>(null)
  const [stood, setStood] = useState({ focus, aimedAt, narrowedBy })
  if (stood.focus !== focus || stood.aimedAt !== aimedAt || stood.narrowedBy !== narrowedBy) {
    setStood({ focus, aimedAt, narrowedBy })
    const now = on.current
    /* Only a change of picks takes a question into keeping, or lets one go. */
    const keep = stood.focus !== focus ? hand.current : held
    if (stood.focus !== focus) setHeld(keep)
    const at = stillOn(focus.narrow(narrowed, anchorOf(projectPath), { keep: (one) => one.id === keep }).shown, now)
    setShown(at ?? 0)
    if (at === null) setPart('options')
  }
  const inParts = useMemo(
    () => focus.narrow(narrowed, anchorOf(projectPath), { noun: NOUN, keep: (one) => one.id === held }),
    [focus, narrowed, projectPath, held],
  )
  const visible = inParts.shown
  const leaving = useRef<{ list: readonly Asked[]; kept: string | null }>({ list: [], kept: null })
  leaving.current = { list: visible, kept: inParts.kept ? held : null }
  /*
   * Why the pane is empty although the epic has questions, in one sentence —
   * or null, when it is not empty or nothing has been asked at all. Whichever
   * narrowing was the first to leave nothing is the one that says so: the aim,
   * then the reader's scope, then the picked parts. It is the only thing this
   * page says about a narrowing; `view/quiz.tsx` draws it in the empty area.
   */
  const emptied =
    visible.length > 0
      ? null
      : aimed.shown.length === 0
        ? whyEmpty(front, questions.length, aimed.unresolved)
        : narrowed.length === 0
          ? whyUnscoped(scope)
          : /* The protocol's sentence, when the picked parts are what emptied the pane. */
            inParts.empty || null

  /*
   * What this container is showing, told to the canvas whenever it changes.
   *
   * The distinct documents of the questions ON SCREEN, compared as a string
   * so that a context re-stating the same canvas — or a re-read returning the
   * same list — sends nothing. Sent as `[]` when nothing is on screen,
   * because "showing nothing" is a state the canvas has to be able to move
   * back into. Not sent before the host has greeted: there is nobody to tell,
   * and the client would only queue a refusal. `manifest.ts` carries the
   * argument for declaring the capability at all, and `wire/use-kehikot.ts`
   * the bound this effect is held to.
   */
  const shownDocuments = useMemo(() => showing(visible, projectPath, LIMITS.SHOWING_DOCUMENTS), [visible, projectPath])
  const shownKey = shownDocuments.map((one) => one.path).join('\n')
  const told = useRef<string | null>(null)
  useEffect(() => {
    if (where !== 'hosted') return
    if (told.current === shownKey) return
    told.current = shownKey
    tell(shownDocuments)
    /* `shownDocuments` is a function of `shownKey` and `projectPath`; the key
       is what decides whether to send. */
  }, [where, shownKey, tell])

  /*
   * The questions, reduced to the fields that decide how tall a card is.
   *
   * `view/room.ts` deliberately does not import `Asked`: it is a file of
   * geometry, and a file of geometry that knew about attempts and answer keys
   * would end up making decisions about them. The projection is here.
   */
  const cards = useMemo<Card[]>(
    () =>
      visible.map((question) => ({
        question: question.question,
        options: question.options,
        source: question.source ? sourceLabel(question.source.path, fits.source) : 'no source',
        why: question.why,
        answered: question.attempts.length > 0,
      })),
    [visible, fits.source],
  )

  const rungs = useMemo(
    () => ladder({ frame, epic: epic ?? '', cards, fits, shown, measure, rowless: footed }),
    [frame, epic, cards, fits, shown, measure, footed],
  )

  const at = Math.min(Math.max(shown, 0), Math.max(0, cards.length - 1))
  /* Where the reader stands and what their hands are in, for the next change of ticks to read. */
  const onScreen = rungs.rung === 'list' ? null : (visible[at]?.id ?? null)
  on.current = answering.current ?? onScreen
  hand.current = inHand({ answering: answering.current, on: onScreen, part })
  /* The chips, decided by the same number that decided whether the question is
     on screen above them. `rungs.header` is zero when no header was drawn —
     because the question is longer than the header's ceiling, or because drawing
     one would have cost the reader their last whole option — and a question that
     is not on screen is a question that needs a chip leading to it. */
  const parts = useMemo<Part[]>(() => {
    const card = cards[at]
    return card ? partsOf(card, rungs.header) : []
  }, [cards, at, rungs.header])

  /* Held in a ref as well as in state so a read can check the current pair
     without being re-created on every context change. */
  useEffect(() => setEditing(false), [projectPath, epic])

  const standing = useRef<{ project: string | null; epic: string | null }>({ project: null, epic: null })
  standing.current = { project: projectPath, epic }

  /* Set while an answer is in flight, so a read landing in the middle cannot
     overwrite the reply to a press with a read that started before it. */
  const writing = useRef(false)

  /* The project and epic whose questions (or the words for why there are none) are on screen. Another
     pair is a switch still being read, so the page is not drawn and the host may cover it (2.84.0). */
  const [readFor, setReadFor] = useState<string | null>(null)
  const read = readFor === pairOf(projectPath, epic)

  const refresh = useCallback(async () => {
    const { project: where_, epic: which } = standing.current
    /* No project, nothing to fetch. There is no longer anything this app could
       ask for without one: the questions are inside the project, so a request
       with no path has no file behind it. The screen for it says so. */
    if (!where_) {
      setStandings([])
      setQuestions([])
      setOrder(null)
      setTrouble(null)
      setReadFor(pairOf(where_, which))
      return
    }
    const opened = await openEpic(where_, which)
    if (writing.current) return
    if ('error' in opened) {
      /* Nothing answered: `ask` has already said so to `useServerStanding`, which is what draws
         the cover below. The next news — or Try again — asks again; what was read stays. */
      if (opened.kind === 'refused') setTrouble(opened.error)
      return
    }
    /* Only adopt an answer that is still about the pair we are showing. A slow
       response for the previous epic arriving after a switch would otherwise
       draw one paper's questions under another's heading. */
    if (standing.current.project !== where_ || standing.current.epic !== which) return
    setStandings(opened.standings)
    setQuestions(opened.questions)
    setOrder(opened.order)
    setFile(opened.file)
    setTrouble(opened.trouble)
    setReadFor(pairOf(where_, which))
    /* How many changes are proposed to these questions (protocol 2.71.0), read with them: the door
       says the questions changed when one is filed or answered, so this is never asked on a clock.
       The COUNT only: a proposal quotes the file, key and all, so the list is read on Review, as
       the file is on Edit. A list already on screen is read again, so it follows the door. */
    if (!where_ || !which) return
    const count = await proposalsCount(where_, which)
    if (standing.current.project !== where_ || standing.current.epic !== which) return
    setProposedOpen(typeof count === 'number' ? count : 0)
    if (reviewing.current) void review(where_, which)
  }, [])

  const [proposedOpen, setProposedOpen] = useState(0)
  /* Null until the person presses Review: the list quotes the file. */
  const [proposed, setProposed] = useState<ShownProposal[] | null>(null)
  const reviewing = useRef(false)
  const review = useCallback(async (where_: string, which: string) => {
    reviewing.current = true
    const read = await readProposals(where_, which)
    if (standing.current.project !== where_ || standing.current.epic !== which) return
    setProposed('error' in read ? [] : read.proposals)
  }, [])
  /* Another epic: the list is the editor's kind of thing, and is not carried across. */
  useEffect(() => {
    reviewing.current = false
    setProposed(null)
  }, [projectPath, epic])
  const [proposalSaid, setProposalSaid] = useState<Record<string, string>>({})
  const [deciding, setDeciding] = useState<string | null>(null)
  const walk = useProposalWalk(proposed ?? [])
  const onProposal = async (id: string, decision: { decision: 'accept' | 'decline'; reason?: string; final?: string; hunks?: number[]; seen?: string }) => {
    if (!projectPath || !epic) return
    setDeciding(id)
    try {
      const settled = await answerProposal(projectPath, epic, id, decision)
      setProposalSaid((now) => ({ ...now, [id]: settled.status === 'accepted' ? 'Accepted and written to the questions.' : 'Declined.' }))
    } catch (e) {
      setProposalSaid((now) => ({ ...now, [id]: e instanceof Error ? e.message : String(e) }))
    } finally {
      setDeciding(null)
      void refresh()
    }
  }

  /* Every new (project, epic) pair starts empty and follows the project's questions: the stream
     says so once as it opens — which is the first read — and again at each change, and again each
     time it reopens (after a drop, or when the page is shown again). Never on a clock; nothing at
     all while the page is hidden. With no project there is nothing to follow, and `refresh` says so. */
  useEffect(() => {
    if (where === 'listening') return
    setQuestions([])
    setOrder(null)
    setDealt(null)
    if (!projectPath) {
      void refresh()
      return
    }
    return questionsChanged(projectPath, () => void refresh())
  }, [where, projectPath, epic, refresh])

  /**
   * Answer one question.
   *
   * The reply carries the verdict, the key and the explanation, and it is the
   * only place any of those reach this page. What is done with it is a targeted
   * replacement of the one question rather than a re-read, so that the card the
   * reader just pressed is the card that changes, in the same frame, with no
   * flash of a list that has not caught up.
   */
  const onAnswer = useCallback(
    async (id: string, chose: number) => {
      if (!projectPath || !epic) return
      setBusy(true)
      writing.current = true
      answering.current = id
      try {
        const out = await answer(projectPath, epic, id, chose, order)
        if ('error' in out) {
          /* Dealt again elsewhere: nothing was recorded, and the read in
             `finally` brings the order there is now. The sentence stays. */
          if (out.dealt) setDealt(out.error)
          else setTrouble(out.error)
          return
        }
        setTrouble(null)
        setDealt(null)
        setQuestions((was) => was.map((question) => (question.id === id ? out.asked : question)))
        /* An attempt was recorded: whoever follows this module's news reads again (`content.changed`). */
        changed()
        /*
         * And the reader stays exactly where they are.
         *
         * This line used to be `setPart('question')`, because the verdict and the
         * explanation were both drawn on the `question` part and a press that
         * earned them had to lead somewhere. Both halves of that have changed:
         * the verdict is now drawn with the OPTIONS, which is the screen the
         * reader is already standing on, and the explanation has a part of its
         * own with a chip that appears the moment it exists.
         *
         * So there is nothing left to move them for, and moving them would be the
         * page changing under somebody who was still looking at the option they
         * chose — the complaint this whole ladder keeps being corrected by. What
         * a press does now is change the screen they are on: the badge appears,
         * their choice and the key are marked, and a fourth chip shows up in the
         * row saying there is an explanation to read when they want it.
         */
      } finally {
        writing.current = false
        answering.current = null
        setBusy(false)
        void refresh()
      }
    },
    [projectPath, epic, order, refresh, changed],
  )

  /**
   * A person pressed the source of a question.
   *
   * The only place in this app that publishes anything, and the only thing it
   * publishes is a passage. It goes onto the canvas through the general
   * pipeline — `passage.set`, into `kehikot.context`, broadcast to every framed
   * module — and this app therefore does not know and must not know what
   * answers it. A reader of that document reacts; so would a diff, a source
   * browser, or notes. Nothing here names one, and the feature keeps working if
   * the module that reacts today is replaced by a different one tomorrow.
   *
   * Silent when there is no project path, because `pointingAt` cannot spell a
   * document identity without a root and a relative path published as an
   * absolute one is a claim every consumer would resolve against its own. That
   * is unreachable from the screen — a page with no project path shows
   * the no-project cover and has no questions to press — and it is checked here anyway,
   * because "unreachable" is a property of a layout somebody may change.
   */
  const onPoint = useCallback(
    (id: string) => {
      const question = questions.find((held) => held.id === id)
      if (!question) return
      /* A missing document is not pointed at. The card draws no press for it
         — `view/quiz.tsx` — and this is the same rule from the other side,
         because "unreachable" is a property of a layout somebody may change. */
      const where_ = pointingAt(projectPath, question.source)
      if (!where_) return
      point(where_)
    },
    [questions, projectPath, point],
  )

  /*
   * Which card is marked, decided from the host's answer about the canvas.
   *
   * Not from a memory of what was just pressed, and the difference shows the
   * moment a host refuses `passage.set` or nothing is framing this page at all:
   * then the canvas did not move, and no card claims it did. It is also what
   * marks a question when somebody ELSE points at its passage — a reader
   * highlighting the paragraph a question was written about gets the question
   * marked, which is the same feature read backwards and came free.
   *
   * No echo guard, and `wire/pointed.ts` carries the argument: the sibling
   * modules that needed one react to an arriving passage DESTRUCTIVELY, and
   * what this does is mark a card. On this module's own echo that is not merely
   * harmless, it is the confirmation the press was made to produce.
   */
  const pointed = pointedQuestion(projectPath, visible, passage)

  const onRetake = useCallback(async () => {
    if (!projectPath || !epic) return
    setBusy(true)
    writing.current = true
    try {
      const out = await retake(projectPath, epic)
      if ('error' in out) {
        setTrouble(out.error)
        return
      }
      setTrouble(null)
      setDealt(null)
      setQuestions(out.questions)
      setOrder(out.order)
      changed()
    } finally {
      writing.current = false
      setBusy(false)
      void refresh()
    }
  }, [projectPath, epic, refresh, changed])

  /*
   * Ask the host for the height this page actually is. The observer is
   * re-attached on every render deliberately: the alternative is a dependency
   * list that has to name everything that can change the page's height, which is
   * a list somebody will forget to add to.
   *
   * ## What the pinned card body would have done to this, and why it does not
   *
   * At the paged rungs the card is drawn in a box of exactly `ladder.available`
   * pixels so that the row of controls under it cannot move — see the essay in
   * `view/quiz.tsx`. That box is a function of the frame, and this message asks
   * the host to CHANGE the frame: `modules-client.ts` answers it with
   * `frame.style.height = height`, so measuring the pinned page and asking for
   * sixteen more than it would be a request to grow by sixteen pixels, forever,
   * once per animation frame.
   *
   * So the pinning is undone in the arithmetic. What is reported is the height
   * this page would be if the body were not a scroller — its own box, less the
   * box the card was given, plus the card's real height — which is the same
   * number this line reported before the body was pinned, in every case. The
   * host's side of the conversation is therefore untouched by this fix: pinning
   * decides how the page draws INSIDE the box it has, and never what box it
   * asks for.
   *
   * The inner element is observed as well, and it has to be: with the body
   * pinned the shell's own box no longer changes when the reader switches
   * parts, so an observer watching only the shell would go on reporting the
   * height of a part they left.
   */
  const shell = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const node = shell.current
    /* The editor is as tall as the frame it is given, so reporting its height
       back would be asking for the frame's own height plus a little, forever. */
    if (editing) return
    if (!node || typeof ResizeObserver === 'undefined') return
    const inner = node.querySelector('[data-body="pinned"] > *')
    const tell = () => {
      const body = inner?.parentElement
      const pinned = body && inner ? inner.getBoundingClientRect().height - body.getBoundingClientRect().height : 0
      resize(Math.ceil(node.getBoundingClientRect().height + pinned) + 16)
    }
    const watch = new ResizeObserver(tell)
    watch.observe(node)
    if (inner) watch.observe(inner)
    return () => watch.disconnect()
  })

  /*
   * Snapping, switched on the document element rather than on a scroller of our
   * own.
   *
   * The thing that scrolls in this page IS the document: the root below reports
   * its full height to the host and the host clamps it, so what the reader
   * scrolls is the frame's own viewport over a taller document. Wrapping the
   * list in an `overflow-y: auto` box would give us a scroller to put
   * `scroll-snap-type` on directly, and would also make the height this page
   * reports equal to the height it was given — the container would never grow
   * again, because it would always exactly fit itself.
   *
   * So the attribute goes on `<html>` and `index.css` answers it. The precedent
   * is `wire/use-kehikot.ts`, which sets `.dark` on the same element for the
   * same reason: it is the one node above this component that CSS can key on.
   *
   * ## And it is `rungs.snap`, not `fits.snap`
   *
   * That comment above is also the reconciliation the ladder needed. Snapping
   * was never a mechanism for making a card fit; it was a mechanism for making a
   * LIST of cards land where a reader could read one, in a box too short to hold
   * two. The ladder's top rung is that list, and snapping is still on for it.
   *
   * At `one` and `part` there is no list and nothing to scroll — the whole point
   * of those rungs — so a snap point there is a rule about a gesture nobody can
   * make. Worse than idle: a document that overruns its box by a few pixels
   * would have `proximity` drag the reader to a boundary they did not ask for,
   * on a screen that was supposed to have nothing to scroll. So it goes off, and
   * it goes off in `ladder()` rather than here, where the table can assert it.
   */
  useEffect(() => {
    if (typeof document === 'undefined') return
    const root = document.documentElement
    root.dataset.snap = rungs.snap ? 'on' : 'off'
    return () => {
      delete root.dataset.snap
    }
  }, [rungs.snap])

  /*
   * Every not-ready moment is the protocol's one cover, in the order that makes each true: a page
   * that has not been greeted is `waiting`, never "no project".
   *
   * ## Except over words that are not saved
   *
   * `holding` is the editor open with something typed that is not on disk. No cover is drawn
   * over that and this page does not reload itself: a stopped server is said in the editor (the
   * save is retried, and the person is told to copy their words while they can), and a page
   * older than its server — which can never save again — is said there too. The stale `Cover`
   * IS what reloads the page from this side (this module turned the hook's own automatic reload
   * off, see `wire/use-kehikot.ts`), so it is not drawn over unsaved words. That does not stop
   * Vite's dev client, which reloads the page by itself when its server answers again; see
   * `view/editor.tsx`. With nothing unsaved, a stale page reloads a moment later and comes back
   * on the questions, not in the editor: the file is asked for again only by another press of
   * Edit.
   *
   * Whatever is covered stays MOUNTED underneath, hidden — a chosen option, the place in the
   * list — so a server that comes back gives the reader their screen as they left it.
   */
  const holding = editing !== false && unsaved
  const cover: CoverState | null = holding ? null : coverFor({ where, projectPath, server })

  /* The host's cover stays up until this page is drawn (protocol 2.70.0): the first read adopted, a
     cover of this page's own that is not "waiting", or the screen for no epic. Never held back for
     visibility: a covered page is a hidden page. */
  const drawn = read || (cover !== null && cover !== 'waiting') || (projectPath !== null && !epic)
  useEffect(() => {
    if (drawn) ready()
    else loading(LOADING_QUESTIONS)
  }, [drawn, ready, loading])

  const screen =
    !projectPath ? null : !epic ? (
      <NoEpic project={project} standings={standings} agent={agent} />
    ) : editing ? (
      <QuizEditor
        files={files}
        project={projectPath}
        epic={epic}
        file={file}
        at={editing.at}
        onUnsaved={setUnsaved}
        header={header}
        footer={footed ? footer : undefined}
        press={press}
        keeps={keeps}
        /* Drawn by the page itself where nobody frames it, or no host has pressed one of these items yet. */
        fallback={where !== 'hosted' || !pressed}
        onDone={() => {
          setEditing(false)
          void refresh()
        }}
      />
    ) : (
      <>
      {proposedOpen > 0 && proposed === null && projectPath && epic ? (
        <p role="status" className="flex items-center gap-2 rounded border px-2 py-1 text-[0.75rem]">
          <span className="min-w-0 flex-1">{proposedOpen === 1 ? '1 change is proposed to these questions.' : `${proposedOpen} changes are proposed to these questions.`}</span>
          <button type="button" className="rounded border px-2 py-0.5" onClick={() => void review(projectPath, epic)}>
            Review
          </button>
        </p>
      ) : null}
      {walk.open.length ? (
        <section aria-label="proposed changes" className="max-h-[45%] overflow-y-auto">
          {walk.open.map((one) => (
            <ProposalView
              key={one.id}
              proposal={one}
              current={one.id === walk.current}
              busy={deciding === one.id}
              said={proposalSaid[one.id] ?? null}
              onAccept={(take) => void onProposal(one.id, { decision: 'accept', ...take })}
              onDecline={(reason, seen) => void onProposal(one.id, { decision: 'decline', reason, seen })}
            />
          ))}
        </section>
      ) : null}
      <QuizView
        epic={epic}
        file={file}
        onEdit={(at) => setEditing({ at: at ?? null })}
        questions={visible}
        empty={emptied}
        onAnswer={(id, chose) => void onAnswer(id, chose)}
        onPoint={onPoint}
        pointed={pointed}
        onRetake={() => void onRetake()}
        trouble={trouble ?? dealt}
        busy={busy}
        room={fits}
        ladder={rungs}
        parts={parts}
        shown={at}
        onShow={show}
        part={part}
        onPart={setPart}
        footed={footed}
        agent={agent}
      />
      </>
    )

  /*
   * With a host that draws the footer, the questions declare both rows themselves; the editor
   * declares its own while it is open, so nothing is said here then. Each is declared again only
   * when its JSON differs. Under a cover, or with no paper open, both are empty.
   */
  const quizShown = footed && !editing && cover === null && Boolean(projectPath && epic)
  const answeredCount = visible.filter((question) => question.attempts.length).length
  const footerSaid = !footed || editing
    ? null
    : JSON.stringify(
        quizShown
          ? [
              ...quizFooter({
                asked: visible.length,
                answered: answeredCount,
                right: visible.filter((question) => question.attempts.at(-1)?.right).length,
                at: rungs.rung === 'list' ? null : at,
                epic: epic ?? '',
                file,
                trouble: trouble ?? dealt,
              }),
              /* The proposed changes: the count, with Previous and Next proposal beside it. */
              ...(proposed === null ? proposalsFooter({ open: proposedOpen }) : walk.footer),
            ]
          : [],
      )
  const headerSaid = !footed || editing
    ? null
    : JSON.stringify(
        quizShown && visible.length
          ? quizHeader({ parts: rungs.rung === 'part' ? parts : [], part, answered: answeredCount > 0, busy })
          : quizShown
            ? quizHeader({ parts: [], part, answered: false, busy })
            : [],
      )
  useEffect(() => {
    if (footerSaid !== null) footer(JSON.parse(footerSaid))
  }, [footer, footerSaid])
  useEffect(() => {
    if (headerSaid !== null) header(JSON.parse(headerSaid))
  }, [header, headerSaid])

  /* What a press on those items does: the same as the page's own row did. */
  const quizPress = useRef<PressHandler>(NO_PRESS)
  quizPress.current = ({ item, value, place }) => {
    if (!quizShown) return 'Nothing is open to press that on.'
    if (place === 'footer') {
      if (proposed === null && proposalsFooterPress(item)) {
        if (!proposedOpen || !projectPath || !epic) return 'Nothing is proposed.'
        void review(projectPath, epic)
        return 'The proposals are being read; press again to walk them.'
      }
      const walked = walk.press(item)
      if (walked !== null) return walked
      if (item !== FOOT.BACK && item !== FOOT.NEXT) return `Nothing in this footer is called ${item}.`
      if (rungs.rung === 'list') return 'Every question is on screen.'
      const to = item === FOOT.BACK ? at - 1 : at + 1
      if (to < 0) return 'This is the first question.'
      if (to >= visible.length) return 'This is the last question.'
      show(to)
      return
    }
    if (item === HEAD.PART) {
      if (rungs.rung !== 'part' || typeof value !== 'string' || !parts.includes(value as Part)) return 'That part is not one this question has on screen.'
      setPart(value as Part)
      return
    }
    if (item === HEAD.RETAKE) {
      if (!answeredCount) return 'Nothing has been answered yet.'
      if (busy) return 'Something is being done just now.'
      void onRetake()
      return
    }
    if (item === HEAD.EDIT) {
      const question = rungs.rung === 'list' ? undefined : visible[at]
      setEditing({ at: question ? { id: question.id, question: question.question } : null })
      return
    }
    return `Nothing here is called ${item}.`
  }
  /* The questions take the presses while they are on screen with a footer; the editor takes them while it is open. */
  useEffect(() => {
    if (!footed || editing) return
    press.current = (pressing) => quizPress.current(pressing)
    return () => {
      press.current = NO_PRESS
    }
  }, [footed, editing, press])

  return (
    <div
      data-kehikot-page
      ref={shell}
      data-rung={rungs.rung}
      className="flex min-w-0 flex-col gap-2 p-2 text-foreground @sm/container:p-3"
    >
      {/*
        The heading, which only exists when nothing is framing this page.

        It was three sentences: what the module is, that the key is withheld, and
        where the grading happens. All true, and the second and third are said
        again — at length, and better — in `README.md` and at the top of
        `view/quiz.tsx`. Three sentences above the first question is the shape of
        prose nobody reads.

        What is left is the one line a person who has just opened this file needs
        before they scroll.
      */}
      {framed ? null : (
        <header className="min-w-0">
          <h1 className="text-sm font-semibold">Quiz</h1>
          <p className="text-[0.7rem] leading-4 text-muted-foreground">
            Multiple-choice questions about passages of a paper. An agent writes them; you answer them. The correct
            option reaches this page only in the reply to an answer.
          </p>
        </header>
      )}

      {trouble && projectPath && epic ? null : trouble ? (
        <p className="rounded border border-wrong/40 bg-wrong/5 px-2 py-1.5 text-[0.7rem] leading-4 text-wrong">
          {trouble}
        </p>
      ) : null}

      {cover ? (
        <Cover
          state={cover}
          name="Quiz"
          onRetry={() => void refresh()}
          /* Why this page will not go on without a folder: a guessed one is somebody's questions written where they will never look. */
          detail={
            cover === 'no-project' || cover === 'unhosted'
              ? 'Questions are kept inside the project they are about, in .kehikot/learning/, so this page will not guess one.'
              : null
          }
        />
      ) : null}
      <div hidden={cover !== null} className="min-w-0">
        {screen}
      </div>
    </div>
  )
}
