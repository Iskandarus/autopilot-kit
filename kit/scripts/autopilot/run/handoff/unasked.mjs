// The questions a journal holds in the fixed form `- [ ] owner: <question>` that were never asked: what refuses a handoff and what start names.

import { existsSync, readFileSync } from 'node:fs';

const UNASKED_LINE = /^- \[ \] owner:[ \t]*(\S.*?)\s*$/i;

/** The unticked `owner:` lines of the whole journal, as their questions in order. */
export function unaskedQuestions(journal) {
  if (!existsSync(journal)) return [];
  return readFileSync(journal, 'utf8').split('\n').map((line) => line.match(UNASKED_LINE)?.[1]).filter(Boolean);
}

const hasReason = (data) => typeof data.unasked === 'string' && data.unasked.trim() !== '';

function refusal(questions) {
  const count = questions.length;
  const noun = count === 1 ? 'question' : 'questions';
  return `The journal holds ${count} ${noun} the owner was never asked. Ask each with ask <issue> or ask --new and tick its line, decide yourself what the decisions files leave to the team and tick it, or repeat with "unasked": "<why they cannot be asked now>" in the data.`;
}

/** What the unasked questions do to `log <name>`: `{refused}` with the answer to give, `{unasked}` for the answer of a handoff that goes on, or `{}`. */
export function unaskedGate(journal, name, data) {
  const questions = name === 'handoff' || name === 'run_finished' ? unaskedQuestions(journal) : [];
  if (questions.length === 0) return {};
  if (name === 'handoff' && (data.rotatedLate === true || hasReason(data))) return { unasked: questions };
  return { refused: { ok: false, unasked: questions, reason: refusal(questions) } };
}
