import { useCallback, useMemo, useRef, useState, type MutableRefObject } from 'react'

import type { ContextAgent, EpicPart, FilterChoice, FilterGroup, FooterItemInput, HeaderItemInput, Passage } from 'kehikot-module-protocol'
import type { HostEvents } from 'kehikot-module-protocol/client'
import { useHost, type Host, type KeepsFor } from 'kehikot-module-protocol/client/react'

import { quizKeyOf } from '../../quiz/key.ts'

/**
 * What this page reads off the host: the protocol's `useHost`, and the three things this module
 * adds on top of it.
 *
 * ## What is underneath now
 *
 * The connection, the grace before deciding nobody is there, the theme on `<html>` (both classes
 * spelled, and remembered for the next load's first paint), the flattened context — `passage`,
 * `chosen` and `parts` the same object while they say the same thing — `point` and a stable
 * `request` are `kehikot-module-protocol/client/react`. This file used to be 445 lines that
 * did all of that by hand; see the protocol's docs/module-plumbing.md.
 *
 * ## What stays here, and why
 *
 * - **`containers` as ONE STRING.** `wire/aim.ts` reads only the module, the flag and each
 *   document's path and range, so only a change in those may re-decide the aim: `App` inflates
 *   it once with `containersFrom`, memoised on the string.
 * - **`show`**, which says which documents this container is showing (`showing.set`).
 *
 * - **`keeps`**, this container's kept view (`state:keep`, 2.51.0): which of Source and Preview is
 *   in front in the editor where only one fits. Read with `useKept`.
 *
 * ## What is not kept here
 *
 * How narrow this container is, `wire/scope.ts`, is a filter choice, which the host already stores
 * per container and hands back in `context.filters`. A second copy under `state.set` would be two
 * records of one preference, so it is not in `keeps`; see `manifest.ts`.
 */

/** Whether anything is out there, and whether we have stopped waiting to find out. */
export type Where = Host['where']

export type { Passage }

export interface Kehikot {
  where: Where
  /**
   * Which questions are open: on the tree of spaces, the space the person is in (its key, `/` for
   * Root: `quiz/key.ts`), whose questions are its own and every space's under it; before it, the open
   * epic, or null. Null is a real screen here, not an error.
   */
  epic: string | null
  /**
   * The folder this canvas is standing in, or null.
   *
   * This is the partition key — see `quiz/projects.ts`. Null is a real state and not an
   * oversight: a host with no filesystem of its own knows the project's name and has no folder to
   * point at. A page holding null does NOT fall back to some other project's questions, because
   * guessing here means showing one project's questions inside another.
   */
  projectPath: string | null
  /** The project's name, when the host gave one. A label; `projectPath` is the key. */
  project: string | null
  /**
   * Where the canvas is pointed, or null — the HOST'S answer, never a memory of what this page
   * asked for. It marks the question whose passage the canvas is standing on and narrows the
   * list at a scope; no fetch is keyed on it. Applied on every context, including a null one, and
   * the same object while it says the same thing.
   */
  passage: Passage | null
  /**
   * Which of the scopes this page offered is chosen for THIS container. `{}` before any host has
   * said anything and from a host that has never heard of filters. The same object while it says
   * the same thing.
   */
  chosen: FilterChoice
  /**
   * Every container on the kehikko, whether it is picked out, and what documents it says it is
   * showing — flattened to one string. `''` is no containers: nothing is framing this page, or a
   * host too old to say. `wire/aim.ts` reads it; `App` inflates it once.
   */
  containers: string
  /**
   * `context.parts`: every part of the open epic, the ones a person ticked in the host's bar
   * flagged. `[]` from a host that has never heard of parts and before any greeting. The same
   * array while it says the same thing.
   */
  parts: readonly EpicPart[]
  /** Ask the host to make this container a given height. */
  resize: (height: number) => void
  /**
   * Say what this container can be narrowed by, so the host can draw the control. Fire and
   * forget; stable across renders. The client replays the last offer after every greeting.
   */
  filters: (groups: FilterGroup[]) => void
  /**
   * Point every container on the canvas at a passage (`passage.set`).
   *
   * Called when a person presses the source of a question, and at no other time — not on a load,
   * not on a context, not when a re-read brings back a question. `manifest.ts` carries the
   * argument for why a module that is otherwise a consumer of passages may produce one at all,
   * and `dev/pointing.mjs` is the probe that counts whether it is still true. Fire and forget:
   * every refusal is swallowed.
   */
  point: (passage: Passage | null) => void
  /**
   * Say which documents this container is showing, so a neighbour can narrow to it
   * (`showing.set`).
   *
   * The opposite kind of message from `point`: sent by the PROGRAM whenever the set of documents
   * on screen changes, and never by a press. What it must not do is fire when nothing changed —
   * the caller compares the set as a string and sends only on a difference. Fire and forget.
   */
  show: (documents: Passage[]) => void
  /**
   * Say that what this module keeps changed (`content.changed`): an answer was recorded, or the answers were
   * forgotten. Every module that follows this one's news (`context.content`, the source being this module's id) reads
   * again — a walk-through waiting for a question to be answered, say — instead of asking on a clock. Fire and forget.
   */
  changed: () => void
  /**
   * Declare what the container's header carries (`kehikot.header`): the whole list, every time; the
   * client replays the last one after every greeting. Call it with `[]` to take the menus away.
   */
  header: (items: HeaderItemInput[]) => void
  /**
   * Whether the host draws this container's footer: its greeting says (protocol 2.38.0), `null`
   * from one that does not and before the greeting. Only `true` means declare one.
   */
  drawsFooter: boolean | null
  /** Declare what the container's footer carries (`kehikot.footer`): the whole list, every time; `[]` takes it away. */
  footer: (items: FooterItemInput[]) => void
  /** Where the open editor puts what takes a press. The host's presses reach it through here. */
  press: MutableRefObject<PressHandler>
  /** A host has pressed a header item, now or on an earlier load: it draws the header, and the page need not. */
  pressed: boolean
  /** This container's kept view, which the host keeps per container and hands back in the greeting. Read with `useKept`. */
  keeps: KeepsFor
  /** Say what this page shows is drawn, so the host lifts its cover (protocol 2.70.0). Once is enough. */
  ready: () => void
  /** Say the page is reading what a new project or epic asks for (protocol 2.84.0): the host may cover it saying `label`. */
  loading: (label?: string | null) => void
  /** The kehikko's agent (protocol 2.148.0, `context.agent`): what the empty state names, and how it spells a skill. Null when the host does not say. */
  agent: ContextAgent | null
}

