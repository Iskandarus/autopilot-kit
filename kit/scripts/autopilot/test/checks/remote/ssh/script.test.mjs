import { TEMP } from '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs, { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { delimiter, join } from 'node:path';
import { afterEach, mock, test } from 'node:test';
import { runCloud, world } from '../../../resources/in-cloud/support.mjs';
import { restoreRunner } from '../support.mjs';
import { CONTAINER, FROM, SERVER, TO, dropped, fakeSsh, forgetPlaces } from './support.mjs';

afterEach(() => {
  restoreRunner();
  forgetPlaces();
});

const SCRIPT = new URL('../../../../checks/remote/providers/ssh/server.sh', import.meta.url);

const DOCKER = `#!/bin/sh
cd "$FAKE_DOCKER" || exit 9
printf '%s\\0' "$#" "$@" >> calls
if [ -f broken ]; then cat broken >&2; exit 1; fi
last=
for word in "$@"; do last=$word; done
case "$1 $2" in
  'ps --all')
    case "$*" in
      *label=autopilot.until*) for each in containers/*; do [ -s "$each" ] && printf '%s %s\\n' "\${each#containers/}" "$(cat "$each")"; done; exit 0 ;;
      *) each=\${last#name=^/?}; [ -f "containers/\${each%?}" ] && echo 0123456789ab; exit 0 ;;
    esac ;;
  'rm --force')
    if [ -f stuck ]; then echo 'Error response from daemon: container is stuck' >&2; exit 1; fi
    if [ -f "containers/$last" ]; then rm "containers/$last"; else echo "Error: No such container: $last" >&2; exit 1; fi ;;
  'image inspect') [ ! -f missing ] ;;
  'pull '*) cat missing >&2; exit 1 ;;
  'run --detach') if [ -f cut ]; then cat cut >&2; exit 1; fi; while [ "$1" != --name ]; do shift; done; echo 9999999999 > "containers/$2" ;;
  'inspect --type') cat state ;;
  'stop '*) [ -f "containers/$last" ] && cp stopped state ;;
  logs*) echo 'on stdout'; echo 'on stderr' >&2 ;;
esac
`;

const RM = `#!/bin/sh
if [ "$1" = -rf ]; then echo "rm: cannot remove '$2': Permission denied" >&2; exit 1; fi
exec /bin/rm "$@"
`;

/** A server whose Docker holds `containers`, each with the text of its label or an empty one, and a folder of the home for each: `ask(name, word)` runs the real script there, `docker()` is the list of its calls as argument lists. */
function server(containers = {}) {
  const bin = mkdtempSync(join(TEMP, 'server-bin-'));
  const state = mkdtempSync(join(TEMP, 'server-docker-'));
  writeFileSync(join(bin, 'docker'), DOCKER, { mode: 0o755 });
  mkdirSync(join(state, 'containers'));
  writeFileSync(join(state, 'calls'), '');
  for (const [name, due] of Object.entries(containers)) writeFileSync(join(state, 'containers', name), due);
  const path = Object.keys(process.env).find((key) => key.toLowerCase() === 'path');
  const env = { ...process.env, [path]: `${bin}${delimiter}${process.env[path]}`, FAKE_DOCKER: state };
  return {
    state,
    containers: () => readdirSync(join(state, 'containers')).sort(),
    keepFolders: () => writeFileSync(join(bin, 'rm'), RM, { mode: 0o755 }),
    set: (name, text) => writeFileSync(join(state, name), text),
    ask(home, name, word) {
      const { status, stdout, stderr } = spawnSync('sh', [`.autopilot-run-${name}/server.sh`, word], { cwd: home, env, encoding: 'utf8', windowsHide: true });
      return { ok: status === 0, status, timedOut: false, stdout, stderr };
    },
    docker() {
      const words = readFileSync(join(state, 'calls'), 'utf8').split('\0').slice(0, -1);
      const calls = [];
      while (words.length > 0) calls.push(words.splice(0, Number(words.shift())));
      return calls;
    },
  };
}

