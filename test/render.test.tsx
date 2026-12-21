import { journey } from '../behaviour/journey.ts'
import { afterEach, describe, expect, test } from 'bun:test'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

import type { Asked } from '../quiz/types.ts'
import { QuestionCard, QuizView } from '../src/view/quiz.tsx'
import { room } from '../src/view/room.ts'
import { NoEpic } from '../src/view/nowhere.tsx'

afterEach(cleanup)

/*
 * The two boxes every rendering assertion below is made in.
 *
 * `room` is passed explicitly rather than measured, because happy-dom does not
 * lay out: an unmeasured frame is deliberately the roomy one, so a component
 * that read its own size here would silently be tested at one size forever.
 * ROOMY is a container on a large canvas; TIGHT is 220x300, which `dev/sizes.mjs`
 * measures as a box shorter than a single question card.
 */
const ROOMY = room({ width: 900, height: 700 })
const TIGHT = room({ width: 220, height: 300 })

/**
 * The components, rendered for real, asserting on what is in the document.
 *
 * The most important test in this file is the first one, and what it asserts is
 * an ABSENCE: that the correct option is nowhere in the DOM before it has been
 * earned. An absence is only worth asserting if the thing would otherwise be
 * there, so the fixture below is deliberately built the way a careless version
 * of this module would have built it — with the key present in the data — and
 * then the projection that removes it is what the card is actually given.
 */

const KEY = 2
const WHY = 'Because the manifest is the only half a host reads.'

/** A question as the server would send it BEFORE the reader has answered. */
const unanswered: Asked = {
  id: 'a1b2c3d4',
  question: 'What does a module’s manifest settle?',
  options: [
    'What colour the container is painted',
    'Who owns the repository the module lives in',
    'Which tab the page gets, and what the module would like to be allowed to ask',
  ],
  source: {
    label: '1',
    path: 'data/papers/modes-are-modules/chapters/bridge.tex',
    quote: 'The manifest is the smallest half of this program and the only half a host ever reads.',
    status: 'holds',
    at: { from: 1024, to: 1180, line: 31, endLine: 33 },
    count: 1,
  },
  attempts: [],
  /* Null, because the server did not send them. This is the whole mechanism. */
  answer: null,
  why: null,
}

const SOURCE = unanswered.source!

/** The same question after the reader chose wrongly. The key has now been earned. */
const answered: Asked = {
  ...unanswered,
  id: 'e5f6a7b8',
  attempts: [{ chose: 0, right: false, at: '2026-08-30T10:01:00.000Z' }],
  answer: KEY,
  why: WHY,
}

describe('the answer is not in the page before it is asked for', () => {
  test('nothing in the rendered document names the correct option as correct', () => {
    const { container } = render(<QuestionCard question={unanswered} onAnswer={() => {}} onPoint={() => {}} pointed={false} busy={false} room={ROOMY} />)

    /* Every option is drawn — the reader can read all three. */
    for (const option of unanswered.options) expect(screen.getByText(option)).toBeTruthy()

    /* And nothing distinguishes the right one. `data-correct` is the attribute
       the component adds once a key has arrived, and it is not here. */
    expect(container.querySelectorAll('[data-correct]')).toHaveLength(0)
    expect(container.querySelector('[data-question="a1b2c3d4"]')?.getAttribute('data-answered')).toBe('no')

    /* The explanation is nowhere in the document, under any element. */
    expect(container.innerHTML).not.toContain('only half a host reads')

    /* And the classes on the three options are identical, so there is no
       styling channel giving it away either. A test that only checked
       attributes would pass on a version that coloured the right one green. */
    const buttons = [...container.querySelectorAll('button[data-slot="button"]')]
    expect(buttons).toHaveLength(3)
    const classes = new Set(buttons.map((button) => button.className))
    expect(classes.size).toBe(1)
  })

  test('the key is not recoverable from the markup by any string search', () => {
    /* The blunt version of the same assertion, and the one that would catch a
       key smuggled into a `key=`, a `value=`, an `aria-` attribute or a comment.
       The whole document, as a string, and the index 2 must not appear as an
       answer anywhere. */
    const { container } = render(<QuestionCard question={unanswered} onAnswer={() => {}} onPoint={() => {}} pointed={false} busy={false} room={ROOMY} />)
    /* `data-answered="no"` is the one place the word appears, and it says the
       opposite of a leak — it is how the card reports that nothing has been
       earned. Removed before the search so that the search can be absolute. */
    const html = container.innerHTML.replace(/ data-answered="no"/g, '')
    expect(html).not.toMatch(/answer/i)
    expect(html).not.toMatch(/correct/i)
    expect(html).not.toContain(WHY)
  })

  test('once answered, the key is shown — being coy afterwards would be useless', () => {
    const { container } = render(<QuestionCard question={answered} onAnswer={() => {}} onPoint={() => {}} pointed={false} busy={false} room={ROOMY} />)
    const correct = container.querySelectorAll('[data-correct="true"]')
    expect(correct).toHaveLength(1)
    expect(correct[0]?.textContent).toBe(answered.options[KEY])
    expect(container.querySelector('[data-chose="true"]')?.textContent).toBe(answered.options[0])
    expect(screen.getByText(WHY)).toBeTruthy()
    expect(screen.getByText('wrong')).toBeTruthy()
  })

  test('an answered question cannot be answered again without a retake', () => {
    render(<QuestionCard question={answered} onAnswer={() => {}} onPoint={() => {}} pointed={false} busy={false} room={ROOMY} />)
    for (const button of screen.getAllByRole('button')) {
      if (button.textContent && answered.options.includes(button.textContent)) {
        expect((button as HTMLButtonElement).disabled).toBe(true)
      }
    }
  })
})

