// Which runs of `resources run` get a temp folder of their own: the one asked for with --temp, else a short run and a check that asks for it.

const WORDS = ['own', 'machine'];

/** Throws `error` made by `refuse` when `--temp` names neither `own` nor `machine`. */
export function checkTempWord({ temp }, refuse) {
  if (temp !== undefined && !WORDS.includes(temp)) throw refuse(`--temp is ${WORDS.join(' or ')}, not ${temp}`);
}

/** Whether a run with `options` of `check` gets a temp folder of its own. */
export const wantsOwnTemp = ({ temp, short }, check) => (temp === undefined ? Boolean(short) || check?.ownTemp === true : temp === 'own');
