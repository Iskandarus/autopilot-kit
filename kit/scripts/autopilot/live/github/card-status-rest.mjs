// A live check whether the Status of a project card can be read and written through GitHub's REST API of Projects, with no GraphQL call.
// Needs a signed-in gh and the network; it spends about 8 REST calls, writes one value (the Status of the card, as it was read a moment before) and touches no other field or card. Run by name from the repository root:
//   node kit/scripts/autopilot/live/github/card-status-rest.mjs <issue number>
// The owner and the number of the project come from autopilot.config.json of the folder it runs in.

import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openProject } from '../../config/active.mjs';
import { safeArgs } from '../../gh-rest/rest.mjs';
import { run } from '../../shell.mjs';

const PER_PAGE = 100;
const MAX_PAGES = 30;

const textOf = (name) => (name !== null && typeof name === 'object' ? (name.raw ?? name.name ?? '') : String(name ?? ''));
const same = (left, right) => left !== undefined && right !== undefined && String(left) === String(right);

/** The status line, the headers and the body of what `gh api -i` printed. */
export function splitAnswer(stdout) {
  const cut = stdout.search(/\r?\n\r?\n/);
  const head = (cut < 0 ? stdout : stdout.slice(0, cut)).split(/\r?\n/);
  const body = cut < 0 ? '' : stdout.slice(cut).trim();
  const line = /^HTTP\/\S+\s+(\d+)\s*(.*)$/.exec(head[0] ?? '');
  const headers = Object.fromEntries(head.slice(1).map((entry) => [entry.slice(0, entry.indexOf(':')).trim().toLowerCase(), entry.slice(entry.indexOf(':') + 1).trim()]));
  return { code: line ? Number(line[1]) : null, reason: line ? line[2] : '', headers, body };
}

function makeCaller(send, print) {
  const calls = [];
  const call = (method, path, { query = {}, body } = {}) => {
    const fields = Object.entries(query).flatMap(([name, value]) => ['-f', `${name}=${value}`]);
    const args = safeArgs(['api', '-i', '--method', method, path, ...fields, ...(body === undefined ? [] : ['--input', '-'])]);
    const result = send(args, body === undefined ? undefined : JSON.stringify(body));
    const answer = splitAnswer(result.stdout ?? '');
    const failed = !result.ok || answer.code === null || answer.code >= 400;
    let json = null;
    if (!failed && answer.body) {
      try { json = JSON.parse(answer.body); } catch { json = null; }
    }
    const headers = answer.headers;
    const limits = `resource=${headers['x-ratelimit-resource'] ?? '?'} remaining=${headers['x-ratelimit-remaining'] ?? '?'}/${headers['x-ratelimit-limit'] ?? '?'} used=${headers['x-ratelimit-used'] ?? '?'}`;
    print(`${method} ${path}${fields.length ? ` ${fields.filter((_, at) => at % 2).join(' ')}` : ''} -> ${answer.code ?? 'no status'} ${answer.reason} | ${limits} | ${Buffer.byteLength(answer.body)} bytes`);
    if (failed) print(`  refused or failed, the whole message: ${[answer.body, result.stderr].filter(Boolean).join(' | ') || '(none)'}`);
    calls.push({ method, path, bytes: Buffer.byteLength(answer.body), failed });
    return { failed, json, answer };
  };
  return { call, calls };
}

const numbers = (resource = {}) => `limit=${resource.limit} used=${resource.used} remaining=${resource.remaining} reset=${resource.reset}`;

function printRateLimit(call, print, label) {
  const { json } = call('GET', 'rate_limit');
  if (json) print(`  ${label}: core ${numbers(json.resources?.core)}; graphql ${numbers(json.resources?.graphql)}`);
}

function statusField(fields) {
  const found = (Array.isArray(fields) ? fields : []).filter((field) => textOf(field.name) === 'Status');
  return found.length === 1 ? found[0] : null;
}

/** The option of the Status field the card stands in, or why it could not be told for certain. */
export function readStatus(item, field) {
  const options = (field.options ?? []).map((option) => ({ id: option.id, name: textOf(option.name) }));
  const entries = (item.fields ?? []).filter((entry) => same(entry.id, field.id) || textOf(entry.name) === 'Status');
  if (entries.length !== 1) return { reason: `the card holds ${entries.length} entries for Status, not 1` };
  const value = entries[0].value;
  if (value === null || value === undefined) return { reason: 'the Status of the card is empty' };
  const byId = options.filter((option) => same(option.id, value.id));
  const byName = options.filter((option) => option.name === textOf(value.name ?? value));
  const option = byId.length === 1 ? byId[0] : byId.length === 0 && byName.length === 1 ? byName[0] : null;
  return option ? { option, entry: entries[0] } : { reason: `the value ${JSON.stringify(value).slice(0, 200)} matches no single option of the Status field` };
}

