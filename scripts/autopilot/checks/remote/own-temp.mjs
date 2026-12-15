// Runs in the container, sent there as text with the command of a check with `ownTemp`: an empty temp folder for the command, and a failure when it leaves anything in it.

import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync } from 'node:fs';
import { constants, tmpdir } from 'node:os';
import { resolve } from 'node:path';

const [file, ...args] = process.argv.slice(1);

function makeTemp() {
  const temp = mkdtempSync(resolve(tmpdir(), 'autopilot-temp-'));
  for (const name of ['TEMP', 'TMP', 'TMPDIR']) process.env[name] = temp;
  return temp;
}

function faultOf(temp) {
  try {
    const left = readdirSync(temp).sort();
    return left.length > 0 ? `left in its temp folder: ${left.join(', ')}` : null;
  } catch ({ code }) {
    return `its temp folder could not be read (${code})`;
  }
}

function runInTemp() {
  let temp;
  try {
    temp = makeTemp();
  } catch ({ code }) {
    return [125, `autopilot-entrypoint: the temp folder of the check could not be made (${code})`];
  }
  const { status, signal, error } = spawnSync(file, args, { stdio: 'inherit' });
  if (error) return [127, `autopilot-entrypoint: the command ${JSON.stringify(file)} could not be started (${error.code})`];
  const ended = status ?? 128 + constants.signals[signal];
  const fault = faultOf(temp);
  return fault ? [ended || 1, `\nautopilot: the command ended with ${ended}, and ${fault}`] : [ended];
}

const [code, line] = runInTemp();
if (line) console.error(line);
process.exitCode = code;
