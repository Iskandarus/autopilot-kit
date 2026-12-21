// Lists the open issues of this repository on a Blocked card that no open issue blocks, from the board read and one REST read of blocked_by per card.

import { config } from '../config/active.mjs';
import { restPages } from '../gh-rest/rest.mjs';
import { boardItems, STATUS } from '../parallel/project.mjs';
import { refusalLine } from '../parallel/links/parents-done.mjs';
import { openBlockers } from '../parallel/rows/conflicts.mjs';

const LIST = 'repos/{owner}/{repo}/issues';

function blockedCards(root) {
  return boardItems(root)
    .filter(({ content, status }) => content?.type === 'Issue' && status === STATUS.blocked && !(content.repository && content.repository !== config().repository))
    .map(({ content }) => content.number);
}

/** `{blockedWithoutBlocker: [{number, title}]}` when some are listed, `{blockedNotRead}` with one line naming the issues whose blockers a read refused; empty with no Blocked card. */
export function blockedWithoutBlocker(root) {
  try {
    const cards = blockedCards(root);
    if (cards.length === 0) return {};
    const titles = new Map(restPages(root, LIST).filter((issue) => !issue.pull_request).map((issue) => [issue.number, issue.title]));
    const listed = [];
    const unread = [];
    for (const number of cards.filter((card) => titles.has(card))) {
      const blockers = openBlockers(root, number);
      if (blockers === null) unread.push(number);
      else if (blockers.length === 0) listed.push({ number, title: titles.get(number) });
    }
    return {
      ...(listed.length > 0 ? { blockedWithoutBlocker: listed } : {}),
      ...(unread.length > 0 ? { blockedNotRead: `The blockers of ${unread.map((number) => `issue ${number}`).join(', ')} are not readable.` } : {}),
    };
  } catch (error) {
    return { blockedNotRead: refusalLine(error) };
  }
}
