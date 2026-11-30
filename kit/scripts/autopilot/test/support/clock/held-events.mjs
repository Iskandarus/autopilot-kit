// An in-process stand-in for the events long poll of the service: it records each poll and holds it until its signal aborts, unless the script answers it.

import { ServiceError } from '../../../service/api.mjs';

/** `answer(poll)` gets the 1-based number of the poll and returns the events to answer with, or undefined to hold it. */
export function heldEvents(clock, answer = () => undefined) {
  const polls = [];
  const acks = [];
  async function events({ after, wait, limit, signal }) {
    polls.push({ after, wait, limit, at: clock.now() });
    const answered = answer(polls.length);
    if (answered) return answered;
    return new Promise((resolve, reject) => {
      const cut = () => reject(new ServiceError('The service at http://stub does not answer: AbortError', 0));
      if (signal.aborted) cut();
      else signal.addEventListener('abort', cut, { once: true });
    });
  }
  return { polls, acks, events, ack: async (id) => { acks.push(id); } };
}
