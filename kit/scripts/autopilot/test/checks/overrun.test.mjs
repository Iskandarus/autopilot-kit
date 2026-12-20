import { TEMP } from '../support/temp.mjs';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { runOneAsync } from '../../checks/run.mjs';
import { alive } from '../../process-tree/end.mjs';
import { MINUTE, check, fixedNow, tempFolder } from '../heavy/history/support.mjs';
import { endGrandchild, grandchildPid } from '../temp/grandchild.mjs';

const AFTER_EXIT_MS = 300;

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

const PRINTS = "import { renameSync, writeFileSync } from 'node:fs'; process.stdout.write('3 of 9 tests passed\\n', () => { writeFileSync('part', String(process.pid)); renameSync('part', 'pid'); }); setInterval(() => {}, 1000);";

const GRANDCHILD = "require('node:fs').writeFileSync('grandchild.pid', String(process.pid)); setInterval(() => {}, 1000); setTimeout(() => process.exit(), 600000);";

const EXITS_HELD = `import { spawn } from 'node:child_process'; import { existsSync, writeFileSync } from 'node:fs'; writeFileSync('pid', String(process.pid)); spawn(process.execPath, ['-e', ${JSON.stringify(GRANDCHILD)}], { stdio: 'inherit', detached: process.platform === 'win32', windowsHide: true }).unref(); setInterval(() => { if (existsSync('grandchild.pid')) process.exit(0); }, 20);`;

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const isUp = (cwd) => existsSync(join(cwd, 'pid'));

const hasExited = (cwd) => isUp(cwd) && !alive(Number(readFileSync(join(cwd, 'pid'), 'utf8')));

const exitIsWritten = () => readdirSync(TEMP)
  .filter((name) => name.startsWith('autopilot-check-pid-'))
  .map((name) => join(TEMP, name, 'check.json'))
  .some((file) => existsSync(file) && JSON.parse(readFileSync(file, 'utf8')).ended === true);

/** Whether the supervisor of the one run in the temp folder has seen its check in `cwd` exit; its file is read only a pause after the exit, as Windows refuses to replace a file that is open. */
async function sawExit(cwd) {
  if (!hasExited(cwd)) return false;
  await pause(AFTER_EXIT_MS);
  return exitIsWritten();
}

/** Runs the real command `script`, by default one that waits for the file `go`, under a limit it reaches once `reached(cwd)`, `staysAs()` answering there; answers the run, its folder, its log and the minutes its place was claimed for. */
async function reachesLimit(name, staysAs, { script = SAYS_READY, reached = isUp } = {}) {
  const cwd = join(folder, name);
  mkdirSync(cwd);
  writeFileSync(join(cwd, 'waits.mjs'), script);
  const log = join(cwd, 'own.log');
  const sleep = async (ms, signal) => {
    while (!(await reached(cwd)) && !signal.aborted) await pause(20);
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

test('the log of a real run ended at the limit of this computer holds what the check printed and names what was ended', async () => {
  const { answer, cwd, text } = await reachesLimit('speaks', () => null, { script: PRINTS });

  assert.equal(answer.overrun, true);
  assert.match(text, /^\$ node waits\.mjs\n3 of 9 tests passed\n/);
  assert.match(text, new RegExp(`the tree of the check was ended on its time limit: .*\\b${readFileSync(join(cwd, 'pid'), 'utf8')}\\b`));
  assert.equal(text.includes('aborted'), false);
});

test('a real run that passed keeps its pass when the limit of this computer falls while a process it started holds its output, and that process is ended', async () => {
  const cwd = join(folder, 'held');
  try {
    const { answer, text } = await reachesLimit('held', () => null, { script: EXITS_HELD, reached: sawExit });

    assert.deepEqual([answer.failed, answer.overrun, answer.row.exitCode], [false, undefined, 0]);
    assert.match(text, /which held the output open, was ended\n/);
    assert.match(text, /=> held passed\n/);
    assert.equal(alive(grandchildPid(cwd)), false);
  } finally {
    endGrandchild(cwd);
  }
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
