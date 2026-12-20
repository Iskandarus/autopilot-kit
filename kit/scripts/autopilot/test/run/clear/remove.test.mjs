import { HOME, TEMP } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, symlinkSync, unlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { beforeEach, test } from 'node:test';
import { projectName } from '../../../analyze/read/folders.mjs';
import { clearSession } from '../../../run/clear/remove.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { snapshot, write } from '../../support/session/world.mjs';

let main;
let projects;
let temp;
let outside;

beforeEach(() => {
  main = dirname(fakeGitHub().commonDir);
  projects = join(HOME, '.claude', 'projects', projectName(main));
  temp = join(TEMP, 'claude', projectName(main));
  outside = mkdtempSync(join(dirname(main), 'outside-'));
  write({
    [join(outside, 'subagents', 'agent-x.jsonl')]: 'not the session',
    [join(outside, 'tool-results', 'y.txt')]: 'not the session',
    [join(outside, 'tasks', 'z.output')]: 'not the session',
  });
});

const links = [
  { name: 'the session folder of the transcripts', link: () => join(projects, 'S1'), to: () => outside },
  { name: 'the subagents folder', link: () => join(projects, 'S1', 'subagents'), to: () => join(outside, 'subagents') },
  { name: 'the session folder of the task outputs', link: () => join(temp, 'S1'), to: () => outside },
  { name: 'the tasks folder', link: () => join(temp, 'S1', 'tasks'), to: () => join(outside, 'tasks') },
];

for (const example of links) {
  test(`TC-batch-sessions-02 a junction at ${example.name} is refused and nothing outside the session is deleted`, () => {
    mkdirSync(projects, { recursive: true });
    mkdirSync(temp, { recursive: true });
    mkdirSync(dirname(example.link()), { recursive: true });
    symlinkSync(example.to(), example.link(), 'junction');
    const before = snapshot(outside);

    const result = clearSession(main, 'S1');

    assert.equal(result.ok, false);
    assert.match(result.reason, /A link or not a plain folder on the way/);
    assert.equal(result.reason.split(example.link()).length, 2, result.reason);
    assert.deepEqual(snapshot(outside), before);
  });
}

const bases = [
  { name: 'the projects folder', link: (home) => join(home, '.claude', 'projects'), files: ['subagents/agent-x.jsonl', 'tool-results/y.txt'] },
  { name: 'the claude temp folder', link: (home, temp) => join(temp, 'claude'), files: ['tasks/z.output'] },
];

for (const example of bases) {
  test(`TC-batch-sessions-02 a junction at ${example.name} itself is refused and nothing outside it is deleted`, () => {
    const home = mkdtempSync(join(dirname(main), 'home-'));
    const temp = mkdtempSync(join(dirname(main), 'temp-'));
    mkdirSync(join(home, '.claude'), { recursive: true });
    write(Object.fromEntries(example.files.map((file) => [join(outside, projectName(main), 'S1', file), 'not the session'])));
    symlinkSync(outside, example.link(home, temp), 'junction');
    const before = snapshot(outside);

    const result = clearSession(main, 'S1', { home, temp });

    assert.equal(result.ok, false);
    assert.ok(result.reason.includes(example.link(home, temp)), result.reason);
    assert.deepEqual(snapshot(outside), before);
  });
}

test('TC-batch-sessions-02 with plain folders the three session folders go and the rest of the session stays', () => {
  write({
    [join(projects, 'S1', 'subagents', 'agent-a.jsonl')]: 'a',
    [join(projects, 'S1', 'tool-results', 'x.txt')]: 'x',
    [join(temp, 'S1', 'tasks', 'b.output')]: 'b',
    [join(temp, 'S1', 'scratchpad', 'n.md')]: 'n',
  });

  const result = clearSession(main, 'S1');

  assert.equal(result.ok, true);
  assert.equal(result.removed.length, 3);
  assert.equal(existsSync(join(projects, 'S1', 'subagents')), false);
  assert.equal(existsSync(join(temp, 'S1', 'scratchpad', 'n.md')), true);
});

test('a file still in use is skipped and reported, and the rest of the folder goes', () => {
  const inUse = join(projects, 'S1', 'subagents', 'agent-live.jsonl');
  write({ [inUse]: 'live', [join(projects, 'S1', 'subagents', 'agent-done.jsonl')]: 'done', [join(projects, 'S1', 'tool-results', 'x.txt')]: 'x' });
  const unlink = (path) => {
    if (path === inUse) throw Object.assign(new Error('busy'), { code: 'EBUSY' });
    unlinkSync(path);
  };

  const result = clearSession(main, 'S1', { unlink });

  assert.equal(result.ok, true);
  assert.deepEqual(result.busy, [inUse]);
  assert.equal(existsSync(inUse), true);
  assert.equal(existsSync(join(projects, 'S1', 'subagents', 'agent-done.jsonl')), false);
  assert.equal(existsSync(join(projects, 'S1', 'tool-results')), false);
});
