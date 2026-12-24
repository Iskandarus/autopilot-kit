// The rules more than one column has; a rule answers the action when it holds, else null.

import { toLead, waitForOwner } from '../names.mjs';

export const unreadIssue = ({ issue }) => (issue ? null : toLead('the issue is not readable'));

export function openQuestion({ questions }) {
  if (!questions) return toLead('the open questions are not readable');
  if (questions.length === 0) return null;
  if (questions.some(({ asked }) => asked === false)) return toLead('its question was not asked yet: the owner has not seen it');
  return waitForOwner('the owner has not answered its question');
}
