// Why the script of the project could never start with the command of a run behind it on this computer, told before anything starts.

import { quoteForBatch, startPlan } from '../../../../process-tree/start.mjs';

const MOST_ON_WINDOWS = 32766;
const MOST_IN_ONE_WORD = 131071;
const ROOM_FOR_SUPERVISOR = 1024;

/** Why the words of `remote.run` can start nothing with a command behind them in the folder `cwd`, or null: on Windows only a program file takes words of several lines. */
export function startFault([program], command, { cwd, env = process.env, platform = process.platform }) {
  const { refused } = startPlan(program, command, { env, cwd, platform });
  return refused ? `the script could not be started: ${program} is no program file (.exe) found on this computer, and cmd cannot pass the command of a check on` : null;
}

/** Why all the `words` are too long for the one JSON word the supervisor of process-tree/run.mjs gets them in, or null: Windows limits the whole line, the others one word. */
export function lengthFault(words, { platform = process.platform } = {}) {
  const request = JSON.stringify(words);
  const onWindows = platform === 'win32';
  const length = onWindows ? quoteForBatch(request).length : Buffer.byteLength(request);
  const most = (onWindows ? MOST_ON_WINDOWS : MOST_IN_ONE_WORD) - ROOM_FOR_SUPERVISOR;
  return length > most ? `the command of the check takes ${length} characters with its steps, more than the ${most} this computer can start the script with` : null;
}
