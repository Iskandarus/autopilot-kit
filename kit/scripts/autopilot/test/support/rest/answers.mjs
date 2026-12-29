// The answers of the fake gh: a success with its output, and a REST failure as gh gives it, the error JSON on stdout and GitHub's line on stderr.

import { config } from '../../../config/active.mjs';

export const ISSUE_ID_BASE = 900000;

/** The head commit of a pull request, and of a worktree, that names none. */
export const DEFAULT_HEAD = 'feed'.repeat(10);

export const issueUrl = (number) => `https://github.com/owner/repo/issues/${number}`;
export const pullUrl = (number) => `https://github.com/owner/repo/pull/${number}`;

export const ok = (stdout = '') => ({ ok: true, status: 0, timedOut: false, stdout, stderr: '' });
export const json = (value) => ok(JSON.stringify(value));

/** One recorded blocker as GitHub answers it. */
export const blockerAnswer = ([number, state, reason = null, repository = config().repository]) => ({ number, state, state_reason: reason, ...(repository === null ? {} : { repository_url: `https://api.github.com/repos/${repository}` }) });

/** A failed REST call answered `status` with `message`. */
export const httpError = (status, message) => ({
  ok: false,
  status: 1,
  timedOut: false,
  stdout: JSON.stringify({ message, documentation_url: 'https://docs.github.com/rest', status: String(status) }),
  stderr: `gh: ${message} (HTTP ${status})`,
});

/** A failure a test planted: a text is gh's stderr, an object gives `{stdout, stderr}`. */
export const planted = (failure) => ({ ok: false, status: 1, timedOut: false, stdout: '', stderr: '', ...(typeof failure === 'string' ? { stderr: failure } : failure) });
