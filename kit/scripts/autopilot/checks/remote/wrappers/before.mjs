// Runs in the container, sent there as text with the command of a check when the project names `remote.before`: each step in order in the root of the tree, then the command in its own folder.
//   node --input-type=module -e <this text> -- <{"root":"<the root from the check's folder>","steps":[[<step>...]...]}> <command> [<argument>...]

import { spawnSync } from 'node:child_process';
import { constants } from 'node:os';
import { resolve } from 'node:path';

const BEFORE = 123;
const CONTRACT = 125;
const NOT_STARTED = 127;
const MARK = 'autopilot-entrypoint: ';

const { AUTOPILOT_PROOF_MARK: proofMark, ...stepEnvironment } = process.env;
const [plan, file, ...args] = process.argv.slice(1);

const endedWith = ({ status, signal }) => status ?? 128 + constants.signals[signal];

function readPlan() {
  try {
    const { root, steps } = JSON.parse(plan);
    return typeof root === 'string' && Array.isArray(steps) && steps.every((step) => Array.isArray(step) && step.length > 0) ? { root, steps } : null;
  } catch {
    return null;
  }
}

function stepFault({ root, steps }) {
  for (const [step, ...words] of steps) {
    const ran = spawnSync(step, words, { cwd: resolve(root), env: stepEnvironment, stdio: 'inherit' });
    if (ran.error) return `the step ${JSON.stringify(step)} before the check could not be started (${ran.error.code})`;
    const code = endedWith(ran);
    if (code !== 0) return `the step ${JSON.stringify(step)} before the check ended with ${code}`;
  }
  return null;
}

function runAfterSteps() {
  const read = readPlan();
  if (!read || !file) return [CONTRACT, `${MARK}the steps before the check were not given with a command`];
  const fault = stepFault(read);
  if (fault) return [BEFORE, `${MARK}${fault}`];
  const ran = spawnSync(file, args, { stdio: 'inherit' });
  if (ran.error) return [NOT_STARTED, `${MARK}the command ${JSON.stringify(file)} could not be started (${ran.error.code})`];
  return [endedWith(ran)];
}

const [code, line] = runAfterSteps();
if (line) console.error(line);
process.exitCode = code;
