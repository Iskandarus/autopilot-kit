import { mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';

const SKILL_FILE = fileURLToPath(new URL('../../../../.claude/skills/autopilot/SKILL.md', import.meta.url));
const CAP_WORDS = '.claude/agents/';

const services = [];

async function startWith(files) {
  const service = await fakeService();
  services.push(service);
  fakeGitHub();
  const context = { ...mainFolder(), service: service.client() };
  if (files) {
    const folder = join(context.root, '.claude', 'agents');
    mkdirSync(folder, { recursive: true });
    for (const [name, content] of Object.entries(files)) writeFileSync(join(folder, name), content);
  }
  const result = await steps.start(context);
  return { result, caps: result.warnings.filter((warning) => warning.includes(CAP_WORDS)) };
}

const agent = (...lines) => `---\nname: x\n${lines.join('\n')}\n---\nBody.\n`;

afterEach(async () => {
  await Promise.all(services.splice(0).map((service) => service.close()));
});

test('TC-agent-turn-caps-01 files with a cap and Agent denied draw no warning', async () => {
  const { caps } = await startWith({
    'fixer.md': agent('maxTurns: 40', 'disallowedTools: Agent'),
    'reviewer.md': agent('maxTurns: 80', 'disallowedTools: Agent'),
    'author.md': agent('maxTurns: 150', 'disallowedTools: Read, Agent'),
  });

  assert.deepEqual(caps, []);
});

test('TC-agent-turn-caps-02 a file with no cap is warned with the cap of its kind and start is not ok', async () => {
  const fixer = await startWith({ 'fixer.md': agent('disallowedTools: Agent') });

  assert.equal(fixer.caps.length, 1);
  assert.match(fixer.caps[0], /^\.claude\/agents\/fixer\.md /);
  assert.match(fixer.caps[0], /maxTurns: 40\b/);
  assert.equal(fixer.result.ok, false);

  const others = await startWith({ 'reviewer.md': agent('disallowedTools: Agent'), 'test-designer.md': agent('disallowedTools: Agent'), 'backend.md': agent('disallowedTools: Agent') });

  assert.deepEqual(others.caps.map((warning) => /maxTurns: (\d+)/.exec(warning)[1]), ['150', '80', '80']);
});

test('TC-agent-turn-caps-03 a file that may start agents is warned to deny Agent and only then', async () => {
  const bare = await startWith({ 'reviewer.md': agent('maxTurns: 80') });
  const denyOther = await startWith({ 'reviewer.md': agent('maxTurns: 80', 'disallowedTools: Bash') });
  const allowsAgent = await startWith({ 'reviewer.md': agent('maxTurns: 80', 'tools: Read, Agent') });

  for (const { caps } of [bare, denyOther, allowsAgent]) {
    assert.equal(caps.length, 1);
    assert.match(caps[0], /^\.claude\/agents\/reviewer\.md /);
    assert.match(caps[0], /deny `?Agent`? in disallowedTools/);
    assert.doesNotMatch(caps[0], /maxTurns/);
  }

  const allowlist = await startWith({ 'reviewer.md': agent('maxTurns: 80', 'tools: Read, Bash') });
  const task = await startWith({ 'reviewer.md': agent('maxTurns: 80', 'disallowedTools: Task') });

  assert.deepEqual(allowlist.caps, []);
  assert.deepEqual(task.caps, []);
});

test('TC-agent-turn-caps-04 each file is warned for what it lacks, in file name order, and a bad cap is no cap', async () => {
  const { caps } = await startWith({
    'c-neither.md': agent('description: x'),
    'a-cap-only.md': agent('maxTurns: 40'),
    'b-deny-only.md': agent('disallowedTools: Agent'),
  });

  assert.equal(caps.length, 3);
  assert.match(caps[0], /a-cap-only\.md.*deny Agent/);
  assert.doesNotMatch(caps[0], /maxTurns/);
  assert.match(caps[1], /b-deny-only\.md.*maxTurns: 150/);
  assert.doesNotMatch(caps[1], /deny Agent/);
  assert.match(caps[2], /c-neither\.md.*maxTurns: 150.*deny Agent/);

  const zero = await startWith({ 'x.md': agent('maxTurns: 0', 'disallowedTools: Agent') });
  const word = await startWith({ 'x.md': agent('maxTurns: abc', 'disallowedTools: Agent') });
  const quoted = await startWith({ 'x.md': agent('maxTurns: "40"', 'disallowedTools: Agent') });
  const body = await startWith({ 'x.md': `---\ndisallowedTools: Agent\n---\nmaxTurns: 40\n` });
  const crlf = await startWith({ 'x.md': agent('maxTurns: 40', 'disallowedTools: Agent').replace(/\n/g, '\r\n') });
  const open = await startWith({ 'x.md': '---\nmaxTurns: 40\ndisallowedTools: Agent\nBody.\n' });

  assert.equal(zero.caps.length, 1);
  assert.equal(word.caps.length, 1);
  assert.deepEqual(quoted.caps, []);
  assert.equal(body.caps.length, 1);
  assert.match(body.caps[0], /maxTurns/);
  assert.deepEqual(crlf.caps, []);
  assert.equal(open.caps.length, 1);
  assert.match(open.caps[0], /maxTurns.*deny Agent/);
});

test('TC-agent-turn-caps-05 no agents folder, an empty one and one with only README.md draw no cap warning', async () => {
  const none = await startWith(null);
  const empty = await startWith({});
  const readme = await startWith({ 'README.md': '# Agents\n' });

  assert.deepEqual([none.caps, empty.caps, readme.caps], [[], [], []]);
});

test('TC-agent-turn-caps-06 the skill says a stop on the turn cap is a recovery brief and not a round', () => {
  const skill = readFileSync(SKILL_FILE, 'utf8');
  const recovery = skill.split('\n').find((line) => line.startsWith('- **Recovery brief**'));
  const rounds = skill.split('\n').find((line) => line.startsWith('**Rounds.**'));

  assert.match(recovery, /turn cap/);
  assert.match(recovery, /no report/);
  assert.match(recovery, /fresh agent/);
  assert.match(rounds, /turn cap/);
  assert.match(rounds, /not a round/);
  assert.match(`${recovery}${rounds}`, /recovery brief/);
});
