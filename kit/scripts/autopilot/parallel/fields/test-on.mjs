// The card's Test on field says what is still left to check; empty means nothing is left.

import { issueView } from '../issues.mjs';
import { createSelectField } from './options.mjs';
import { findField, readSelect, trySetSelect } from './select.mjs';

export const TEST_ON_FIELD = 'Test on';
export const TEST_ON_OPTIONS = ['Desktop', 'Mobile', 'Both'];
export const TEST_ON_DESCRIPTIONS = { Desktop: 'Still to check on Windows', Mobile: 'Still to check on the Android emulator', Both: 'Still to check on Windows and on the Android emulator' };
const NOTHING_LEFT = 'none';
const VALUES = [...TEST_ON_OPTIONS, NOTHING_LEFT];
const FLAG = '--test-on';

export function ensureTestOnField(root) {
  if (findField(root, TEST_ON_FIELD)) return false;
  createSelectField(root, TEST_ON_FIELD, TEST_ON_OPTIONS, TEST_ON_DESCRIPTIONS);
  return true;
}

export function assignTestOn({ root }, number, name) {
  return trySetSelect(root, issueView(root, number).url, TEST_ON_FIELD, name === NOTHING_LEFT ? null : name, name);
}

const refusal = () => `Test on is one of ${VALUES.join(', ')}.`;

/** The value of `--test-on` in the flags of a step, or the reason it is refused. */
export function testOnFlag(flags) {
  if (flags.length === 0) return { value: null, reason: null };
  if (flags.length !== 2 || flags[0] !== FLAG) return { value: null, reason: `The only flag here is ${FLAG} <value>.` };
  return VALUES.includes(flags[1]) ? { value: flags[1], reason: null } : { value: null, reason: refusal() };
}

export function testOnStep(context, [number, name]) {
  if (name === undefined) {
    try {
      return { ok: true, testOn: readSelect(context.root, issueView(context.root, number).url, TEST_ON_FIELD) };
    } catch (error) {
      return { ok: false, reason: error.message.split('\n')[0] };
    }
  }
  if (!VALUES.includes(name)) return { ok: false, reason: refusal() };
  const set = assignTestOn(context, number, name);
  return set.ok ? { ok: true, testOn: name === NOTHING_LEFT ? null : name } : { ok: false, reason: set.reason };
}
