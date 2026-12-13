// The machine's accounts file of the account tests with two entries, the names no answer and no log may hold, and the calls of a fake `aws` without their random parts.

import { ENTRY, writeAccounts } from '../support.mjs';

export const OTHER = { ...ENTRY, cluster: 'other-checks', bucket: 'other-checks-111122223333', executionRole: 'arn:aws:iam::111122223333:role/other-check-execution' };

/** Puts the entries `main`, with `fields` over its own, and `other` into the file. */
export const writeBoth = (fields = {}) => writeAccounts({ main: { ...ENTRY, ...fields }, other: OTHER });

export const NAMES = ['123456789012', 'autopilot-checks', ...ENTRY.subnets, ENTRY.securityGroup, 'autopilot-check-execution', 'autopilot-runner', '(autopilot)'];

export const namesIn = (text) => NAMES.filter((name) => text.includes(name));

const UUID = /[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g;

const withoutRandom = (text) => text.replace(UUID, '<uuid>').replace(/^.*[\\/](commit\.tar\.gz|parameter-\d+\.json)$/, '$1');

/** Every call of `fake` as its arguments and JSON parameters, with no unique id and no temp folder. */
export const callsOf = (fake) => fake.calls.map(({ args, parameters }) => ({ args: args.map(withoutRandom), parameters: JSON.parse(withoutRandom(JSON.stringify(parameters))) }));
