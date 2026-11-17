// A path pattern of the configuration: a file, a folder ending in "/", or "<folder>/**/*<suffix>" for the files under a folder whose names end so, or "**/*<suffix>" for such files anywhere, the root included.

const TREE = /^((?:[^*]+\/)*)\*\*\/\*([^*/]*)$/;

/** The pattern as `{prefix, suffix, tree}`, or null when it has another form. */
export function parsePattern(pattern) {
  if (typeof pattern !== 'string' || pattern === '' || pattern.startsWith('/') || pattern.split('/').includes('..')) return null;
  const tree = TREE.exec(pattern);
  if (tree && tree[1] === '' && tree[2] === '') return null;
  if (tree) return { prefix: tree[1], suffix: tree[2], tree: true };
  if (pattern.includes('*')) return null;
  return { prefix: pattern, suffix: '', tree: pattern.endsWith('/') };
}

export function matchesPattern(pattern, path) {
  const { prefix, suffix, tree } = parsePattern(pattern);
  return tree ? path.startsWith(prefix) && path.endsWith(suffix) : path === prefix;
}

/** The folder or file git reads for the pattern, without a trailing slash. */
export const patternRoot = (pattern) => parsePattern(pattern).prefix.replace(/\/$/, '') || '.';

/** True for a pattern of files anywhere in the project: the tree form with no folder before it. */
export const isAnywhere = (pattern) => parsePattern(pattern)?.tree === true && parsePattern(pattern).prefix === '';
