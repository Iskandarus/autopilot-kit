// The states every column in flight reads first: for each two rules that can hold at once, a task both hold for with the answer of the earlier one.

import { hold } from '../../../../../parallel/fields/held-values.mjs';
import { plantQuestion } from '../../support.mjs';
import { ISSUE, LEAD, begun, ended, launched, started, stateOf } from '../support.mjs';

const NO_STATE = '# Autopilot run\n';
const NO_RUN = 'Status: finished\n# Autopilot run\n';
const AT_WORK = '- agent: a1 | core | sonnet';
const ODD = '  - agent: a2 | core';
const WAIT_CORE = ['wait', 'core'];
const WAIT_OWNER = ['wait', 'owner'];
const ISSUE_READ = `gh api repos/{owner}/{repo}/issues/${ISSUE}`;

const asked = ({ context }) => plantQuestion(context, ISSUE);

/** The field Agent taken off the cards by a rewrite whose values on disk are damaged, so next cannot put them back. */
export const agentHeld = ({ context }) => hold(context.root, 'Agent', []);

const secondReadRefused = () => ({ marks: { missing: true }, restFailures: { [ISSUE_READ]: [null, { stderr: 'gh: refused by the test (HTTP 502)' }] } });

/** The pairs over the `events` of a task in the column whose roadmap row holds `row`, each `[what holds, options, action, reason]`. */
export const sharedPairs = (events, row) => [
  ['the board and its issue not readable', { marks: { row }, rowsReadRefusal: 'GraphQL: refused by the test', restFailures: { [ISSUE_READ]: [null, { stderr: 'gh: refused by the test (HTTP 502)' }] } }, LEAD, /^the board is not readable/],
  ['its issue and the run journal not readable', { ...secondReadRefused(), text: NO_STATE }, LEAD, /^the issue is not readable/],
  ['the run journal not readable and the label on-hold', { text: NO_STATE, labels: ['on-hold'] }, LEAD, /^the run journal is not readable/],
  ['no run open and an agent of an older run not ended', { events: [...events, started(18, 'a8')], text: NO_RUN }, LEAD, /^no run journal is open/],
  ['an agent not ended and one whose end is not recorded', { events: [...events, started(18, 'a8')], state: stateOf('- agent: a8 | core | ended', AT_WORK) }, WAIT_CORE, /a1$/],
  ['an end not recorded and a line of another form', { events: [...events, started(18, 'a8')], state: stateOf('- agent: a8 | core | ended', ODD) }, LEAD, /its end is not recorded/],
  ['a line of another form and the label on-hold', { state: stateOf(ODD), labels: ['on-hold'] }, LEAD, /another form/],
  ['the label on-hold and an open question', { labels: ['on-hold'], prepare: asked }, WAIT_OWNER, /label on-hold/],
  ['an open question and a launch that waits', { events: [...events, launched(18)], prepare: asked }, WAIT_OWNER, /question/],
  ['an agent not ended and the label on-hold', { state: stateOf(AT_WORK), labels: ['on-hold'] }, WAIT_CORE, /a1$/],
  ['an agent that ended and the label on-hold', { events: [begun(), started(2), ended(3)], labels: ['on-hold'] }, WAIT_OWNER, /label on-hold/],
];
