// A local check marked `short` in a short cpu place with a cap of 3 minutes: a run past the cap gives no verdict and goes once more in the exclusive place the caller names.

import { appendFileSync } from 'node:fs';
import { runOneAsync } from '../../checks/run.mjs';
import { SHORT_MINUTES, SHORT_MS } from '../../resources/kinds.mjs';
import { noPlaceFor, runWithin, shortPlace, takePlace } from './places.mjs';

/** Runs `check` in a short place `named` as `{ step, what, minutes }` and answers its run; one that passed the cap is no verdict, so `exclusive()` runs it again with its usual limit and its row says `shortLimitPassed`. Answers `{ refusal, why }` when the queue gives no place, and a stop as any run does. */
export async function runShort(queue, named, check, { log, history, lessons, signal, exclusive }) {
  let place;
  try {
    place = await takePlace(queue, shortPlace(named), { signal });
  } catch (error) {
    return { refusal: noPlaceFor(named.step, check.name, error.message), why: error.message };
  }
  const ran = await runWithin(place, () => runOneAsync(check, log, { history, lessons, signal, capMs: SHORT_MS, place }), signal);
  if (!ran.overrun) return ran;
  appendFileSync(log, `(the short run of ${check.name} passed ${SHORT_MINUTES} min, which gives no verdict; it runs again in an exclusive place)\n\n`);
  const again = await exclusive();
  return again.refusal ? again : { ...again, row: { ...again.row, shortLimitPassed: true } };
}
