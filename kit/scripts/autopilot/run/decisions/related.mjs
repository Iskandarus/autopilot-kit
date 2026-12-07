// The decisions that already answer a question: entries sharing enough words with it, from every file and every archive.

import { entriesOf, nameOf } from './entries.mjs';
import { archiveTexts } from './archive.mjs';
import { allDecisionTexts } from './files.mjs';

export const SHARED_WORDS = 3;
export const SHARED_PART = 1 / 3;
const WORD_LENGTH = 4;
const STOP_WORDS = new Set([
  'about', 'after', 'also', 'before', 'been', 'does', 'each', 'from', 'have', 'into', 'issue', 'more', 'only', 'other', 'owner',
  'should', 'some', 'task', 'than', 'that', 'their', 'them', 'then', 'there', 'they', 'this', 'what', 'when', 'which', 'will', 'with', 'would', 'your',
]);

const wordsOf = (text) => new Set(text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word) => word.length >= WORD_LENGTH && !STOP_WORDS.has(word)));

function covers(asked, entry) {
  const own = [...wordsOf(entry)];
  const shared = own.filter((word) => asked.has(word)).length;
  return shared >= SHARED_WORDS && shared >= own.length * SHARED_PART;
}

export function relatedDecisions(root, question) {
  const asked = wordsOf(question);
  return [...allDecisionTexts(root), ...archiveTexts(root)].flatMap(entriesOf).filter((entry) => covers(asked, entry)).map(nameOf);
}
