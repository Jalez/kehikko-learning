import { SPACE_ID, spaceIdsOf, storageOf, type SpaceLike } from 'kehikot-module-protocol'

/**
 * The name a set of questions is kept and asked under: a SPACE. Pure, and shared by the page and the
 * server (no `node:` import, so the page may import it).
 *
 * A space is named by its ids, root first, joined with `/`: `auth/sign-in`; Root, the whole project,
 * is `/` — the protocol's own spelling of Root at a door (`doorSpaceOf`). One spelling at every depth.
 *
 * Before the host moved a project to the tree of spaces, the questions were kept per EPIC
 * (`.kehikot/learning/<epic>.md`), and an epic's slug is the key. That is the same name: an epic is
 * the top-level space of that id, so `auth` names the space `['auth']` either way.
 */

/** Root's key: the whole project. */
export const ROOT_KEY = '/'

/** The key of a space, from its ids (`[]` is Root). */
export function keyOfIds(ids: readonly string[]): string {
  return ids.length ? ids.join('/') : ROOT_KEY
}

/** The ids a key names, root first (`[]` for Root), or null when it is not a key: an empty step, or a step that is no space id. */
export function idsOfKey(key: string): string[] | null {
  if (key === ROOT_KEY) return []
  if (typeof key !== 'string' || !key) return null
  const ids = key.split('/')
  return ids.every((id) => SPACE_ID.test(id)) ? ids : null
}

/**
 * The key a page reads its questions under: on the tree (`context.storage`), the space the person is in,
 * Root included; before it, the open epic (null when none is open).
 */
export function quizKeyOf(context: { storage?: unknown; space?: SpaceLike | null } | null | undefined, epic: string | null): string | null {
  if (storageOf(context) === 'tree') return keyOfIds(spaceIdsOf(context?.space ?? []))
  return epic
}