describe('the source', () => {
  test('is named on the card, and its passage is NOT drawn there: it is a line in the file and a press away in the paper', () => {
    const { container } = render(
      <QuestionCard question={unanswered} onAnswer={() => {}} onPoint={() => {}} pointed={false} busy={false} room={ROOMY} />,
    )
    expect(screen.getByText(SOURCE.path)).toBeTruthy()
    expect(container.textContent).not.toContain(SOURCE.quote)
    expect(container.querySelector('details, blockquote, [role="dialog"]')).toBeNull()
    /* Where it is and what it says are one hover away, the way a slide's marker says them. */
    const title = container.querySelector('[data-passage]')?.getAttribute('title')
    expect(title).toContain(`${SOURCE.path}, lines 31–33`)
    expect(title).toContain(SOURCE.quote)
  })
})

/**
 * The press that points the canvas, and everything that must not be it.
 *
 * `dev/pointing.mjs` counts what actually leaves the frame, from where a host
 * sits, and it is the only thing that can settle the bound `passage:set` was
 * declared under. These are the assertions that can be made without a browser:
 * which ELEMENT is wired to it, and that the other controls on a card — of which
 * there are between three and ten — are not.
 */
describe('what points the canvas at a passage', () => {
  test('the card names the document it came from, so there is a reason to press it', () => {
    /* It used to read "the passage this is about" on every card, which is a
       description of a mechanism rather than a fact about this question. */
    const { container } = render(
      <QuestionCard question={unanswered} onAnswer={() => {}} onPoint={() => {}} pointed={false} busy={false} room={TIGHT} />,
    )
    const control = container.querySelector('[data-passage]')
    expect(control?.textContent).toBe('bridge.tex')
    expect(control?.getAttribute('data-source')).toBe(SOURCE.path)
    /* And the whole path is one hover away at the size that shortened it. */
    expect(control?.getAttribute('title')).toContain(SOURCE.path)
  })

  test('the whole path where there is width for it', () => {
    const { container } = render(
      <QuestionCard question={unanswered} onAnswer={() => {}} onPoint={() => {}} pointed={false} busy={false} room={ROOMY} />,
    )
    expect(container.querySelector('[data-passage]')?.textContent).toBe(SOURCE.path)
  })

  test('pressing the source points, once', () => {
    let pointed = 0
    const { container } = render(
      <QuestionCard question={unanswered} onAnswer={() => {}} onPoint={() => (pointed += 1)} pointed={false} busy={false} room={TIGHT} />,
    )
    fireEvent.click(container.querySelector('[data-passage="button"]')!)
    expect(pointed).toBe(1)
  })

  test('choosing an answer points at nothing, which is the failure this design is against', () => {
    /*
     * The notes module makes a whole row pressable and excludes the controls
     * inside it. That shape cannot be borrowed here: this card is almost
     * entirely controls, so a pressable card would put "move every container on
     * the canvas" one mis-aimed pixel from "choose this option". They are
     * different elements here, and this is the assertion that says so.
     */
    let pointed = 0
    let chose = -1
    const { container } = render(
      <QuestionCard
        question={unanswered}
        onAnswer={(index) => (chose = index)}
        onPoint={() => (pointed += 1)}
        pointed={false}
        busy={false}
        room={TIGHT}
      />,
    )
    for (const option of container.querySelectorAll('button[data-slot="button"]')) fireEvent.click(option)
    expect(chose).toBeGreaterThanOrEqual(0)
    expect(pointed).toBe(0)
  })

  test('the source is a press at every size, and each press points once', () => {
    for (const room of [ROOMY, TIGHT]) {
      let pointed = 0
      const { container, unmount } = render(
        <QuestionCard question={unanswered} onAnswer={() => {}} onPoint={() => (pointed += 1)} pointed={false} busy={false} room={room} />,
      )
      fireEvent.click(container.querySelector('[data-passage="button"]')!)
      fireEvent.click(container.querySelector('[data-passage="button"]')!)
      expect(pointed).toBe(2)
      unmount()
    }
  })

  test('the card the canvas is pointed at is marked, and says so without relying on colour', () => {
    /* Without a mark the only evidence a press did anything is in another
       container — and if that container is not on the canvas there is no evidence
       anywhere, and the press reads as broken. */
    const { container } = render(
      <QuestionCard question={unanswered} onAnswer={() => {}} onPoint={() => {}} pointed busy={false} room={ROOMY} />,
    )
    const card = container.querySelector('[data-question]')
    expect(card?.getAttribute('data-pointed')).toBe('yes')
    expect(card?.getAttribute('aria-current')).toBe('location')
    expect(container.querySelector('[data-passage]')?.className).toContain('font-medium')
  })

  test('an unpointed card claims nothing', () => {
    const { container } = render(
      <QuestionCard question={unanswered} onAnswer={() => {}} onPoint={() => {}} pointed={false} busy={false} room={ROOMY} />,
    )
    const card = container.querySelector('[data-question]')
    expect(card?.getAttribute('data-pointed')).toBe('no')
    expect(card?.getAttribute('aria-current')).toBeNull()
  })
})

