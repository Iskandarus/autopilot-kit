import '../support/temp.mjs';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { runOneAsync } from '../../checks/run.mjs';
import { alive } from '../../process-tree/end.mjs';
import { MINUTE, check, fixedNow, tempFolder } from '../heavy/history/support.mjs';

const folder = tempFolder();
after(() => rmSync(folder, { recursive: true, force: true }));

test('a run the cap ended names what it left in its temp folder in the log', async () => {
  const log = join(folder, 'overrun.log');
  const runner = async (command, args, options) => {
    writeFileSync(join(options.env.TEMP, 'leak-abc'), 'x');
    return { ok: false, status: null, timedOut: true, stdout: '', stderr: '', durationMs: options.timeoutMs };
  };

  const answer = await runOneAsync({ ...check('probe', 15), ownTemp: true }, log, { runner, now: fixedNow(), capMs: 3 * MINUTE });

  assert.equal(answer.overrun, true);
  assert.match(readFileSync(log, 'utf8'), /=> probe passed the short limit of 3 min, no verdict, and left in its temp folder: leak-abc\n/);
});

const SAYS_READY = "import { existsSync, renameSync, writeFileSync } from 'node:fs'; writeFileSync('part', String(process.pid)); renameSync('part', 'pid'); setInterval(() => { if (existsSync('go')) process.exit(0); }, 20);";

/** Runs a real command that waits for the file `go` under a limit it reaches once it is up, `staysAs()` answering there; answers the run, its folder, its log and the minutes its place was claimed for. */
async function reachesLimit(name, staysAs) {
  const cwd = join(folder, name);
  mkdirSync(cwd);
  writeFileSync(join(cwd, 'waits.mjs'), SAYS_READY);
  const log = join(cwd, 'own.log');
  const sleep = async (ms, signal) => {
    while (!existsSync(join(cwd, 'pid')) && !signal.aborted) await new Promise((resolve) => setTimeout(resolve, 20));
  };
  const claims = [];
  const here = { ms: 5 * MINUTE, minutes: 30, sleep, staysAs: () => staysAs(cwd) };
  const answer = await runOneAsync({ name, command: 'node', args: ['waits.mjs'], cwd, timeoutMs: 15 * MINUTE }, log, { here, place: { resource: 'cpu', key: 'own', lengthen: (minutes) => claims.push(minutes) } });
  return { answer, cwd, claims, text: readFileSync(log, 'utf8') };
}

test('a real run that is to end at the limit of this computer is ended with its tree and gives no verdict', async () => {
  const { answer, cwd, claims, text } = await reachesLimit('ends', () => null);

  assert.deepEqual([answer.overrun, answer.timedOut, answer.row.exitCode, claims], [true, false, null, []]);
  assert.equal(alive(Number(readFileSync(join(cwd, 'pid'), 'utf8'))), false);
  assert.match(text, /=> ends passed the limit of a run on this computer of 5 min, no verdict\n/);
});

test('a real run that stays at the limit of this computer runs on to its own end with its place claimed for longer', async () => {
  const { answer, claims, text } = await reachesLimit('stays', (cwd) => {
    writeFileSync(join(cwd, 'go'), '');
    return 'the cloud is full';
  });

  assert.deepEqual([answer.failed, answer.overrun, answer.row.exitCode, claims], [false, undefined, 0, [30]]);
  assert.match(text, /^\(stays reached the limit of a run on this computer of 5 min; it runs on here to its own end, as the cloud is full\)\n/);
  assert.match(text, /=> stays passed\n/);
});
