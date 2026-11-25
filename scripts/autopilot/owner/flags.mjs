// Splits the arguments of ask and ready into the positional words, the Russian flags the bot side takes, --decisions-read and --solo.

const VALUE_FLAGS = { '--ru-question': 'ruQuestion', '--ru-option': 'ruOptions', '--ru-title': 'ruTitle' };
const SWITCHES = { '--decisions-read': 'decisionsRead', '--solo': 'solo' };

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
