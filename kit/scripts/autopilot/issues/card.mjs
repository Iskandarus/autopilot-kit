// The card of an issue on the project board for `issue N --card`, read through REST alone.

import { AGENT_FIELD } from '../parallel/agent.mjs';
import { TEST_ON_FIELD } from '../parallel/fields/test-on.mjs';
import { readRestValues } from '../parallel/card/open.mjs';
import { fieldNamed, readProject } from '../gh-rest/cards.mjs';
import { STATUS_FIELD } from '../parallel/card/graphql.mjs';
import { reasonOf } from './args.mjs';

const NO_PROJECT = 'REST does not show the project of the configuration, neither the user\'s nor the organization\'s.';

/** `{column, agent, testOn}` of the issue's card, null for no card or an archived one, `{ok: false, reason}` when the board cannot be read; `testOn` is left out on a board without that field. */
export function cardOf(root, number) {
  try {
    const project = readProject(root);
    if (!project) return { ok: false, reason: NO_PROJECT };
    const rest = readRestValues(root, project, number, [STATUS_FIELD, AGENT_FIELD, TEST_ON_FIELD]);
    if (!rest || rest.archived) return null;
    const card = { column: rest.values[STATUS_FIELD] ?? '', agent: rest.values[AGENT_FIELD] ?? null };
    if (fieldNamed(project, TEST_ON_FIELD)) card.testOn = rest.values[TEST_ON_FIELD] ?? null;
    return card;
  } catch (error) {
    return { ok: false, reason: reasonOf(error) };
  }
}
