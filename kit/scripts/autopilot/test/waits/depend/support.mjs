import { mainFolder } from '../../support/sandbox.mjs';
import { config, useConfig } from '../../../config/active.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';

useConfig({ ...config(), repository: 'owner/repo' });

export const LINK = 'https://github.com/other-owner/other-repo/issues/593';
export const READ_LINE = 'gh api repos/other-owner/other-repo/issues/593';

export const BODY = '## Goal\n\nSomething.\n\n## Done when\n\n- [ ] it works  \n\n## Dependencies\n\n none.\n';

export function world(fields = {}, options = {}) {
  const journal = [];
  const github = fakeGitHub({ journal, issues: { 7501: { state: 'OPEN', labels: [], body: BODY, ...fields } }, ...options });
  github.elsewhere = { 'other-owner/other-repo#593': { state: 'open' } };
  return { github, journal, context: mainFolder() };
}

export const writes = (github) => github.restCalls.filter(({ line }) => /--method (?:PATCH|POST)/.test(line));
export const patches = (github) => github.restCalls.filter(({ line }) => line.includes('--method PATCH'));
export const otherReads = (github) => github.restCalls.filter(({ line }) => line.includes('other-owner/'));
