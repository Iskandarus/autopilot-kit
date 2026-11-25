// After a session its owner ended by hand in its window: one notice, then no session until the owner's next word, which the relay loop reads as a stop or a go.

import { stopFile } from '../../service/state.mjs';
import { text } from '../../service/texts.mjs';
import { RETRY_MS, waitForOwner } from '../owner.mjs';

const ENDED_BY_HAND = 'ended_by_hand';

async function pendingWhenAnswered(context) {
  for (;;) {
    try {
      return await context.service.pendingEvents();
    } catch {
      if (context.halted || stopFile(context.stateDir)) return null;
      await context.sleep(RETRY_MS);
    }
  }
}

export async function waitAfterHand(context, session) {
  const events = await pendingWhenAnswered(context);
  if (!events || stopFile(context.stateDir) || events.some((event) => event.kind === 'stop')) return;
  const seen = events.reduce((newest, event) => Math.max(newest, event.id), 0);
  context.log({ event: 'waiting', reason: ENDED_BY_HAND, session: session.id });
  await context.service.notify(text('relaySessionClosedByHand', { why: session.why })).catch(() => null);
  await waitForOwner(context, seen);
}
