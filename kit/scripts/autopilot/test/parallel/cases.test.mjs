import '../support/temp.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { casesRefusal, deviceNeed, missingCases, readCases } from '../../parallel/cases.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';

const TABLE_HEAD = '| ID | Kind | Level | Given / When / Then | Covers |\n|---|---|---|---|---|\n';
const row = (id, kind, level) => `| ${id} | ${kind} | ${level} | Given a, when b, then c | AC1 |\n`;
const issueBody = (...rows) => `## Goal\n\nx\n\n## Test cases\n\n${TABLE_HEAD}${rows.join('')}\n## Dependencies\n\nNone.\n`;

test('TC-quality-gates-01 cases with a test named by their ID, at unit and integration level, are not missing', () => {
  fakeGitHub({
    testFiles: {
      'app/test/demo_test.dart': "test('TC-demo-01 pauses an upload', () {});",
      'scripts/demo/demo.test.mjs': "test('TC-demo-02 resumes', () => {});",
    },
  });
  const { cases } = readCases(issueBody(row('TC-demo-01', 'happy', 'unit'), row('TC-demo-02', 'edge', 'integration')));

  assert.deepEqual(cases, [
    { id: 'TC-demo-01', level: 'unit', struck: false },
    { id: 'TC-demo-02', level: 'integration', struck: false },
  ]);
  assert.deepEqual(missingCases('folder', cases), []);
});

test('TC-quality-gates-03 a struck row and a device row need no test, and a Python test matches by its slug form', () => {
  fakeGitHub({ testFiles: { 'app/test/demo_test.py': 'def test_tc_demo_06_x():\n    pass\n' } });
  const { cases } = readCases(issueBody(row('~~TC-demo-04~~', 'edge', 'unit'), row('TC-demo-05', 'happy', 'device'), row('TC-demo-06', 'error', 'unit')));

  assert.deepEqual(cases.map(({ id, struck, level }) => [id, struck, level]), [
    ['TC-demo-04', true, 'unit'],
    ['TC-demo-05', false, 'device'],
    ['TC-demo-06', false, 'unit'],
  ]);
  assert.deepEqual(missingCases('folder', cases), []);
});

test('a unit case whose ID is only a prefix of a test name, or sits in a file that is not a test, is missing', () => {
  fakeGitHub({ testFiles: { 'app/test/demo_test.dart': "test('TC-demo-010 other', () {});", 'scripts/demo/helper.mjs': "// TC-demo-07\n" } });
  const { cases } = readCases(issueBody(row('TC-demo-01', 'happy', 'unit'), row('TC-demo-07', 'happy', 'integration')));

  assert.deepEqual(missingCases('folder', cases), ['TC-demo-01', 'TC-demo-07']);
});

test('an issue is read as having no section, a None line, or a table', () => {
  assert.deepEqual(readCases('## Goal\n\nx\n'), { found: false, none: false, cases: [] });
  assert.deepEqual(readCases('## Test cases\n\nNone (a docs-only change)\n'), { found: true, none: true, cases: [] });
  assert.equal(readCases('## Test cases\n\nTBD\n').none, false);
});

test('a unit case named only in a comment or in another string is missing', () => {
  fakeGitHub({
    testFiles: {
      'app/test/demo_test.dart': "// TC-demo-01 is covered below\nexpect(label, 'TC-demo-02');\n",
      'scripts/demo/demo.test.mjs': "// TC-demo-03\nconst name = 'see TC-demo-04';\n",
      'app/test/demo_test.py': '# test_tc_demo_05\nNAME = "test_tc_demo_06"\n',
    },
  });
  const ids = ['TC-demo-01', 'TC-demo-02', 'TC-demo-03', 'TC-demo-04', 'TC-demo-05', 'TC-demo-06'];
  const { cases } = readCases(issueBody(...ids.map((id) => row(id, 'happy', 'unit'))));

  assert.deepEqual(missingCases('folder', cases), ids);
});

test('every declaration form of a test is found by its case ID', () => {
  fakeGitHub({
    testFiles: {
      'app/test/demo_test.dart': "testWidgets('TC-demo-01 shows', (tester) async {});\ntest(\n  'TC-demo-02 wraps',\n  () {},\n);\n",
      'scripts/demo/demo.test.mjs': 'test("TC-demo-03 doubles", () => {});\ntest(`TC-demo-04 ticks`, () => {});\n',
      'app/test/demo_test.py': 'async def test_tc_demo_05_x():\n    pass\n',
    },
  });
  const ids = ['TC-demo-01', 'TC-demo-02', 'TC-demo-03', 'TC-demo-04', 'TC-demo-05'];
  const { cases } = readCases(issueBody(...ids.map((id) => row(id, 'happy', 'unit'))));

  assert.deepEqual(missingCases('folder', cases), []);
});

