// The rules of a row in In progress, in their order: the first that answers decides.

import { PUSHED } from '../../../../../push/events.mjs';
import { lastAgent, lastPass, writes, DONE, OUTCOMES } from '../../../../../shift/launch/passes.mjs';
import { roleFor } from '../../body.mjs';
import { author, push, toLead } from '../../names.mjs';
import { spentRounds } from '../shared.mjs';
import { HELD, SENT_BACK, UNREADABLE, afterLast, conflictedSince, endedUnrecorded, noWorktree, torn, unfitWorktree } from './agents.mjs';

const notRecorded = ({ launchOn }) => (launchOn ? null : toLead('flow.launch is off, so whether an agent worked on it is not recorded'));

const PASS_BEGINS = ['begin', 'round'];

const endCall = (issue, id) => `run launch ${issue} --ended ${id} <${OUTCOMES.join('|')}>`;

/** An agent that writes ended by hand, whose start and outcome no event holds. */
function endedByHand(task) {
  const agent = endedUnrecorded(task, writes);
  return agent ? toLead(`how its agent ${agent.id ?? 'of an ended line'} ended is not recorded: ${endCall(task.row.issue, agent.id ?? '<agent id>')}`) : null;
}

/** Work sent back with no begin and no round since, so its card was moved by hand. */
function sentBack({ row, own }) {
  const back = afterLast(own(), PASS_BEGINS).findLast(({ event }) => SENT_BACK.includes(event));
  return back ? toLead(`no begin and no round is recorded after the event ${back.event} of its work: begin ${row.issue} again`) : null;
}

function endedOtherwise({ row, own }) {
  const last = lastAgent(own());
  if (!last || last.outcome === DONE) return null;
  if (last.unplaced) return toLead(`its agent ${last.agent} ended, and whether it began since the last begin or round is not recorded`);
  return toLead(last.outcome ? `its last agent ${last.agent} ended ${last.outcome}` : `how its last agent ${last.agent} ended is not recorded: ${endCall(row.issue, last.agent)}`);
}

/** A push since the last begin or round with no agent recorded since: whose pass it sent is not known. */
function pushedUnrecorded({ own }) {
  if (lastAgent(own()) || !afterLast(own(), PASS_BEGINS).some(({ event }) => event === PUSHED)) return null;
  return toLead('it was pushed since its last begin or round, and no agent that worked on it since is recorded');
}

const isHandedBack = ({ own }) => lastAgent(own()) !== null;

const spent = (task) => (isHandedBack(task) ? null : spentRounds(task));

function noRole(task) {
  if (isHandedBack(task)) return null;
  const { lack } = roleFor(task.issue.body);
  return lack ? toLead(lack) : null;
}

function toAuthor(task) {
  if (isHandedBack(task)) return null;
  const { spent: again } = lastPass(task.root, task.own());
  const round = again ? '; its work was handed back before, so the launch names its round with --round <kind>' : '';
  return author(roleFor(task.issue.body).role, `no agent worked on it since its last begin or round${round}`);
}

const toPush = ({ own }) => push(`its last agent ${lastAgent(own()).agent} handed the work back`);

export const PROGRESS = [
  ...UNREADABLE, noWorktree, ...HELD, torn, notRecorded, endedByHand, conflictedSince(PASS_BEGINS), sentBack, endedOtherwise,
  pushedUnrecorded, spent, noRole, toAuthor, unfitWorktree, toPush,
];
