import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, test } from 'node:test';
import { analyze, main } from '../../../../analyze/analyze.mjs';
import { fetchTitles, titlesQuery } from '../../../../analyze/html/titles.mjs';
import { connect } from '../../../../service/api.mjs';
import { fakeService } from '../../../support/fake-service.mjs';
import { SESSION } from '../../session-data/support.mjs';
import { PRICES, copyRun } from '../../support.mjs';
import { text as ru } from '../../../../service/texts.mjs';
import { build, fixture, withoutLimits } from '../support.mjs';

const H = '#';

const graphql = (list, missing = []) => JSON.stringify({ data: { repository: { ...Object.fromEntries(missing.map((number) => ['i' + number, null])), ...Object.fromEntries(list.map((entry) => ['i' + entry.number, entry])) } } });

let service;

beforeEach(async () => {
  service = await fakeService();
});

afterEach(() => service.close());

async function sendWith(lookupTitle, titleTimeoutMs) {
  const { journal, projects } = copyRun('basic');
  const result = await main([journal, '--send', '--session', SESSION, '--prices', PRICES, '--projects', projects], { service: connect({ url: service.url, token: service.token }), commonDir: undefined, lookupTitle, titleTimeoutMs });
  return { result, html: readFileSync(result.html, 'utf8') };
}

test('TC-run-report-glance-11 a title missing from the list leaves the bare number and the report is still sent', async () => {
  const lookup = async () => graphql([{ number: 7401, title: 'Title 7401' }], [7402]);

  const { result, html } = await sendWith(lookup);

  assert.equal(result.ok, true);
  assert.equal(result.sent, true);
  assert.equal(service.state.sessions.length, 1);
  assert.ok(html.includes(`${H}7401 Title 7401`));
  assert.ok(html.includes(`${H}7402`));
  assert.equal(html.includes(`${H}7402 `), false);
  assert.equal(html.includes('undefined'), false);
});

test('TC-run-report-glance-11 a lookup that throws for the whole list still writes and sends the report', async () => {
  const { result, html } = await sendWith(() => {
    throw new Error('gh: not found');
  });

  assert.equal(result.ok, true);
  assert.equal(result.sent, true);
  assert.equal(service.state.sessions.length, 1);
  assert.ok(html.includes(`${H}7401`));
  assert.ok(html.includes(`${H}7402`));
  assert.equal(html.includes('undefined'), false);
});

test('TC-run-report-glance-11 a title holding markup and an ampersand is escaped everywhere, data attributes included', () => {
  const html = build(undefined, { 7401: '<script>alert(1)&</script>', 7402: 'Fix lock' });

  assert.ok(html.includes(`${H}7401 &lt;script&gt;alert(1)&amp;&lt;/script&gt;`));
  assert.equal(html.includes('<script>alert'), false);
  assert.equal(html.match(/<script/g).length, 1);
});

test('TC-run-report-glance-11 the limits unknown, a session with no start or end and a run with no sessions still build, and say so', () => {
  const unknownSession = fixture({ ...withoutLimits(), sessions: [{ ...fixture().sessions[0], startedAt: null, endReason: null, durationMin: null }] });

  const html = build(unknownSession);

  assert.ok(html.includes(ru('reportNoteLimits')));
  assert.ok(html.includes(`<span class="when">${ru('captionUnknownValue')}</span>`));
  assert.ok(html.includes(ru('reportEndUnknown')));
  const markup = html.slice(0, html.indexOf('<script>'));
  assert.equal(/undefined|null|NaN/.test(markup), false);
  const empty = build(fixture({ sessions: [], agentContexts: [] }));
  assert.ok(empty.includes(`<div class="timeline"><p class="muted">${ru('reportNoData')}</p></div>`));
});

test('TC-run-report-glance-11 the titles go into the page that analyze writes', () => {
  const { journal, projects } = copyRun('basic');

  const { files } = analyze(journal, { prices: PRICES, projects, titles: { 7401: 'Add rename' } });

  const html = readFileSync(files.html, 'utf8');
  assert.ok(html.includes(`${H}7401 Add rename`));
  assert.ok(html.includes(`${H}7402`));
});

const repository = (from, count) => Array.from({ length: count }, (_, index) => ({ number: from + index, title: ` Title ${from + index} ` }));

function countingRunner(answer) {
  const calls = [];
  const runner = (issues) => {
    calls.push(issues);
    return typeof answer === 'function' ? answer(issues) : answer;
  };
  return { runner, calls };
}

