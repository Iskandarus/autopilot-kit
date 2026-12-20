// Splits the arguments of ask and ready into the positional words, the Russian flags the bot side takes, --decisions-read and --solo, and those of the gates into the word of the model on where the heavy checks go and the rest.

const VALUE_FLAGS = { '--ru-question': 'ruQuestion', '--ru-option': 'ruOptions', '--ru-title': 'ruTitle' };
const SWITCHES = { '--decisions-read': 'decisionsRead', '--solo': 'solo' };

const WORDS = { '--here': 'here', '--cloud': 'cloud' };

/** Takes `--here "<why>"` or `--cloud "<why>"` out of `args`: `{ word, rest }`, `word` being `{ to, why }` or null, or `{ error }` for a flag with no reason or a second one. */
export function splitWord(args) {
  const at = args.findIndex((arg) => Object.hasOwn(WORDS, arg));
  if (at < 0) return { word: null, rest: args };
  const [flag, why = ''] = args.slice(at);
  if (!why.trim() || why.startsWith('--')) return { error: `${flag} needs the reason the checks go there: ${flag} "<why>".` };
  const rest = args.toSpliced(at, 2);
  if (rest.some((arg) => Object.hasOwn(WORDS, arg))) return { error: 'Give --here or --cloud once, not both.' };
  return { word: { to: WORDS[flag], why: why.trim() }, rest };
}

export function splitFlags(args) {
  const words = [];
  const flags = { ruQuestion: null, ruOptions: [], ruTitle: null, decisionsRead: false, solo: false };
  for (let index = 0; index < args.length; index += 1) {
    if (SWITCHES[args[index]]) {
      flags[SWITCHES[args[index]]] = true;
      continue;
    }
    const field = VALUE_FLAGS[args[index]];
    if (!field) {
      words.push(args[index]);
      continue;
    }
    index += 1;
    if (index >= args.length) return { error: `${args[index - 1]} needs a value.` };
    if (field === 'ruOptions') flags.ruOptions.push(args[index]);
    else flags[field] = args[index];
  }
  return { words, flags };
}
