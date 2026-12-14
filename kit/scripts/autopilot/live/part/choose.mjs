// The choice for one merge: nothing, the whole set, or the part of it the changed paths reach, with the tests that read whole folders.

import { matchesPattern } from '../../config/patterns.mjs';
import { reaching } from './graph.mjs';

const matchesAny = (patterns, path) => patterns.some((pattern) => matchesPattern(pattern, path));

const full = (why, path, of) => (path === undefined ? { runs: 'full', why, of } : { runs: 'full', why, path, of });

function mapped(map, path, tests) {
  let found = null;
  for (const entry of map.filter((candidate) => matchesAny(candidate.paths, path))) {
    if (entry.tests.length === 0) found ??= new Set();
    const named = [...tests].filter((test) => matchesAny(entry.tests, test));
    if (named.length > 0) found = new Set([...(found ?? []), ...named]);
  }
  return found;
}

/** The choice for the changed paths of a commit, given its graph `{files, reverse}` and the rule. */
export function choose(rule, graph, changed) {
  const counted = changed.filter((path) => !rule.paths || matchesAny(rule.paths, path)).sort();
  if (counted.length === 0) return { runs: 'none' };
  const tests = new Set([...graph.files].filter((path) => matchesAny(rule.tests, path)));
  const of = tests.size;
  const shared = counted.find((path) => matchesAny(rule.shared, path));
  if (shared !== undefined) return full('shared', shared, of);
  const part = new Set();
  for (const path of counted) {
    const reached = [...reaching(graph.reverse, path)].filter((reachedPath) => tests.has(reachedPath));
    const named = mapped(rule.map, path, tests);
    const known = reached.length > 0 || named !== null || matchesAny(rule.tests, path);
    if (!known) return full('unknown', path, of);
    for (const test of [...reached, ...(named ?? [])]) part.add(test);
  }
  for (const path of counted) {
    for (const entry of rule.alongside.filter((candidate) => matchesAny(candidate.paths, path))) for (const test of tests) if (matchesAny(entry.tests, test)) part.add(test);
  }
  if (of > 0 && part.size === of) return full('everything', undefined, of);
  return { runs: 'part', tests: [...part].sort(), of };
}
