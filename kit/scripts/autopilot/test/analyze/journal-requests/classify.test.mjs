import assert from 'node:assert/strict';
import { test } from 'node:test';
import { journalOnly } from '../../../runtime/claude-code/transcripts/bookkeeping.mjs';

const JOURNAL = '.git/autopilot/run-2026-10-18-1753.md';
const bash = (command) => ({ name: 'Bash', input: { command } });

for (const [example, command, counted] of [
  ['a heredoc body holds &&, ; and |', `cat >> ${JOURNAL} <<'EOF'\n- a && gh pr merge 1; c | rm -rf x\nEOF`, true],
  ['a heredoc ends and a step follows', `cat >> ${JOURNAL} <<'EOF'\n- a\nEOF\nnode scripts/autopilot/skill.mjs next`, false],
  ['a quoted ; in a sed expression', `sed -i 's/a;gh pr merge 1/c/' ${JOURNAL}`, true],
  ['a quoted && in an echo piped to tee', `echo "- a && gh pr merge 1" | tee -a ${JOURNAL}`, true],
  ['a here-string is not a heredoc', `tee -a ${JOURNAL} <<< "a"\ngh pr merge 1`, false],
  ['a write to the history file', `echo x >> .git/autopilot/run-2026-10-18-1753.history.md`, false],
  ['a write to the events file', `echo '{}' >> .git/autopilot/run-2026-10-18-1753.events.jsonl`, false],
  ['a read of the journal alone', `sed -n '1,20p' ${JOURNAL}`, false],
  ['a log chained onto a real step', `node scripts/autopilot/skill.mjs log qa '{"issue":1}' && node scripts/autopilot/skill.mjs ready 1 2 "x"`, false],
]) {
  test(`TC-journal-no-own-call-04 a command is split only outside heredocs and quotes, and only the journal itself counts: ${example}`, () => {
    assert.equal(journalOnly([bash(command)]), counted);
  });
}

test('TC-journal-no-own-call-04 a request with no tool call and an edit of another file are not journal requests', () => {
  assert.equal(journalOnly([]), false);
  assert.equal(journalOnly([{ name: 'Edit', input: { file_path: 'C:/work/example-wt/ops-a/.scratch/review-1.md' } }]), false);
});
