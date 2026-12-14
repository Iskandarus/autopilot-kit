// The owner's events on one task in the sandbox: the service, the fake GitHub and the state file, the Lead's begin of the task, and a step of next that is cut at one call to the service.

import { mainFolder, worktreeFolder } from '../../support/sandbox.mjs';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { steps } from '../../../skill.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { fakeService } from '../../support/fake-service.mjs';

export const ISSUE = 7012;
export const CLOSING = 7205;
export const PARTIAL = 7206;
export const MERGED = { ok: true, sha: 'abc1234', refusal: null, reason: null };
export const NOTE = 'Take the short rows first.';
export const ACK_FAILED = 'POST /api/events/1/ack answered 500: The ack failed in the test.';

const BRANCH = 'core/pause-upload';
const OWNER_LISTS = ['notes', 'merged', 'notMerged', 'answered', 'skipped'];

export async function ownerWorld() {
  const journal = [];
  const service = await fakeService({ journal, rows: [{ issue: ISSUE, title: 'Pause an upload', status: 'owner' }] });
  const github = fakeGitHub({
    journal,
    issues: { [ISSUE]: { state: 'OPEN', labels: [], title: 'Pause an upload' } },
    board: { [ISSUE]: 'Waiting for owner' },
    pulls: { [CLOSING]: { branch: BRANCH, closes: [ISSUE] }, [PARTIAL]: { branch: BRANCH, closes: [] } },
  });
  const context = { ...mainFolder(), service: service.client() };
  worktreeFolder(context.root, BRANCH);
  const file = join(context.stateDir, 'service.json');
  return {
    journal,
    service,
    github,
    context,
    file,
    state: () => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}),
    acks: () => service.state.requests.filter((request) => request.endsWith('/ack')),
    card: () => [github.board.get(ISSUE), service.state.rows.find(({ issue }) => issue === ISSUE)?.status],
    beginTask: () => steps.status(context, [String(ISSUE), 'progress']),
  };
}

/** The lists of the owner in an answer of next that hold something. */
export const listedIn = (answer) => Object.fromEntries(OWNER_LISTS.filter((name) => answer[name].length > 0).map((name) => [name, answer[name]]));

/** Runs `next` up to the `call` of the service client, which is never answered, and leaves the step there. */
export async function cutNextAt(context, call) {
  await new Promise((resolve, reject) => {
    const hanging = () => {
      resolve();
      return new Promise(() => {});
    };
    steps.next({ ...context, service: { ...context.service, [call]: hanging } }).then(() => reject(new Error(`next ended before it called ${call}`)), reject);
  });
}
