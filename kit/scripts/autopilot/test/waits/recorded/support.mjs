// Issues of other repositories as recorded blockers, `[number, state, state_reason, repository]` of the fake GitHub, and the requests that left this repository.

export const ELSEWHERE = 'other-owner/other-repo';
export const linkOf = (number) => `https://github.com/${ELSEWHERE}/issues/${number}`;
export const outside = (number, state = 'open', reason = null) => [number, state, reason, ELSEWHERE];
export const nameless = (number) => [number, 'open', null, null];

export const CLOSED_OTHERWISE = [
  { reason: 'not_planned', state: 'cancelled' },
  { reason: 'duplicate', state: 'cancelled' },
  { reason: null, state: 'unknown', why: 'it is closed with no reason that says whether it was done' },
];

export const leftHere = ({ commands }) => commands.filter((line) => line.includes('other-owner'));
