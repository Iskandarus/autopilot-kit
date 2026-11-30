// The run "R2" of two sessions and the helpers the session figures tests share: sending a session to the fake service and reading a period back from it.

import { main as read } from '../../../../analyze/statistics/read.mjs';
import { connect } from '../../../../service/api.mjs';
import { OPUS, SONNET, at, at3, ready, sessionRun, start, taskJournal } from '../../sessions/support.mjs';
import { sendRun } from '../support.mjs';

const week = (minute, used) => ({ ts: at(minute, 2), event: 'limits', used: { '7d': used }, resets: { '7d': 1761500000 } });
const agent = (id, output, model = SONNET) => ({ id, messages: [{ model, output }] });
const begin = (minute, issue) => at3('begin', minute, { issue, branch: `a/${issue}`, worktree: `w${issue}` });

export const R2_EVENTS = [
  start('S1', 0), week(1, 30), begin(5, 5), ready(5, 20), week(40, 33), at3('handoff', 50, { reason: 'batch', handedOver: 1 }),
  start('S2', 60), week(61, 50), begin(62, 7), ready(7, 70), ready(8, 71), at3('ask', 80, { issue: 7, question: 'Which one?' }), week(90, 60), at3('handoff', 100, { reason: 'batch', handedOver: 2 }),
];

/** The run R2; `a8Model` changes the model of agent a8 and `leadOfS2` keeps or drops the Lead transcript of S2. */
export function r2({ a8Model = SONNET, leadOfS2 = true } = {}) {
  const sessions = [
    { id: 'S1', lead: [{ model: OPUS, output: 0 }], agents: [agent('a5', 9000)] },
    { id: 'S2', ...(leadOfS2 ? { lead: [{ model: OPUS, output: 1000 }] } : {}), agents: [agent('a7', 3000), agent('a8', 1000, a8Model)] },
  ];
  const journal = taskJournal([{ issue: 5, agents: ['a5'] }, { issue: 7, agents: ['a7'] }, { issue: 8, agents: ['a8'] }]);
  return sessionRun({ sessions, events: R2_EVENTS, journal });
}

/** Sends one session of a run to the service; answers what the analyzer printed and the body the service was posted last. */
export async function sent(service, run, session, more = []) {
  const printed = await sendRun(service, run, ['--session', session, ...more]);
  return { printed, body: service.state.sessions.at(-1)?.body };
}

export const period = (service, ...args) => read(args, { service: connect({ url: service.url, token: service.token }), commonDir: undefined });

const HANDED = new Set(['7', '8']);
export const R2_TASK_EVENTS = [
  ...R2_EVENTS.filter((event) => !(event.event === 'ready' && HANDED.has(String(event.issue)))),
  ready(7, 70, { pr: 57 }), ready(8, 71, { pr: 58 }), at3('sent_back', 85, { issue: 8 }), at3('merged', 95, { issue: 5, pr: 55 }),
];

/** The run R2 with a pull request on the tasks handed over in S2, a task sent back and one merged; `notices` lists the agents whose notification a session's Lead received. */
export function r2Tasks({ a8Model = SONNET, leadOfS2 = true, notices = { S2: ['a7'] }, events = R2_TASK_EVENTS, sessions } = {}) {
  const own = [
    { id: 'S1', lead: [{ model: OPUS, output: 0 }], notices: notices.S1, agents: [agent('a5', 9000)] },
    { id: 'S2', ...(leadOfS2 ? { lead: [{ model: OPUS, output: 1000 }], notices: notices.S2 } : {}), agents: [agent('a7', 3000), agent('a8', 1000, a8Model)] },
  ];
  const journal = taskJournal([{ issue: 5, agents: ['a5'] }, { issue: 7, agents: ['a7'] }, { issue: 8, agents: ['a8'] }]);
  return sessionRun({ sessions: sessions ?? own, events: [...events].sort((a, b) => a.ts.localeCompare(b.ts)), journal });
}
