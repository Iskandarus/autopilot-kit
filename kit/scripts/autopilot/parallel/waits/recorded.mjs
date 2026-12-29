// The recorded blockers of an issue, GitHub's own dependencies: those of this repository by number, any other only by its link with the state a wait has.

import { isOwnRepository } from '../links/children.mjs';
import { addressOf } from './lines.mjs';
import { shownIssue } from './state.mjs';

const REPOSITORY = /\/repos\/([^/]+\/[^/]+)\/?$/;

/** `{own: [{number, state, reason}], outside: [{link, state, reason?}]}` of what GitHub answers, closed ones too; throws when the issue one entry names is not known. */
export function recordedIn(entries) {
  const recorded = { own: [], outside: [] };
  for (const { repository_url: url, number, state, state_reason: reason = null } of entries) {
    const repository = REPOSITORY.exec(url)?.[1];
    const address = repository ? addressOf(`https://github.com/${repository}/issues/${number}`) : null;
    if (!address) throw new Error('The blockers are not readable: the repository or the number of one is not known.');
    if (isOwnRepository(repository)) recorded.own.push({ number, state, reason });
    else recorded.outside.push(shownIssue(address.link, { state, state_reason: reason }));
  }
  return recorded;
}

export const isOpen = ({ state }) => String(state).toLowerCase() === 'open';

/** Whether a wait still holds its task: only what is done does not. */
export const isLeft = ({ state }) => state !== 'done';

/** The open blockers of this repository. */
export const openAmong = ({ own }) => own.filter(isOpen);

export const openNumbers = (blockers) => openAmong(blockers).map(({ number }) => number);

export const hasOpen = ({ own, outside }) => [...own, ...outside].some(isOpen);

export const countOf = ({ own, outside }) => own.length + outside.length;

/** The waits of the lines and the blockers outside, `blockers` null when they are not known, each link once: of two that name it, the first that is not done. */
export function withRecorded(waits, blockers) {
  const named = new Map();
  for (const wait of [...waits, ...(blockers?.outside ?? [])]) {
    const key = (wait.link ?? wait.until).toLowerCase();
    if (!named.has(key) || named.get(key).state === 'done') named.set(key, wait);
  }
  return [...named.values()];
}
