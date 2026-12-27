// Writes the leftovers line of the current session, taken from the shared ledger, at the end of the journal's "This session" before it rotates.

import { lstatSync, readFileSync } from 'node:fs';
import { ledgerPath, updateLedger } from '../../leftovers/ledger.mjs';
import { currentSession } from '../../runtime/active.mjs';
import { writeWhole } from '../rotate.mjs';
import { bodyOf, findSection, parseSections, renderSections, setBody } from '../sections.mjs';

const onDisk = (path) => {
  try {
    return lstatSync(path) !== null;
  } catch {
    return false;
  }
};

function leftoversLine(env, lock) {
  const session = currentSession(env);
  try {
    const mine = updateLedger(ledgerPath(env), (entries) => {
      const gone = entries.filter((entry) => entry.session === session && !onDisk(entry.path));
      const left = entries.filter((entry) => entry.session === session && !gone.includes(entry));
      return { entries: gone.length > 0 ? entries.filter((entry) => !gone.includes(entry)) : undefined, result: left };
    }, lock);
    if (!session || mine.length === 0) return '- leftovers: none in the ledger';
    const count = (state) => mine.filter((entry) => entry.state === state);
    const refused = count('refused');
    const named = refused.map((entry) => `${entry.path} (${entry.refusal?.reason ?? 'no reason recorded'})`).join(', ');
    const detail = `${count('in use').length} in use, ${count('left').length} left, ${refused.length} refused${refused.length > 0 ? `: ${named}` : ''}`;
    return `- leftovers: ${mine.length} in the ledger (${detail})`;
  } catch (error) {
    return `- leftovers: the ledger is not readable: ${error.message}`;
  }
}

export function noteLeftovers(journal, env = process.env, lock) {
  const sections = parseSections(readFileSync(journal, 'utf8'));
  const current = findSection(sections, ['This session']);
  if (!current || bodyOf(current) === '') return false;
  setBody(current, `${bodyOf(current)}
${leftoversLine(env, lock)}`);
  writeWhole(journal, renderSections(sections));
  return true;
}
