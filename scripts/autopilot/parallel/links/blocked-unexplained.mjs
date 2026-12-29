// Lists the open issues of this repository on a Blocked card that no open issue blocks and no line of a body names a wait of, from the board read and one REST read of blocked_by per card.

import { config } from '../../config/active.mjs';
import { restPages } from '../../gh-rest/rest.mjs';
import { authorJudge, authorOf } from '../../issues/authors.mjs';
import { waitsIn } from '../waits/state.mjs';
import { boardItems, STATUS } from '../project.mjs';
import { refusalLine } from './parents-done.mjs';
import { readBlockers } from '../rows/conflicts.mjs';
import { hasOpen } from '../waits/recorded.mjs';

const LIST = 'repos/{owner}/{repo}/issues';

function blockedCards(root) {
  return boardItems(root)
    .filter(({ content, status }) => content?.type === 'Issue' && status === STATUS.blocked && !(content.repository && content.repository !== config().repository))
    .map(({ content }) => content.number);
}

const namesWait = (root, issue, judge) => waitsIn(root, issue.number, { body: issue.body, ...authorOf(issue), labels: (issue.labels ?? []).map(({ name }) => name) }, judge).length > 0;

/** `{blockedWithoutBlocker: [{number, title}]}` when some are listed, `{blockedNotRead}` with one line naming the issues whose blockers a read refused; empty with no Blocked card. */
export function blockedWithoutBlocker(root) {
  try {
    const cards = blockedCards(root);
    if (cards.length === 0) return {};
    const issues = new Map(restPages(root, LIST).filter((issue) => !issue.pull_request).map((issue) => [issue.number, issue]));
    const judge = authorJudge(root);
    const listed = [];
    const unread = [];
    for (const number of cards.filter((card) => issues.has(card))) {
      const blockers = readBlockers(root, number);
      if (blockers === null) unread.push(number);
      else if (!hasOpen(blockers) && !namesWait(root, issues.get(number), judge)) listed.push({ number, title: issues.get(number).title });
    }
    return {
      ...(listed.length > 0 ? { blockedWithoutBlocker: listed } : {}),
      ...(unread.length > 0 ? { blockedNotRead: `The blockers of ${unread.map((number) => `issue ${number}`).join(', ')} are not readable.` } : {}),
    };
  } catch (error) {
    return { blockedNotRead: refusalLine(error) };
  }
}