describe('the quiz', () => {
  test('an epic with nothing in it says so rather than showing an empty list', () => {
    render(
      <QuizView epic="modes-are-modules" questions={[]} onAnswer={() => {}} onPoint={() => {}} pointed={null} onRetake={() => {}} trouble={null} busy={false} room={ROOMY} />,
    )
    expect(screen.getByText(/Nothing has been asked about this paper yet/)).toBeTruthy()
  })

  test('no blank module: the empty epic says the skill that fills it, spelled as the kehikko’s agent runs one', () => {
    const { container } = render(
      <QuizView
        epic="e"
        questions={[]}
        onAnswer={() => {}}
        onPoint={() => {}}
        pointed={null}
        onRetake={() => {}}
        trouble={null}
        busy={false}
        room={ROOMY}
        onEdit={() => {}}
        agent={{ name: 'Pal', skillPrefix: '$' }}
      />,
    )
    expect(container.querySelector('[data-skill="quiz-from-chapter"] [data-command]')?.textContent).toBe('$quiz-from-chapter')
    /* The sentence draws each command as a key chip, so it is read whole off its element. */
    expect(container.querySelector('[data-how]')?.textContent).toBe('Type $quiz-from-chapter in Pal.')
    expect(screen.getByRole('button', { name: 'Copy $quiz-from-chapter' })).toBeTruthy()
    /* The manual way stays beside it. */
    expect(container.querySelector('[data-edit="empty"]')).toBeTruthy()
    /* This module calls no services, so there is no "Ask the agent". */
    expect(container.querySelector('[data-ask]')).toBeNull()
  })

  test('the score says all three numbers rather than a percentage', () => {
    render(
      <QuizView
        epic="modes-are-modules"
        questions={[answered, unanswered]}
        onAnswer={() => {}}
        onPoint={() => {}}
        pointed={null}
        onRetake={() => {}}
        trouble={null}
        busy={false}
        room={ROOMY}
      />,
    )
    expect(screen.getByText('2 asked · 1 answered · 0 right')).toBeTruthy()
  })

  test('the way to ask them again appears only once something has been answered', () => {
    const { rerender } = render(
      <QuizView epic="e" questions={[unanswered]} onAnswer={() => {}} onPoint={() => {}} pointed={null} onRetake={() => {}} trouble={null} busy={false} room={ROOMY} />,
    )
    expect(screen.queryByText('Ask these again')).toBeNull()
    rerender(
      <QuizView epic="e" questions={[answered]} onAnswer={() => {}} onPoint={() => {}} pointed={null} onRetake={() => {}} trouble={null} busy={false} room={ROOMY} />,
    )
    expect(screen.getByText('Ask these again')).toBeTruthy()
  })
})

