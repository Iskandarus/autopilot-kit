// A configuration, a list and a tree the local check is tried on; plain objects, nothing is written to disk.

const FOLDER = 'kit/scripts/fixture';

export const file = (name) => `${FOLDER}/${name}.test.mjs`;

export const TREE = ['windows', 'second', 'git', 'posix', 'live', 'plain'].map(file);

export const SUITE = { name: 'node --test', run: ['node', '--test', 'kit/scripts/**/*.test.mjs'], ownTemp: true };

export const localCheck = (files = [file('windows'), file('second'), file('git')], fields = {}) => ({
  name: 'node --test (this computer only)',
  run: ['node', '--test', ...files],
  local: true,
  ownTemp: true,
  timeoutMinutes: 15,
  ...fields,
});

export const configOf = (...always) => ({ checks: { runOn: 'hybrid', always } });

export const GOOD = () => configOf(localCheck(), { ...SUITE });

export const listOf = (rows) => ['| File | Test | Skipped when | Reason |', '|---|---|---|---|', ...rows.map(([name, when]) => `| \`${file(name)}\` | \`a title\` | ${when} | a reason |`)].join('\n');

export const ROWS = [['windows', 'off Windows'], ['second', 'off Windows'], ['git', 'no .git'], ['posix', 'on Windows'], ['live', 'no live variable']];

export const GOOD_LIST = listOf(ROWS);
