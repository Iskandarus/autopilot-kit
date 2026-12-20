import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { withHostName, withShortHome } from '../../../../checks/remote/providers/ssh/names.mjs';
import { ConfigError, validConfig } from '../../../../config/load.mjs';
import { HOLDER } from '../../../steps/ready/support.mjs';
import { NODE_TEST, PYTEST } from '../../../steps/remote-gates/support.mjs';
import { modeWorld } from '../../../steps/run-on/support.mjs';
import { failed, remoteConfig, removeAccounts, restoreRunner, writeAccounts } from '../support.mjs';
import { SERVER, SERVER_ENTRY, SERVER_SHORT, fakeSsh } from './support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
  removeAccounts();
  restoreRunner();
});

const COPY_CLOSED = 'scp: Connection closed';
const DENIED = 'me@build-box: Permission denied (publickey,password).';
const NO_IMAGE = 'Error response from daemon: pull access denied for autopilot/example, repository does not exist or may require a login';
const RUN_FAILED = 'docker: Error response from daemon: failed to create task: exec: "node": executable file not found in $PATH';
const NO_KEY_TYPE = (address) => `Unable to negotiate with ${address} port 22: no matching host key type found. Their offer: ssh-rsa`;
const says = (status, ...lines) => () => failed(status, lines.join('\r\n'));

const EXAMPLES = [
  { name: 'an unknown host key', script: { copy: says(255, 'No ED25519 host key is known for build-box and you have requested strict checking.', 'Host key verification failed.', COPY_CLOSED) }, reason: 'Host key verification failed.', ops: ['copy'] },
  { name: 'a login that needs a password', script: { copy: says(255, DENIED, COPY_CLOSED) }, reason: DENIED, hidden: 'me@<host>: Permission denied (publickey,password).', ops: ['copy'] },
  { name: 'settings of ssh whose rights are too wide', script: { copy: says(255, 'Bad owner or permissions on C:\\\\Users\\\\Some One/.ssh/config', COPY_CLOSED) }, reason: 'Bad owner or permissions on ~/.ssh/config', ops: ['copy'] },
  { name: 'settings of ssh with a word it does not know', script: { copy: says(255, '/home/someone/.ssh/config: line 3: Bad configuration option: hots', '/home/someone/.ssh/config: terminating, 1 bad configuration options', COPY_CLOSED) }, reason: '~/.ssh/config: terminating, 1 bad configuration options', ops: ['copy'] },
  { name: 'a mount Docker refuses', script: { start: says(1, 'docker: Error response from daemon: invalid mount config for type "bind": bind source path does not exist: /home/someone/.autopilot-run-x/commit.tar.gz') }, reason: 'docker: Error response from daemon: invalid mount config for type "bind": bind source path does not exist: ~/.autopilot-run-x/commit.tar.gz', ops: ['copy', 'start', 'end'] },
  { name: 'an unknown host key where scp names the path it was started by', script: { copy: says(255, 'Host key verification failed.', '/usr/bin/scp: Connection closed') }, reason: 'Host key verification failed.', ops: ['copy'] },
  { name: 'a login that needs a password where the scp of Windows does so', script: { copy: says(255, DENIED, 'C:\\Windows\\System32\\OpenSSH\\scp.exe: Connection closed') }, reason: DENIED, hidden: 'me@<host>: Permission denied (publickey,password).', ops: ['copy'] },
  { name: 'a copy the scp of Windows could not write', script: { copy: says(1, 'C:\\Users\\Some One\\bin\\scp.exe: write remote "x": Failure') }, reason: 'scp: write remote "x": Failure', ops: ['copy', 'remove'] },
  { name: 'a host key of a type ssh no longer takes', script: { copy: says(255, NO_KEY_TYPE('203.0.113.5'), COPY_CLOSED) }, reason: NO_KEY_TYPE('build-box'), hidden: NO_KEY_TYPE('<host>'), ops: ['copy'] },
  { name: 'a server with no Docker', script: { start: says(1, 'sh: docker: not found') }, reason: 'sh: docker: not found', ops: ['copy', 'start', 'end'] },
  { name: 'an image that cannot be pulled', script: { start: says(1, NO_IMAGE) }, reason: NO_IMAGE, ops: ['copy', 'start', 'end'] },
  { name: 'a container Docker cannot start', script: { start: says(1, RUN_FAILED, '', "Run 'docker run --help' for more information") }, reason: RUN_FAILED, ops: ['copy', 'start', 'end'] },
  { name: 'a copy that broke off', script: { copy: says(1, 'scp: write remote ".autopilot-run-x/commit.tar.gz": Failure') }, reason: 'scp: write remote ".autopilot-run-x/commit.tar.gz": Failure', ops: ['copy', 'remove'] },
];