describe('the screens that are not errors', () => {
  test('no epic open is a real screen, and it points somewhere', () => {
    render(
      <NoEpic
        project="kehikko"
        standings={[{ epic: 'modes-are-modules', questions: 4, answered: 2, right: 1 }]}
      />,
    )
    expect(screen.getByText('No paper is open')).toBeTruthy()
    expect(screen.getByText('modes-are-modules')).toBeTruthy()
    expect(screen.getByText('2/4 answered')).toBeTruthy()
  })

  test('no epic and no questions says both things', () => {
    const { container } = render(<NoEpic project={null} standings={[]} />)
    expect(screen.getByText('No paper is open')).toBeTruthy()
    expect(screen.getByText(/No questions have been written in this project yet/)).toBeTruthy()
    /* Without the agent's spelling, both. */
    expect(container.querySelector('[data-how]')?.textContent).toBe('Type /quiz-from-chapter (or $quiz-from-chapter) in your agent.')
  })

  /* The screen for no project at all — hosted without a folder, or nothing framing the page — is
     the protocol's shared cover now, and is asserted where the whole page is rendered: test/cover.test.tsx. */
})

describe('the layout at 220 pixels', () => {
  test('no component sets whitespace-nowrap on the long strings', () => {
    /*
     * The trap: shadcn ships `whitespace-nowrap` in the base of both Badge and
     * Button, and `white-space: nowrap` makes an element's MIN-CONTENT WIDTH the
     * full width of its text. Everything in this module is a long string — a
     * question, an option, a quoted passage, a document path — and one of them
     * inside a nowrap element sets a floor under the whole container. Measured at
     * 1187px in a 220px container in another module here.
     *
     * happy-dom does not lay out, so the geometry cannot be measured; what CAN
     * be asserted is that no element carrying one of those strings also carries
     * the class. That is the cause rather than the symptom, and the browser
     * probe measures the symptom.
     */
    const { container } = render(
      <QuizView
        epic="modes-are-modules"
        questions={[answered, unanswered]}
        onAnswer={() => {}}
        onPoint={() => {}}
        pointed={null}
        onRetake={() => {}}
        trouble={null}
        busy={false}
        room={ROOMY}
      />,
    )
    const long = [
      unanswered.question,
      ...unanswered.options,
      SOURCE.path,
      SOURCE.quote,
      WHY,
    ]
    for (const element of container.querySelectorAll('*')) {
      const text = element.textContent ?? ''
      if (!long.some((string) => text.includes(string))) continue
      if (element.className.includes('whitespace-nowrap')) {
        throw new Error(`whitespace-nowrap on an element containing a long string: ${element.className}`)
      }
    }
  })

  test('the short verdict marks DO opt back in, since they are one word', () => {
    const { container } = render(<QuestionCard question={answered} onAnswer={() => {}} onPoint={() => {}} pointed={false} busy={false} room={ROOMY} />)
    const mark = [...container.querySelectorAll('[data-slot="badge"]')].find((b) => b.textContent === 'wrong')
    expect(mark?.className).toContain('whitespace-nowrap')
    expect(mark?.className).toContain('shrink-0')
  })
})