test('TC-ready-test-helpers-01 a case ID is found as the first argument of a test helper or a group, and at the start of a line', () => {
  const forms = {
    'TC-x-01': "testLooks('TC-x-01 a', () {});",
    'TC-x-11': "blocTest<A, B>('TC-x-11 a', build: () {});",
    'TC-x-21': "group('TC-x-21 a', () {",
    'TC-x-31': "testWidgets(\n  'TC-x-31 a',\n  (tester) async {},\n);",
    'TC-x-41': "const names = [\n    'TC-x-41 '\n    'a',\n];",
    'TC-x-51': "testLooks(\n  'TC-x-51 a',\n  (tester) async {},\n);",
  };
  fakeGitHub({ testFiles: { 'app/test/forms_test.dart': Object.values(forms).join('\n') } });

  for (const id of Object.keys(forms)) assert.deepEqual(missingCases('folder', [{ id, level: 'unit', struck: false }]), [], id);
});

test('TC-ready-test-helpers-02 a case ID in a comment, an assertion message or a plain variable is not a test', () => {
  const lines = [
    '// TC-x-02 is covered elsewhere',
    "expect(a, b, reason: 'TC-x-02 failed');",
    "final id = 'TC-x-02';",
  ];
  for (const line of lines) {
    fakeGitHub({ testFiles: { 'app/test/forms_test.dart': line } });
    assert.deepEqual(missingCases('folder', [{ id: 'TC-x-02', level: 'unit', struck: false }]), ['TC-x-02'], line);
  }
});

const caseOf = (level, struck = false) => ({ id: 'TC-x-01', level, struck });

test('TC-device-case-groups-01 a device-windows case needs Desktop, a device-android case Mobile, one of each Both', () => {
  assert.equal(deviceNeed([caseOf('device-windows')], []), 'Desktop');
  assert.equal(deviceNeed([caseOf('device-android')], []), 'Mobile');
  assert.equal(deviceNeed([caseOf('device-windows'), caseOf('device-android')], []), 'Both');
});

test('TC-device-case-groups-02 a plain device case reads as Desktop and a level in capitals is read', () => {
  assert.equal(deviceNeed([caseOf('device')], ['docs/a.md']), 'Desktop');
  const { cases } = readCases(issueBody(row('TC-x-01', 'happy', 'Device-Android')));
  assert.equal(deviceNeed(cases, []), 'Mobile');
});

test('TC-device-case-groups-03 with no device case an app path needs Desktop and docs paths alone need nothing', () => {
  const unit = [caseOf('unit'), caseOf('integration')];
  const none = readCases('## Test cases\n\nNone (a change to the scripts)\n').cases;
  for (const cases of [unit, none]) {
    assert.equal(deviceNeed(cases, ['app/lib/x.dart']), 'Desktop');
    assert.equal(deviceNeed(cases, ['docs/a.md', 'README.md', 'docs/design/example-project.pen']), null);
    assert.equal(deviceNeed(cases, ['docs/a.md', 'app/test/x_test.dart']), 'Desktop');
  }
});

test('TC-device-case-groups-04 a struck device case does not count', () => {
  assert.equal(deviceNeed([caseOf('device-android', true)], ['app/lib/x.dart']), 'Desktop');
  assert.equal(deviceNeed([caseOf('device-windows', true), caseOf('device-android')], []), 'Mobile');
});

test('TC-device-case-groups-05 ready names only unit cases with no test and asks none of a device case at either level', () => {
  fakeGitHub({ testFiles: {} });
  const mixed = issueBody(
    row('TC-d-01', 'happy', 'unit'),
    row('TC-d-02', 'happy', 'device-windows'),
    row('TC-d-03', 'happy', 'device-android'),
    row('TC-d-04', 'happy', 'device'),
  );
  const refusal = casesRefusal('folder', mixed, 1);
  assert.match(refusal, /TC-d-01(?!\d)/);
  assert.doesNotMatch(refusal, /TC-d-0[234]/);

  const devices = issueBody(row('TC-d-02', 'happy', 'device-windows'), row('TC-d-03', 'happy', 'device-android'), row('TC-d-04', 'happy', 'device'));
  assert.equal(casesRefusal('folder', devices, 1), null);
});

test('TC-case-gate-tool-folder-01 a case declared by a test file under app/tool is not missing', () => {
  fakeGitHub({ testFiles: { 'app/tool/live_test.dart': "test('TC-case-gate-tool-folder-01 signs in', () {});" } });
  const { cases } = readCases(issueBody(row('TC-case-gate-tool-folder-01', 'happy', 'integration')));

  assert.deepEqual(missingCases('folder', cases), []);
});

test('TC-case-gate-tool-folder-02 a case that stands only in a comment of an app/tool test file is missing', () => {
  fakeGitHub({ testFiles: { 'app/tool/live_test.dart': "// TC-case-gate-tool-folder-02 is covered here\ntest('signs in', () {});" } });
  const { cases } = readCases(issueBody(row('TC-case-gate-tool-folder-02', 'edge', 'integration')));

  assert.deepEqual(missingCases('folder', cases), ['TC-case-gate-tool-folder-02']);
});

