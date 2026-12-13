// What ready and ask answer when the state file cannot be used before they post: after the post a mark that is not kept goes into the answer instead.

import { stateReason } from '../service/state.mjs';

/** Runs `step()`, which throws a `StateFileError` only while it has posted nothing, and turns that into an answer to call `again` again. */
export async function retryBeforePost(again, step) {
  try {
    return await step();
  } catch (error) {
    return { ok: false, retry: true, reason: `This call sent nothing to the owner, as ${stateReason(error)}. Call ${again} again.` };
  }
}
