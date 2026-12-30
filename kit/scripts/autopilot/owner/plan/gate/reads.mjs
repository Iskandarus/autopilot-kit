// The reads the plans of many rows are judged by, each made once for all of them: the parents and the texts from the batched read of the rows, the rest from GitHub and git.

import { once } from '../../../gh-rest/once.mjs';
import { familyOf } from '../../../parallel/links/children.mjs';
import { readIssue } from '../../../parallel/rows/read.mjs';
import { signedInLogin } from '../record.mjs';
import { refinedAgreementOf } from '../refined/record.mjs';
import { issueOf } from '../snapshot.mjs';
import { listRefs } from './begun.mjs';

const ALL_BRANCHES = ['refs/heads', 'refs/remotes/origin'];

/** A reader by number that keeps what `read` answered or threw for each. */
function onceEach(read) {
  const kept = new Map();
  return (number) => {
    if (!kept.has(number)) kept.set(number, once(() => read(number)));
    return kept.get(number)();
  };
}

/** The parent of a row, read alone when the batch did not hold it whole; throws when the batch was refused, as the same call would be again. */
function parentOf(root, read, number) {
  if (read.refusal) throw read.refusal;
  const known = readIssue(read, number)?.parent;
  return known === undefined ? familyOf(root, number).parent : known;
}

/** The `reads` of `taskInPlan` and the `refs` of `isBegun` for the rows `read` holds; a row with no parent counts as never linked, since its timeline is not read. */
export function sharedReads(root, read) {
  const login = once(() => signedInLogin(root));
  return {
    reads: {
      parentOf: onceEach((number) => parentOf(root, read, number)),
      formerParentOf: () => null,
      agreementOf: onceEach((parent) => refinedAgreementOf(root, parent, login())),
      bodyOf: onceEach((number) => readIssue(read, number)?.body ?? issueOf(root, number).body),
    },
    refs: once(() => listRefs(root, ALL_BRANCHES, '')),
  };
}
