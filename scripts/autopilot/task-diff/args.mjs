// The git arguments and environment that read a task's change the same whatever git settings the machine has.

const FIXED = ['--no-color', '--no-ext-diff', '--no-textconv', '--no-renames', '--no-relative', '--ignore-submodules=none', '-O/dev/null'];

const PATCH_SETTINGS = ['core.quotepath=false', 'core.bigfilethreshold=512m', 'core.attributesfile=/dev/null', 'diff.suppressblankempty=false'];

/** The arguments listing the paths a range changed, NUL separated, a moved file listed by both its paths. */
export const changedPathsArgs = (range) => ['diff', '--name-only', '-z', ...FIXED, range];

/** The arguments listing the lines added and deleted in each path a range changed, NUL separated, a moved file as both its paths. */
export const changedLinesArgs = (range) => ['diff', '--numstat', '-z', ...FIXED, range];

/** The arguments printing the text of a range's diff, fixed for the id of the change. */
export const patchTextArgs = (range) => [
  ...PATCH_SETTINGS.flatMap((setting) => ['-c', setting]),
  'diff', ...FIXED, '-U3', '--inter-hunk-context=0', '--diff-algorithm=default', '--indent-heuristic', '--full-index', '--submodule=short', '--src-prefix=a/', '--dst-prefix=b/', range,
];

/** The environment of a diff read: the one of the process without the variable that overrides the context width. */
export function diffEnvironment() {
  const { GIT_DIFF_OPTS: _dropped, ...rest } = process.env;
  return rest;
}

export const pathsOf = (text) => text.split('\0').filter(Boolean);
