// Splits the arguments of a command into its options, with the values of those that take one, and its operands.

const valueOf = (word, text) => ({ ...word, text, raw: text });

/**
 * `short` holds the letters and `long` the names of the options that take a value; with `leading`, options end at the first operand,
 * as for a program that runs the rest as a command of its own.
 */
export function splitArgs(args, { short = '', long = [], leading = false } = {}) {
  const options = [];
  const operands = [];
  for (let index = 0; index < args.length; index += 1) {
    const word = args[index];
    const { text } = word;
    if (text === '--') {
      operands.push(...args.slice(index + 1));
      break;
    }
    if (text.startsWith('--')) {
      const equals = text.indexOf('=');
      const name = text.slice(2, equals < 0 ? undefined : equals);
      if (equals >= 0) options.push({ name, value: valueOf(word, text.slice(equals + 1)), word });
      else if (long.includes(name)) options.push({ name, value: args[++index] ?? null, word });
      else options.push({ name, value: null, word });
    } else if (text.startsWith('-') && text.length > 1) {
      for (let at = 1; at < text.length; at += 1) {
        const letter = text[at];
        if (!short.includes(letter)) {
          options.push({ name: letter, value: null, word });
          continue;
        }
        const attached = text.slice(at + 1);
        options.push({ name: letter, value: attached ? valueOf(word, attached) : (args[++index] ?? null), word });
        break;
      }
    } else if (leading) {
      operands.push(...args.slice(index));
      break;
    } else operands.push(word);
  }
  const has = (...names) => options.some((option) => names.includes(option.name));
  const values = (...names) => options.filter((option) => names.includes(option.name) && option.value).map((option) => option.value);
  return { options, operands, has, values };
}

/** The first operand of `args` as a subcommand, past the options and their values. */
export const subcommandOf = (args, valued = {}) => splitArgs(args, { ...valued, leading: true }).operands;