/** `run cloud` of `words` on a stand-in whose every word of `server.sh` is answered by the real script beside the fake Docker of `machine`; `onCall` sees each call first. */
async function ranScript(machine, words, { onCall, script = {} } = {}) {
  const { api } = world({ remote: SERVER });
  const real = (word) => ({ name }, fake) => machine.ask(fake.home, name, word);
  const fake = fakeSsh({ onCall, script: { start: real('start'), look: real('look'), stop: real('stop'), end: real('end'), ...script } });
  const ran = await runCloud(['--cwd', api, '--', ...words]);
  return { ran, fake, name: fake.calls[0].name };
}

/** The lines of a run that name a container it left. */
const mayRun = ({ stderr }) => stderr.join('\n').split('\n').filter((line) => line.includes('may still run'));

const ENDED = `exited 0 false ${FROM} ${TO}\n`;
const WORDS = ["it's", '$HOME', '%PATH%', 'a b', '*', '', 'one\ntwo', '`id`', '"', 'a\\b', "'; id; '"];

test('TC-ssh-server-05 docker run gets every word of the command unchanged, its size and the archive as a mount that is read only', async () => {
  const machine = server();
  machine.set('state', ENDED);

  const { ran, name } = await ranScript(machine, ['echo', ...WORDS]);

  assert.equal(ran.code, 0, ran.stderr.join('\n'));
  assert.equal(ran.stdout.split('\n').slice(-3).join('\n'), 'on stdout\non stderr\n');
  assert.match(name, CONTAINER);
  const [run] = machine.docker().filter(([word]) => word === 'run');
  assert.deepEqual(run.slice(-WORDS.length - 3), ['/opt/autopilot/entrypoint.mjs', '/autopilot/commit.tar.gz', 'echo', ...WORDS]);
  const options = run.slice(0, run.indexOf(SERVER.image));
  const valueOf = (option) => options[options.indexOf(option) + 1];
  assert.deepEqual(options.slice(0, 5), ['run', '--detach', '--init', '--name', name]);
  assert.deepEqual([valueOf('--cpus'), valueOf('--memory'), valueOf('--log-driver'), valueOf('--entrypoint')], ['8', '16384m', 'json-file', 'node']);
  assert.match(valueOf('--mount'), new RegExp(`^type=bind,source=/.*/\\.autopilot-run-${name}/commit\\.tar\\.gz,target=/autopilot/commit\\.tar\\.gz,readonly$`));
  const dueIn = Number(valueOf('--label').replace('autopilot.until=', '')) - Date.now() / 1000;
  assert.ok(dueIn > 39 * 60 && dueIn <= 40 * 60, `${dueIn} s`);
  assert.deepEqual(options.filter((word) => word.startsWith('--')).sort(), ['--cpus', '--detach', '--entrypoint', '--env', '--env', '--env', '--init', '--label', '--log-driver', '--log-opt', '--log-opt', '--log-opt', '--memory', '--mount', '--name']);
});

test('TC-ssh-server-05 docker run gets a size and a mode of the log of its own, so that none the server sets cuts it or drops lines', async () => {
  const machine = server();
  machine.set('state', ENDED);

  await ranScript(machine, ['echo']);

  const [run] = machine.docker().filter(([word]) => word === 'run');
  assert.deepEqual(run.filter((word, index) => run[index - 1] === '--log-opt'), ['mode=blocking', 'max-size=1g', 'max-file=2']);
});

const PAST = 'autopilot-other-0123456789ab';
const LIVE = 'autopilot-other-ba9876543210';
const LIVING = { [PAST]: '1', [LIVE]: '9999999999', 'autopilot-no-label': '', database: '1', 'autopilot-odd': 'soon' };

