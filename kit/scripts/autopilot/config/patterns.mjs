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

const plainSegment = (segment) => segment !== '' && segment === segment.trim() && !segment.endsWith('.') && !/~[0-9]/.test(segment);

/** True for a path as git prints it unquoted: relative, with "/" between plain segments and no backslash, control character or NTFS short name. */
export const isPlainPath = (path) => typeof path === 'string' && !path.startsWith('"') && !/[\\\x00-\x1f\x7f]/.test(path) && path.split('/').every(plainSegment);

export const namedSegments = (text) => text.split('/').filter((segment) => segment !== '' && segment !== '.');

/** A configured entry read without case, "." and empty segments, with `covers` for a lower-case plain path; null when it is no plain pattern. */
export function strictEntry(entry) {
  const plain = typeof entry === 'string' ? namedSegments(entry.toLowerCase()).join('/') : '';
  const pattern = isPlainPath(plain) ? `${plain}${entry.endsWith('/') ? '/' : ''}` : null;
  const parsed = pattern && parsePattern(pattern);
  if (!parsed) return null;
  const folder = parsed.tree && parsed.prefix !== '' ? parsed.prefix.slice(0, -1) : null;
  return { ...parsed, covers: (path) => path === folder || matchesPattern(pattern, path) };
}

/** The folder or file git reads for the pattern, without a trailing slash. */
export const patternRoot = (pattern) => parsePattern(pattern).prefix.replace(/\/$/, '') || '.';

/** True for a pattern of files anywhere in the project: the tree form with no folder before it. */
export const isAnywhere = (pattern) => parsePattern(pattern)?.tree === true && parsePattern(pattern).prefix === '';
