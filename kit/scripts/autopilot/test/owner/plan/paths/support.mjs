// The merge world whose origin/main leaves kit/.claude/, kit/.github/ and autopilot-kit.json to the owner and keeps kit/svc/ as a security path, with the owner paths of 501 and 502 in their issues, the plan told both ways, the owner's press and the record on 500.

import { ISSUE, ON, mergeWorld } from '../../merge/step/support.mjs';
import { PRESSED_AT, fileOf, judgedFile } from '../card/support.mjs';
import { russianFor } from '../chat/support.mjs';
import { D1, D2, PARENT, planText, sha256, taskBody } from '../support.mjs';

export const PATHS = ['kit/.claude/skills/', 'kit/.github/pr.md'];
export const LINE = PATHS.join(', ');
export const LISTED = ['kit/.claude/', 'kit/.github/', 'autopilot-kit.json'];
export const SECURITY = 'the service';
export const SVC = 'kit/svc/';
export const SVC_FILE = 'kit/svc/a.mjs';
export const MAY_AGREE = { agreedSecurityPaths: true };
export const HASHES = { plan: sha256(planText()), tasks: { [ISSUE]: sha256(D1), 502: sha256(D2) } };
export const SOURCE = { ...HASHES, ownerPaths: { [ISSUE]: PATHS } };

/** The body of 501 with `line` after `Owner paths: `, or with no such line for null. */
export const body501 = (line = LINE) => taskBody({ role: 'core', slug: 'x-one', doneWhen: D1, ownerPaths: line });

export const body502 = (line = null) => taskBody({ role: 'docs', slug: 'x-docs', doneWhen: D2, ownerPaths: line });

/** The body of 501 whose one Owner paths line stands inside a fenced block. */
export const bodyFenced = () => `${body501(null)}\n\`\`\`text\nOwner paths: ${LINE}\n\`\`\`\n`;

/** A record of `version` agreed in the chat over the plan as it stands, whose line of 501 ends with `ending`, and whose last line names the entries `shown` as security paths when there are any. */
export const recordWith = (ending, { version = 1, shown = null } = {}) => [
  `Plan agreed: version ${version}`,
  'By: the owner in the chat',
  'At: 2026-12-21 14:30 (09:30 UTC)',
  `Plan: ${HASHES.plan}`,
  `Task: 501 core/x-one ${HASHES.tasks[ISSUE]}${ending}`,
  `Task: 502 docs/x-docs ${HASHES.tasks[502]}`,
  ...(shown === null ? [] : [`Security paths: ${shown}`]),
].join('\n');

/** The world with `line` in 501 and `other` in 502, agreed in the chat unless `agreed` is false; `listed` is autoMerge.ownerPaths on origin/main and `setting` the other keys of autoMerge there. */
export async function pathsWorld({ line = LINE, other = null, listed = LISTED, setting = {}, bodies = {}, ...options } = {}) {
  const world = await mergeWorld({
    autoMerge: { ...ON, ownerPaths: listed, ...setting },
    config: { securityPaths: [{ name: SECURITY, paths: [SVC] }] },
    bodies: { [ISSUE]: body501(line), 502: body502(other), ...bodies },
    ...options,
  });
  const { github, service } = world;
  const plan = (...args) => world.call('plan', ...args);
  const withFile = (way, given) => plan(PARENT, way, '--ru-file', fileOf(given), '--judged', judgedFile(given));
  return {
    ...world,
    plan,
    withFile,
    agree: async (more) => withFile('--agreed-in-chat', russianFor((await plan(PARENT, '--agreed-in-chat')).source, more)),
    setBody: (number, body) => { github.issues[number].body = body; },
    say: (body, more = {}) => github.comments.push({ issue: PARENT, body, text: body, ...more }),
    records: () => github.comments.filter((comment) => comment.issue === PARENT).map((comment) => comment.body),
    sent: () => service.state.requests.filter((request) => request.startsWith('POST ')),
    press(version = 1) {
      const { milestone, tasks } = service.state.plans.at(-1);
      service.state.agreedPlans.push({ plan: PARENT, version, milestone, tasks, agreed_at: PRESSED_AT });
      service.addEvent('plan_agreed', { at: PRESSED_AT, data: { plan: PARENT, version } });
      return world.next();
    },
  };
}

export const taskLine = (record, number) => record.split('\n').find((line) => line.startsWith(`Task: ${number} `));
