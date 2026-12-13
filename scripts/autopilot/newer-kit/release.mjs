// A kit release tag is v<major>, v<major>.<minor> or v<major>.<minor>.<patch>; a part left out counts as 0.

const RELEASE = /^v(\d+)(?:\.(\d+))?(?:\.(\d+))?$/;

/** The three numbers of a release tag, or null when the tag is not a release. */
export function parseRelease(tag) {
  const found = typeof tag === 'string' ? RELEASE.exec(tag) : null;
  return found ? [1, 2, 3].map((part) => Number(found[part] ?? 0)) : null;
}

/** Negative, zero or positive as the release `a` is older than, the same as or newer than `b`; null when either is not a release. */
export function compareReleases(a, b) {
  const [left, right] = [parseRelease(a), parseRelease(b)];
  if (!left || !right) return null;
  return left.map((part, index) => part - right[index]).find((difference) => difference !== 0) ?? 0;
}
