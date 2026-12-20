// The git arguments that read a task's change the same whatever git settings the machine has.

const FIXED = ['--no-color', '--no-ext-diff', '--no-textconv', '--no-renames', '--no-relative', '--ignore-submodules=none'];

/** The arguments listing the paths a range changed, NUL separated, a moved file listed by both its paths. */
export const changedPathsArgs = (range) => ['diff', '--name-only', '-z', ...FIXED, range];

/** The arguments printing the text of a range's diff, fixed for `git patch-id`. */
export const patchTextArgs = (range) => ['-c', 'core.quotepath=false', 'diff', ...FIXED, '-U3', '--diff-algorithm=default', '--src-prefix=a/', '--dst-prefix=b/', '--indent-heuristic', range];

export const pathsOf = (text) => text.split('\0').filter(Boolean);
