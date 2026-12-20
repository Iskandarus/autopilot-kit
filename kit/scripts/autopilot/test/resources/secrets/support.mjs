// The world of the cases of the secrets in the queue: the planted values, every place a run leaves its words in, the three providers answered in memory, and the machine's copy of the scripts.

import { TEMP } from '../../support/sandbox.mjs';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { main } from '../../../resources/resources.mjs';
import { COMMAND, ended, proofOf, watchScript } from '../../checks/remote/command/support.mjs';
import { SERVER, fakeSsh, givenWords } from '../../checks/remote/ssh/support.mjs';
import { REMOTE, fakeAws, restoreRunner } from '../../checks/remote/support.mjs';
import { historyLines } from '../history/lines.mjs';
import { readState } from '../support.mjs';

const SCRIPTS = fileURLToPath(new URL('../../../', import.meta.url));

export const SECRET = 'planted-db-1';
export const OTHER = 'planted-other-1';
export const RAW_WORD = `--db=${SECRET}`;
export const PYTEST = ['pytest', '-q', RAW_WORD];
export const PYTEST_KEPT = 'pytest -q --db=<hidden>';
export const NAMED = { secretVariables: ['EXAMPLE_DATABASE'] };

/** Puts the planted values into the environment of the test. */
export const plant = () => Object.assign(process.env, { EXAMPLE_DATABASE: SECRET, EXAMPLE_OTHER: OTHER });

/** The names of the files under `dir` that hold the secret. */
export function leaksIn(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && readFileSync(join(entry.parentPath, entry.name), 'utf8').includes(SECRET))
    .map(({ name }) => name);
}

/** What `argv` of the command prints on the queue in `dir` at the time of `clock`. */
export async function printedBy(argv, { dir, clock }) {
  let stdout = '';
  await main(argv, { dir, now: clock.now, alive: () => true, out: (text) => { stdout += text; } });
  return stdout;
}

/** Looks at the queue in `dir` while a run holds its place: `look()` as it runs, and `seen()` after it, with the `what` in the state file and what both forms of `list` print. */
export function watchPlace({ dir, clock }) {
  let held = null;
  return {
    look() {
      held ??= { state: readState(dir).map(({ what }) => what), list: printedBy(['list'], { dir, clock }), json: printedBy(['list', '--json'], { dir, clock }) };
    },
    async seen() {
      return { state: held.state, list: await held.list, json: JSON.parse(await held.json).map(({ what }) => what) };
    },
  };
}

/** The `what` of each line of the places in `dir`, by event. */
export const whatByEvent = (dir) => historyLines(dir).map(({ event, what }) => [event, what]);

/** The `what` of every run `history --json` prints. */
export const whatInHistory = async (world) => JSON.parse(await printedBy(['history', '--json'], world)).map(({ what }) => what);

/** Whether the container a fake `aws` started last was given the word as it was typed. */
export const awsGotRaw = (fake) => fake.of('ecs run-task').at(-1).parameters.some((given) => given.containerOverrides?.[0].command.includes(RAW_WORD));

/** The three providers, each with its section and `put(clock, look)`, which answers its calls in memory and calls `look()` while the container runs; the answer tells with `gotRaw()` whether the container was given the word as it was typed and takes the stand-in away with `restore()`. */
export const PROVIDERS = [
  {
    name: 'aws',
    remote: REMOTE,
    put(clock, look) {
      const fake = fakeAws({ clock, onCall: ({ op }) => { if (op === 'ecs describe-tasks') look(); } });
      return { gotRaw: () => awsGotRaw(fake), restore: restoreRunner };
    },
  },
  {
    name: 'command',
    remote: COMMAND,
    put(clock, look) {
      const { calls, unwrap } = watchScript({ run: (call) => {
        look();
        return ended(0, proofOf(call).start + proofOf(call).end(0));
      } });
      return { gotRaw: () => calls[0].args.includes(RAW_WORD), restore: unwrap };
    },
  },
  {
    name: 'ssh',
    remote: SERVER,
    put(clock, look) {
      const fake = fakeSsh({ clock, onCall: ({ op }) => { if (op === 'look') look(); } });
      return { gotRaw: () => givenWords(fake.folder(fake.calls[0].name)).includes(RAW_WORD), restore: restoreRunner };
    },
  },
];

/** The kit's scripts laid out as the machine's copy has them, with nothing above them: the `root` and the `entry` of the copy. */
export function machineCopy() {
  const root = mkdtempSync(join(TEMP, 'machine-copy-'));
  const shipped = (path) => !['test', 'live'].includes(relative(SCRIPTS, path).split(sep)[0]);
  cpSync(SCRIPTS, join(root, 'scripts', 'autopilot'), { recursive: true, filter: shipped });
  return { root, entry: join(root, 'scripts', 'autopilot', 'resources', 'resources.mjs') };
}
