import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { handedOff, missingHandoffNote } from '../../../run/handoff/missing.mjs';

const NOTE = '- relay: session S1 ended with the closing line but without log handoff; the next session rotates its notes first';

const event = (name, data = {}) => ({ ts: '2026-10-18T12:00:00Z', event: name, ...data });

test('TC-closing-line-anywhere-06 the line a host writes for a session with no handoff after its session_start is the one the next session reads', () => {
  assert.equal(missingHandoffNote('S1'), NOTE);
  assert.equal(handedOff([event('session_start', { session: 'S1' }), event('ready', { issue: 4, session: 'S1' })], 'S1'), false);
});

test('TC-closing-line-anywhere-06 a session that handed off counts as handed, and one with no session_start is unknown', () => {
  assert.equal(handedOff([event('session_start', { session: 'S1' }), event('handoff', { reason: 'batch' })], 'S1'), true);
  assert.equal(handedOff([event('session_start', { session: 'S0' })], 'S1'), null);
});

test('TC-closing-line-anywhere-06 a rotatedLate handoff logged inside the session is not its own', () => {
  assert.equal(handedOff([event('session_start', { session: 'S1' }), event('handoff', { rotatedLate: true })], 'S1'), false);
});

test('TC-closing-line-anywhere-06 a rotatedLate handoff logged after the next session_start is the handoff of the earlier session', () => {
  assert.equal(handedOff([event('session_start', { session: 'S1' }), event('session_start', { session: 'S2' }), event('handoff', { rotatedLate: true })], 'S1'), true);
});
