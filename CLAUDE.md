# Quiz — notes for agents

## Releasing

Kehikot installs and updates this module from its GitHub releases, not from `main`.
Nobody tags by hand: merging the version bump is the release.

1. Bump `version` in `package.json` (semver). It is the only place the version
   is written: the manifest reads it.
2. Write `notes/<version>.md`: what a person notices (see `notes/README.md`).
3. Open a PR with both; merge it.
4. On that push to `main`, `.github/workflows/release.yml` (the shared
   `module-release.yml` in Jalez/kehikko-desktop) sees that `package.json`'s
   version is newer than the latest `v*` tag and that the notes exist, creates
   the annotated tag `v<version>` on the merge commit, checks the notes,
   typechecks and tests, then publishes the release "Quiz <version>" in the
   same run. A push that keeps the version releases nothing; a newer version
   without notes fails the run. If a check fails nothing is published: fix it
   in a PR with a newer version.

## The tree of spaces

- On a project the host moved to the tree, each space keeps its own
  `questions.md` and `history.json` in `<space>/modules/learning/`; Root keeps
  `answers.json`, `order.json` and the proposals for every space, keyed by the
  space's path of ids (`quiz/key.ts`, `/` for Root). See the README.
- Every function in `quiz/questions.ts` takes the tree (`TreeAt`, from the
  host's `spaces.tree`, asked once per request in `doors.ts`). A read of a key is
  its whole subtree through the protocol's `flatten`; totals through `rollUp`.
  No branch for Root or any depth, and never a walk of the folders.
- The only read of paper files is `citedText` in `store.ts`; this module reads
  no paper descriptor.
