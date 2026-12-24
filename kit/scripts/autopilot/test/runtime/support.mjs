// A second runtime for the tests, held in memory: put into the registry for a test and taken out after it; and the session id of the environment, set for a test and put back after it.

import { runtimes } from '../../runtime/registry.mjs';

export const VARIABLE = 'CLAUDE_CODE_SESSION_ID';
export const FAKE = 'fake';
export const FAKE_SESSION = 'F1';
export const FAKE_VARIABLE = 'FAKE_SESSION_ID';
export const NO_LIMITS = 'this runtime does not report plan limits';

const inherited = process.env[VARIABLE];

/** Sets the session id of the environment; undefined takes it out. */
export function sessionIs(id) {
  if (id === undefined) delete process.env[VARIABLE];
  else process.env[VARIABLE] = id;
}

export const restoreSession = () => sessionIs(inherited);

/** Puts the runtime `fake` into the registry and answers the sessions its context was asked for. */
export function addFake({ session = FAKE_SESSION, context = 42, ...reads } = {}) {
  const asked = [];
  runtimes.set(FAKE, {
    sessionVariable: FAKE_VARIABLE,
    sessionId: () => session,
    sessionContext: (mainFolder, id) => {
      asked.push(id);
      return { context };
    },
    lastActivity: () => ({ known: false }),
    planLimits: () => ({ known: false, reason: NO_LIMITS }),
    usage: () => ({ known: false }),
    sessionFiles: () => [],
    ...reads,
  });
  return asked;
}

export const removeFake = () => runtimes.delete(FAKE);