export type GotoHandler = NonNullable<HostEvents['onGoto']>

/** What takes a press on one of this page's header items, or its footer's (`place: 'footer'`): nothing for "taken", a sentence for "not taken, and why". */
export type PressHandler = (press: { item: string; value?: string | boolean; place?: 'header' | 'footer' }) => string | void
/** With nothing open there is nothing declared, so nothing to press. */
export const NO_PRESS: PressHandler = () => 'Nothing is open to press that on.'

const DRAWN_KEY = 'kehikot.learning.header-drawn'

/** Whether a host has ever pressed a header item on this page's origin: such a host draws the header. */
function headerDrawn(): boolean {
  try {
    return window.localStorage.getItem(DRAWN_KEY) === 'yes'
  } catch {
    return false
  }
}

function rememberHeaderDrawn(): void {
  try {
    window.localStorage.setItem(DRAWN_KEY, 'yes')
  } catch {
    /* It is hidden for this page's life all the same. */
  }
}

/**
 * `reloadWhenStale: false`, and it is this module's one departure from the hook's defaults.
 *
 * A page that is older than its server reloads itself, and by default the hook arranges that
 * whatever is on screen. Here the screen may be the editor with words in it that have not been
 * saved — and cannot be, from a page whose ticket the new process refuses. So `App` decides: it
 * draws the stale `Cover` (which is what reloads) only when nothing unsaved would go with it.
 * (Vite's dev client reloads the page on its own when its server comes back, which nothing here
 * can decline; `view/editor.tsx` says what that means for unsaved words.)
 */
