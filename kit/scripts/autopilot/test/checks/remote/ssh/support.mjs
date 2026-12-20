// The stand-in server of the ssh provider's tests: every `ssh` and `scp` call recorded, the copied folder kept in a temp folder, and each word of `server.sh` answered from a script; with the container's words read from `given.sh` by `sh` and run by node of this computer.

import { TEMP } from '../../../support/temp.mjs';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { useConfig } from '../../../../config/active.mjs';
import { validConfig } from '../../../../config/load.mjs';
import { replaceRunner } from '../../../../shell.mjs';
import { IMAGE } from '../image/support.mjs';
import { answered, failed, remoteConfig } from '../support.mjs';

export const SERVER = { provider: 'ssh', host: 'build-box', image: 'autopilot/example:1', cpu: 8192, memory: 16384 };
export const SERVER_PLACE = 'cloud:ssh/build-box';
export const CONTAINER = /^autopilot-example-sandbox-[0-9a-f]{12}$/;
export const FROM = '2026-12-20T12:00:00.123456789Z';
export const TO = '2026-12-20T12:03:00.123456789Z';
export const DROPPED = 'client_loop: send disconnect: Connection reset by peer';

const NEVER = '0001-01-01T00:00:00Z';

/** The section that names the entry `server` of the machine's file, whose fields are those of `SERVER_ENTRY`. */
export const SERVER_SHORT = { provider: 'ssh', account: 'server', image: SERVER.image };
const { image, ...entry } = SERVER;
export const SERVER_ENTRY = entry;

const stateLine = (name, words) => `\nautopilot-state ${name} ${words}\n`;

export const running = ({ name }) => answered(stateLine(name, `running 0 false ${FROM} ${NEVER}`));
export const created = ({ name }) => answered(stateLine(name, `created 0 false ${NEVER} ${NEVER}`));
export const gone = ({ name }) => answered(stateLine(name, 'none'));
export const dropped = () => failed(255, DROPPED);

/** A look at a container that ended with `code` and left `log`, after the text `before` of a login. */
export const exited = (code = 0, { log = '12 passed\n', outOfMemory = false, logCode = 0, before = '', from = FROM, to = TO } = {}) => ({ name }) => answered(`${before}\nautopilot-log ${name}\n${log}${stateLine(name, `exited ${code} ${outOfMemory} ${from} ${to} ${logCode}`)}`);

const DEFAULTS = {
  copy: () => answered(),
  start: ({ name }) => answered(stateLine(name, 'started')),
  look: [running, exited()],
  stop: exited(137, { log: 'collected 12 items\n' }),
  end: () => answered(),
  remove: () => answered(),
};

const FOLDER = /\.autopilot-run-([A-Za-z0-9-]+)/;

function callOf(command, args, options, fake, clock) {
  const op = command === 'scp' ? 'copy' : args.includes('rm') ? 'remove' : args.at(-1);
  const { env, ...kept } = options;
  return { op, command, args, options: kept, name: args.join(' ').match(FOLDER)?.[1], index: fake.calls.length, at: clock?.now() ?? 0 };
}

/** Puts a stand-in for `ssh` and `scp` before the runner in place: `script` holds the answers of each word, a function, or a list of them whose last repeats; `folder(name)` is where the copied folder of a container is kept. */
export function fakeSsh({ clock, script = {}, onCall = () => {} } = {}) {
  const answers = { ...DEFAULTS, ...script };
  const home = mkdtempSync(join(TEMP, 'server-home-'));
  const fake = { calls: [], answers: [], home, folder: (name) => join(home, `.autopilot-run-${name}`) };
  fake.of = (op) => fake.calls.filter((call) => call.op === op);
  fake.ops = () => fake.calls.map(({ op }) => op);
  const inner = replaceRunner(null);
  replaceRunner((command, args, options = {}) => {
    if (command !== 'ssh' && command !== 'scp') return inner(command, args, options);
    const call = callOf(command, args, options, fake, clock);
    fake.calls.push(call);
    onCall(call, fake);
    if (call.op === 'copy') cpSync(join(options.cwd, args.at(-2)), fake.folder(call.name), { recursive: true });
    const given = answers[call.op];
    const answer = Array.isArray(given) ? given[Math.min(fake.of(call.op).length, given.length) - 1] : given;
    fake.answers.push(answer(call, fake));
    return fake.answers.at(-1);
  });
  return fake;
}

/** Puts in place the sandbox project whose section is `remote`; answers the configuration it replaced. */
export const useServer = (remote = SERVER) => useConfig(validConfig(remoteConfig(remote)));

/** The words `given.sh` in `folder` gives `docker run`, as `sh` reads them. */
export function givenWords(folder) {
  const script = '. ./given.sh; for word in "$@"; do printf "%s\\0" "$word"; done';
  return execFileSync('sh', ['-c', script], { cwd: folder, encoding: 'utf8', windowsHide: true }).split('\0').slice(0, -1);
}

/** Splits the words after `docker run` into the variables of the container and the words its `node` gets. */
export function containerOf(words, name = SERVER.image) {
  const at = words.indexOf(name);
  const env = Object.fromEntries(words.slice(0, at).filter((word) => word !== '--env').map((word) => [word.slice(0, word.indexOf('=')), word.slice(word.indexOf('=') + 1)]));
  return { env, words: words.slice(at + 1) };
}

/** Runs the container of the copied `folder` with node of this computer, the entrypoint of `image/` and the copied archive in place of those of the container: `{ code, log }`. */
export async function ranHere(folder) {
  const { env, words } = containerOf(givenWords(folder));
  const here = { '/opt/autopilot/entrypoint.mjs': join(IMAGE, 'entrypoint.mjs'), '/autopilot/commit.tar.gz': join(folder, 'commit.tar.gz') };
  const child = spawn(process.execPath, words.map((word) => here[word] ?? word), { env: { ...process.env, ...env }, windowsHide: true });
  let log = '';
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', (text) => { log += text; });
  const [code] = await once(child, 'close');
  return { code, log };
}

/** Empties the machine's queue, so a place an earlier run left marked keeps no later one waiting. */
export const forgetPlaces = () => rmSync(join(process.env.AUTOPILOT_RESOURCES_DIR, 'resources-in-use.json'), { force: true });
