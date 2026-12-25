// A task under flow.launch: a main folder with its bare origin and an open run journal, issue 7301 begun on ops/pause-upload by the step, the fake GitHub for its body, the fake service for the owner's presses, and 2026-12-24T10:00 as now.

import { HOME, TEMP } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { projectName } from '../../../analyze/read/folders.mjs';
import { useConfig } from '../../../config/active.mjs';
import { validConfig } from '../../../config/load.mjs';
import { eventsPathOf, startJournal } from '../../../run/journal.mjs';
import { logEvent } from '../../../run/events.mjs';
import { steps } from '../../../skill.mjs';
import { sandboxConfig } from '../../config/support.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { fakeService } from '../../support/fake-service.mjs';

export const ISSUE = 7301;
export const BRANCH = 'ops/pause-upload';
export const NOW = '2026-12-24T10:00:00.000Z';
export const SESSION = 'S1';

const CONFIG = 'autopilot.config.json';

const CONFIGURED = {
  ...sandboxConfig(),
  roles: {
    ops: { folders: ['ops/'], description: 'Works in ops/', review: 'lead' },
    docs: { folders: ['docs/'], description: 'Works on the docs', review: 'lead' },
  },
  agents: { 'test-designer': 'Writes the cases', fixer: 'Fixes findings', 'qa-desktop': 'Tests on Windows' },
  testers: { desktop: { agent: 'qa-desktop', description: 'Tests on Windows' } },
  securityPaths: [{ name: 'the gates', paths: ['ops/gate/'] }],
  secretVariables: ['LAUNCH_TEST_SECRET'],
  secretFiles: ['ops/keys.json'],
};

export const gitIn = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

export function commitIn(folder, file, text = `${file}\n`) {
  mkdirSync(dirname(join(folder, file)), { recursive: true });
  writeFileSync(join(folder, file), text);
  gitIn(folder, 'add', file);
  gitIn(folder, 'commit', '-q', '-m', `Change ${file}`);
  return gitIn(folder, 'rev-parse', 'HEAD');
}

function repositories(configured) {
  const base = mkdtempSync(join(TEMP, 'launch-'));
  const root = join(base, 'main');
  const origin = join(base, 'origin.git');
  const hooks = join(base, 'no-hooks');
  mkdirSync(root);
  mkdirSync(hooks);
  gitIn(base, 'init', '-q', '--bare', origin);
  gitIn(origin, 'symbolic-ref', 'HEAD', 'refs/heads/main');
  gitIn(root, 'init', '-q');
  gitIn(root, 'symbolic-ref', 'HEAD', 'refs/heads/main');
  for (const [key, value] of [['user.name', 'Test'], ['user.email', 'test@example.com'], ['commit.gpgsign', 'false'], ['core.autocrlf', 'false'], ['core.hooksPath', hooks]]) gitIn(root, 'config', key, value);
  commitIn(root, CONFIG, JSON.stringify(configured, null, 2));
  gitIn(root, 'remote', 'add', 'origin', origin);
  gitIn(root, 'push', '-q', 'origin', 'main');
  gitIn(root, 'fetch', '-q', 'origin');
  return { base, root };
}

/** The body of an issue with a Suggested model and the files it names. */
export const bodyOf = ({ model = 'Sonnet', files = ['ops/pause.mjs'] } = {}) => `Slug: pause-upload\n\n## Files / modules\n\n${files.map((file) => `- \`${file}\``).join('\n')}\n\n## Test cases\n\nNone (a fake issue)\n\n## Suggested model\n\n**${model}** (confidence: High).\n`;

