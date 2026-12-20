// The step `read <endpoint> [--param name=value ...]`: one GET of an open address of the project's own repository, printed as compact JSON and cut at a limit, the bodies and commit messages of untrusted authors held first.

import { readArgs } from '../gh-rest/rest.mjs';
import { gh } from '../shell.mjs';
import { reasonOf } from '../issues/args.mjs';
import { authorJudge } from '../issues/authors.mjs';
import { heldMessages, holdsMessages } from './commits.mjs';
import { endpointRefusal } from './endpoints.mjs';
import { heldBodies, holdsBodies } from './held.mjs';

export const LIMIT_BYTES = 30000;

const NAME = /^[A-Za-z_][A-Za-z0-9_.]*$/;
const UNSAFE = /[\s&|<>^%"]/;
const USAGE = 'Usage: read <endpoint> [--param name=value ...].';

function paramRefusal(text) {
  const at = (text ?? '').indexOf('=');
  if (at === -1) return `read refuses --param${text === undefined ? '' : ` ${text}`}: it is not name=value.`;
  const [name, value] = [text.slice(0, at), text.slice(at + 1)];
  if (!NAME.test(name)) return `read refuses --param ${text}: the name is not a plain name.`;
  if (value.startsWith('@')) return `read refuses --param ${text}: a value may not start with @.`;
  if (UNSAFE.test(value)) return `read refuses --param ${text}: a value may not hold a space or a shell character.`;
  return null;
}

/** `{endpoint, fields}` of the arguments, or the `reason` of the first one refused. */
export function parseArgs(args) {
  const fields = {};
  const positional = [];
  for (let at = 0; at < args.length; at += 1) {
    if (args[at] === '--param') {
      const text = args[at + 1];
      const reason = paramRefusal(text);
      if (reason) return { reason };
      fields[text.slice(0, text.indexOf('='))] = text.slice(text.indexOf('=') + 1);
      at += 1;
    } else if (args[at].startsWith('-')) {
      return { reason: `read takes an endpoint and --param name=value only; "${args[at]}" is not accepted.` };
    } else positional.push(args[at]);
  }
  if (positional.length !== 1) return { reason: USAGE };
  const reason = endpointRefusal(positional[0]);
  return reason ? { reason } : { endpoint: positional[0], fields };
}

function cut(text) {
  const bytes = Buffer.from(text, 'utf8');
  if (bytes.length <= LIMIT_BYTES) return { truncated: false, bytes: bytes.length, body: text };
  let end = LIMIT_BYTES;
  while (end > 0 && (bytes[end] & 0xc0) === 0x80) end -= 1;
  return {
    truncated: true,
    bytes: bytes.length,
    shown: end,
    body: bytes.subarray(0, end).toString('utf8'),
    hint: 'The answer is cut: narrow it with --param per_page=<n> --param page=<n> or a more specific endpoint.',
  };
}

function compact(raw) {
  try {
    return JSON.stringify(JSON.parse(raw));
  } catch {
    return raw.trim();
  }
}

function heldAnswer(root, endpoint, raw) {
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, reason: 'read refuses the answer: it is not JSON, so the texts of authors outside the repository\'s people could not be held.' };
  }
  const judge = authorJudge(root);
  const bodies = holdsBodies(endpoint) ? heldBodies(judge, parsed) : null;
  const messages = holdsMessages(endpoint) ? heldMessages(root, endpoint, bodies ? bodies.value : parsed) : null;
  const warning = [judge.warning(), messages?.warning].filter(Boolean).join(' ');
  return {
    ok: true, ...cut(JSON.stringify((messages ?? bodies).value)),
    ...(bodies ? { bodiesHeld: bodies.held } : {}), ...(messages ? { messagesHeld: messages.held } : {}), ...(warning ? { warning } : {}),
  };
}

export function readStep(context, args) {
  const { endpoint, fields, reason } = parseArgs(args);
  if (reason) return { ok: false, reason };
  try {
    const raw = gh(readArgs(endpoint, fields), context.root);
    return holdsBodies(endpoint) || holdsMessages(endpoint) ? heldAnswer(context.root, endpoint, raw) : { ok: true, ...cut(compact(raw)) };
  } catch (error) {
    return { ok: false, reason: reasonOf(error) };
  }
}
