// The steps `comment N --body-file <file>` and `edit-body N --body-file <file>`: a comment on an issue or a pull request, and a new issue body, sent through REST.

import { issuePath, restWrite } from '../gh-rest/rest.mjs';
import { parseRecord } from '../owner/plan/record.mjs';
import { parseRefined } from '../owner/plan/refined/record.mjs';
import { bodyOf, issueNumber, reasonOf } from './args.mjs';

const RECORD_REFUSED = 'The text reads as a plan agreement record, and only the step plan writes one: use plan <parent> --agreed-in-chat after the owner agreed in the chat, or plan <parent> --propose to send the plan to the bot.';

const REFINED_REFUSED = 'The text reads as a record of a refined plan, and only the step plan writes one: use plan <parent> --refined --judged <file> --ru-file <file>.';

function recordReason(text) {
  const body = text.replace(/\r\n/g, '\n').trim();
  if (parseRecord(body)) return RECORD_REFUSED;
  return parseRefined(body) ? REFINED_REFUSED : null;
}

function send(context, args, usage, method, endpoint) {
  const { number, reason } = issueNumber(args, usage);
  if (reason) return { reason };
  const { text, reason: unreadable } = bodyOf(args[2]);
  if (unreadable) return { reason: unreadable };
  const typed = recordReason(text);
  if (typed) return { reason: typed };
  try {
    return { number, answer: JSON.parse(restWrite(context.root, method, endpoint(number), { body: text })) };
  } catch (error) {
    return { reason: reasonOf(error) };
  }
}

export function commentStep(context, args) {
  const sent = send(context, args, 'comment <issue> --body-file <file>', 'POST', (number) => issuePath(number, '/comments'));
  return sent.reason ? { ok: false, reason: sent.reason } : { ok: true, url: sent.answer.html_url };
}

export function editBodyStep(context, args) {
  const sent = send(context, args, 'edit-body <issue> --body-file <file>', 'PATCH', (number) => issuePath(number));
  return sent.reason ? { ok: false, reason: sent.reason } : { ok: true, number: sent.number };
}
