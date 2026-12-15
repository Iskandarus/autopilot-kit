// The card's Test on field says what is still left to check; empty means nothing is left.

import { config } from '../../config/active.mjs';
import { BOTH_TEST_ON, GROUP, TEST_ON_BY_GROUP } from '../../config/devices/lists.mjs';
import { reasonOf } from '../card/write.mjs';
import { addOptions, createSelectField } from './options.mjs';
import { findField, readSelect, trySetSelect } from './select.mjs';

export const TEST_ON_FIELD = 'Test on';
export const TEST_ON_OPTIONS = [TEST_ON_BY_GROUP[GROUP.DESKTOP], TEST_ON_BY_GROUP[GROUP.MOBILE], BOTH_TEST_ON];
export const TEST_ON_DESCRIPTIONS = { Desktop: 'Still to check on Windows', Mobile: 'Still to check on the Android emulator', Both: 'Still to check on Windows and on the Android emulator', Browser: 'Still to check in the browser' };
const NOTHING_LEFT = 'none';
const FLAG = '--test-on';

/** The options the board offers: Browser joins them when `testers` names a browser group. */
export const testOnOptions = () => (config().testers[GROUP.BROWSER] ? [...TEST_ON_OPTIONS, TEST_ON_BY_GROUP[GROUP.BROWSER]] : TEST_ON_OPTIONS);

/** Whether the configuration names a tester, the only case the board needs Test on. */
export const hasTesters = () => Object.keys(config().testers).length > 0;

const values = () => [...testOnOptions(), NOTHING_LEFT];

export function ensureTestOnField(root) {
  if (findField(root, TEST_ON_FIELD)) return false;
  createSelectField(root, TEST_ON_FIELD, testOnOptions(), TEST_ON_DESCRIPTIONS);
  return true;
}

/** Adds the options the field lacks, as addOptions answers; nothing when the board has no such field. */
export function ensureTestOnOptions(root) {
  const field = findField(root, TEST_ON_FIELD);
  return field ? addOptions(root, field, testOnOptions(), TEST_ON_DESCRIPTIONS) : { added: [], waiting: null, refused: null };
}

/** Sets Test on of the issue's card, or clears it for `none`; the card is opened when `opened` is not given. */
export function assignTestOn({ root }, number, name, opened) {
  return trySetSelect(root, number, TEST_ON_FIELD, name === NOTHING_LEFT ? null : name, name, opened);
}

const refusal = () => `Test on is one of ${values().join(', ')}.`;

/** The value of `--test-on` in the flags of a step, or the reason it is refused. */
export function testOnFlag(flags) {
  if (flags.length === 0) return { value: null, reason: null };
  if (flags.length !== 2 || flags[0] !== FLAG) return { value: null, reason: `The only flag here is ${FLAG} <value>.` };
  return values().includes(flags[1]) ? { value: flags[1], reason: null } : { value: null, reason: refusal() };
}

export function testOnStep(context, [number, name]) {
  if (name === undefined) {
    try {
      return { ok: true, testOn: readSelect(context.root, number, TEST_ON_FIELD) };
    } catch (error) {
      return { ok: false, reason: reasonOf(error) };
    }
  }
  if (!values().includes(name)) return { ok: false, reason: refusal() };
  const set = assignTestOn(context, number, name);
  return set.ok ? { ok: true, testOn: name === NOTHING_LEFT ? null : name } : { ok: false, reason: set.reason };
}