test('TC-ssh-server-05 a start removes only the container of the kit past its time, with its folder', async () => {
  const machine = server(LIVING);
  machine.set('state', ENDED);
  let home = null;

  const { name } = await ranScript(machine, ['echo'], { onCall: ({ op }, fake) => {
    if (op !== 'start') return;
    home = fake.home;
    for (const other of [...Object.keys(LIVING), 'autopilot-never-started']) mkdirSync(fake.folder(other));
  }, script: { end: () => ({ ok: true, status: 0, timedOut: false, stdout: '', stderr: '' }) } });

  assert.deepEqual(machine.containers(), [LIVE, name, 'autopilot-no-label', 'autopilot-odd', 'database'].sort());
  assert.deepEqual(readdirSync(home).sort(), [LIVE, name, 'autopilot-never-started', 'autopilot-no-label', 'autopilot-odd', 'database'].map((other) => `.autopilot-run-${other}`).sort());
  assert.deepEqual(machine.docker().filter(([word]) => word === 'rm'), [['rm', '--force', '--volumes', PAST]]);
});

test('TC-ssh-server-05 the sent script holds no CR when the file of the kit has CRLF', async () => {
  const machine = server();
  machine.set('state', ENDED);
  const read = fs.readFileSync;
  const withCrlf = (path, ...rest) => (String(path).endsWith('server.sh') ? read(path, ...rest).replace(/\r?\n/g, '\r\n') : read(path, ...rest));
  const replaced = mock.method(fs, 'readFileSync', withCrlf);
  syncBuiltinESMExports();
  let sent = null;

  try {
    const { ran } = await ranScript(machine, ['echo'], { onCall: ({ op, name }, fake) => {
      if (op === 'start') sent = read(join(fake.folder(name), 'server.sh'), 'utf8');
    } });

    assert.ok(readFileSync(SCRIPT, 'utf8').includes('\r\n'));
    assert.equal(ran.code, 0, ran.stderr.join('\n'));
  } finally {
    replaced.mock.restore();
    syncBuiltinESMExports();
  }
  assert.equal(sent, readFileSync(SCRIPT, 'utf8').replaceAll('\r\n', '\n'));
});

/** A home with the folder of the container `name` as a copy of the script alone leaves it. */
function homeWith(name, home = mkdtempSync(join(TEMP, 'server-home-'))) {
  mkdirSync(join(home, `.autopilot-run-${name}`));
  writeFileSync(join(home, `.autopilot-run-${name}`, 'server.sh'), readFileSync(SCRIPT, 'utf8').replaceAll('\r\n', '\n'));
  return home;
}

test('TC-ssh-server-05 end removes the container and the folder, and answers 0 again when there is neither', () => {
  const machine = server({ [PAST]: '9999999999' });
  const home = homeWith(PAST);

  const first = machine.ask(home, PAST, 'end');
  assert.deepEqual([first.status, machine.containers(), readdirSync(home)], [0, [], []], first.stderr);

  const second = machine.ask(homeWith(PAST, home), PAST, 'end');
  assert.deepEqual([second.status, machine.containers(), readdirSync(home)], [0, [], []], second.stderr);
});

test('an end whose container stays says why and removes the folder all the same', () => {
  const machine = server({ [PAST]: '9999999999' });
  machine.set('stuck', '');
  const home = homeWith(PAST);

  const { status, stderr } = machine.ask(home, PAST, 'end');

  assert.deepEqual([status, stderr, readdirSync(home)], [1, 'Error response from daemon: container is stuck\n', []]);
});

test('TC-ssh-server-05 an end whose folder stays answers 1 with the line of rm, and the removed container is not named', async () => {
  const machine = server({ [PAST]: '9999999999' });
  machine.keepFolders();
  const home = homeWith(PAST);

  const { status, stderr } = machine.ask(home, PAST, 'end');
  assert.deepEqual([status, machine.containers(), readdirSync(home)], [1, [], [`.autopilot-run-${PAST}`]]);
  assert.match(stderr, /Permission denied\n$/);

  machine.set('cut', 'docker: error during connect: unexpected EOF\n');
  const { ran, name } = await ranScript(machine, ['echo']);
  assert.ok(ran.stdout.includes(`(the folder .autopilot-run-${name} could not be removed from the server: rm: cannot remove `), ran.stdout);
  assert.deepEqual(mayRun(ran), []);
});