const fragments = (html) => [...html.matchAll(/#[0-9]+ [^<]*/g)].map((match) => match[0]);

test('TC-report-titles-01 one call reads the titles of any number of issues and returns them trimmed', async () => {
  const run = Array.from({ length: 120 }, (_, index) => 7401 + index);
  const big = countingRunner(graphql(repository(7401, 150)));
  const small = countingRunner(graphql(repository(7401, 150)));

  const titles = await fetchTitles(run, big.runner);
  const few = await fetchTitles([7401, 7402, 7403], small.runner);

  assert.equal(big.calls.length, 1);
  assert.equal(small.calls.length, 1);
  assert.equal(Object.keys(titles).length, 120);
  assert.equal(titles[7401], 'Title 7401');
  assert.equal(titles[7520], 'Title 7520');
  assert.deepEqual(few, { 7401: 'Title 7401', 7402: 'Title 7402', 7403: 'Title 7403' });
});

test('TC-report-titles-02 open and closed issues get their trimmed title, a missing or empty one stays bare, others are left out', async () => {
  const answer = graphql([
    { number: 7401, title: 'Add rename' },
    { number: 7402, title: ' Fix lock ' },
    { number: 7404, title: '' },
    { number: 7405, title: 'Outside the run' },
  ], [7403]);

  const titles = await fetchTitles([7401, 7402, 7403, 7404], countingRunner(answer).runner);

  assert.deepEqual(titles, { 7401: 'Add rename', 7402: 'Fix lock' });
});

const FAILURES = {
  'gh exits 1': () => Promise.reject(new Error('gh: exit 1')),
  'never settles': () => new Promise(() => {}),
  'not json': () => 'not json',
  'an object': () => '{}',
  'wrong entries': () => '{"data":{"repository":{"i7401":{"number":"x"},"i7402":null}}}',
  'errors and no data': () => '{"errors":[{"message":"bad"}],"data":null}',
};

for (const [name, answer] of Object.entries(FAILURES)) {
  test(`TC-report-titles-03 when the call gives ${name} the report is still written and sent with bare numbers`, async () => {
    const { result, html } = await sendWith(answer, 30);

    assert.equal(result.ok, true);
    assert.equal(result.sent, true);
    assert.equal(service.state.sessions.length, 1);
    assert.ok(html.includes(`${H}7401`));
    assert.ok(html.includes(`${H}7402`));
    assert.equal(html.includes(`${H}7401 `), false);
    assert.equal(html.includes(`${H}7402 `), false);
    assert.equal(html.includes('undefined'), false);
  });
}

test('TC-report-titles-03 when the call gives errors beside partial data the good issue keeps its title and the report is still sent', async () => {
  const answer = () => JSON.stringify({
    errors: [{ type: 'NOT_FOUND', path: ['repository', 'i7402'], message: 'Could not resolve to an Issue with the number of 7402.' }],
    data: { repository: { i7401: { number: 7401, title: 'Add rename' }, i7402: null } },
  });

  const { result, html } = await sendWith(answer, 30);

  assert.equal(result.ok, true);
  assert.equal(result.sent, true);
  assert.equal(service.state.sessions.length, 1);
  assert.ok(html.includes(`${H}7401 Add rename`));
  assert.ok(html.includes(`${H}7402`));
  assert.equal(html.includes(`${H}7402 `), false);
  assert.equal(html.includes('undefined'), false);
});

test('TC-report-titles-04 the same journal gives the same titles whatever the order of the answer', async () => {
  const list = [{ number: 7401, title: 'Add rename' }, { number: 7402, title: 'Fix lock' }, { number: 7403, title: 'Other' }];
  const forward = graphql(list);
  const backward = graphql([...list].reverse());

  const first = await fetchTitles([7401, 7402], () => forward);
  const second = await fetchTitles([7401, 7402], () => forward);
  const third = await fetchTitles([7401, 7402], () => backward);
  const pageA = await sendWith(() => forward);
  const pageB = await sendWith(() => backward);

  assert.deepEqual(first, second);
  assert.deepEqual(second, third);
  assert.deepEqual(fragments(pageA.html), fragments(pageB.html));
  assert.ok(fragments(pageA.html).some((fragment) => fragment.startsWith(`${H}7401 Add rename`)));
});

test('TC-report-titles-01 the query asks for each issue by number, as an issue or a pull request, and ignores non-numeric issues', async () => {
  const query = titlesQuery([7401, '7402', 'abc', 7401, -3]);

  assert.equal(query.match(/issueOrPullRequest\(number: \d+\)/g).length, 2);
  assert.ok(query.includes('i7401: issueOrPullRequest(number: 7401) { ... on Issue { number title } }'));
  assert.ok(query.includes('i7402: issueOrPullRequest(number: 7402)'));
  assert.equal(/abc|NaN|-3/.test(query), false);
  const calls = countingRunner(graphql([{ number: 7401, title: 'Add rename' }]));
  assert.deepEqual(await fetchTitles(['abc', 7401], calls.runner), { 7401: 'Add rename' });
  assert.deepEqual(calls.calls, [['7401']]);
  assert.deepEqual(await fetchTitles(['abc'], calls.runner), {});
  assert.equal(calls.calls.length, 1);
});
