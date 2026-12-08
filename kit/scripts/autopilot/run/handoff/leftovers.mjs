// Writes the leftovers line of the current session, taken from the shared ledger, at the end of the journal's "This session" before it rotates.

import { lstatSync, readFileSync } from 'node:fs';
import { ledgerPath, updateLedger } from '../../leftovers/ledger.mjs';
import { writeWhole } from '../rotate.mjs';
import { bodyOf, findSection, parseSections, renderSections, setBody } from '../sections.mjs';

const onDisk = (path) => {
  try {
    return lstatSync(path) !== null;
  } catch {
    return false;
  }
};

function leftoversLine(env) {
  const session = env.CLAUDE_CODE_SESSION_ID;
  try {
    const mine = updateLedger(ledgerPath(env), (entries) => {
      const gone = entries.filter((entry) => entry.session === session && !onDisk(entry.path));
      const left = entries.filter((entry) => entry.session === session && !gone.includes(entry));
      return { entries: gone.length > 0 ? entries.filter((entry) => !gone.includes(entry)) : undefined, result: left };
    });
    if (!session || mine.length === 0) return '- leftovers: none in the ledger';
    const refused = mine.filter((entry) => entry.state === 'refused');
    const detail = refused.length > 0 ? ` (${refused.length} refused: ${refused.map((entry) => entry.path).join(', ')})` : '';
    return `- leftovers: ${mine.length} in the ledger${detail}`;
  } catch (error) {
    return `- leftovers: the ledger is not readable: ${error.message}`;
  }
}

export function noteLeftovers(journal, env = process.env) {
  const sections = parseSections(readFileSync(journal, 'utf8'));
  const current = findSection(sections, ['This session']);
  if (!current) return false;
  setBody(current, [bodyOf(current), leftoversLine(env)].filter((part) => part !== '').join('\n'));
  writeWhole(journal, renderSections(sections));
  return true;
}
