// The fake `aws` of the remote check tests, the two forms of the section with the machine's accounts file, a repository with two commits of api/app.py, the step run with its output caught, and a reader of the uploaded archive.

import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { remoteCheck } from '../../../checks/remote/remote.mjs';
import { replaceRunner, systemRun } from '../../../shell.mjs';
import { fakeClock } from '../../support/clock/fake-clock.mjs';
import { keptEnvironment } from '../../support/environment/kept.mjs';
import { mainFolder } from '../../support/sandbox.mjs';
import { sandboxConfig, writeFiles } from '../../config/support.mjs';

export const REMOTE = {
  profile: 'autopilot',
  region: 'us-east-1',
  cluster: 'autopilot-checks',
  bucket: 'autopilot-checks-123456789012',
  subnets: ['subnet-0a1b2c3d4e5f60718', 'subnet-0f1e2d3c4b5a69788'],
  securityGroup: 'sg-0123456789abcdef0',
  executionRole: 'arn:aws:iam::123456789012:role/autopilot-check-execution',
  image: '123456789012.dkr.ecr.us-east-1.amazonaws.com/autopilot/example-sandbox:1',
  cpu: 4096,
  memory: 8192,
};

const { image, cpu, memory, ...account } = REMOTE;

/** The section that names the entry `main` of the machine's file, whose fields are those of `ENTRY`. */
export const SHORT = { account: 'main', image: 'autopilot/example-sandbox:1', cpu, memory };
export const ENTRY = account;

const accountsFile = () => join(process.env.AUTOPILOT_RESOURCES_DIR, 'cloud-accounts.json');

export const removeAccounts = () => rmSync(accountsFile(), { recursive: true, force: true });

/** Writes the machine's accounts file: `value` as JSON, or as it stands when it is a text. */
export function writeAccounts(value) {
  removeAccounts();
  mkdirSync(dirname(accountsFile()), { recursive: true });
  writeFileSync(accountsFile(), typeof value === 'string' ? value : JSON.stringify(value));
}

export const remoteConfig = (remote = REMOTE) => ({ ...sandboxConfig(), remote: { ...remote } });

export const TASK = 'arn:aws:ecs:us-east-1:123456789012:task/autopilot-checks/0123456789abcdef0123456789abcdef';
export const SECOND_TASK = 'arn:aws:ecs:us-east-1:123456789012:task/autopilot-checks/fedcba9876543210fedcba9876543210';
export const KEY_ID = 'AKIAFAKEKEYID0000000';
export const SIGNATURE = '5ec7e75ec7e75ec7';
export const definitionArn = (revision) => `arn:aws:ecs:us-east-1:123456789012:task-definition/autopilot-example-sandbox:${revision}`;
export const presignOf = (key) => `https://autopilot-checks-123456789012.s3.amazonaws.com/${key}?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=${KEY_ID}%2F20261211%2Fus-east-1%2Fs3%2Faws4_request&X-Amz-Date=20261211T120000Z&X-Amz-Expires=3600&X-Amz-SignedHeaders=host&X-Amz-Signature=${SIGNATURE}`;

export const answered = (stdout = '') => ({ ok: true, status: 0, timedOut: false, stdout, stderr: '' });
export const failed = (status, stderr) => ({ ok: false, status, timedOut: false, stdout: '', stderr: `${stderr}\n` });
export const json = (value) => answered(JSON.stringify(value));

export const taskState = (lastStatus, fields = {}) => json({ tasks: [{ taskArn: TASK, lastStatus, capacityProviderName: 'FARGATE_SPOT', containers: [{ name: 'check' }], ...fields }], failures: [] });
export const stoppedTask = ({ exitCode = 0, reason, ...fields } = {}) => taskState('STOPPED', {
  stopCode: 'EssentialContainerExited',
  containers: [{ name: 'check', ...(exitCode === null ? {} : { exitCode }), ...(reason ? { reason } : {}) }],
  ...fields,
});
export const started = (taskArn = TASK, capacityProviderName = 'FARGATE_SPOT') => json({ tasks: [{ taskArn, lastStatus: 'PROVISIONING', capacityProviderName }], failures: [] });
export const logPage = (messages, token) => json({ events: messages.map((message, index) => ({ timestamp: index, message })), nextForwardToken: token, nextBackwardToken: 'b/0' });

const UNDESCRIBED = 'An error occurred (ClientException) when calling the DescribeTaskDefinition operation: Unable to describe task definition.';

const DEFAULTS = {
  'ecs run-task': [started()],
  'ecs describe-tasks': [taskState('RUNNING'), taskState('RUNNING'), stoppedTask()],
  'logs get-log-events': [logPage(['collected 12 items'], 'f/2'), logPage(['12 passed in 3.41s'], 'f/3'), logPage([], 'f/3')],
};

const TASK_ADDED = {
  volumes: [],
  placementConstraints: [],
  compatibilities: ['EC2', 'FARGATE'],
  requiresAttributes: [{ name: 'com.amazonaws.ecs.capability.logging-driver.awslogs' }, { name: 'ecs.capability.task-eni' }],
  registeredAt: '2026-12-11T12:00:00.000000+00:00',
  registeredBy: 'arn:aws:iam::123456789012:user/autopilot-runner',
};
const CONTAINER_ADDED = { cpu: 0, portMappings: [], environment: [], mountPoints: [], volumesFrom: [], systemControls: [] };

