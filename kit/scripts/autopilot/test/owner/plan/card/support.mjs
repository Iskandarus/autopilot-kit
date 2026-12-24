// The plan world of the plan step with the card in the bot: the Russian file of a propose, what the state file keeps of a proposed card, the text its notices carried, the owner's press as the service records it, and `next` run on the same context.

import { PARENT, planWorld } from '../support.mjs';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { steps } from '../../../../skill.mjs';
import { text } from '../../../../service/texts.mjs';

export const PRESSED_AT = '2026-12-21T09:30:00Z';
export const LINK = 'https://github.com/owner/repo/issues/500';

export const T = '\u0424\u0443\u043d\u043a\u0446\u0438\u044f \u0418\u043a\u0441';
export const T1 = '\u041f\u0435\u0440\u0432\u0430\u044f \u0447\u0430\u0441\u0442\u044c';
export const T2 = '\u041e\u043f\u0438\u0441\u0430\u043d\u0438\u0435';
export const W1 = '- [ ] AC1: \u0447\u0430\u0441\u0442\u044c \u043e\u0442\u0432\u0435\u0447\u0430\u0435\u0442.\n- [ ] AC2: \u0447\u0430\u0441\u0442\u044c \u043e\u0442\u043a\u0430\u0437\u044b\u0432\u0430\u0435\u0442.';
export const W2 = '- [ ] AC1: \u0447\u0430\u0441\u0442\u044c \u043e\u043f\u0438\u0441\u0430\u043d\u0430.';

const LONG = Array.from({ length: 80 }, (_, at) => `- \u0428\u0430\u0433 ${at + 1}: ${'\u0447\u0438\u0442\u0430\u0435\u0442 '.repeat(12)}`.trim()).join('\n');

export const RU_PARTS = {
  Implementation: LONG,
  Limits: '- \u041d\u0435 \u0431\u043e\u043b\u044c\u0448\u0435 60 \u0441\u0442\u0440\u043e\u043a.',
  Decisions: '- \u0417\u0430\u043f\u0438\u0441\u044c \u0432 \u0437\u0430\u0434\u0430\u0447\u0435.',
  'Trade-offs': '- \u0423\u0434\u0430\u043b\u0438\u0442\u044c \u043c\u043e\u0436\u043d\u043e.',
};

const PART_KEYS = { Implementation: 'planPartImplementation', Limits: 'planPartLimits', Decisions: 'planPartDecisions', 'Trade-offs': 'planPartTradeOffs' };

/** The content of the Russian file made of the English texts whose hashes `source` holds, with the texts of `more` in place of the usual ones. */
export const russianText = (source, { title = T, plan = {}, tasks = {} } = {}) => ({
  title,
  plan: { hash: source.plan, ...RU_PARTS, ...plan },
  tasks: {
    501: { hash: source.tasks[501], title: T1, doneWhen: W1, ...tasks[501] },
    502: { hash: source.tasks[502], title: T2, doneWhen: W2, ...tasks[502] },
  },
});

/** A task as the notices name it: its number, `<role>/<slug>`, Russian title and whole Done when. */
export const taskShown = (number, name, { title, doneWhen }) => `#${number} ${name}: ${title}\n${doneWhen}`;

/** The text the notices of a propose carry for the Russian file `given`. */
export const carriedText = ({ plan, tasks }) => [
  ...Object.keys(PART_KEYS).map((part) => `${text(PART_KEYS[part])}\n\n${plan[part]}`),
  taskShown(501, 'core/x-one', tasks[501]),
  taskShown(502, 'docs/x-docs', tasks[502]),
].join('\n\n');

const headOf = (index, parts) => {
  const head = { link: LINK, title: T, tasks: 2, plan: '' };
  return parts === 1 ? text('planProposed', head) : text('planProposedPart', { ...head, part: index + 1, parts });
};

/** The text the notices of a propose carried, joined in their order, or null when a notice lacks the head that names its place. */
export function planShown(notices) {
  const parts = notices.map((notice, index) => (notice.startsWith(headOf(index, notices.length)) ? notice.slice(headOf(index, notices.length).length) : null));
  return parts.includes(null) ? null : parts.join('');
}

export function fileOf(content) {
  const file = join(mkdtempSync(join(tmpdir(), 'plan-in-russian-')), 'plan.json');
  writeFileSync(file, typeof content === 'string' || Buffer.isBuffer(content) ? content : JSON.stringify(content, null, 2));
  return file;
}

export async function cardWorld(options) {
  const world = await planWorld(options);
  const stateFile = join(world.context.stateDir, 'service.json');
  const proposeFile = (file) => world.plan(String(PARENT), '--propose', '--ru-file', file);
  const source = async () => (await world.plan(String(PARENT), '--propose')).source;
  return {
    ...world,
    stateFile,
    source,
    proposeFile,
    propose: async (more) => proposeFile(fileOf(russianText(await source(), more))),
    kept: () => (existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')).planProposals : undefined),
    next: () => steps.next(world.context),
    agree: (version = 1, shown = world.service.state.plans.at(-1)) => {
      world.service.state.agreedPlans.push({ plan: PARENT, version, milestone: shown.milestone, tasks: shown.tasks, agreed_at: PRESSED_AT });
      return world.service.addEvent('plan_agreed', { at: PRESSED_AT, data: { plan: PARENT, version } });
    },
    decline: () => world.service.addEvent('plan_declined', { at: PRESSED_AT, data: { plan: PARENT } }),
  };
}
