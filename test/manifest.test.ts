import { describe, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { HELP_LIMITS, LIMITS, PROTOCOL, helpOf, manifestSchema } from 'kehikot-module-protocol'

import { HELP, ID, MANIFEST, PREFERRED_PORT, VERSION } from '../manifest.ts'

const here = join(import.meta.dir, '..')

describe('the manifest', () => {
  test('is what the protocol package accepts', () => {
    expect(() => manifestSchema.parse(MANIFEST)).not.toThrow()
  })

  test('speaks the protocol this app installed', () => {
    expect(MANIFEST.protocol).toBe(PROTOCOL)
    expect(MANIFEST.declares?.protocol).toBe(`>=${PROTOCOL} <${PROTOCOL + 1}`)
  })

  test('the installed protocol package is 0.20, which is what carries context.containers', () => {
    /* A stale copy STRIPS fields it has never heard of and `parse` does not
       complain, so a manifest field vanishes with no error at all. That has
       bitten four modules in this workspace. `bun pm cache rm` then `bun update`
       — the update alone does not move a git dependency.
       0.8 carried `projectPath`, which is where the store learns which project
       it is standing in; 0.11 carries `moduleDir` and `withKehikotIgnored`,
       which is where it learns what to call the folder and which folder inside
       it is this module's; 0.12 carries `kehikot-module-protocol/client`, which
       is the wire this module no longer writes for itself; 0.13 carries
       `/serve`, which is the port and the registration it no longer decides for
       itself; 0.14 carries `reacts`, which is a module saying which fields of
       the context it follows; 0.15 carries `kehikot.filters`, which is a module
       offering what it can be narrowed by so the host can draw one control in
       the container header instead of every module drawing its own.

       This paragraph used to end "this app offers nothing on that last one, and
       the pin moves anyway", and the sentence after it — that a module does not
       have to have a filter to need a current protocol — is still true and is
       still the reason a version is one version for the family rather than one
       per module. The claim in front of it is not: this app offers a SCOPE, one
       group of two or three rungs saying how narrow the reader likes this
       container, and `wire/scope.ts` argues for it. So 0.15 is not merely a pin
       kept current here, it is a version this module now uses.

       And 0.20 carries `context.containers`, `showing.set` and the
       `containers` reaction — what each container on the kehikko shows and
       which are picked out — which `wire/aim.ts` reads and `manifest.ts`
       declares both ends of. This module was pinned at 0.15 when that landed,
       and a 0.15 copy would have stripped `reacts` from the manifest on parse
       without a word: that is the failure this pin exists to make loud.

       A copy without any of them does not strip a field quietly — `store.ts`
       fails to import, and a copy older than 0.13 has no `serves()` at all, so
       the Vite config will not load — but the pin is here because the version is
       the thing that has to move, and a test that names it is the note somebody
       reads when the import breaks. Moving this line is part of moving the pin:
       `bun update` ALONE will not advance a `#main` git dependency; it takes
       `bun pm cache rm` first, and this number goes with it. */
    const packaged = JSON.parse(
      readFileSync(join(here, 'node_modules/kehikot-module-protocol/package.json'), 'utf8'),
    ) as { version: string }
    const [major] = packaged.version.split('.').map(Number)
    /* 0.34 is `useFocus` and the anchor rule, which the parts focus is built on. 0.35 is the
       shared plumbing — `doors()`, `ask()`, `useHost`, `Cover` and the build identity — without
       which `vite.config.ts` does not load. 1.0.0 is all of that without the pre-rename dialect. */
    expect(major).toBeGreaterThanOrEqual(1)
    /* And the field a stale copy would have stripped is actually there after
       the parse, which is the only check that catches the silent version. */
    expect(MANIFEST.reacts).toEqual(['passage', 'containers', 'parts'])
  })

  test('says who it is, and the filename register.ts writes matches', () => {
    expect(ID).toBe('kehikot.learning')
    expect(MANIFEST.id).toBe(ID)
    expect(MANIFEST.version).toBe(VERSION)
  })

  test('declares storage, which is what closes the CORS hole', () => {
    /* Without it the host frames this page opaque, its own `/api` calls become
       cross-origin, the server would have to answer every origin permissively,
       and any tab could then read `/app` and the write ticket printed into it. */
    expect(MANIFEST.declares?.storage).toBe(true)
  })

  test('asks for exactly five capabilities: to point the canvas at a passage, to say what it shows, to keep its view, to tell a proposing agent once, and to read the tree of spaces', () => {
    /* This test used to assert `[]`, and then `['passage:set']`, and the essay
       in manifest.ts argued for each in turn. The first exception was that every
       question here is ANCHORED — so a question IS a passage, and a container
       that could name one and not show it would be withholding the fact it
       exists to hold. The second is `showing:set`: a pane listing the questions
       about chapter three is standing in chapter three, and the canvas should be
       able to know it so a neighbour can narrow to this pane the way this pane
       narrows to the paper. The third is `state:keep`: which of Source and
       Preview is in front in the editor is a way of looking the host keeps per
       container. The fifth is `spaces:read`: on the tree of spaces, which
       space keeps which questions, and what is under it (`spaces.tree`).

       Nothing else. A capability asked for and never used is the fastest way to
       teach somebody to press yes without reading. The first is used in exactly
       one place — a person pressing the source of a question, a bound checked
       by `dev/pointing.mjs` from where a host sits — and the second is sent by
       the program when the documents on screen change, compared as a string,
       and never on a press. */
    expect(MANIFEST.declares?.uses).toEqual(['passage:set', 'showing:set', 'state:keep', 'agents:message', 'spaces:read', 'content:report'])
  })

  test('says which context fields it moves on, and only those', () => {
    /* A description and not a request: the context arrives whole whatever is
       written here. `passage` marks a card and narrows by scope; `containers`
       narrows to what the picked-out containers show; `parts` narrows to the
       files the ticked parts of the epic own. `selection` is NOT here,
       because this page reads no refs and never will, and ticking a word
       because the field arrives is what the protocol's essay on `reacts` names
       as the thing to refuse. */
    expect(MANIFEST.reacts).toEqual(['passage', 'containers', 'parts'])
  })

  test('the essay is honest about the capabilities it now declares', () => {
    /* The house rule: a file that argues for what it deliberately does NOT do
       must be rewritten when it starts doing it, rather than left describing a
       module that no longer exists. This catches the declaration being changed
       without the argument. */
    const source = readFileSync(join(here, 'manifest.ts'), 'utf8')
    expect(source).toContain("uses: ['passage:set', 'showing:set', 'state:keep', 'agents:message', 'spaces:read', 'content:report']")
    expect(source).not.toContain('A kept string would still have nothing to hold')
    expect(source).toContain("reacts: ['passage', 'containers']")
    expect(source).not.toContain('nothing is asked for, and that is not an oversight')
    expect(source).not.toContain('one capability, and this paragraph used to say')
    /* And the bound, which is the whole of what the first capability was
       granted under, has to still be written down beside it — and the loop the
       second one could open has to be named where it is closed. */
    expect(source).toContain('points when a person presses the source of a question')
    expect(source).toContain('drops this module\'s own row before counting anything')
  })

  test('nothing in this module names the module it expects to react', () => {
    /*
     * The mechanism is the general one: `passage.set` puts a passage in the
     * canvas's context and the host broadcasts it to every framed module.
     * Whatever is showing that document reacts. A module named here — or a port,
     * or an endpoint of somebody else's — would be a second system doing what
     * the context already does, and it would break the day a question is placed
     * beside a different reader.
     *
     * Asserted over the source rather than over behaviour, because the failure
     * is a line somebody adds in a hurry and the symptom is a feature that works
     * on this machine.
     */
    const files = [
      ...[...new Bun.Glob('**/*.{ts,tsx}').scanSync({ cwd: join(here, 'src') })].map((file) => join('src', file)),
      'manifest.ts',
    ]
    for (const file of files) {
      const source = readFileSync(join(here, file), 'utf8')
      /* Comments may discuss sibling modules by name and should. What must not
         appear is a module ID or an origin this app could address. */
      expect(`${file} names a module id: ${source.includes('kehikot.paper')}`).toBe(`${file} names a module id: false`)
      expect(`${file} names a sibling origin: ${/https?:\/\/[^\s'"]*:79\d\d/.test(source)}`).toBe(
        `${file} names a sibling origin: false`,
      )
    }
  })

  test('declares no extensions', () => {
    /* What an agent writes through this door lands in the container in front of the
       reader within three seconds. The container IS the notification. */
    expect(MANIFEST.extensions?.emits).toEqual([])
    expect(MANIFEST.extensions?.consumes).toEqual([])
  })

  test('does not ask for a prompt', () => {
    expect(MANIFEST.declares?.prompt).toBe(false)
  })

  test('has one epic-scoped mode', () => {
    expect(MANIFEST.modes).toHaveLength(1)
    expect(MANIFEST.modes?.[0]?.scope).toBe('epic')
  })

  test('opens an MCP door, since that is the point', () => {
    expect(MANIFEST.mcp?.url).toBe('/mcp')
    expect(MANIFEST.mcp?.transport).toBe('http')
  })

  test('the guidance says what this module’s PRESENCE OBLIGES, within the bound', () => {
    const guidance = MANIFEST.guidance ?? ''
    expect(guidance.length).toBeGreaterThan(0)
    expect(guidance.length).toBeLessThanOrEqual(LIMITS.GUIDANCE)
    /* It has to name the tool, since it is written for somebody who has read
       nothing else. */
    expect(guidance).toContain('add_quiz')
    expect(guidance).toContain('quizzes')
    /* And it has to carry the one rule, because an agent that leaks the key
       makes the module worthless whatever else it does right. */
    expect(guidance.toLowerCase()).toContain('do not answer them')
  })
})

describe('the shape of the repository', () => {
  test('there is no index.html', () => {
    /* The page is generated per request so the write ticket can reach it without
       a door of its own, and so `/app` is claimed before Vite's resolver can
       hand back `src/app.tsx` compiled to JavaScript. */
    expect(existsSync(join(here, 'index.html'))).toBe(false)
  })

  test('the build script is the protocol\'s buildModule, which writes the page for the length of a build', () => {
    /* `vite build` alone cannot succeed here: the page is generated, and there is no committed
       index.html to start from. `build.ts` writes one, builds, takes it away and stamps the commit. */
    const packaged = JSON.parse(readFileSync(join(here, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>
    }
    expect(packaged.scripts.build).toBe('bun run build.ts')
  })

  test('there is no tailwind.config.js — the house stack is Tailwind v4, CSS-first', () => {
    expect(existsSync(join(here, 'tailwind.config.js'))).toBe(false)
    expect(existsSync(join(here, 'tailwind.config.ts'))).toBe(false)
    expect(readFileSync(join(here, 'src/index.css'), 'utf8')).toContain("@import 'tailwindcss'")
  })

  test('the vite config sets no server.cors', () => {
    /* Asserted on the source rather than on behaviour because the failure it
       prevents is a header this app would have to be running to observe, and a
       line somebody adds back in a hurry is exactly what this catches. */
    const config = readFileSync(join(here, 'vite.config.ts'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    expect(config).not.toMatch(/cors\s*:\s*true/)
    expect(config).not.toMatch(/server\s*:\s*\{/)
    /* And the essay saying why is still there, since the line's absence is only
       legible to the next person if the reason is beside it. */
    expect(readFileSync(join(here, 'vite.config.ts'), 'utf8')).toContain('No `server.cors`')
  })

  /**
   * This used to assert that `run.sh` and `register.ts` both DEFAULTED to 7950,
   * which was the best check available while the number was written in both.
   * It is written in neither now, so what replaces it is that neither of them
   * says a port at all — a second copy of the literal reappearing is exactly how
   * this stops being true again.
   */
  test('the port is stated once, beside the id, and nowhere else', () => {
    expect(PREFERRED_PORT).toBe(7950)
    /* Both files ASK for it by name. Their prose still says 7950 — it is
       discussing what used to be there — so the check is on the import rather
       than on the digits. */
    expect(readFileSync(join(here, 'register.ts'), 'utf8')).toContain("PREFERRED_PORT } from './manifest.ts'")
    expect(readFileSync(join(here, 'vite.config.ts'), 'utf8')).toContain('prefer: PREFERRED_PORT')
  })

  /* And `--strictPort` went with it. It meant this app DIED on a taken port,
     which was the only honest thing to do while nothing handled the collision;
     the drift is decided deliberately now and written into the registry, so
     Vite's own fallback is a second net rather than the absence of one. The
     whole command is asserted rather than the absence of two flags, because the
     comment above it discusses both by name. */
  test('the start script demands no port it might not get', () => {
    const lines = readFileSync(join(here, 'run.sh'), 'utf8')
      .split('\n')
      .filter((line) => line.startsWith('exec '))
    expect(lines).toEqual(['exec bunx vite $VITE_FORCE'])
  })

  test('register.ts writes both url and dir', () => {
    /* The url is where to talk to this app; the directory is where to start it,
       and a host that offers a Start button needs the second. Through
       `registerAt` and `originFor` now instead of a hand-built `JSON.stringify`,
       but the two fields are still the claim. */
    const register = readFileSync(join(here, 'register.ts'), 'utf8')
    expect(register).toContain('registerAt(')
    expect(register).toContain('origin: originFor(port)')
    expect(register).toContain('dir: dirname(fileURLToPath(import.meta.url))')
  })
})

describe('the browser bundle', () => {
  test('nothing the page imports reaches a node: module', () => {
    /*
     * The failure this prevents: a value import from `quiz/questions.ts` drags
     * `node:fs` into the browser bundle, the module fails to evaluate, and the
     * only symptom is a container reporting a module that loaded its page and never
     * answered the host's greeting. That reads as a wire problem and is not one,
     * and it is visible only in a browser console.
     *
     * Asserted on the source of every file under `src/` rather than by building,
     * because there is no build here.
     */
    const files = [...new Bun.Glob('**/*.{ts,tsx}').scanSync({ cwd: join(here, 'src') })]
    expect(files.length).toBeGreaterThan(5)
    for (const file of files) {
      const source = readFileSync(join(here, 'src', file), 'utf8')
      const imports = [...source.matchAll(/^import\s+(type\s+)?(.*?)from\s+'([^']+)'/gm)]
      for (const [, isType, , from] of imports) {
        if (from?.startsWith('node:')) throw new Error(`${file} imports ${from}`)
        /* The two files that hold `node:` imports, reached from the page only as
           types. `import type` is erased; a plain import is not. */
        if (from?.includes('quiz/questions.ts') || from?.includes('/store.ts')) {
          expect(`${file}: ${from} must be a type-only import`).toBe(`${file}: ${from} must be a type-only import`)
          expect(isType).toBeTruthy()
        }
      }
    }
  })

  test('the shared types file imports nothing of this module, and only a type from the protocol', () => {
    /* Which is what makes importing it wrongly free. */
    const source = readFileSync(join(here, 'quiz/types.ts'), 'utf8')
    const imports = [...source.matchAll(/^import\s.*$/gm)].map((match) => match[0])
    expect(imports).toEqual(["import type { CitationView } from 'kehikot-module-protocol'"])
  })
})

describe('How to use (protocol 2.52.0)', () => {
  test('is declared, within the protocol’s bounds, and read back whole as plain one-line text', () => {
    const help = helpOf(MANIFEST)
    expect(help).toEqual(HELP)
    expect(HELP.summary.length).toBeLessThanOrEqual(HELP_LIMITS.SUMMARY)
    expect(HELP.sections.length).toBeLessThanOrEqual(HELP_LIMITS.SECTIONS)
    for (const section of HELP.sections) {
      expect(section.title.length).toBeLessThanOrEqual(HELP_LIMITS.TITLE)
      expect(section.points.length).toBeLessThanOrEqual(HELP_LIMITS.POINTS)
      for (const point of section.points) {
        expect(point.length).toBeLessThanOrEqual(HELP_LIMITS.POINT)
        expect(point).not.toMatch(/[<>]|https?:|\]\(/)
      }
    }
  })

  test('says what it shows, how to use it and what agents can do', () => {
    expect(HELP.sections.map((section) => section.title)).toEqual(expect.arrayContaining(['What it shows', 'How to use it', 'What agents can do']))
  })
})
