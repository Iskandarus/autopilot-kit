// The words of a kit command: its mode, its options with a value and the two flags of an update.

const USAGE = [
  'usage: node scripts/autopilot/kit/kit.mjs install --from <source> --ref <tag> [--project <folder>]',
  '       node scripts/autopilot/kit/kit.mjs update --ref <tag> [--from <source>] [--project <folder>] [--json] [--allow-replace]',
];

const VALUED = ['--from', '--ref', '--project'];
const FLAGS = ['--json', '--allow-replace'];

class UsageError extends Error {}

export const usageLines = (error) => {
  if (error instanceof UsageError) return [`kit: ${error.message}`, USAGE.join('\n')];
  throw error;
};

/** The command as `{mode, from, ref, project, flags}`; throws what `usageLines` prints for words it does not take. */
export function parse(argv) {
  const [mode, ...rest] = argv;
  if (mode !== 'install' && mode !== 'update') throw new UsageError(`unknown command ${mode ?? '(none)'}`);
  const options = {};
  const given = new Set();
  for (let index = 0; index < rest.length; index += 1) {
    const word = rest[index];
    if (FLAGS.includes(word)) {
      if (mode !== 'update') throw new UsageError(`${word} is an option of update only`);
      given.add(word);
      continue;
    }
    const value = rest[(index += 1)];
    if (!VALUED.includes(word) || value === undefined || FLAGS.includes(value)) throw new UsageError(`unknown or empty option ${word}`);
    options[word.slice(2)] = value;
  }
  if (!options.ref) throw new UsageError('--ref <tag> is required');
  if (mode === 'install' && !options.from) throw new UsageError('install needs --from <source>');
  return { mode, ...options, flags: FLAGS.filter((flag) => given.has(flag)) };
}