/** The latest registered definition as describe-task-definition answers it, with the fields AWS adds and `task` and `container` fields set by hand. */
export function described(fake, { task = {}, container = {} } = {}) {
  const last = fake.registered.at(-1);
  if (!last) return failed(254, UNDESCRIBED);
  const containerDefinitions = last.containerDefinitions.map((own) => ({ ...CONTAINER_ADDED, ...own, ...container }));
  return json({ taskDefinition: { ...TASK_ADDED, ...last, ...task, containerDefinitions, taskDefinitionArn: definitionArn(fake.registered.length), revision: fake.registered.length, status: 'ACTIVE' } });
}

const opOf = (args) => `${args[0]} ${args[1]}`;

function parametersOf(args) {
  return args.filter((arg) => arg.startsWith('file://')).map((arg) => JSON.parse(readFileSync(arg.slice('file://'.length), 'utf8')));
}

function builtIn(call, fake) {
  const { op, args } = call;
  if (op === 's3 cp') {
    fake.uploads.set(args[3], readFileSync(args[2]));
    return answered();
  }
  if (op === 's3 presign') return answered(`${presignOf(args[2].replace(/^s3:\/\/[^/]+\//, ''))}\n`);
  if (op === 'ecs describe-task-definition') return described(fake);
  if (op === 'ecs register-task-definition') {
    fake.registered.push(call.parameters[0]);
    return json({ taskDefinition: { ...call.parameters[0], taskDefinitionArn: definitionArn(fake.registered.length), revision: fake.registered.length } });
  }
  if (op === 'ecs stop-task') return json({ task: { taskArn: args[5], lastStatus: 'RUNNING', desiredStatus: 'STOPPED' } });
  return answered();
}

function answerOf(call, fake, answers, counts) {
  const scripted = typeof answers['*'] === 'function' ? answers['*'](call, fake) : null;
  if (scripted) return scripted;
  const given = answers[call.op];
  if (typeof given === 'function') return given(call, fake);
  if (!Array.isArray(given)) return builtIn(call, fake);
  const seen = counts.get(call.op) ?? 0;
  counts.set(call.op, seen + 1);
  const next = given[Math.min(seen, given.length - 1)];
  return typeof next === 'function' ? next(call, fake) : next;
}

export const AWS_VARIABLES = ['AWS_CLI_OUTPUT_ENCODING', 'AWS_CLI_FILE_ENCODING', 'AWS_PAGER'];

/** Puts a fake `aws` in place that records every call and answers each operation from `script` (in order, the last repeating) or the defaults. */
export function fakeAws({ clock, script = {}, onCall = () => {}, next = systemRun } = {}) {
  const answers = { ...DEFAULTS, ...script };
  const counts = new Map();
  const fake = { calls: [], uploads: new Map(), registered: [] };
  fake.of = (op) => fake.calls.filter((call) => call.op === op);
  replaceRunner((command, args, options = {}) => {
    if (command !== 'aws') return next(command, args, options);
    const call = { index: fake.calls.length, op: opOf(args), args, env: keptEnvironment(options.env, AWS_VARIABLES), parameters: parametersOf(args), at: clock?.now() ?? 0 };
    fake.calls.push(call);
    onCall(call, fake);
    call.answer = answerOf(call, fake, answers, counts);
    return call.answer;
  });
  fake.startedTasks = () => fake.of('ecs run-task').flatMap((call) => (call.answer.ok ? JSON.parse(call.answer.stdout).tasks.map(({ taskArn }) => taskArn) : []));
  return fake;
}

export const restoreRunner = () => replaceRunner(null);

export const git = (root, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: root, encoding: 'utf8' }).trim();

/** A repository where api/app.py reads A at commit `a` and B at the HEAD commit `b`, with an uncommitted edit to it. */
export function twoCommits() {
  const { root } = mainFolder();
  git(root, 'init', '-q');
  writeFiles(root, { 'api/app.py': 'A', 'README.md': 'sandbox' });
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'A');
  const a = git(root, 'rev-parse', 'HEAD');
  writeFiles(root, { 'api/app.py': 'B' });
  git(root, 'commit', '-q', '-am', 'B');
  const b = git(root, 'rev-parse', 'HEAD');
  writeFiles(root, { 'api/app.py': 'uncommitted' });
  return { root, a, b, commonDir: git(root, 'rev-parse', '--path-format=absolute', '--git-common-dir') };
}

/** Runs the step with `argv` at `root`, started in `startedIn`, on `clock` and answers its exit code, stdout, the stderr written meanwhile and the JSON line. */
export async function runStep(argv, { root, startedIn, clock = fakeClock(), signals = new EventEmitter() }) {
  let stdout = '';
  let stderr = '';
  const write = process.stderr.write;
  process.stderr.write = (chunk) => {
    stderr += String(chunk);
    return true;
  };
  let code;
  try {
    code = await remoteCheck(argv, { root, startedIn, now: clock.now, sleep: clock.sleep, out: (text) => { stdout += text; }, signals });
  } finally {
    process.stderr.write = write;
  }
  return { code, stdout, stderr, json: JSON.parse(stdout) };
}

export const tempLeft = () => readdirSync(tmpdir()).filter((name) => name.startsWith('autopilot-remote-'));

/** The files of a gzipped tar as a map of path to text. */
export function untar(gzipped) {
  const tar = gunzipSync(gzipped);
  const files = new Map();
  for (let at = 0; at + 512 <= tar.length;) {
    const header = tar.subarray(at, at + 512);
    const field = (from, to) => header.subarray(from, to).toString('utf8').replace(/\0.*$/s, '');
    const name = field(0, 100);
    if (name === '') break;
    const size = parseInt(field(124, 136).trim() || '0', 8);
    const prefix = field(345, 500);
    if (['0', ''].includes(field(156, 157))) files.set(prefix ? `${prefix}/${name}` : name, tar.subarray(at + 512, at + 512 + size).toString('utf8'));
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}