describe('what folds away when the box is short', () => {
  /*
   * The decision itself is `room()` and is asserted in `room.test.ts`. What is
   * asserted here is that the components OBEY it — and, more to the point, that
   * everything folded is still reachable. A fold that loses a fact is not a
   * smaller card, it is a card missing a fact.
   */

  test('an UNanswered card never folds an option — the options ARE the question', () => {
    const { container } = render(
      <QuestionCard question={unanswered} onAnswer={() => {}} onPoint={() => {}} pointed={false} busy={false} room={TIGHT} />,
    )
    expect(container.querySelectorAll('button[data-slot="button"]')).toHaveLength(3)
    expect(container.querySelector('[data-unfold="options"]')).toBeNull()
  })

  journey('UC-LEARNING-8',
    ["Given an answered card hides an unused option", async () => {
      const { container } = render(
        <QuestionCard question={answered} onAnswer={() => {}} onPoint={() => {}} pointed={false} busy={false} room={TIGHT} />,
      )
      /* Three options, one chosen and one correct, so exactly one is spare. */
      expect(container.querySelectorAll('button[data-slot="button"]')).toHaveLength(2)
      expect(container.textContent).not.toContain(answered.options[1])

      return container
    }],
    ["When I expand the passed over option", async (container) => {
      fireEvent.click(screen.getByText('the option you passed over'))
      return container
    }],
    ["Then all three options are visible", async (container) => {
      expect(container.querySelectorAll('button[data-slot="button"]')).toHaveLength(3)
      expect(screen.getByText(answered.options[1] as string)).toBeTruthy()
    }],
  )

  test('folding never hides the verdict or the key — those are what was earned', () => {
    const { container } = render(
      <QuestionCard question={answered} onAnswer={() => {}} onPoint={() => {}} pointed={false} busy={false} room={TIGHT} />,
    )
    expect(container.querySelectorAll('[data-correct="true"]')).toHaveLength(1)
    expect(container.querySelector('[data-chose="true"]')).toBeTruthy()
    expect(screen.getByText('wrong')).toBeTruthy()
    expect(screen.getByText(WHY)).toBeTruthy()
  })

  test('the note under “Ask these again” becomes the button’s title rather than three lines', () => {
    const { container } = render(
      <QuizView
        epic="e"
        questions={[answered]}
        onAnswer={() => {}}
        onPoint={() => {}}
        pointed={null}
        onRetake={() => {}}
        trouble={null}
        busy={false}
        room={TIGHT}
      />,
    )
    expect(container.textContent).not.toContain('out of reach rather than merely out of sight')
    expect(screen.getByText('Ask these again').getAttribute('title')).toContain(
      'out of reach rather than merely out of sight',
    )
  })

  test('a card is a snap point at every size — the scroller is what decides whether it snaps', () => {
    /*
     * `scroll-snap-align` on an element inside a scroller with no
     * `scroll-snap-type` does nothing at all, so it costs nothing to leave on.
     * Putting it here rather than switching it means one attribute changes when
     * the box gets short — the one on `<html>` — instead of twelve.
     */
    for (const where of [ROOMY, TIGHT]) {
      const { container } = render(
        <QuestionCard question={unanswered} onAnswer={() => {}} onPoint={() => {}} pointed={false} busy={false} room={where} />,
      )
      expect(container.querySelector('[data-question]')?.className).toContain('snap-start')
      cleanup()
    }
  })

  test('the key is still not in the DOM of an unanswered card in a tight box', () => {
    /* Folding is exactly the kind of change that could smuggle the key in as a
       count of what was hidden. It does not: the leak assertion again, at
       220×300, where the component takes a different branch. */
    const { container } = render(
      <QuestionCard question={unanswered} onAnswer={() => {}} onPoint={() => {}} pointed={false} busy={false} room={TIGHT} />,
    )
    const html = container.innerHTML.replace(/ data-answered="no"/g, '')
    expect(html).not.toMatch(/answer/i)
    expect(html).not.toMatch(/correct/i)
    expect(html).not.toContain(WHY)
  })
})

/* ------------------------------------------------------------------------- *
 * The question above a part: whole, or absent.
 * ------------------------------------------------------------------------- */

/**
 * The owner's complaint, as an assertion about the DOM.
 *
 * How many lines there is room for is `headerOf()` in `view/room.ts` and is
 * asserted in `room.test.ts`. What is asserted here is that the component obeys
 * it, and that there is no clamp left for a fragment to hide behind — happy-dom
 * does not lay out, so a truncation would be invisible to every other test in
 * this file.
 */