export function useKehikot(id: string, onGoto: GotoHandler): Kehikot {
  const press = useRef<PressHandler>(NO_PRESS)
  const [pressed, setPressed] = useState(headerDrawn)
  const host = useHost(
    id,
    {
      onGoto,
      onPress: (pressing) => {
        rememberHeaderDrawn()
        setPressed(true)
        return press.current(pressing)
      },
    },
    {
      reloadWhenStale: false,
      /* The kept view (protocol 2.70.0) keeps the scroll. The editor's pane is kept by the editor itself
         (`useKept`), and the part switch follows the question in front: neither is pressed back. */
      keepView: { except: ['pane', 'part'] },
    },
  )

  const containers = useMemo(() => flattenContainers(host.containers), [host.containers])

  const { request } = host
  const show = useCallback(
    (documents: Passage[]) => {
      /* Refused when nothing is framing the page, by a host that never learned the method, or
         before the greeting: none of which is a fault in this page, and none may throw out of an
         effect. */
      void request('showing.set', { refs: [], documents }).catch(() => {})
    },
    [request],
  )
  const changed = useCallback(
    () => {
      /* No epic: a space at any depth is named by its path, which is no epic slug, so the news is for every epic of this
         module, the same at Root and at every depth. Refused by a host that never learned the method, or before the
         greeting: no fault in this page. */
      void request('content.changed', {}).catch(() => {})
    },
    [request],
  )

  const { where, projectPath, project, passage, chosen, parts, resize, filters, point, header, footer, drawsFooter, kept, read, remember, ready, loading } = host
  const epic = quizKeyOf(host.context, host.epic)
  const keeps = useMemo<KeepsFor>(() => ({ kept, read, remember }), [kept, read, remember])
  /* By value: every context is a new object, and an equal agent is no reason to redraw. */
  const agentSaid = JSON.stringify(host.context?.agent ?? null)
  const agent = useMemo<ContextAgent | null>(() => JSON.parse(agentSaid) as ContextAgent | null, [agentSaid])
  return useMemo(
    () => ({ where, epic, projectPath, project, passage, chosen, containers, parts, resize, filters, point, show, changed, header, footer, drawsFooter, press, pressed, keeps, ready, loading, agent }),
    [where, epic, projectPath, project, passage, chosen, containers, parts, resize, filters, point, show, changed, header, footer, drawsFooter, pressed, keeps, ready, loading, agent],
  )
}

/**
 * The host's containers as one string, or `''`.
 *
 * Only what this page reads survives: the module, the flag, and each document
 * as its path and range. Refs are dropped — a question is never anchored to
 * one — and so are the page and the quote: this page compares documents by
 * path, and the rest is what happened to be pointed at in them.
 */
function flattenContainers(value: unknown): string {
  if (!Array.isArray(value) || value.length === 0) return ''
  const rows = value.flatMap((one) => {
    if (typeof one !== 'object' || one === null) return []
    const row = one as { module?: unknown; selected?: unknown; showing?: unknown }
    if (typeof row.module !== 'string' || !row.module) return []
    const showing = (typeof row.showing === 'object' && row.showing !== null ? row.showing : {}) as {
      documents?: unknown
    }
    const documents = Array.isArray(showing.documents)
      ? showing.documents.flatMap((d) => {
          const doc = d as { path?: unknown; from?: unknown; to?: unknown } | null
          if (!doc || typeof doc.path !== 'string' || !doc.path) return []
          return [
            {
              path: doc.path,
              from: typeof doc.from === 'number' ? doc.from : null,
              to: typeof doc.to === 'number' ? doc.to : null,
            },
          ]
        })
      : []
    return [{ module: row.module, selected: row.selected === true, documents }]
  })
  return rows.length ? JSON.stringify(rows) : ''
}

/** The string back into rows. The inverse of `flattenContainers`, and lenient about anything that is not one. */
export function containersFrom(flat: string): { module: string; selected: boolean; documents: { path: string; from: number | null; to: number | null }[] }[] {
  if (!flat) return []
  try {
    const parsed: unknown = JSON.parse(flat)
    if (!Array.isArray(parsed)) return []
    return parsed.flatMap((one) => {
      if (typeof one !== 'object' || one === null) return []
      const row = one as { module?: unknown; selected?: unknown; documents?: unknown }
      if (typeof row.module !== 'string' || !row.module) return []
      const documents = Array.isArray(row.documents)
        ? row.documents.flatMap((d) => {
            const doc = d as { path?: unknown; from?: unknown; to?: unknown } | null
            if (!doc || typeof doc.path !== 'string' || !doc.path) return []
            return [{ path: doc.path, from: typeof doc.from === 'number' ? doc.from : null, to: typeof doc.to === 'number' ? doc.to : null }]
          })
        : []
      return [{ module: row.module, selected: row.selected === true, documents }]
    })
  } catch {
    return []
  }
}
