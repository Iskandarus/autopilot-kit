// A model of how Claude Code matches the deny rules of a settings file: a "*" is any text, a trailing ":*" ends a literal prefix of whole words, letter case counts and a run of spaces is one. It does not split a chain, drop quotes or skip a leading variable, so Claude Code refuses some commands it lets through.

const BASH_ENTRY = /^Bash\((.*)\)$/s;
const PREFIX_RULE = /^(.+):\*$/s;

const ruleOf = (entry) => BASH_ENTRY.exec(entry)?.[1].trim();
const prefixOf = (entry) => PREFIX_RULE.exec(ruleOf(entry) ?? '')?.[1];

function wildcard(rule) {
  const source = rule.replace(/[.+?^${}()|[\]\\'"]/g, '\\$&').replaceAll('*', '.*');
  const lastWordIsOptional = source.endsWith(' .*') && rule.split('*').length === 2;
  return new RegExp(`^${lastWordIsOptional ? `${source.slice(0, -3)}( .*)?` : source}$`, 's');
}

function refuses(entry, command) {
  const rule = ruleOf(entry);
  if (rule === undefined) return false;
  const text = command.replace(/[ \t]+/g, ' ');
  const prefix = prefixOf(entry);
  if (prefix !== undefined) return text === prefix || text.startsWith(`${prefix} `);
  return wildcard(rule).test(text);
}

/** The entries of `deny` that refuse `command`. */
export const refusedBy = (deny, command) => deny.filter((entry) => refuses(entry, command));

/** The entries of `deny` whose `*` stands before a trailing `:*`, where Claude Code expands no `*`. */
export const starredPrefixes = (deny) => deny.filter((entry) => prefixOf(entry)?.includes('*'));

/** The `Bash(...)` entries of `deny` that no row of `table`, pairs of an entry and its command, names. */
export function unnamedEntries(deny, table) {
  const named = new Set(table.map(([entry]) => entry));
  return deny.filter((entry) => ruleOf(entry) !== undefined && !named.has(entry));
}
