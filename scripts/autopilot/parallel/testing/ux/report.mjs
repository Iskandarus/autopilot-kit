// The text of a UX report: one line for each rule, "<ID>: pass", "<ID>: fail" or "<ID>: not checked: <reason>", with a note allowed after pass and fail.

export const PASS = 'pass';
export const FAIL = 'fail';
export const NOT_CHECKED = 'not checked';

const LINE = /^(UX-[^\s:]+):(.*)$/;
const STATE = /^(pass|fail|not checked)(?::(.*))?$/;
const MEANINGFUL = /[\p{L}\p{N}]/u;
const SHOWN = 40;

export const isReason = (value) => typeof value === 'string' && MEANINGFUL.test(value);

function readLine(id, rest) {
  const [, state, note = ''] = STATE.exec(rest.trim()) ?? [];
  if (!state) return { fault: `${id} has the unknown state "${rest.trim().slice(0, SHOWN)}", not ${PASS}, ${FAIL} or ${NOT_CHECKED}: <reason>` };
  if (state !== NOT_CHECKED) return { entry: { state } };
  return isReason(note) ? { entry: { state, reason: note.trim() } } : { fault: `${id} is ${NOT_CHECKED} with no reason` };
}

/** The report `text` for the rules `ids` as `{rules}`, each ID with its `state` and `reason`, or every fault in it as `{faults}`. */
export function parseReport(text, ids) {
  const rules = new Map();
  const faults = [];
  text.replace(/^\uFEFF/, '').split(/\r?\n/).forEach((raw, at) => {
    const line = raw.trim();
    if (line === '') return;
    const [, id, rest] = LINE.exec(line) ?? [];
    if (!id) faults.push(`line ${at + 1} is not of the form <ID>: <state>`);
    else if (!ids.includes(id)) faults.push(`${id} is not a rule`);
    else if (rules.has(id)) faults.push(`${id} is there twice`);
    else {
      const { entry, fault } = readLine(id, rest);
      rules.set(id, entry);
      if (fault) faults.push(fault);
    }
  });
  faults.push(...ids.filter((id) => !rules.has(id)).map((id) => `${id} has no line`));
  return faults.length > 0 ? { faults } : { rules: Object.fromEntries(rules) };
}
