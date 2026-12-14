/**
 * The agent skills this module offers (protocol 2.5.0, `declares.skills`): name, a line about each for
 * the person choosing, and whether it fills this module's blank (`starts`, protocol 2.148.0). Pure, so
 * the page reads the same list for its empty state (`GetStarted`) that the server declares with each
 * skill's version (`skills.ts`). Each skill's text is `plugin/skills/<name>/SKILL.md`.
 */
export const OFFERED = [
  {
    name: 'quiz-from-chapter',
    summary: 'Writes multiple-choice questions about a chapter, each citing the passage it rests on and testing understanding, not recall.',
    starts: true,
  },
] as const satisfies readonly { name: string; summary: string; starts?: true }[]

/** The list as the page's empty state reads it: a manifest's `declares.skills`, without versions (the server's to say). */
export const PAGE_SKILLS = { declares: { skills: OFFERED.map((one) => ({ ...one, version: 'page' })) } }
