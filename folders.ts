import { realpathSync, statSync } from 'node:fs'
import { basename, dirname, isAbsolute } from 'node:path'

import { KEHIKOT_DIR, kehikotDir, moduleDir, moduleFolder, spaceOfKehikotPath } from 'kehikot-module-protocol'
import { projectOnTree } from 'kehikot-module-protocol/serve'

import { ID } from './manifest.ts'

/*
 * The project's folder, resolved, and the folders a watcher follows for its questions. Its own file so that the
 * news (`quiz/news.ts`), which the store tells of every write, reads them without importing the store.
 */

/**
 * The folder a watcher follows for this project's questions: the flat folder before the move, and on the
 * tree the project's whole `.kehikot`, watched recursively, since each space's questions are in its own
 * folder under it (`ours` says which changes are this module's). Null with no project.
 */
export function newsFolder(projectPath: string | null | undefined): string | null {
  const root = rootOf(projectPath)
  if (root === null) return null
  return projectOnTree(root) ? kehikotDir(root) : moduleDir(root, ID)
}

/** Whether a news folder is a whole tree (`.kehikot`), watched recursively. */
export const isTreeFolder = (dir: string): boolean => basename(dir) === KEHIKOT_DIR

/** Whether a path relative to a `.kehikot` folder is a file of this module, in any space at any depth. */
export function ours(rel: string): boolean {
  return spaceOfKehikotPath(rel)?.module === moduleFolder(ID)
}

/** The news folder a file this module wrote is followed by: on the tree, the `.kehikot` it is under; else its own folder. */
export function newsFolderOf(file: string): string {
  const at = file.lastIndexOf(`/${KEHIKOT_DIR}/`)
  if (at >= 0 && spaceOfKehikotPath(file.slice(at + 1))) return file.slice(0, at + 1 + KEHIKOT_DIR.length)
  return dirname(file)
}

/**
 * The project root as this program uses it — resolved, a real directory — or
 * null when there is no project or the path was refused. It is the spelling
 * every path in a quiz file is relative to.
 */
export function rootOf(projectPath: string | null | undefined): string | null {
  const root = projectRoot(projectPath)
  return root !== null && 'path' in root ? root.path : null
}

/** The project, resolved — or null for "no project", or a sentence for a refusal. */
export function projectRoot(projectPath: string | null | undefined): { path: string } | { trouble: string } | null {
  if (typeof projectPath !== 'string') return null
  const raw = projectPath.trim()
  if (!raw) return null
  if (raw.length > 4096) return { trouble: 'that project path is longer than any path on this machine can be.' }
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i)
    if (code < 0x20 || code === 0x7f) {
      return { trouble: 'that project path has a control character in it, and no real path does.' }
    }
  }
  if (!isAbsolute(raw)) {
    return {
      trouble:
        `"${raw}" is not an absolute path. A project is somewhere on this machine, and a relative path would be `
        + 'resolved against whatever directory this app happens to have been started in.',
    }
  }
  let resolved: string
  try {
    resolved = realpathSync(raw)
    if (!statSync(resolved).isDirectory()) {
      return { trouble: `"${raw}" is not a folder, so there is nowhere under it to keep anything.` }
    }
  } catch {
    return { trouble: `there is no folder at "${raw}" on this machine, so nothing can be read or written under it.` }
  }
  return { path: resolved }
}
