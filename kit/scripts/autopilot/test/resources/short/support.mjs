import { readState, request } from '../support.mjs';
import { main } from '../../../resources/resources.mjs';

/** A short, an alone and a shared place on `cpu`; `request` gives the usual exclusive one. */
export const short = (holder, extra = {}) => request(holder, { exclusive: false, short: true, minutes: 3, ...extra });
export const alone = (holder, extra = {}) => request(holder, { alone: true, ...extra });
export const shared = (holder, extra = {}) => request(holder, { exclusive: false, ...extra });

/** The state of every place in `dir` by its holder. */
export const states = (dir) => Object.fromEntries(readState(dir).map((place) => [place.holder, place.state]));

/** One call of the command on the folder and the clock of `setup()`. */
export async function command(argv, { dir, clock }, deps = {}) {
  const out = [];
  const err = [];
  const code = await main(argv, { dir, now: clock.now, sleep: clock.sleep, alive: () => true, watch: null, out: (text) => out.push(text), err: (text) => err.push(text), ...deps });
  return { code, out: out.join('\n'), err: err.join('\n') };
}
