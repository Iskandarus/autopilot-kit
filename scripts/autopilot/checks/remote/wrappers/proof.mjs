// Runs in the container, sent there as text with the command of a run whose provider has no other word of its end: a marked line as the command starts, the command with no AUTOPILOT_PROOF_MARK in its environment, then a marked line with its exit code and its milliseconds.
//   node --input-type=module -e <this text> -- <command> [<argument>...]

import { spawnSync } from 'node:child_process';
import { constants } from 'node:os';

const CONTRACT = 125;
const NOT_STARTED = 127;
const MARK = 'autopilot-entrypoint: ';

const [file, ...args] = process.argv.slice(1);
const mark = process.env.AUTOPILOT_PROOF_MARK ?? '';
delete process.env.AUTOPILOT_PROOF_MARK;

const print = (line) => new Promise((resolve, reject) => {
  process.stdout.write(`autopilot-proof-${mark}:${line}\n`, (error) => (error ? reject(error) : resolve()));
});

function commandCode() {
  const { error, status, signal } = spawnSync(file, args, { stdio: 'inherit' });
  if (!error) return status ?? 128 + constants.signals[signal];
  console.error(`${MARK}the command ${JSON.stringify(file)} could not be started (${error.code})`);
  return NOT_STARTED;
}

async function runProven() {
  if (!file || !/^[0-9a-f]{32}$/.test(mark)) {
    console.error(`${MARK}the proof of the run was not given with a command and a mark`);
    return CONTRACT;
  }
  await print('start');
  const from = performance.now();
  const code = commandCode();
  await print(`end:${code}:${Math.round(performance.now() - from)}`);
  return code;
}

process.exitCode = await runProven();
