// The step host-tasks over the project of the tests of next that waits for another repository, at a clock the test sets, with the writes it made to GitHub and the service.

import { project } from '../../waits/next/support.mjs';
import { runStep, withStop } from '../../../skill.mjs';

export const task = (status, fields = {}) => ({ state: 'OPEN', labels: [], body: '## Goal\n\nSomething.\n', status, ...fields });

export async function hosted(options) {
  const { github, service, context, ...rest } = await project(options);
  const writes = () => [
    ...github.commands.filter((line) => /--method (?!GET)|^gh project item-(?:edit|add)/.test(line)),
    ...github.writeLog,
    ...service.state.requests.filter((line) => !line.startsWith('GET ')),
  ];
  const hostTasks = async (at) => {
    if (at) context.clock = { now: () => Date.parse(at) };
    return withStop(context, await runStep('host-tasks', context, []));
  };
  return { ...rest, github, service, context, writes, hostTasks };
}