/** The world of one test; `begun` false leaves the task without its branch, `run` false without a run journal. */
export async function launchWorld({ flow = { launch: true }, issue = {}, begun = true, run = true, config = {}, github: more = {} } = {}) {
  const configured = { ...CONFIGURED, flow, ...config };
  const previous = useConfig(validConfig(configured));
  const { base, root } = repositories(configured);
  const service = await fakeService({ rows: [{ issue: ISSUE, title: 'Pause an upload', status: 'todo' }] });
  const github = fakeGitHub({ realGit: true, issues: { [ISSUE]: { state: 'OPEN', labels: [], body: bodyOf(), ...issue } }, board: { [ISSUE]: 'Todo' }, ...more });
  const context = { root, stateDir: join(root, '.autopilot'), service: service.client(), now: () => Date.parse(NOW) };
  const journal = run ? startJournal(root) : null;
  if (run) logEvent(root, 'session_start', { session: SESSION }, journal);
  const call = (step, ...args) => steps[step](context, args.map(String));
  let worktree = null;
  if (begun) {
    const answer = await call('begin', ISSUE, BRANCH);
    assert.equal(answer.ok, true, answer.reason);
    worktree = answer.path;
  }
  const events = () => readFileSync(eventsPathOf(journal), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  const launch = (...args) => call('launch', ISSUE, ...args);
  const bytes = () => [readFileSync(journal, 'utf8'), readFileSync(eventsPathOf(journal), 'utf8')];
  const asBegun = begun && run ? { bytes: bytes(), head: gitIn(worktree, 'rev-parse', 'HEAD') } : null;
  return {
    base, root, github, service, context, journal, worktree, call, launch, events,
    text: () => readFileSync(journal, 'utf8'),
    /** The bytes of the journal and of its events. */
    bytes,
    edit: (change) => writeFileSync(journal, change(readFileSync(journal, 'utf8'))),
    log: (event, fields = {}) => logEvent(root, event, { issue: ISSUE, ...fields }, journal),
    /** The lines of the block of the task in State that hold text. */
    block: () => readFileSync(journal, 'utf8').split(`### ${ISSUE}`)[1].split(/^##/m)[0].split('\n').filter((line) => line.trim() !== ''),
    kinds: () => events().filter(({ event }) => event === 'round').map(({ kind }) => kind),
    commit: (file = 'ops/pause.mjs', text) => commitIn(worktree, file, text),
    /** Moves main on origin by one commit, as the merge of another task would. */
    commitOnMain(file, text) {
      commitIn(root, file, text);
      gitIn(root, 'push', '-q', 'origin', 'HEAD:main');
    },
    write(name, text) {
      const path = join(base, name);
      writeFileSync(path, text);
      return path;
    },
    async ownerActs(kind) {
      service.addEvent(kind, { issue: ISSUE, ...(kind === 'send_back' ? { pr: 7401, data: { text: 'Try the other way.' } } : { data: { option: 1, text: 'Go on.' } }) });
      await call('next');
    },
    /** Leaves a transcript of the agent last written `minutes` before now. */
    transcript(agent, minutes) {
      const folder = join(HOME, '.claude', 'projects', projectName(root), SESSION, 'subagents');
      mkdirSync(folder, { recursive: true });
      const file = join(folder, `agent-${agent}.jsonl`);
      writeFileSync(file, '{"type":"assistant"}\n');
      const at = new Date(Date.parse(NOW) - minutes * 60_000);
      utimesSync(file, at, at);
    },
    /** The events of a whole pass that ended `done`, planted with no step, after a round of `kind` when one is given. */
    plantPass(agent, { role = 'ops', kind = null } = {}) {
      const log = (event, fields) => logEvent(root, event, { issue: ISSUE, ...fields }, journal);
      if (kind) log('round', { kind });
      log('launch', { role, branch: BRANCH, head: gitIn(worktree, 'rev-parse', 'HEAD') });
      log('launch_started', { role, agent });
      log('launch_ended', { role, agent, outcome: 'done' });
    },
    /** One whole pass: a launch with `args`, its start as `agent` and its end with `outcome`; answers the launch. */
    async pass(agent, { role = 'ops', args = [], outcome = 'done' } = {}) {
      const answer = await launch(role, ...args);
      assert.equal(answer.ok, true, answer.reason);
      assert.equal((await launch(role, '--started', agent)).ok, true);
      assert.equal((await launch('--ended', agent, outcome)).ok, true);
      return answer;
    },
    /** The way of the task through the testers of the desktop to a fail and its `reopen`; answers the round of `reopen`. */
    async sentBackByTester() {
      const steps = [['status', ISSUE, 'readytest', '--test-on', 'Desktop'], ['test-take', 'desktop'], ['test-done', 'desktop', ISSUE, 'fail'], ['reopen', ISSUE, 'It fails.']];
      let answer;
      for (const step of steps) {
        answer = await call(...step);
        assert.equal(answer.ok, true, `${step.join(' ')}: ${answer.reason}`);
      }
      assert.equal(github.board.get(ISSUE), 'Todo');
      return answer.round;
    },
    /** Puts the journal, the branch and the card back as `begin` left them, for the next order of events; main on origin stays where it is. */
    restart() {
      gitIn(worktree, 'checkout', '-q', '-B', BRANCH, asBegun.head);
      rmSync(context.stateDir, { recursive: true, force: true });
      [journal, eventsPathOf(journal)].forEach((path, index) => writeFileSync(path, asBegun.bytes[index]));
      github.board.set(ISSUE, 'In progress');
      github.issues[ISSUE].labels = [];
    },
    async close() {
      useConfig(previous);
      await service.close();
    },
  };
}