const FORMS = [
  { form: 'complete', remote: SERVER, machine: 'ssh/build-box', told: ({ reason }) => reason },
  { form: 'short', remote: SERVER_SHORT, machine: 'ssh/<host>', told: ({ reason, hidden }) => hidden ?? reason },
];

for (const { name, script, ops, ...texts } of EXAMPLES) {
  for (const { form, remote, machine, told } of FORMS) {
    test(`TC-ssh-server-02 ${name} is refused with its last line in the ${form} form, and hybrid runs the check here`, async () => {
      writeAccounts({ server: SERVER_ENTRY });
      world = await modeWorld({ runOn: 'hybrid', change: (raw) => { raw.remote = { ...remote }; } });
      const fake = fakeSsh({ script });

      const result = await world.checks();

      assert.equal(result.ok, true, result.reason);
      assert.deepEqual(result.remote, {
        ran: [],
        fellBack: [{ check: PYTEST, reason: told(texts) }],
        chosen: [{ check: PYTEST, machine, reason: `${machine} has a free place (0 of 8 vCPU) and this computer is free too` }],
      });
      assert.deepEqual(world.localRuns(), [PYTEST, NODE_TEST]);
      assert.deepEqual([fake.ops(), world.fake.calls], [ops, []]);
      for (const { args } of fake.calls) {
        assert.ok(args.includes('BatchMode=yes') && args.includes('StrictHostKeyChecking=yes'), args.join(' '));
      }
    });
  }
}

function refusal(remote) {
  try {
    validConfig(remoteConfig(remote));
  } catch (error) {
    assert.ok(error instanceof ConfigError, error.stack);
    return error.message;
  }
  return assert.fail('the section was accepted');
}

const FORM = 'is missing or not of its form';

for (const [field, value, problem = FORM] of [
  ['host', '-oProxyCommand=calc'], ['host', 'a b'], ['host', 'box;id'], ['host', ''],
  ['host', 'me@-box'], ['host', '-l@box'], ['host', 'box:2222'], ['host', 'box\n'], ['host', '$(id)'], ['host', 'c'], ['host', 7],
  ['image', 'autopilot/example'], ['image', '--privileged'], ['image', 'a b:1'], ['image', undefined],
  ['cpu', 1000, 'must be a multiple of 256, 1024 being one vCPU'], ['cpu', 0, 'must be a multiple of 256, 1024 being one vCPU'],
  ['memory', 64, 'must be a whole number of MiB of at least 128 with remote.cpu'], ['vcpuAtOnce', 4, 'must be a number of at least 8, the vCPU of one run'],
]) {
  test(`TC-ssh-server-02 the configuration refuses ${field} ${JSON.stringify(value)} and names the field`, () => {
    assert.equal(refusal({ ...SERVER, [field]: value }), `autopilot.config.json: remote.${field} ${problem}.`);
  });
}

