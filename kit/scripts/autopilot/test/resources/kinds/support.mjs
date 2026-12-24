// The world of the cases of the record of kinds: the repository of the limit cases with a history of finished runs written under the fake clock, and `kinds` called with its output caught.

import { hostname } from 'node:os';
import { plainFolder } from '../../../heavy/catalogue/folder.mjs';
import { startRun } from '../../../resources/history/runs.mjs';
import { main } from '../../../resources/resources.mjs';
import { fakeClock } from '../../support/clock/fake-clock.mjs';
import { MINUTE, fresh, limitWorld } from '../local-limit/support.mjs';

export const DAY = 24 * 60 * MINUTE;
export const FLUTTER = 'run: flutter test app/test/**';
export const NODE = 'run: node --test kit/a/*';
export { MINUTE };

/** The repository of the limit cases on a fake clock that stands 100 days past its start, with a queue folder. */
export function kindsWorld(options) {
  const made = limitWorld(options);
  const { clock, dir } = fresh();
  clock.wait(100 * DAY);
  return { ...made, clock, dir };
}

/** Writes the finished lines of `runs` in `dir`: each `{ kind, command, ago, result, ms, limitMs, why, cloud, machine, noRoom, repo }`, `ago` ms before the clock now, here unless `cloud`, in the repository at `root` unless `repo` names another. */
export function seed({ dir, root, clock }, runs) {
  for (const { kind, command, ago = 0, result, ms, limitMs, why, cloud = false, machine = cloud ? 'aws/eu-1' : hostname(), noRoom, repo = plainFolder(root) } of runs) {
    const run = startRun(dir, { repo, kind, command, machine, resource: cloud ? 'cloud:aws' : 'cpu' }, { now: () => clock.now() - ago });
    run.finish({ result, ms, limitMs, why, noRoom });
  }
}

/** Calls `resources kinds` with `argv` in `cwd` and answers the exit code, stdout and the lines of stderr. */
export async function kinds(argv, { cwd, dir, clock = fakeClock() }) {
  let stdout = '';
  const err = [];
  const code = await main(['kinds', ...argv], { dir, now: clock.now, cwd, out: (text) => { stdout += `${text}\n`; }, err: (text) => err.push(text) });
  return { code, stdout: stdout.trimEnd(), err };
}

/** The entries `kinds --json` prints. */
export async function entriesOf(options) {
  const { code, stdout, err } = await kinds(['--json'], options);
  if (code !== 0) throw new Error(err.join('\n'));
  return JSON.parse(stdout);
}
