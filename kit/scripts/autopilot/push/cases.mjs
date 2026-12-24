// What a push reads of the task's issue: the URL its card is opened by, and the unit and integration cases with no test on the pushed head.

import { missingCases, readCases } from '../parallel/cases.mjs';
import { issueRead } from '../parallel/issues.mjs';
import { reasonOf } from '../parallel/card/write.mjs';

/** The issue as `{url, cases}`, where `cases` holds `missingCases` when a test is missing or `casesUnread` when the issue could not be read; never throws. */
export function pushedIssue(root, worktree, issue) {
  try {
    const { url, body } = issueRead(root, issue);
    const missing = missingCases(worktree, readCases(body).cases);
    return { url, cases: missing.length > 0 ? { missingCases: missing } : {} };
  } catch (error) {
    return { url: null, cases: { casesUnread: reasonOf(error) } };
  }
}