test('a section reads its host with or without a user, its image of any registry, and no host beside an account', () => {
  for (const fields of [{}, { host: 'me@build-box.example.com' }, { host: '203.0.113.5' }, { image: 'localhost:5000/a/b:1' }, { image: `ghcr.io/a/b@sha256:${'0'.repeat(64)}` }, { cpu: 256, vcpuAtOnce: 16 }]) {
    assert.deepEqual(validConfig(remoteConfig({ ...SERVER, ...fields })).remote, { ...SERVER, ...fields });
  }
  assert.deepEqual(validConfig(remoteConfig(SERVER_SHORT)).remote, SERVER_SHORT);
  assert.equal(refusal({ ...SERVER_SHORT, host: 'build-box' }), 'autopilot.config.json: remote.host is not used with remote.account.');
});

test('a host at fault in the entry of the machine runs nothing on it', async () => {
  writeAccounts({ server: { ...SERVER_ENTRY, host: '-oProxyCommand=calc' } });
  world = await modeWorld({ runOn: 'hybrid', change: (raw) => { raw.remote = { ...SERVER_SHORT }; } });
  const fake = fakeSsh();

  const result = await world.checks();

  assert.deepEqual([result.remote.fellBack[0].reason, fake.calls], [`cloud-accounts.json: server.host ${FORM}.`, []]);
});

test('TC-ssh-server-02 a line of ssh shows the configured host in place of the address behind it', () => {
  for (const [line, shown] of [
    ['ssh: connect to host 203.0.113.5 port 2222: Connection refused', 'ssh: connect to host build-box port 2222: Connection refused'],
    ['ssh: Could not resolve hostname box.example.com: Name or service not known', 'ssh: Could not resolve hostname build-box: Name or service not known'],
    ['Connection closed by 203.0.113.5 port 22', 'Connection closed by build-box port 22'],
    ['Connection to 203.0.113.5 closed by remote host.', 'Connection to build-box closed by remote host.'],
    ['Timeout, server 203.0.113.5 not responding.', 'Timeout, server build-box not responding.'],
    ['deploy@203.0.113.5: Permission denied (publickey).', 'deploy@build-box: Permission denied (publickey).'],
    [NO_KEY_TYPE('203.0.113.5'), NO_KEY_TYPE('build-box')],
    [NO_KEY_TYPE('box'), NO_KEY_TYPE('build-box')],
    ['ssh_dispatch_run_fatal: Connection to 2001:db8::5 port 22: message authentication code incorrect', 'ssh_dispatch_run_fatal: Connection to build-box port 22: message authentication code incorrect'],
    ['Received disconnect from 203.0.113.5 port 22:2: Too many authentication failures', 'Received disconnect from build-box port 22:2: Too many authentication failures'],
    ['Bad packet length from deploy@203.0.113.5 port 22', 'Bad packet length from deploy@build-box port 22'],
    ['Error response from daemon: no free port 8080', 'Error response from daemon: no free port 8080'],
    ['Error response from daemon: port 8080 is taken', 'Error response from daemon: port 8080 is taken'],
    ['client_loop: send disconnect: Connection reset by peer', 'client_loop: send disconnect: Connection reset by peer'],
  ]) {
    assert.equal(withHostName(line, 'me@build-box'), shown);
  }
});

test('TC-ssh-server-02 a line shows no home folder before the folder of a run, of ssh and of Docker', () => {
  for (const [line, shown] of [
    ["rm: cannot remove '/home/someone/.autopilot-run-x': Permission denied", "rm: cannot remove '~/.autopilot-run-x': Permission denied"],
    ['Load key "C:\\\\Users\\\\Some One/.ssh/build_box": bad permissions', 'Load key "~/.ssh/build_box": bad permissions'],
    ['/c/Users/someone/.ssh/config: No such file', '~/.ssh/config: No such file'],
    ['open /home/someone/.docker/config.json: permission denied', 'open ~/.docker/config.json: permission denied'],
    ['sh: 0: cannot open .autopilot-run-x/server.sh: No such file', 'sh: 0: cannot open .autopilot-run-x/server.sh: No such file'],
    ['dial unix /var/run/docker.sock: connect: permission denied', 'dial unix /var/run/docker.sock: connect: permission denied'],
  ]) {
    assert.equal(withShortHome(line), shown);
  }
});
