// An in-process stand-in for the events long poll of the service: it records each poll and holds it until its signal aborts, unless the script answers it; `open` and `openMax` count the requests in flight.

import { ServiceError } from '../../../service/api.mjs';

/** `answer(poll)` gets the 1-based number of the poll and returns the events to answer with, or undefined to hold it. */
export function heldEvents(clock, answer = () => undefined) {
  const polls = [];
  const acks = [];
  const service = { polls, acks, open: 0, openMax: 0, ack: async (id) => { acks.push(id); } };
  async function events({ after, wait, limit, signal }) {
    polls.push({ after, wait, limit, at: clock.now() });
    service.open += 1;
    service.openMax = Math.max(service.openMax, service.open);
    try {
      const answered = answer(polls.length);
      if (answered) return answered;
      return await new Promise((resolve, reject) => {
        const cut = () => reject(new ServiceError('The service at http://stub does not answer: AbortError', 0));
        if (signal.aborted) cut();
        else signal.addEventListener('abort', cut, { once: true });
      });
    } finally {
      service.open -= 1;
    }
  }
  return Object.assign(service, { events });
}
