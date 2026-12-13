// The steps `comment N --body-file <file>` and `edit-body N --body-file <file>`: a comment on an issue or a pull request, and a new issue body, sent through REST.

import { issuePath, restWrite } from '../gh-rest/rest.mjs';
import { bodyOf, issueNumber, reasonOf } from './args.mjs';

function send(context, args, usage, method, endpoint) {
  const { number, reason } = issueNumber(args, usage);
  if (reason) return { reason };
  const { text, reason: unreadable } = bodyOf(args[2]);
  if (unreadable) return { reason: unreadable };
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