const isIssue = (item, issue) => item.content_type === 'Issue' && Number(item.content?.number) === issue;

function findItem(call, base, issue, print) {
  const filtered = call('GET', `${base}/items`, { query: { q: String(issue), per_page: PER_PAGE } });
  const hit = Array.isArray(filtered.json) ? filtered.json.filter((item) => isIssue(item, issue)) : [];
  print(`  filter q=${issue}: ${Array.isArray(filtered.json) ? filtered.json.length : 'no list'} items, ${hit.length} of the issue`);
  if (hit.length === 1) return { item: hit[0], pages: 0 };
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const listed = call('GET', `${base}/items`, { query: { per_page: PER_PAGE, page } });
    if (!Array.isArray(listed.json)) return { item: null, pages: page };
    const found = listed.json.filter((item) => isIssue(item, issue));
    if (found.length === 1) return { item: found[0], pages: page };
    if (listed.json.length < PER_PAGE) return { item: null, pages: page };
  }
  return { item: null, pages: MAX_PAGES };
}

/** The one write of the check: the Status field with the option just read, and nothing else. */
export const statusBody = (field, option) => ({ fields: [{ id: field.id, value: option.id }] });

/** Runs the whole check through `send(args, input)` and `print(line)`; answers what it found. */
export function checkCardStatus({ send, print, owner, number, issue }) {
  const { call, calls } = makeCaller(send, print);
  const base = `users/${owner}/projectsV2/${number}`;
  const outcome = { wrote: false, same: null, itemFound: false };
  printRateLimit(call, print, 'before');

  const fieldsRead = call('GET', `${base}/fields`, { query: { per_page: PER_PAGE } });
  const field = fieldsRead.json ? statusField(fieldsRead.json) : null;
  print(`  fields: ${Array.isArray(fieldsRead.json) ? fieldsRead.json.length : 'no list'}; Status field ${field ? `id=${field.id} type=${field.data_type} options=${(field.options ?? []).map((option) => `${option.id}:${textOf(option.name)}`).join(', ')}` : 'not found'}`);

  const { item, pages } = field ? findItem(call, base, issue, print) : { item: null, pages: 0 };
  outcome.itemFound = Boolean(item);
  print(`  item of issue ${issue}: ${item ? `id=${item.id} archived_at=${item.archived_at ?? 'null'}` : 'not found'}; extra pages read: ${pages}`);

  let before = null;
  if (item) {
    const read = call('GET', `${base}/items/${item.id}`, { query: { fields: field.id } });
    if (read.json) {
      before = read.json;
      print(`  card keys: ${Object.keys(before).join(', ')}`);
      print(`  card fields: ${(before.fields ?? []).map((entry) => `${entry.id}:${textOf(entry.name)}`).join(', ')}`);
      const status = readStatus(before, field);
      print(`  Status entry: ${JSON.stringify(status.entry ?? (before.fields ?? []).find((entry) => textOf(entry.name) === 'Status') ?? null)}`);
      if (status.option && !before.archived_at) {
        print(`  Status read for certain: ${status.option.name} (${status.option.id}); writing the same value back`);
        const written = call('PATCH', `${base}/items/${item.id}`, { body: statusBody(field, status.option) });
        outcome.wrote = !written.failed;
        const again = call('GET', `${base}/items/${item.id}`, { query: { fields: field.id } });
        const after = again.json ? readStatus(again.json, field) : null;
        outcome.same = Boolean(after?.option) && after.option.id === status.option.id;
        const fieldsSame = again.json ? JSON.stringify(again.json.fields) === JSON.stringify(before.fields) : null;
        print(`  after the write: Status ${after?.option ? after.option.name : `unread (${after?.reason ?? 'no answer'})`}; same as before: ${outcome.same}; all fields equal to before: ${fieldsSame}`);
      } else {
        print(`  nothing written: ${status.reason ?? 'the card is archived'}`);
      }
    }
  }
  printRateLimit(call, print, 'after');
  print(`  calls: ${calls.length}, refused or failed: ${calls.filter((entry) => entry.failed).length}, bytes of the answers: ${calls.reduce((sum, entry) => sum + entry.bytes, 0)}`);
  return { ...outcome, calls };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const issue = Number(process.argv[2]);
  if (!Number.isInteger(issue) || issue < 1) throw new Error('usage: node card-status-rest.mjs <issue number>');
  const root = process.cwd();
  const { project } = openProject(root);
  checkCardStatus({ send: (args, input) => run('gh', args, { cwd: root, input }), print: (line) => console.log(line), owner: project.owner, number: project.number, issue });
}
