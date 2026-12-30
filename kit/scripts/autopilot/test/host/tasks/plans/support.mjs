// The step host-tasks over the project of the plan marks of next, at a clock the test sets, with what one ask read and wrote.

import { PRESSED_AT, planWorld } from '../../../steps/next-plan/support.mjs';
import { writesOf } from '../support.mjs';
import { runStep, withStop } from '../../../../skill.mjs';
import { sandboxConfig, writeConfig } from '../../../config/support.mjs';
import { gitIn } from '../../../owner/merge/step/support.mjs';

export const AGREED = { 500: [501, 502] };
export const THREE = [[501, { parent: 500 }], [601, {}], [621, { parent: 620 }]];
export const planLink = (plan) => ({ link: `https://github.com/owner/repo/issues/${plan}`, state: 'open', plan });
export const waitsForPlan = (issue, plan) => ({ issue, title: `Task ${issue}`, waitsFor: [planLink(plan)] });
export const commentsOf = (parent) => `gh api --method GET repos/{owner}/{repo}/issues/${parent}/comments -F per_page=100 -F page=1`;
export const FORBIDDEN = Array(10).fill('gh: Forbidden (HTTP 403)');
export const notCounted = (issue, why) => `issue ${issue} is not counted as a task that can be taken: ${why}`;

/** The world of `planWorld` with the card of each plan of `proposed` sent, and `ask()`: the `answer` of host-tasks, the gh `reads` it made and what it `wrote`. */
export async function planHost({ proposed = [], ...options }) {
  const world = await planWorld(options);
  for (const plan of proposed) {
    const sent = await world.propose(plan);
    if (!sent.ok) throw new Error(sent.reason);
  }
  const { root, stateDir, client, github } = world;
  const context = { root, stateDir, service: client, clock: { now: () => Date.parse(PRESSED_AT) } };
  async function ask() {
    const [read, wrote] = [github.commands.length, writesOf(world).length];
    const answer = withStop(context, await runStep('host-tasks', context, []));
    return { answer, reads: github.commands.slice(read).filter((line) => line.startsWith('gh ')), wrote: writesOf(world).slice(wrote) };
  }
  return { ...world, ask };
}

/** Takes the section `autoMerge` out of the configuration on origin/main. */
export function dropMergesSection({ root }) {
  writeConfig(root, sandboxConfig());
  gitIn(root, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-am', 'Drop the section');
  gitIn(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
}
