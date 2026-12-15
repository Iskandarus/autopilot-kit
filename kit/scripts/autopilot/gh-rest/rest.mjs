// GitHub's REST API through gh api: a read the gh runner retries on a burst, a list read page by page, and a write with its JSON body on stdin.
// No argument holds a space or a character cmd.exe acts on, since the runner hands the arguments to the shell unquoted on Windows: query parameters go as fields of a GET.

import { gh, run } from '../shell.mjs';

export const PER_PAGE = 100;

const UNSAFE = /[\s&|<>^%"]/;

export const issuePath = (number, rest = '') => `repos/{owner}/{repo}/issues/${Number(number)}${rest}`;

/** The arguments as given, or an error naming the first one the shell would split or mangle. */
export function safeArgs(args) {
  const unsafe = args.find((arg) => UNSAFE.test(arg));
  if (unsafe !== undefined) throw new Error(`gh api argument "${unsafe}" holds a space or a shell character, so it is not sent`);
  return args;
}

/** The arguments of a GET of `endpoint` with `fields` as its query parameters. */
export function readArgs(endpoint, fields = {}) {
  const query = Object.entries(fields).flatMap(([name, value]) => ['-F', `${name}=${value}`]);
  return safeArgs(query.length > 0 ? ['api', '--method', 'GET', endpoint, ...query] : ['api', endpoint]);
}

/** The arguments of a `method` call of `endpoint`, with `--input -` when it has a body. */
export const writeArgs = (method, endpoint, body) => safeArgs(['api', '--method', method, endpoint, ...(body === undefined ? [] : ['--input', '-'])]);

/** The parsed answer of a GET of `endpoint`; throws with gh's error line when it fails. */
export const restRead = (root, endpoint, fields) => JSON.parse(gh(readArgs(endpoint, fields), root));

/** Every item of the list at `endpoint` with the query `fields`, read `PER_PAGE` to a page until a short page. */
export function restPages(root, endpoint, fields = {}) {
  const items = [];
  for (let page = 1; ; page += 1) {
    const answer = restRead(root, endpoint, { ...fields, per_page: PER_PAGE, page });
    if (!Array.isArray(answer)) throw new Error(`gh api ${endpoint} answered no list on page ${page}`);
    items.push(...answer);
    if (answer.length < PER_PAGE) return items;
  }
}

const bodyText = (body) => (body === undefined ? undefined : JSON.stringify(body));

/** The result of a `method` call of `endpoint` with `body` as JSON on stdin; never throws. */
export function restSend(root, method, endpoint, body) {
  try {
    return run('gh', writeArgs(method, endpoint, body), { cwd: root, input: bodyText(body) });
  } catch (error) {
    return { ok: false, status: null, timedOut: false, stdout: '', stderr: error.message };
  }
}

/** Sends the call as `restSend` does and throws with gh's error line when it fails. */
export const restWrite = (root, method, endpoint, body) => gh(writeArgs(method, endpoint, body), root, bodyText(body));

/** True when a failed REST call was answered 404. */
export const isNotFound = (result) => !result.ok && /\(HTTP 404\)/.test(`${result.stderr}\n${result.stdout}`);
