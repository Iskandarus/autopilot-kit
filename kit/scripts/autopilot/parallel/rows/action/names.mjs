// The names an action of `next` can have, who can carry one out beside a role or a tester group, and the actions as `{name, by, reason}`.

export const ACTIONS = Object.freeze(['wait', 'block', 'unblock', 'ask', 'design', 'begin', 'author', 'push', 'review', 'test', 'reopen', 'ready', 'merge', 'lead']);

const LEAD = 'lead';
const OWNER = 'owner';
export const REVIEWER = 'reviewer';
export const TEST_DESIGNER = 'test-designer';

const byLead = (name) => (reason) => ({ name, by: LEAD, reason });

/** What needs the Lead's judgment, cannot be read or fits no other action. */
export const toLead = byLead('lead');
export const block = byLead('block');
export const unblock = byLead('unblock');
export const ask = byLead('ask');

/** A wait for `by`, or for no one who acts when null. */
export const waitFor = (by, reason) => ({ name: 'wait', by, reason });
export const waitForOwner = (reason) => waitFor(OWNER, reason);

export const design = (reason) => ({ name: 'design', by: TEST_DESIGNER, reason });
export const begin = (role, reason) => ({ name: 'begin', by: role, reason });
