import { linesOf } from 'kehikot-module-protocol'
import { useKept, useServerStanding, type KeepsFor } from 'kehikot-module-protocol/client/react'
import { useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react'

import type { Files, HistoryEntry } from '@/store/ask.ts'
import { placeOf } from './place.ts'
import { MarkdownEditor, type Editor } from '@/view/markdown-editor.tsx'
import { useQuiz } from '@/view/use-quiz.ts'
import { Button } from '@/components/ui/button.tsx'
import { HeaderFallback, type HeaderFallbackHost } from 'kehikot-module-protocol/client/header-fallback'
import { editorFooter } from '@/view/footer.ts'
import { headerOf } from '@/view/header.ts'
import type { FooterItemInput, HeaderItemInput } from 'kehikot-module-protocol'
import type { PressHandler } from '@/wire/use-kehikot.ts'
import { useKeeps } from '@/wire/keeps.ts'

import { parseQuiz, quizProblems } from '../../quiz/format.ts'

/**
 * An epic's questions, open as the Markdown they are: the source beside what
 * it will ask, the way the module that shows slides puts a deck beside its slides. Where there is
 * room for only one — narrower than 672px — they are two tabs.
 *
 * ## This is the one screen that holds the answers
 *
 * Everywhere else in this page the correct option is not in the page until it
 * has been earned (`asked` in `quiz/questions.ts`). Here the whole file is —
 * every tick and every explanation — because the person who pressed Edit is
 * the author, and an author sees what they wrote. So:
 *
 * - nothing asks for the file until this component is mounted, and it is
 *   mounted only by that press (`App`);
 * - the text is held in this component's state and nowhere else, so Done takes
 *   it out of the page again;
 * - the route it comes through is behind the page's ticket (`doors.ts`).
 *
 * What is typed is saved as typed, a beat after the last keystroke. A file
 * with something wrong in it is still saved — the sentences about what is
 * wrong stand above it, and are the same ones `quizzes` prints.
 *
 * The source is typed into the editor the module that shows slides opens a deck in (`editor`,
 * `markdown-editor.tsx`); a test hands this a textarea instead, as that
 * module's tests do. It is not drawn until the file has been read, so there is never an
 * empty editor to type into and have overwritten by the read.
 *
 * ## What is typed outlives this app's server
 *
 * `onUnsaved` tells `App` whether there are words here that are not on disk.
 * While there are, `App` draws no full-pane cover over them and does not
 * reload the page itself: the text stays in front of the person, the status
 * says `not saved: …`, and the save is retried until something answers.
 *
 * What answers after a stop is a NEW process, and this page's ticket is refused
 * by it for good, so those words can never be saved from here. They are not
 * carried across a reload either: the text holds the answer key and is kept
 * nowhere but in this component. And a reload is coming whatever this page
 * does — under Vite dev, which is how this module is served, Vite's own client
 * reloads the page the moment its server answers again (measured in WebKit:
 * "[vite] server connection lost. Polling for restart..." and then a
 * navigation). So the one useful thing is said WHILE the server is away, which
 * is when a person can still act on it: copy what you typed. Where nothing
 * reloads the page for it, the second sentence below stands with its press.
 */
/* Whether the page draws its own header control is decided by whoever opens the editor (`fallback`, by the protocol's rule): here it is drawn. */
const DECIDED: HeaderFallbackHost = { where: 'unhosted' }

export function QuizEditor({
  files,
  project,
  epic,
  file,
  onDone,
  saveDelay,
  at = null,
  editor: EditorPane = MarkdownEditor,
  onUnsaved,
  header,
  footer,
  press,
  keeps,
  fallback = header === undefined,
}: {
  files: Files
  project: string
  epic: string
  /** Where the file is, relative to the project, for saying so. */
  file: string | null
  onDone: () => void
  saveDelay?: number
  /** The question the Edit press was made on, when it was made on one: the file opens there. */
  at?: { id: string; question: string } | null
  editor?: Editor
  /** Told whenever "there are words here that are not on disk" changes, and `false` on the way out. */
  onUnsaved?: (unsaved: boolean) => void
  /** Declare the container's header items (`kehikot.header`). Without it, nobody frames this editor and it draws its own way to them. */
  header?: (items: HeaderItemInput[]) => void
  /**
   * Declare the container's footer (`kehikot.footer`): given only when the host draws one. Whether
   * what was typed is saved, and whether changes on disk are heard, are said there and not in the page.
   */
  footer?: (items: FooterItemInput[]) => void
  /** Where the host's presses on those items arrive. */
  press?: MutableRefObject<PressHandler>
  /** This container's kept view (`state:keep`): which pane is in front is read from it and written to it. Without it, the pane is this editor's alone. */
  keeps?: KeepsFor
  /** Draw the "⋯" menu in the page: nobody frames it, or no host that draws the header has pressed one yet. */
  fallback?: boolean
}) {
  const doc = useQuiz({ files, project, epic, ...(saveDelay === undefined ? {} : { saveDelay }) })
  /* Which pane is in front where only one fits: a way of looking, kept by the host for this container
     (this module on this kehikko) and back after a restart, and the next time the editor opens. */
  const unkept = useKeeps({})
  const [tab, setTab] = useKept<'source' | 'preview'>(keeps ?? unkept, 'pane', 'source', (value) => value === 'source' || value === 'preview')
  const [entries, setEntries] = useState<HistoryEntry[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [trouble, setTrouble] = useState<string | null>(null)

  /* Unsaved, saving, refused or failed — with a text to lose. A read that failed has none. */
  const holding = doc.text !== null && doc.state !== 'saved' && doc.state !== 'loading'
  useEffect(() => {
    onUnsaved?.(holding)
  }, [holding, onUnsaved])
  useEffect(() => () => onUnsaved?.(false), [onUnsaved])
  /* How this page's own server last answered: `down` is nothing answering, `stale` another process than the one that served it. */
  const server = useServerStanding()
  const outdated = (server === 'stale' || doc.stale) && holding
  const away = server === 'down' && holding && !outdated

  const quiz = useMemo(() => parseQuiz(doc.text ?? ''), [doc.text])
  const problems = useMemo(() => quizProblems(quiz), [quiz])
  const found = useMemo(() => new Map(doc.sources.map((one) => [one.label, one])), [doc.sources])

  const said =
    doc.state === 'loading'
      ? 'reading…'
      : doc.state === 'saving'
        ? 'saving…'
        : doc.state === 'unsaved'
          ? 'not saved yet'
          : doc.state === 'conflict'
            ? 'not saved'
            : doc.state === 'failed'
              ? `not saved: ${doc.error ?? 'it did not say why'}`
              : 'saved'

  const act = async (what: () => Promise<void>) => {
    setBusy(true)
    setTrouble(null)
    try {
      await what()
    } catch (caught) {
      setTrouble(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(false)
    }
  }

  /*
   * Done waits for the last words to be written, and does not leave on a save
   * that failed: the text is only here, and leaving would be the loss. Said
   * once; a second press, with nothing typed since, is the person's answer.
   */
  const [unsaved, setUnsaved] = useState<string | null>(null)
  const done = () =>
    act(async () => {
      if ((await doc.flush()) || unsaved === doc.text) return onDone()
      setUnsaved(doc.text)
      throw new Error('That could not be saved, so the editor is still open. Press Done again to leave without it.')
    })

  const history = () =>
    act(async () => {
      if (entries) return setEntries(null)
      await doc.flush()
      setEntries(await files.history(project, epic))
    })

  const undo = (id: string) =>
    act(async () => {
      doc.take(await files.undo(project, epic, id))
      setEntries(await files.history(project, epic))
    })

  /* Whether the two panes are side by side (672px, the `@2xl` container), where there is nothing to switch. Read from the
     section's own width, and acted on only where it crosses, so a resize declares nothing between. */
  const shell = useRef<HTMLElement>(null)
  const [narrow, setNarrow] = useState(true)
  useEffect(() => {
    const el = shell.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const look = () => setNarrow(el.clientWidth < 672)
    look()
    const watch = new ResizeObserver(look)
    watch.observe(el)
    return () => watch.disconnect()
  }, [])

  /* The header: a pure function of what is not typed text, declared again only when its JSON differs. */
  const items = headerOf({
    pane: narrow ? tab : null,
    history: entries !== null,
    busy,
    conflict: doc.conflict,
    failed: doc.state === 'failed',
    reading: doc.text === null,
    footed: footer !== undefined,
  })
  const itemsKey = JSON.stringify(items)
  useEffect(() => {
    header?.(items)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [header, itemsKey])
  useEffect(() => () => header?.([]), [header])

  /* The footer, the same way: declared again only when its JSON differs, and taken away on the way out. */
  const footSaid = footer ? JSON.stringify(editorFooter({ said, bad: doc.state === 'failed' || doc.state === 'conflict', detached: doc.watching === 'detached', file })) : null
  useEffect(() => {
    if (footer && footSaid !== null) footer(JSON.parse(footSaid))
  }, [footer, footSaid])
  useEffect(() => () => footer?.([]), [footer])

  const onPress: PressHandler = ({ item, value }) => {
    if (item === 'pane') {
      if (value !== 'source' && value !== 'preview') return 'Pane is Source or Preview.'
      setTab(value)
      return
    }
    if (item === 'done') {
      if (doc.conflict) return 'These questions changed on disk: choose which version stays first.'
      if (busy) return 'Something is being done just now.'
      void done()
      return
    }
    if (item === 'history') {
      if (doc.text === null) return 'The questions have not been read yet.'
      void history()
      return
    }
    return `Nothing here is called ${item}.`
  }
  /* The newest handler is the one the host's presses reach; the editor going away takes it back. */
  const handler = useRef(onPress)
  handler.current = onPress
  useEffect(() => {
    if (!press) return
    press.current = (pressing) => handler.current(pressing)
    return () => {
      press.current = () => 'No questions are open for editing here.'
    }
  }, [press])

  return (
    <section ref={shell} data-editor="open" className="relative flex h-[calc(100dvh-1rem)] min-h-40 min-w-0 flex-col gap-1.5 @sm/container:h-[calc(100dvh-1.5rem)]">
      {/* Source / Preview, Done, History and the save status are the container's header (`header.ts`): no row of their own here. */}
      <span data-save={doc.state} role="status" className="sr-only">
        {said}
      </span>
      {fallback ? <HeaderFallback host={DECIDED} items={items} onPress={onPress} className="absolute top-0 right-0" /> : null}
      {doc.state === 'failed' && !footer ? (
        <p role="alert" className="min-w-0 pr-6 text-[0.65rem] leading-4 text-wrong [overflow-wrap:anywhere]" title={file ?? undefined}>
          {said}
        </p>
      ) : null}
      {doc.watching === 'detached' && !footer ? (
        <p data-watch="detached" className="min-w-0 pr-6 text-[0.65rem] leading-4 text-muted-foreground">
          not hearing changes on disk — reconnecting
        </p>
      ) : null}

      {doc.conflict ? (
        <div role="alert" data-conflict="open" className="flex min-w-0 flex-wrap items-center gap-1 rounded border border-wrong/40 bg-wrong/5 px-2 py-1 text-[0.7rem] leading-4">
          <span className="min-w-0 basis-full">These questions changed on disk before your edits were saved. Which one stays?</span>
          <Button type="button" size="container" variant="outline" className="whitespace-nowrap" onClick={() => void act(doc.theirs)}>
            Take what is on disk
          </Button>
          <Button type="button" size="container" variant="ghost" className="whitespace-nowrap" onClick={() => void act(doc.mine)}>
            Keep mine
          </Button>
        </div>
      ) : null}

      {away ? (
        <p role="alert" data-away="open" className="rounded border border-wrong/40 bg-wrong/5 px-2 py-1 text-[0.7rem] leading-4">
          This app’s own server is not answering, so what you typed is not saved. Copy it now: when the server starts again this page reloads, and words that are only here are lost.
        </p>
      ) : null}

      {outdated ? (
        <div role="alert" data-outdated="open" className="flex min-w-0 flex-wrap items-center gap-1 rounded border border-wrong/40 bg-wrong/5 px-2 py-1 text-[0.7rem] leading-4">
          <span className="min-w-0 basis-full">
            This page is older than its server, so it cannot save what you typed. Copy it now, reload, then press Edit and paste it back.
          </span>
          <Button type="button" size="container" variant="outline" className="whitespace-nowrap" onClick={() => window.location.reload()}>
            Reload
          </Button>
        </div>
      ) : null}

      {trouble ? <p className="rounded border border-wrong/40 bg-wrong/5 px-2 py-1 text-[0.7rem] leading-4 text-wrong">{trouble}</p> : null}

      {entries ? (
        <div data-history="open" className="max-h-[40%] min-w-0 shrink-0 overflow-y-auto rounded border px-2 py-1">
          <p className="text-[0.65rem] leading-4 text-muted-foreground">
            Every write to this file, newest first. Undo puts back what was there before one.
          </p>
          {entries.length === 0 ? <p className="text-[0.7rem] leading-4 text-muted-foreground">Nothing has been written yet.</p> : null}
          <ul className="divide-y">
            {entries.map((entry) => (
              <li key={entry.id} className="flex min-w-0 items-start gap-2 py-1">
                <div className="min-w-0 flex-1">
                  <p className="text-[0.7rem] leading-4 [overflow-wrap:anywhere]">{entry.summary}</p>
                  <p className="text-[0.6rem] leading-3 text-muted-foreground">
                    {entry.agent} · {when(entry.at)}
                  </p>
                </div>
                <Button type="button" size="container" variant="outline" className="shrink-0 whitespace-nowrap" disabled={busy} aria-label={`undo ${entry.summary}`} onClick={() => void undo(entry.id)}>
                  Undo
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {problems.length ? (
        <ul data-problems={problems.length} className="max-h-[25%] min-w-0 shrink-0 overflow-y-auto rounded border border-wrong/40 bg-wrong/5 px-2 py-1 text-[0.7rem] leading-4 text-wrong">
          {problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      ) : null}

      <div className="flex min-h-0 min-w-0 flex-1 gap-2">
        <div
          data-source="quiz"
          className={`${tab === 'source' ? 'block' : 'hidden'} min-h-0 min-w-0 flex-1 overflow-hidden rounded border bg-card focus-within:ring-1 focus-within:ring-ring @2xl/container:block`}
        >
          {doc.text === null ? null : <EditorPane value={doc.text} onChange={doc.edit} reveal={at ? placeOf(doc.text, at) : null} />}
        </div>
        <div data-preview="quiz" className={`${tab === 'preview' ? 'block' : 'hidden'} min-h-0 min-w-0 flex-1 overflow-y-auto @2xl/container:block`}>
          {quiz.questions.length === 0 ? (
            <p className="text-[0.7rem] leading-4 text-muted-foreground">
              No questions yet. A question is a <code>## </code> heading, its options a list under it with the correct one ticked{' '}
              <code>- [x]</code>, and its source a <code>[^1]</code> with a line under <code>Sources:</code>.
            </p>
          ) : null}
          <ol className="flex min-w-0 flex-col gap-1.5">
            {quiz.questions.map((question) => {
              const source = question.label === null ? null : found.get(question.label)
              return (
                <li key={question.id} data-preview-question={question.id} className="min-w-0 rounded border bg-card p-2">
                  <p className="text-[0.78rem] leading-5 font-medium [overflow-wrap:anywhere]">{question.question}</p>
                  <ul className="mt-1 flex min-w-0 flex-col gap-0.5">
                    {question.options.map((option, index) => (
                      <li
                        key={index}
                        className={
                          question.correct.includes(index)
                            ? 'rounded border border-right bg-right/15 px-2 py-0.5 text-xs [overflow-wrap:anywhere]'
                            : 'rounded border px-2 py-0.5 text-xs [overflow-wrap:anywhere]'
                        }
                      >
                        {option}
                      </li>
                    ))}
                  </ul>
                  {question.why ? (
                    <p className="mt-1.5 border-l-2 border-border pl-2 text-[0.7rem] leading-4 whitespace-pre-line text-muted-foreground">{question.why}</p>
                  ) : null}
                  {/* As the server last found it, so a source typed a moment ago says nothing until the save it rode in on answers. */}
                  {source ? (
                    <p data-status={source.status} className={`mt-1.5 text-[0.65rem] leading-4 [overflow-wrap:anywhere] ${source.at ? 'text-muted-foreground' : 'text-wrong'}`}>
                      [^{source.label}] {source.path}
                      {source.at
                        ? `, ${linesOf(source.at)}`
                        : source.status === 'adrift'
                          ? ' — these words are not in it'
                          : ' — not a file in this project'}
                      {source.status === 'ambiguous' ? ` — these words occur ${source.count} times; quote more` : ''}
                    </p>
                  ) : null}
                </li>
              )
            })}
          </ol>
        </div>
      </div>
    </section>
  )
}

function when(at: string): string {
  const date = new Date(at)
  if (Number.isNaN(date.getTime())) return at
  return date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}
