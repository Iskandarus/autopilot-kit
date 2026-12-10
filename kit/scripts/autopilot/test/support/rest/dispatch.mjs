// The REST side of the fake gh: answers a `gh api <endpoint>` from the route files of ./routes, each a default export `(fake) => [[method, path, answer]]`,
// where `path` is matched against the endpoint without its `repos/<owner>/<repo>/` prefix and `answer(match, {input, query})` gives the result, `query` holding the -F fields of a GET.
// With restFailures = {<command line>: [failure | null, ...]} a call of that line takes the next entry: a failure answers it, null lets the route answer; with restRefusal set, every REST call is refused with that text, as when the REST limit is spent.

import { readdirSync } from 'node:fs';
import { config } from '../../../config/active.mjs';
import { ok, planted } from './answers.mjs';

const ROUTES = new URL('./routes/', import.meta.url);
const makers = await Promise.all(readdirSync(ROUTES).filter((name) => name.endsWith('.mjs')).sort().map(async (name) => (await import(new URL(name, ROUTES))).default));

const VALUE_FLAGS = { '--method': 'method', '-X': 'method', '--input': 'input', '--jq': 'jq', '-F': 'field', '-f': 'field' };

/** `{method, endpoint, jq, query}` of the arguments after `api`, or null for a call the routes do not take; fields are the query of a GET named as such. */
function parse(args) {
  const call = { method: null, endpoint: null, jq: null, query: new URLSearchParams() };
  for (let at = 0; at < args.length; at += 1) {
    const flag = VALUE_FLAGS[args[at]];
    const value = args[at + 1] ?? '';
    if (flag === 'field') call.query.append(value.slice(0, value.indexOf('=')), value.slice(value.indexOf('=') + 1));
    else if (flag && flag !== 'input') call[flag] = value;
    if (flag) at += 1;
    else if (args[at].startsWith('-') || call.endpoint) return null;
    else call.endpoint = args[at];
  }
  if (!call.endpoint || (call.query.size > 0 && call.method?.toUpperCase() !== 'GET')) return null;
  return { ...call, method: (call.method ?? 'GET').toUpperCase() };
}

function relative(endpoint) {
  const prefix = ['repos/{owner}/{repo}/', `repos/${config().repository}/`].find((start) => endpoint.startsWith(start));
  return prefix ? endpoint.slice(prefix.length) : endpoint;
}

function picked(result, jq) {
  if (!jq || !result.ok) return result;
  const field = /^\.(\w+)$/.exec(jq);
  return field ? ok(String(JSON.parse(result.stdout)[field[1]])) : result;
}

/** The REST answerer of a fake: `(args, input)` with the arguments after `gh`, answering null for a call no route takes. */
export function fakeRest(fake) {
  const { model } = fake;
  const routes = makers.flatMap((make) => make(fake));
  return (args, input) => {
    const call = parse(args.slice(1));
    if (!call) return null;
    const path = relative(call.endpoint);
    const found = routes.map(([method, pattern, answer]) => ({ method, match: pattern.exec(path), answer })).find(({ method, match }) => match && method === call.method);
    if (!found) return null;
    const line = ['gh', ...args].join(' ');
    model.restCalls.push({ line, input });
    const failure = model.restFailures[line]?.shift();
    if (failure) return planted(failure);
    if (model.restRefusal) return planted(model.restRefusal);
    return picked(found.answer(found.match, { input, query: call.query }), call.jq);
  };
}