test('TC-case-gate-tool-folder-03 a case declared only in a non-test file under app/tool is missing', () => {
  fakeGitHub({ testFiles: { 'app/tool/build_helper.dart': "test('TC-case-gate-tool-folder-03 builds', () {});" } });
  const { cases } = readCases(issueBody(row('TC-case-gate-tool-folder-03', 'edge', 'integration')));

  assert.deepEqual(missingCases('folder', cases), ['TC-case-gate-tool-folder-03']);
});

test('TC-case-id-run-01 IDs later in the leading run of case IDs count as their tests', () => {
  fakeGitHub({ testFiles: { 'scripts/demo/run.test.mjs': "test('TC-a-01 TC-b-02 TC-c-03 prose names the run', () => {});" } });
  const { cases } = readCases(issueBody(row('TC-a-01', 'happy', 'unit'), row('TC-b-02', 'happy', 'unit'), row('TC-c-03', 'happy', 'unit')));

  assert.deepEqual(missingCases('folder', cases), []);
});

test('TC-case-id-run-02 an ID only in the prose, a comment or a non-test string of a test name is missing', () => {
  fakeGitHub({
    testFiles: {
      'scripts/demo/run.test.mjs': "test('TC-a-01 covers what TC-b-02 left', () => {});\n// TC-c-03 is covered elsewhere\nconst label = 'TC-d-04 is named';\n",
    },
  });
  const { cases } = readCases(issueBody(row('TC-b-02', 'edge', 'unit'), row('TC-c-03', 'edge', 'unit'), row('TC-d-04', 'edge', 'unit')));

  assert.deepEqual(missingCases('folder', cases), ['TC-b-02', 'TC-c-03', 'TC-d-04']);
});

test('TC-case-id-run-03 the Python def test_<id> form still counts its case', () => {
  fakeGitHub({ testFiles: { 'app/test/case_run_test.py': 'def test_tc_a_01_x():\n    pass\n\ndef test_tc_b_02_y():\n    pass\n' } });
  const { cases } = readCases(issueBody(row('TC-a-01', 'happy', 'unit'), row('TC-b-02', 'happy', 'unit')));

  assert.deepEqual(missingCases('folder', cases), []);
});

test('TC-case-id-run-04 a word in the name ends the leading run, so an ID after it is prose and is missing', () => {
  fakeGitHub({ testFiles: { 'scripts/demo/run.test.mjs': "test('TC-a-01 and TC-b-02 pass together', () => {});" } });
  const { cases } = readCases(issueBody(row('TC-b-02', 'error', 'unit')));

  assert.deepEqual(missingCases('folder', cases), ['TC-b-02']);
});

test('TC-case-id-run-05 a longer ID that starts with a case ID in the run does not count for the shorter one', () => {
  fakeGitHub({ testFiles: { 'scripts/demo/run.test.mjs': "test('TC-a-01 TC-b-021 prose', () => {});" } });
  const { cases } = readCases(issueBody(row('TC-b-02', 'edge', 'unit')));

  assert.deepEqual(missingCases('folder', cases), ['TC-b-02']);
});

const unitCase = (id) => ({ id, level: 'unit', struck: false });

test('TC-rust-case-names-01 a Rust test named after its case ID is found in every form of its declaration', () => {
  const forms = {
    'TC-demo-01': '#[test]\nfn tc_demo_01_x() {}',
    'TC-demo-02': '#[test]\nfn test_tc_demo_02_x() {}',
    'TC-demo-03': '#[tokio::test]\nasync fn tc_demo_03_x() {}',
    'TC-demo-04': '#[test]\npub fn tc_demo_04() {}',
    'TC-demo-05': 'mod tests {\n    #[tokio::test]\n    pub async fn tc_demo_05_x() {}\n}',
    'TC-demo-06': '#[test] fn tc_demo_06_x() {}',
    'TC-demo-07': '#[test] #[ignore = "slow"] pub(crate) fn tc_demo_07_x() {}',
  };
  fakeGitHub({ testFiles: { 'app/test/demo.rs': Object.values(forms).join('\n') } });

  for (const id of Object.keys(forms)) assert.deepEqual(missingCases('folder', [unitCase(id)]), [], id);
});

test('TC-rust-case-names-02 a longer number, a call, a comment, a string or a helper with the name of a case is not its Rust test', () => {
  const lines = [
    'fn tc_demo_010_x() {}',
    'tc_demo_01_x();',
    '// fn tc_demo_01_x()',
    '/// fn tc_demo_01_x',
    'let s = "fn tc_demo_01";',
    'fn helper_tc_demo_01() {}',
    '#[test] // [see] fn tc_demo_01_x()',
  ];
  for (const line of lines) {
    fakeGitHub({ testFiles: { 'app/test/demo.rs': line } });
    assert.deepEqual(missingCases('folder', [unitCase('TC-demo-01')]), ['TC-demo-01'], line);
  }
});