for (const { name, file, named } of [
  { name: 'docker run was reached is named', file: 'cut', named: true },
  { name: 'the pull failed is not named', file: 'missing', named: false },
]) {
  test(`TC-ssh-server-04 a container whose end failed after ${name}`, async () => {
    const machine = server();
    machine.set(file, 'docker: error during connect: unexpected EOF\n');

    const { ran, name: container } = await ranScript(machine, ['echo'], { script: { end: dropped } });

    assert.deepEqual(mayRun(ran), named ? [`resources run: a task may still run in the cloud: ${container}`] : []);
  });
}

test('TC-ssh-server-04 a container is named when its start was not answered and its folder stays, since a pull that goes on can still start it', async () => {
  const machine = server();
  machine.set('state', ENDED);
  machine.keepFolders();

  const { ran, fake, name } = await ranScript(machine, ['echo'], { script: { start: dropped } });

  assert.deepEqual(fake.ops(), ['copy', 'start', 'look', 'end']);
  assert.match(fake.answers.at(-1).stdout, / none\n$/);
  assert.deepEqual(mayRun(ran), [`resources run: a task may still run in the cloud: ${name}`]);
  assert.ok(ran.stdout.includes(`(the container ${name} with its folder could not be removed from the server: rm: cannot remove `), ran.stdout);
  assert.deepEqual([machine.ask(fake.home, name, 'start').status, machine.containers()], [0, [name]]);
});

const RAN = `running 0 false ${FROM} 0001-01-01T00:00:00Z`;

test('TC-ssh-server-05 a look gives the state of a container that runs, and says when there is none', () => {
  const machine = server({ [PAST]: '9999999999' });
  machine.set('state', `${RAN}\n`);
  const home = homeWith(PAST);
  homeWith(LIVE, home);

  const [seen, none] = [PAST, LIVE].map((name) => machine.ask(home, name, 'look'));

  assert.deepEqual([seen.status, seen.stdout], [0, `\nautopilot-state ${PAST} ${RAN}\n`], seen.stderr);
  assert.deepEqual([none.status, none.stdout], [0, `\nautopilot-state ${LIVE} none\n`], none.stderr);
  assert.deepEqual(machine.docker().filter(([word]) => word === 'logs'), []);
});

test('TC-ssh-server-05 stop ends the container and answers with its log and its state, and says why when it cannot', () => {
  const machine = server({ [PAST]: '9999999999' });
  machine.set('state', `${RAN}\n`);
  machine.set('stopped', `exited 143 false ${FROM} ${TO}\n`);
  const home = homeWith(PAST);
  homeWith(LIVE, home);

  const stopped = machine.ask(home, PAST, 'stop');
  assert.deepEqual([stopped.status, stopped.stdout], [0, `\nautopilot-log ${PAST}\non stdout\non stderr\n\nautopilot-state ${PAST} exited 143 false ${FROM} ${TO} 0\n`], stopped.stderr);
  assert.deepEqual(machine.docker()[0], ['stop', PAST]);

  assert.equal(machine.ask(home, LIVE, 'stop').status, 1);
});

for (const { name, file, text } of [
  { name: 'a Docker the user may not use', file: 'broken', text: 'permission denied while trying to connect to the Docker daemon socket' },
  { name: 'an image that cannot be pulled', file: 'missing', text: 'Error response from daemon: pull access denied for autopilot/example' },
]) {
  test(`a start on ${name} starts nothing and is refused with the line of Docker`, async () => {
    const machine = server();
    machine.set(file, `${text}\n`);

    const { ran, fake } = await ranScript(machine, ['echo']);

    assert.deepEqual([ran.code, fake.ops()], [125, ['copy', 'start', 'end']]);
    assert.ok(ran.last.startsWith(`resources run: no verdict of the cloud: ${text} (`), ran.last);
    assert.deepEqual(machine.docker().filter(([word]) => word === 'run'), []);
    assert.deepEqual(readdirSync(fake.home), []);
  });
}

test('the script does nothing from a folder that is no run and for a word it does not know', () => {
  const machine = server();
  const home = homeWith('database');

  assert.equal(machine.ask(home, 'database', 'end').status, 2);
  assert.equal(machine.ask(homeWith(PAST, home), PAST, 'prune').status, 2);
  assert.ok(existsSync(join(home, '.autopilot-run-database', 'server.sh')));
  assert.deepEqual(machine.docker(), []);
});