describe('the question standing above another part', () => {
  test('is the whole sentence, with nothing clamping it', () => {
    const { container } = render(
      <QuestionCard
        question={unanswered}
        onAnswer={() => {}}
        onPoint={() => {}}
        pointed={false}
        busy={false}
        room={TIGHT}
        rung="part"
        part="options"
        header={2}
      />,
    )
    const text = container.querySelector('[data-question-text]')
    expect(text?.getAttribute('data-question-text')).toBe('header')
    expect(text?.textContent).toBe(unanswered.question)
    /* The fix, stated as an absence. A clamp is how a fragment gets drawn, and
       there is no longer one in the class list to be reached by any input. */
    expect(container.innerHTML).not.toContain('line-clamp')
  })

  test('or is not drawn at all, which is what “no room” looks like', () => {
    /* Half a question is worse than none: the reader would get a fragment AND
       fewer options. The `question` chip is the way to it, and `partsOf()` puts
       one there from the same number that produced this zero. */
    const { container } = render(
      <QuestionCard
        question={unanswered}
        onAnswer={() => {}}
        onPoint={() => {}}
        pointed={false}
        busy={false}
        room={TIGHT}
        rung="part"
        part="options"
        header={0}
      />,
    )
    expect(container.querySelector('[data-question-text]')).toBeNull()
    expect(container.textContent).not.toContain(unanswered.question)
    /* And the screen is still answerable where the reader is standing, which is
       the whole reason the header gave way. */
    expect(container.querySelectorAll('button[data-slot="button"]')).toHaveLength(3)
    expect(container.querySelector('[data-passage]')).toBeTruthy()
  })

  test('the question’s own part shows it whole however little room there was', () => {
    const { container } = render(
      <QuestionCard
        question={unanswered}
        onAnswer={() => {}}
        onPoint={() => {}}
        pointed={false}
        busy={false}
        room={TIGHT}
        rung="part"
        part="question"
        header={0}
      />,
    )
    expect(container.querySelector('[data-question-text]')?.getAttribute('data-question-text')).toBe('whole')
    expect(container.textContent).toContain(unanswered.question)
  })
})

/* ------------------------------------------------------------------------- *
 * The verdict and the explanation, which are no longer the same part.
 * ------------------------------------------------------------------------- */

/**
 * "The 'wrong' explanation should I think be a fourth item alongside question,
 * options (and result), and passage — it should not be stuffed there with the
 * question and result on the same page."
 *
 * Which parts a card offers is `partsOf()` and is asserted in `room.test.ts`.
 * What is asserted here is where the two halves are actually drawn, because the
 * whole point of the change is that they are drawn in two different places.
 */
describe('what answering earns, and where it is drawn', () => {
  const at = (part: 'options' | 'why' | 'question') => {
    const { container } = render(
      <QuestionCard
        question={answered}
        onAnswer={() => {}}
        onPoint={() => {}}
        pointed={false}
        busy={false}
        room={TIGHT}
        rung="part"
        part={part}
        header={2}
      />,
    )
    return container
  }

  test('the verdict is on the options, beside the button that was pressed', () => {
    /* Knowing you were wrong belongs next to what you chose. A chip leading to a
       judgement of a press made on another screen tells a reader what they
       already did. */
    const container = at('options')
    expect(container.querySelector('[data-slot="badge"]')?.textContent).toBe('wrong')
    expect(container.querySelector('[data-chose="true"]')).toBeTruthy()
    expect(container.querySelectorAll('[data-correct="true"]')).toHaveLength(1)
  })

  test('and the explanation is not, because it is a part of its own now', () => {
    expect(at('options').textContent).not.toContain(WHY)
    cleanup()
    expect(at('question').textContent).not.toContain(WHY)
  })

  test('the explanation’s own part holds it, and nothing else it is not about', () => {
    const container = at('why')
    expect(container.querySelector('[data-why="shown"]')?.textContent).toBe(WHY)
    /* Not the options and not the verdict: this part exists so that prose is
       sized by nothing but itself. */
    expect(container.querySelectorAll('button[data-slot="button"]')).toHaveLength(0)
    expect(container.querySelector('[data-slot="badge"]')).toBeNull()
    /* And the question still stands above it, for the same reason it stands
       above the options: an explanation of a question you cannot see is prose
       about nothing. */
    expect(container.querySelector('[data-question-text]')?.textContent).toBe(answered.question)
  })

  test('a whole card still reads verdict then explanation, top to bottom', () => {
    /* There are no parts at `list` or `one`, so nothing here is split and nothing
       is one press away. The change is about a box too small to hold the card. */
    const { container } = render(
      <QuestionCard question={answered} onAnswer={() => {}} onPoint={() => {}} pointed={false} busy={false} room={ROOMY} />,
    )
    expect(container.querySelector('[data-slot="badge"]')?.textContent).toBe('wrong')
    expect(container.querySelector('[data-why="shown"]')?.textContent).toBe(WHY)
  })
})

/* ------------------------------------------------------------------------- *
 * A narrowed pane says nothing; an empty one says why, once.
 * ------------------------------------------------------------------------- */

/**
 * The questions on screen are the message. Nothing is drawn about the ones a
 * scope, the aim or the picked parts left out — that line cost a row — except
 * where there would otherwise be nothing on screen at all.
 */
