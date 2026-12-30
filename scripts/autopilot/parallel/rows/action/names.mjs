// The names an action of `next` can have, who can carry one out beside a role or a tester group, and the actions as `{name, by, reason}`.

export const ACTIONS = Object.freeze(['wait', 'block', 'unblock', 'ask', 'plan', 'design', 'begin', 'author', 'push', 'review', 'test', 'reopen', 'ready', 'merge', 'lead']);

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
export const plan = byLead('plan');

/** A wait for `by`, or for no one who acts when null. */
export const waitFor = (by, reason) => ({ name: 'wait', by, reason });
export const waitForOwner = (reason) => waitFor(OWNER, reason);

export const design = (reason) => ({ name: 'design', by: TEST_DESIGNER, reason });
export const begin = (role, reason) => ({ name: 'begin', by: role, reason });

export const author = (role, reason) => ({ name: 'author', by: role, reason });
export const push = byLead('push');
/** A review by `by`, the reviewer or the Lead. */
export const review = (by, reason) => ({ name: 'review', by, reason });
/** A check by the testers of `groups`. */
export const testBy = (groups, reason) => ({ name: 'test', by: groups.join(', '), reason });
export const reopen = byLead('reopen');
export const ready = byLead('ready');
export const merge = byLead('merge');
