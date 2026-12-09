import { describe, expect, test } from 'bun:test'
import { skillPath, skillTextIssue, startingSkills } from 'kehikot-module-protocol'

import { answer, MANIFEST, ours } from '../doors.ts'
import { OFFERED, PAGE_SKILLS } from '../skills-offered.ts'
import { fill, serveFrom, skillDeclarations, skillTemplate, skillText } from '../skills.ts'

/* The skills this module offers (protocol 2.5.0), and the one that fills its blank (`starts`, 2.148.0). */
describe('the skills', () => {
  test('each is a person-only skill whose text names this module\'s real origin', () => {
    serveFrom('http://127.0.0.1:9573')
    for (const one of OFFERED) {
      const text = skillText(one.name)!
      expect(skillTextIssue(text, one.name)).toBeNull()
      expect(text).toContain('disable-model-invocation: true')
      expect(text).toContain('http://127.0.0.1:9573')
      expect(text).not.toMatch(/\{\{(origin|version)\}\}/)
    }
  })

  test('a moved port is a new version, so an installed copy is brought level', () => {
    const template = skillTemplate(OFFERED[0].name)!
    expect(fill(template, 'http://127.0.0.1:9500').version).not.toBe(fill(template, 'http://127.0.0.1:9510').version)
    serveFrom('http://127.0.0.1:9500')
    const before = skillDeclarations()[0]!.version
    serveFrom('http://127.0.0.1:9510')
    expect(skillDeclarations()[0]!.version).not.toBe(before)
    expect(() => serveFrom('https://elsewhere.test')).toThrow()
  })

  test('quiz-from-chapter fills the blank, in the served manifest and on the page alike', () => {
    expect(startingSkills(MANIFEST).map((one) => one.name)).toEqual(['quiz-from-chapter'])
    expect(startingSkills(PAGE_SKILLS).map((one) => one.name)).toEqual(['quiz-from-chapter'])
  })

  test('the quiz skill names the guidelines it follows and the rules that make a good question', () => {
    const text = skillTemplate('quiz-from-chapter')!
    expect(text).toContain('Haladyna, Downing and Rodriguez (2002)')
    expect(text).toContain('NBME Item-Writing Guide')
    for (const rule of ['Exactly one option is correct', 'plausible', 'understanding', 'quote', 'Never refer to an option by letter']) expect(text).toContain(rule)
    expect(text).toContain('Do not say which option is correct')
  })

  test('each skill is served at its path, as Markdown, and the path is the doors\'', async () => {
    for (const one of OFFERED) {
      const path = skillPath(one.name)
      expect(ours(path)).toBe(true)
      const reply = await answer('GET', path, new URLSearchParams(), null, null)
      expect(reply?.status).toBe(200)
      expect(reply?.raw?.type).toContain('text/markdown')
      expect(String(reply?.raw?.bytes)).toContain(`name: ${one.name}`)
    }
    expect(ours('/kehikot/skills/nothing.md')).toBe(false)
  })
})