describe('what a narrowed pane says', () => {
  const WHY_EMPTY = 'journeys is picked out and shows no document, so there is nothing here for a question to be about.'

  const view = (questions: Asked[], empty: string | null) => (
    <QuizView
      epic="modes-are-modules"
      questions={questions}
      empty={empty}
      onAnswer={() => {}}
      onPoint={() => {}}
      pointed={null}
      onRetake={() => {}}
      trouble={null}
      busy={false}
      room={ROOMY}
    />
  )

  test('with questions to show: no line about what is elsewhere, whatever it is handed', () => {
    const { container } = render(view([unanswered], WHY_EMPTY))
    expect(container.querySelector('[data-empty-note]')).toBeNull()
    expect(container.textContent).not.toContain('picked out')
    expect(container.textContent).not.toMatch(/elsewhere|outside|more question/)
  })

  test('an emptied pane is told apart from a paper nobody has written questions about, in one sentence', () => {
    /*
     * Two empty screens, and confusing them sends a reader looking for questions
     * that are sitting right there. One is a fact about the paper and asks for an
     * agent; the other is a fact about a press and is undone by another press.
     */
    const { container: narrowed } = render(view([], WHY_EMPTY))
    const notes = narrowed.querySelectorAll('[data-empty-note]')
    expect(notes).toHaveLength(1)
    expect(notes[0]!.textContent).toBe(WHY_EMPTY)
    /* And it is the only paragraph there: no second line. */
    expect(narrowed.querySelectorAll('p')).toHaveLength(1)
    expect(narrowed.textContent).not.toContain('Nothing has been asked about this paper yet')
    cleanup()

    const { container: bare } = render(view([], null))
    expect(bare.querySelector('[data-empty-note]')).toBeNull()
    expect(bare.textContent).toContain('Nothing has been asked about this paper yet')
  })
})

describe('a question whose source cannot be found', () => {
  /* Its file moved, or the paper was edited under it, or it names no source.
     The card used to draw the same press as every other — a press that pointed
     the canvas at nothing, with nothing on screen saying why nothing reacted. */
  const missing: Asked = { ...unanswered, id: 'e5f6a7b8', source: { ...SOURCE, status: 'unreadable', at: null, count: 0 } }
  const adrift: Asked = { ...unanswered, id: 'e5f6a7b9', source: { ...SOURCE, status: 'adrift', at: null, count: 0 } }

  test('says so on the card, in words, and pressing it points at nothing — at every rung', () => {
    for (const [question, said, why] of [
      [missing, 'not in this project', 'cannot be read inside this project'],
      [adrift, 'the paper changed', 'no longer has these words'],
    ] as const) {
      for (const [room, extra] of [
        [TIGHT, {}],
        [ROOMY, {}],
        [TIGHT, { rung: 'part' as const, part: 'options' as const, header: 2 }],
      ] as const) {
        let pointed = 0
        const { container } = render(
          <QuestionCard question={question} onAnswer={() => {}} onPoint={() => (pointed += 1)} pointed={false} busy={false} room={room} {...extra} />,
        )
        const control = container.querySelector('[data-passage]')
        expect(control?.getAttribute('data-passage')).toBe('missing')
        expect(control?.getAttribute('data-status')).toBe(question.source!.status)
        expect(control?.textContent).toContain(said)
        expect(control?.getAttribute('title')).toContain(why)
        /* The path is still a fact about the question, and still on the element. */
        expect(control?.getAttribute('data-source')).toBe(SOURCE.path)
        fireEvent.click(control!)
        expect(pointed).toBe(0)
        cleanup()
      }
    }
  })

  test('a question that names no source says that, and is not a press either', () => {
    const { container } = render(
      <QuestionCard question={{ ...unanswered, source: null }} onAnswer={() => {}} onPoint={() => {}} pointed={false} busy={false} room={ROOMY} />,
    )
    const control = container.querySelector('[data-passage]')
    expect(control?.tagName).toBe('SPAN')
    expect(control?.textContent).toBe('no source')
    expect(control?.getAttribute('title')).toContain('names no source')
  })

  test('words found more than once still point — at the first — and say so', () => {
    let pointed = 0
    const twice: Asked = { ...unanswered, source: { ...SOURCE, status: 'ambiguous', count: 3 } }
    const { container } = render(
      <QuestionCard question={twice} onAnswer={() => {}} onPoint={() => (pointed += 1)} pointed={false} busy={false} room={ROOMY} />,
    )
    const control = container.querySelector('[data-passage="button"]')!
    expect(control.textContent).toContain('quoted more than once')
    expect(control.getAttribute('title')).toContain('occur 3 times')
    fireEvent.click(control)
    expect(pointed).toBe(1)
  })

  test('is still listed, still answerable, and never hidden', () => {
    const { container } = render(
      <QuizView
        epic="modes-are-modules"
        questions={[missing]}
        onAnswer={() => {}}
        onPoint={() => {}}
        pointed={null}
        onRetake={() => {}}
        trouble={null}
        busy={false}
        room={ROOMY}
      />,
    )
    expect(container.querySelector('[data-question="e5f6a7b8"]')).toBeTruthy()
    expect(container.querySelectorAll('button[data-slot="button"]').length).toBeGreaterThan(0)
  })
})

