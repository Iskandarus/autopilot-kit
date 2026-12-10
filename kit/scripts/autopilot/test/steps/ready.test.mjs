import { mainFolder, worktreeFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { connect } from '../../service/api.mjs';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';

const ISSUE = 7012;
const PR = 7205;
const BRANCH = 'ops/demo-gates';
const TABLE = '| ID | Kind | Level | Given / When / Then | Covers |\n|---|---|---|---|---|\n';
const casesBody = (...rows) => `## Test cases\n\n${TABLE}${rows.join('\n')}\n`;
const unitRow = (id) => `| ${id} | happy | unit | Given a, when b, then c | AC1 |`;
const TOOLS = /^(flutter|dart|node)/;

let service;
let github;
let context;

function arrange({ body, pull = {}, ...options } = {}) {
  github = fakeGitHub({
    issues: { [ISSUE]: { state: 'OPEN', labels: [], title: 'Gates', ...(body === undefined ? {} : { body }) } },
    board: { [ISSUE]: 'In progress' },
    pulls: { [PR]: { branch: BRANCH, ...pull } },
    ...options,
  });
}

const ready = () => steps.ready(context, [String(ISSUE), String(PR), 'Adds', 'gates.']);

beforeEach(async () => {
  service = await fakeService({ rows: [{ issue: ISSUE, title: 'Gates', status: 'progress' }] });
  context = { ...mainFolder(), service: connect({ url: service.url, token: service.token }) };
  worktreeFolder(context.root, BRANCH);
});

afterEach(() => service.close());

test('TC-quality-gates-02 ready names a unit case with no test and posts no card', async () => {
  arrange({ body: casesBody(unitRow('TC-demo-03')), testFiles: { 'app/test/other_test.dart': "test('TC-demo-99 other', () {});" } });

  const result = await ready();

  assert.equal(result.ok, false);
  assert.match(result.reason, /TC-demo-03/);
  assert.doesNotMatch(result.reason, /TC-demo-99/);
  assert.deepEqual(service.state.cards, []);
});

test('TC-quality-gates-04 ready names an unticked line of the pull request description and posts no card', async () => {
  arrange({ pull: { body: '## Done\n\n- [x] AC1 done\n- [ ] AC2 covered by a test\n' } });

  const result = await ready();

  assert.equal(result.ok, false);
  assert.match(result.reason, /- \[ \] AC2 covered by a test/);
  assert.doesNotMatch(result.reason, /AC1/);
  assert.deepEqual(service.state.cards, []);
});

test('TC-quality-gates-04 ready asks for a rebase when the branch head lacks origin/main, and posts no card', async () => {
  arrange({ containsMain: false });

  const result = await ready();

  assert.equal(result.ok, false);
  assert.match(result.reason, /rebase on origin\/main/);
  assert.deepEqual(service.state.cards, []);
  assert.ok(github.commands.includes('git fetch origin'));
});

test('ready refuses an issue with no Test cases section, and takes None with a reason', async () => {
  arrange({ body: '## Goal\n\nx\n' });

  const refused = await ready();

  assert.equal(refused.ok, false);
  assert.match(refused.reason, /no Test cases section/);
  assert.match(refused.reason, /None \(<reason>\)/);
  assert.deepEqual(service.state.cards, []);

  github.issues[ISSUE].body = '## Test cases\n\nNone (a change to the docs only)\n';
  assert.deepEqual(await ready(), { ok: true });
  assert.equal(service.state.cards.length, 1);
});

test('ready takes a unit case whose test carries its ID', async () => {
  arrange({ body: casesBody(unitRow('TC-demo-03')), testFiles: { 'app/test/demo_test.dart': "test('TC-demo-03 works', () {});" } });

  assert.deepEqual(await ready(), { ok: true });
});

test('ready refuses in order: closed, conflict, rebase, description, cases, checks', async () => {
  arrange({ body: '', containsMain: false, failing: ['node scripts/check-repo-form.mjs'], pull: { state: 'CLOSED', mergeable: 'CONFLICTING', body: '- [ ] x' } });
  const pull = github.pulls[PR];
  const lifts = [
    () => {},
    () => { pull.state = 'OPEN'; },
    () => { pull.mergeable = 'MERGEABLE'; },
    () => { github.containsMain = true; },
    () => { pull.body = ''; },
    () => { github.issues[ISSUE].body = casesBody(unitRow('TC-demo-03')); },
    () => { github.issues[ISSUE].body = '## Test cases\n\nNone (x)\n'; },
  ];
  const reasons = [];
  for (const lift of lifts) {
    lift();
    reasons.push((await ready()).reason);
  }

  const expected = [/not open/, /conflicts with main/, /rebase on origin\/main/, /unticked/, /no Test cases section/, /TC-demo-03/, /check-repo-form/];
  expected.forEach((pattern, index) => assert.match(reasons[index], pattern));
});

test('ready runs the app checks for what the branch changed, and stops at the first failed one, naming it with the log', async () => {
  arrange({ pull: { files: ['app/lib/a.dart', 'scripts/x.mjs'] }, failing: ['flutter test', 'dart format'] });

  const result = await ready();

  assert.equal(result.ok, false);
  assert.match(result.reason, /Failed on the branch head: dart format\. The output is in /);
  const log = result.reason.match(/in (.*\.log)\./)[1];
  assert.ok(log.includes('autopilot'));
  assert.match(readFileSync(log, 'utf8'), /=> dart format failed/);
  assert.doesNotMatch(readFileSync(log, 'utf8'), /=> flutter test/);
  assert.deepEqual(github.commands.filter((line) => TOOLS.test(line)), [
    'node scripts/check-repo-form.mjs',
    'flutter pub get',
    'dart format --output=none --set-exit-if-changed lib test integration_test',
  ]);
  assert.deepEqual(service.state.cards, []);
});

test('TC-logs-cleanup-06 ready names its check log by the issue, not by the pull request', async () => {
  arrange({ pull: { files: ['app/lib/a.dart'] }, failing: ['flutter test'] });

  const result = await ready();

  const log = result.reason.match(/in (.*\.log)\./)[1];
  assert.equal(log, join(github.commonDir, 'autopilot', 'logs', `ready-${ISSUE}-abc1234.log`));
});

test('ready runs the repo form check, then the script tests, when only docs changed', async () => {
  arrange({ pull: { files: ['docs/x.md'] } });

  assert.deepEqual(await ready(), { ok: true });
  assert.deepEqual(github.commands.filter((line) => TOOLS.test(line)), ['node scripts/check-repo-form.mjs', NODE_COMMAND]);
});

test('ready does not count an unticked line inside a fenced block or an HTML comment', async () => {
  const description = [
    '## Done',
    '',
    '- [x] AC1 done',
    '',
    '```md',
    '- [ ] an example in a fence',
    '```',
    '',
    '~~~',
    '- [ ] an example in a tilde fence',
    '~~~',
    '',
    '<!-- - [ ] a hint in a comment -->',
    '<!--',
    '- [ ] a hint in a long comment',
    '-->',
    '',
  ].join('\n');
  arrange({ pull: { body: description }, body: casesBody(unitRow('TC-demo-03')), testFiles: { 'app/test/demo_test.dart': "test('TC-demo-03 works', () {});" } });

  assert.deepEqual(await ready(), { ok: true });
});

test('ready still names an unticked line that follows a closed fence and a closed comment', async () => {
  arrange({ pull: { body: '```\n- [ ] in a fence\n```\n<!-- - [ ] hidden -->\n- [ ] real item\n' } });

  const result = await ready();

  assert.equal(result.ok, false);
  assert.match(result.reason, /real item/);
  assert.doesNotMatch(result.reason, /in a fence|hidden/);
});

const APP_COMMANDS = [
  'flutter pub get',
  'dart format --output=none --set-exit-if-changed lib test integration_test',
  'flutter analyze',
  'flutter test',
];
const FORM_COMMAND = 'node scripts/check-repo-form.mjs';
const NODE_COMMAND = 'node --test scripts/**/*.test.mjs';

test('TC-ready-design-docs-01 ready runs the app checks for a change to docs/design/system only', async () => {
  arrange({ pull: { files: ['docs/design/system/colour.md'] } });

  assert.deepEqual(await ready(), { ok: true });
  assert.deepEqual(github.commands.filter((line) => TOOLS.test(line)), [FORM_COMMAND, ...APP_COMMANDS, NODE_COMMAND]);
  assert.equal(service.state.cards.length, 1);
});

test('TC-ready-design-docs-02 ready runs the repo form check, then the script tests, for paths outside the rule', async () => {
  for (const path of ['docs/x.md', 'docs/design/screens/home.md', 'docs/design/system-notes.md', 'appendix/a.md']) {
    arrange({ pull: { files: [path] } });

    assert.deepEqual(await ready(), { ok: true }, path);
    assert.deepEqual(github.commands.filter((line) => TOOLS.test(line)), [FORM_COMMAND, NODE_COMMAND], path);
  }
});

test('TC-ready-design-docs-03 ready runs the app checks once, then the script tests, for design documents and scripts', async () => {
  arrange({ pull: { files: ['docs/design/system/scales.md', 'scripts/x.mjs'] } });

  assert.deepEqual(await ready(), { ok: true });
  assert.deepEqual(github.commands.filter((line) => TOOLS.test(line)), [
    FORM_COMMAND,
    ...APP_COMMANDS,
    NODE_COMMAND,
  ]);
});

test('TC-tokens-css-source-03 ready runs the form check and the script tests for tokens.css only', async () => {
  arrange({ pull: { files: ['docs/design/mockups/tokens.css'] } });

  assert.deepEqual(await ready(), { ok: true });
  assert.deepEqual(github.commands.filter((line) => TOOLS.test(line)), [FORM_COMMAND, NODE_COMMAND]);
});

test('TC-tokens-css-source-03 ready names a failed node --test for tokens.css and posts no card', async () => {
  arrange({ pull: { files: ['docs/design/mockups/tokens.css'] }, failing: ['node --test'] });

  const result = await ready();

  assert.equal(result.ok, false);
  assert.match(result.reason, /node --test/);
  assert.deepEqual(service.state.cards, []);
});

test('TC-tokens-css-source-04 ready runs the script tests once after the form check for every kind of change', async () => {
  const cases = [
    [['app/lib/a.dart'], [FORM_COMMAND, ...APP_COMMANDS, NODE_COMMAND]],
    [['docs/x.md'], [FORM_COMMAND, NODE_COMMAND]],
    [['.claude/agents/flutter.md'], [FORM_COMMAND, NODE_COMMAND]],
    [['.mcp.json'], [FORM_COMMAND, NODE_COMMAND]],
    [['scripts/x.mjs'], [FORM_COMMAND, NODE_COMMAND]],
  ];
  for (const [files, expected] of cases) {
    arrange({ pull: { files } });

    assert.deepEqual(await ready(), { ok: true }, files[0]);
    assert.deepEqual(github.commands.filter((line) => TOOLS.test(line)), expected, files[0]);
  }
});

test('TC-ready-design-docs-04 ready names the failed flutter test for a design document change and posts no card', async () => {
  arrange({ pull: { files: ['docs/design/system/scales.md'] }, failing: ['flutter test'] });

  const result = await ready();

  assert.equal(result.ok, false);
  assert.match(result.reason, /flutter test/);
  const log = result.reason.match(/in (.*.log)./)[1];
  assert.ok(log.includes('autopilot'));
  assert.match(readFileSync(log, 'utf8'), /=> flutter test failed/);
  assert.deepEqual(service.state.cards, []);
});

const RU_SUMMARY = '\u0414\u043e\u0431\u0430\u0432\u043b\u0435\u043d\u044b \u043f\u0440\u043e\u0432\u0435\u0440\u043a\u0438.';
const RU_TITLE = '\u041f\u0440\u043e\u0432\u0435\u0440\u043a\u0438';

test('TC-steps-in-russian-04 ready sends the Russian summary and the --ru-title to the card', async () => {
  arrange();

  assert.deepEqual(await steps.ready(context, [String(ISSUE), String(PR), RU_SUMMARY, '--ru-title', RU_TITLE]), { ok: true });

  const [card] = service.state.cards;
  assert.equal(card.summary, RU_SUMMARY);
  assert.equal(card.title, RU_TITLE);
  assert.equal(card.issue, ISSUE);
  assert.equal(card.pr, PR);
});

test('TC-steps-in-russian-04 ready without --ru-title sends the English issue title', async () => {
  arrange();

  assert.deepEqual(await steps.ready(context, [String(ISSUE), String(PR), RU_SUMMARY]), { ok: true });

  assert.equal(service.state.cards[0].title, 'Gates');
  assert.equal(service.state.cards[0].summary, RU_SUMMARY);
});

for (const flag of ['--ru-question', '--ru-option']) {
  test(`TC-steps-in-russian-04 ready refuses ${flag} and posts no card`, async () => {
    arrange();

    const result = await steps.ready(context, [String(ISSUE), String(PR), RU_SUMMARY, flag, RU_TITLE]);

    assert.equal(result.ok, false);
    assert.match(result.reason, /ready takes only --ru-title/);
    assert.deepEqual(service.state.cards, []);
  });
}

test('TC-steps-in-russian-04 ready with a flag that has no value posts no card', async () => {
  arrange();

  const result = await steps.ready(context, [String(ISSUE), String(PR), RU_SUMMARY, '--ru-title']);

  assert.equal(result.ok, false);
  assert.match(result.reason, /--ru-title needs a value/);
  assert.deepEqual(service.state.cards, []);
});

test('TC-check-timeout-tree-05 ready refuses a timed-out check by name and carries it in timedOut', async () => {
  arrange({ pull: { files: ['app/lib/main.dart'] } });
  github.timingOut.add('flutter test');

  const result = await ready();

  assert.equal(result.ok, false);
  assert.match(result.reason, /Failed on the branch head: flutter test \(timed out\)\./);
  assert.deepEqual(result.timedOut, ['flutter test']);
  assert.deepEqual(service.state.cards, []);
});

test('TC-check-timeout-tree-05 ready answers timedOut [] for a check that fails with status 1', async () => {
  arrange({ pull: { files: ['app/lib/main.dart'] }, failing: ['flutter test'] });

  const result = await ready();

  assert.equal(result.ok, false);
  assert.match(result.reason, /Failed on the branch head: flutter test\./);
  assert.deepEqual(result.timedOut, []);
});
