// What start says about the service: whether it is set, answers, takes the token and polls Telegram.

import { realClock } from './clock.mjs';

const STALE_POLL_MINUTES = 10;

export async function checkService(service, { now } = service.clock ?? realClock) {
  if (!service.configured) {
    return { usable: false, warnings: [`${service.unset.join(' or ')} is not set: the owner gets no cards and the roadmap is not readable.`] };
  }
  let health;
  try {
    health = await service.health();
    await service.cards();
  } catch (error) {
    const warning = error.status === 401 ? `The service refuses ${service.tokenVariable}.` : `The autopilot service does not answer: ${error.message}`;
    return { usable: false, warnings: [warning] };
  }
  const polledAgo = now() - Date.parse(health.bot_polled_at ?? '');
  if (polledAgo < STALE_POLL_MINUTES * 60 * 1000) return { usable: true, warnings: [] };
  const last = health.bot_polled_at ?? 'never';
  return { usable: true, warnings: [`The service's bot has not polled Telegram for ${STALE_POLL_MINUTES} minutes (last ${last}): the owner's presses do not arrive.`] };
}