describe('the row of controls at the paged rungs', () => {
  test('holds the pager, the pieces and the presses, and no line about what is not shown', () => {
    const { container } = render(
      <QuizView
        epic="modes-are-modules"
        questions={[unanswered]}
        empty="No question is in the picked part."
        onAnswer={() => {}}
        onPoint={() => {}}
        pointed={null}
        onRetake={() => {}}
        trouble={null}
        busy={false}
        room={TIGHT}
        ladder={{ rung: 'part', available: 200, heights: [200], snap: false, header: 0 }}
        parts={['question', 'options']}
        part="options"
      />,
    )
    const row = container.querySelector('[data-controls]')
    expect(row).toBeTruthy()
    expect(row!.querySelectorAll('span[title]')).toHaveLength(0)
    expect(container.textContent).not.toMatch(/elsewhere|outside|picked parts/)
  })
})

describe('with a host that draws the footer', () => {
  const answered: Asked = { ...unanswered, attempts: [{ chose: KEY, right: true, at: '2026-11-04T00:00:00Z' }] }
  const draw = (rung: 'part' | 'list', footed: boolean) =>
    render(
      <QuizView
        epic="modes-are-modules"
        file=".kehikot/learning/modes-are-modules.md"
        onEdit={() => {}}
        questions={[answered, { ...unanswered, id: 'e5f6a7b8' }]}
        onAnswer={() => {}}
        onPoint={() => {}}
        pointed={null}
        onRetake={() => {}}
        trouble="The answer was not recorded."
        busy={false}
        room={rung === 'part' ? TIGHT : ROOMY}
        ladder={rung === 'part' ? { rung: 'part', available: 200, heights: [200, 200], snap: false, header: 0 } : undefined}
        parts={['question', 'options']}
        part="options"
        footed={footed}
      />,
    )

  test('the paged rungs draw no row: the counter, the score and the trouble are the footer’s, the rest the header’s', () => {
    const { container } = draw('part', true)
    expect(container.querySelector('[data-controls]')).toBeNull()
    expect(container.textContent).not.toContain('1 / 2')
    expect(container.textContent).not.toContain('The answer was not recorded.')
    expect(container.textContent).not.toContain('Ask again')
    cleanup()
    const before = draw('part', false).container
    expect(before.querySelector('[data-controls]')?.textContent).toContain('1 / 2')
    expect(before.textContent).toContain('The answer was not recorded.')
  })

  test('the list keeps the paper’s name and draws no score, no retake and no Edit line', () => {
    const { container } = draw('list', true)
    expect(container.textContent).toContain('modes-are-modules')
    expect(container.textContent).not.toContain('2 asked')
    expect(container.textContent).not.toContain('Ask these again')
    expect(container.querySelector('[data-file="quiz"]')).toBeNull()
    cleanup()
    const before = draw('list', false).container
    expect(before.textContent).toContain('2 asked · 1 answered · 1 right')
    expect(before.textContent).toContain('Ask these again')
  })
})

journey('UC-LEARNING-24',
  ["Given an unanswered card with a source", async () => {
    const actions: string[] = []
    const { container } = render(<QuestionCard question={unanswered} onAnswer={() => actions.push('answer')} onPoint={() => actions.push('point')} pointed={false} busy={false} room={ROOMY} />)
    return { actions, container }
  }],
  ["When I press the passage then an option", async ({ actions, container }) => {
    fireEvent.click(container.querySelector('[data-passage="button"]')!)
    expect(actions).toEqual(['point'])
    fireEvent.click(screen.getByText(unanswered.options[0]!))
    return actions
  }],
  ["Then the option only submits an answer", async (actions) => {
    expect(actions).toEqual(['point', 'answer'])
  }],
)
