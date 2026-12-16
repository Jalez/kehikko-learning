/* The shared test preload (protocol 2.104.0): the running app's environment never reaches a test. */
import 'kehikot-module-protocol/testing/setup'

import { GlobalRegistrator } from '@happy-dom/global-registrator'

/**
 * A document, for the tests that render one.
 *
 * Registered globally rather than per-file because half the value of these tests
 * is that they run the real components — the words on screen are the thing being
 * asserted, and a fake renderer would let a component say something different
 * from what it says in a browser.
 */
GlobalRegistrator.register()

/* The host's `is-project` answer, which every door asks before it works on a folder. */
import './host.ts'

/* The page's streams: the module's own stream door, in-process, in front of every test's `fetch` (`test/events.ts`). */
import { serveDoorStreams } from './events.ts'
serveDoorStreams()

/* A blip is not an outage (protocol 2.183.0): the page asks again quietly and says down only after 10 s. These tests
   are about what the page shows once its server IS down, so here it is down at the first failure; the quiet retries
   are the protocol's own to test. */
/* Imported here, after the DOM above is registered: a static import is hoisted above it. */
const { standingRules } = await import('kehikot-module-protocol/client')
standingRules({ retries: [], downAfterMs: 0 })
