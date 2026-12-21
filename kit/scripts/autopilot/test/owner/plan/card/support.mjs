// The plan world of the plan step with the card in the bot: what the state file keeps of a proposed card, the Plan its notices carried, the owner's press as the service records it, and `next` run on the same context.

import { PARENT, planWorld } from '../support.mjs';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { steps } from '../../../../skill.mjs';
import { text } from '../../../../service/texts.mjs';

export const PRESSED_AT = '2026-12-21T09:30:00Z';
export const LINK = 'https://github.com/owner/repo/issues/500';

const headOf = (index, parts) => {
  const head = { link: LINK, title: 'Feature X', tasks: 2, plan: '' };
  return parts === 1 ? text('planProposed', head) : text('planProposedPart', { ...head, part: index + 1, parts });
};

/** The Plan the notices of a propose carried, joined in their order, or null when a notice lacks the head that names its place. */
export function planShown(notices) {
  const parts = notices.map((notice, index) => (notice.startsWith(headOf(index, notices.length)) ? notice.slice(headOf(index, notices.length).length) : null));
  return parts.includes(null) ? null : parts.join('');
}

export async function cardWorld(options) {
  const world = await planWorld(options);
  const stateFile = join(world.context.stateDir, 'service.json');
  return {
    ...world,
    kept: () => (existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')).planProposals : undefined),
    next: () => steps.next(world.context),
    agree: (version = 1) => {
      const shown = world.service.state.plans.at(-1);
      world.service.state.agreedPlans.push({ plan: PARENT, version, milestone: shown.milestone, tasks: shown.tasks, agreed_at: PRESSED_AT });
      return world.service.addEvent('plan_agreed', { at: PRESSED_AT, data: { plan: PARENT, version } });
    },
    decline: () => world.service.addEvent('plan_declined', { at: PRESSED_AT, data: { plan: PARENT } }),
  };
}
