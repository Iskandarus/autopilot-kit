// A stand-in for the autopilot service on a local port: the routes the autopilot calls, keeping what it was sent and every request for the test to read.
// POST /api/cards answers from cardAnswers while it holds any, then checks the head as the service does: absent, null or 40 lowercase hex, else 422 naming head with nothing stored.
// POST /api/plans answers from planAnswers while it holds any, then checks the milestone and each doneWhen by the service's limits; GET /api/plans/<plan> answers the newest of state.agreedPlans, or the one ?version=<n> names.

import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { schemaFaults } from '../analyze/session-data/schema/check.mjs';
import { connect } from '../../service/api.mjs';
import { fakeClock } from './clock/fake-clock.mjs';

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const KEEP_ALIVE_MS = 60 * 1000;
const HEAD = /^[0-9a-f]{40}$/;
const DONE_WHEN_LIMIT = 3000;
export const TOKEN = 'test-token';
export const SESSION_SCHEMA = JSON.parse(readFileSync(new URL('../analyze/fixtures/sessions-schema.json', import.meta.url), 'utf8'));
const SCHEMA_ANSWER = { schema_version: 1, schema: SESSION_SCHEMA };

function rowsOf(rows) {
  return rows.map((row, index) => ({ reason: '', status: 'todo', ...row, position: index + 1 }));
}

async function formOf(raw, contentType) {
  const form = await new Response(raw, { headers: { 'content-type': contentType } }).formData();
  const file = form.get('file');
  return { name: file?.name ?? null, content: file ? Buffer.from(await file.arrayBuffer()) : null, caption: form.get('caption'), fields: Object.fromEntries([...form.entries()].filter(([, value]) => typeof value === 'string')) };
}

const listening = new Set();

export const openServices = () => [...listening];

export async function withService(options, build) {
  const service = await fakeService(options);
  try {
    return await build(service);
  } catch (error) {
    await service.close();
    throw error;
  }
}

export async function fakeService({ journal = [], rows = [], polledAt = new Date().toISOString(), noticesRoute = true, plansRoute = true, filesRoute = true, fileLimit = 1 << 20, otherProjects = [], token: ownToken = TOKEN, project = 'project', githubProject = null, sessionSchema = SCHEMA_ANSWER, sessionAnswers = [], sessionsAnswer, questionAnswers = [], cardAnswers = [], planAnswers = [] } = {}) {
  const state = { requests: [], urls: [], authorizations: [], rows: rowsOf(rows), added: [], events: [], cards: [], questions: [], notices: [], plans: [], agreedPlans: [], files: [], limits: null, sessions: [], stored: [], sessionAnswers: [...sessionAnswers], sessionsAnswer, questionAnswers: [...questionAnswers], cardAnswers: [...cardAnswers], planAnswers: [...planAnswers], polledAt, noticesRoute, plansRoute, filesRoute, fileLimit, refused: new Set(), unanswered: new Set(), failingAcks: 0, closed: false, arrived: 0, aborted: 0 };
  const counters = [];
  const projects = new Map([[ownToken, { name: project, githubProject, polledAt }], ...otherProjects.map((other, index) => [other.token, { name: other.name ?? `other-${index + 1}`, githubProject: other.githubProject ?? null, polledAt: other.polledAt }])]);
  const tokenOf = (header) => [...projects.keys()].find((token) => header === `Bearer ${token}`);
  const health = (token) => {
    const known = projects.get(token);
    return { ok: true, bot_polled_at: token === ownToken ? state.polledAt : known.polledAt, project: known.name, github_project: known.githubProject };
  };
  const waiters = new Set();
  let nextId = 1;

  function addEvent(kind, fields = {}) {
    const event = { id: nextId, kind, at: new Date().toISOString(), issue: null, pr: null, data: {}, acked: false, ...fields };
    nextId += 1;
    state.events.push(event);
    for (const wake of waiters) wake();
    return event;
  }

  const pending = (after, limit) => state.events.filter((event) => !event.acked && event.id > after).slice(0, limit);

  async function events(query) {
    const after = Number(query.get('after') ?? 0);
    const limit = Number(query.get('limit') ?? 100);
    const wait = Number(query.get('wait') ?? 0);
    if (pending(after, limit).length === 0 && wait > 0) {
      await new Promise((resolve) => {
        const wake = () => { waiters.delete(wake); clearTimeout(timer); resolve(); };
        const timer = setTimeout(wake, wait * 1000);
        waiters.add(wake);
      });
    }
    return [200, { events: pending(after, limit) }];
  }

  function post(list, name, body) {
    if (state.refused.has(name)) return [502, { detail: `Telegram did not take the ${name}: refused by the test` }];
    list.push(body);
    journal.push(`${name} ${body.issue ?? ''}`.trim());
    return [201, { card: list.length, message_id: 500 + list.length }];
  }

  function postCard(body) {
    const queued = state.cardAnswers.shift();
    if (queued) return queued;
    const head = body?.head;
    if (head !== undefined && head !== null && !HEAD.test(typeof head === 'string' ? head : '')) return [422, { detail: [{ type: 'string_pattern_mismatch', loc: ['body', 'head'], msg: "String should match pattern '^[0-9a-f]{40}$'", input: head }] }];
    return post(state.cards, 'card', body);
  }

  function postPlan(body) {
    const queued = state.planAnswers.shift();
    if (queued) return queued;
    if (body.milestone !== undefined && !(body.milestone?.length >= 1 && body.milestone.length <= 50)) return [422, { detail: 'milestone: String should have 1 to 50 characters' }];
    const long = body.tasks.findIndex((task) => task.doneWhen.length > DONE_WHEN_LIMIT);
    if (long !== -1) return [422, { detail: `tasks[${long}].doneWhen: String should have at most ${DONE_WHEN_LIMIT} characters` }];
    state.plans.push(body);
    journal.push(`plan ${body.plan}`);
    const version = state.agreedPlans.filter((agreed) => agreed.plan === body.plan).length + 1;
    return [201, { card: state.plans.length, message_id: 800 + state.plans.length, plan: body.plan, version }];
  }

  function readPlan(plan, query) {
    const versions = state.agreedPlans.filter((found) => found.plan === plan).sort((a, b) => a.version - b.version);
    const agreed = query.has('version') ? versions.find((found) => found.version === Number(query.get('version'))) : versions.at(-1);
    return agreed ? [200, agreed] : [404, { detail: `Plan ${plan} has no such agreed version.` }];
  }

  function sendFile(form, headers) {
    if (state.refused.has('file')) return [502, { detail: 'Telegram did not take the file: refused by the test' }];
    state.files.push({ ...form, contentLength: Number(headers['content-length']), chunked: headers['transfer-encoding'] === 'chunked' });
    journal.push(`file ${form.name}`);
    return [201, { message_id: 600 + state.files.length, name: form.name, size: form.content.length }];
  }

  function schemaAnswer() {
    if (Array.isArray(sessionSchema)) return sessionSchema;
    return [200, sessionSchema];
  }

  function postSession(body, headers) {
    state.sessions.push({ contentType: headers['content-type'] ?? '', body });
    journal.push(`report ${body?.session_id ?? ''}`.trim());
    const queued = state.sessionAnswers.shift();
    if (queued) return queued;
    const refused = isObject(sessionSchema?.schema) ? schemaFaults(body, sessionSchema.schema) : [];
    if (refused.length > 0) return [422, { detail: refused }];
    const posted = state.stored.some((kept) => kept.session_id === body?.session_id);
    if (!posted) state.stored.push(body);
    return posted ? [200, { session_id: body.session_id, duplicate: true }] : [201, { session_id: body?.session_id, duplicate: false, message_id: 700 + state.sessions.length }];
  }

  function periodAnswer(query) {
    if (sessionsAnswer !== undefined) return Array.isArray(sessionsAnswer) ? sessionsAnswer : [200, sessionsAnswer];
    const [from, to] = [query.get('from'), query.get('to')];
    const day = (body) => (typeof body.ended_at === 'string' ? new Date(body.ended_at).toISOString().slice(0, 10) : null);
    const inPeriod = (body) => (from === null && to === null) || (day(body) !== null && (from === null || day(body) >= from) && (to === null || day(body) <= to));
    return [200, { sessions: state.stored.filter(inPeriod) }];
  }

  function row(issue, change) {
    const index = state.rows.findIndex((candidate) => candidate.issue === issue);
    if (index === -1) return [404, { detail: 'The issue has no row.' }];
    change(index);
    state.rows = rowsOf(state.rows);
    return [200, { rows: state.rows }];
  }

  function addRow(body) {
    if (state.refused.has('row')) return [502, { detail: 'The row was refused by the test' }];
    if (state.rows.some((candidate) => candidate.issue === body.issue)) return [409, { detail: 'The issue already has a row.' }];
    const { position, ...fields } = body;
    const at = position ? Math.min(position - 1, state.rows.length) : state.rows.length;
    state.rows.splice(at, 0, { reason: '', status: 'todo', ...fields });
    state.rows = rowsOf(state.rows);
    state.added.push(body);
    journal.push(`row ${body.issue} added`);
    return [201, { rows: state.rows }];
  }

  async function route(method, path, query, body, headers) {
    if (method === 'POST' && path === '/api/cards') return postCard(body);
    if (method === 'POST' && path === '/api/questions') return state.questionAnswers.shift() ?? post(state.questions, 'question', body);
    if (method === 'POST' && path === '/api/notices') return state.noticesRoute ? post(state.notices, 'notice', body) : [404, { detail: 'Not Found' }];
    if (path.startsWith('/api/plans') && !state.plansRoute) return [404, { detail: 'Not Found' }];
    if (method === 'POST' && path === '/api/plans') return postPlan(body);
    const planPath = path.match(/^\/api\/plans\/(\d+)$/);
    if (method === 'GET' && planPath) return readPlan(Number(planPath[1]), query);
    if (path === '/api/files' && !state.filesRoute) return [404, { detail: 'Not Found' }];
    if (method === 'GET' && path === '/api/files') return [200, { max_bytes: state.fileLimit }];
    if (method === 'POST' && path === '/api/files') return sendFile(body, headers);
    if (method === 'GET' && path === '/api/sessions/schema') return schemaAnswer();
    if (method === 'POST' && path === '/api/sessions') return postSession(body, headers);
    if (method === 'GET' && path === '/api/sessions') return periodAnswer(query);
    if (method === 'GET' && path === '/api/cards') return [200, { cards: [] }];
    if (method === 'GET' && path === '/api/events') return events(query);
    if (method === 'GET' && path === '/api/roadmap') return [200, { rows: [...state.rows].reverse() }];
    if (method === 'POST' && path === '/api/roadmap/rows') return addRow(body);
    if (method === 'PUT' && path === '/api/limits') {
      state.limits = body;
      return [200, { thresholds: body.thresholds, left: body.left, resets: body.resets, reason: body.reason, reported_at: 'now' }];
    }
    const ack = path.match(/^\/api\/events\/(\d+)\/ack$/);
    if (method === 'POST' && ack) {
      const event = state.events.find((candidate) => candidate.id === Number(ack[1]));
      if (!event) return [404, { detail: 'No such event.' }];
      if (state.failingAcks > 0) {
        state.failingAcks -= 1;
        return [500, { detail: 'The ack failed in the test.' }];
      }
      event.acked = true;
      journal.push(`ack ${event.id}`);
      return [200, { id: event.id, acked: true }];
    }
    const rowPath = path.match(/^\/api\/roadmap\/rows\/(\d+)$/);
    if (method === 'PATCH' && rowPath) {
      return row(Number(rowPath[1]), (index) => {
        state.rows[index].status = body.status;
        journal.push(`row ${rowPath[1]} ${body.status}`);
      });
    }
    if (method === 'DELETE' && rowPath) {
      return row(Number(rowPath[1]), (index) => {
        state.rows.splice(index, 1);
        journal.push(`row ${rowPath[1]} removed`);
      });
    }
    return [404, { detail: 'Not Found' }];
  }

  const count = (name) => {
    state[name] += 1;
    for (const counter of [...counters]) counter.check();
  };
  const reached = (name, total) => new Promise((resolve) => {
    const counter = { check: () => { if (state[name] >= total) { counters.splice(counters.indexOf(counter), 1); resolve(); } } };
    counters.push(counter);
    counter.check();
  });

  const server = createServer((request, response) => {
    count('arrived');
    response.on('close', () => { if (!response.writableEnded) count('aborted'); });
    const chunks = [];
    request.on('data', (chunk) => { chunks.push(chunk); });
    request.on('end', async () => {
      const url = new URL(request.url, 'http://service');
      const raw = Buffer.concat(chunks);
      const contentType = request.headers['content-type'] ?? '';
      const body = contentType.startsWith('multipart/form-data') ? await formOf(raw, contentType) : raw.length > 0 ? JSON.parse(raw) : undefined;
      state.requests.push(`${request.method} ${url.pathname}`);
      state.urls.push(`${request.method} ${url.pathname}${url.search}`);
      state.authorizations.push(request.headers.authorization ?? '');
      let answer;
      const token = tokenOf(request.headers.authorization);
      if (url.pathname === '/health') answer = [200, token ? health(token) : { ok: true }];
      else if (!token) answer = [401, { detail: 'A bearer token is required.' }];
      else if (state.unanswered.has(`${request.method} ${url.pathname}`)) answer = [503, { detail: 'Not answering in the test.' }];
      else answer = await route(request.method, url.pathname, url.searchParams, body, request.headers);
      response.writeHead(answer[0], { 'content-type': 'application/json' });
      response.end(typeof answer[1] === 'string' ? answer[1] : JSON.stringify(answer[1]));
    });
  });
  server.keepAliveTimeout = KEEP_ALIVE_MS;
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });

  const url = `http://127.0.0.1:${server.address().port}`;

  const service = {
    url,
    token: ownToken,
    client: () => connect({ url, token: ownToken, clock: fakeClock({ stepped: true }) }),
    state,
    addEvent,
    arrivals: (total) => reached('arrived', total),
    aborts: (total) => reached('aborted', total),
    close: () => new Promise((resolve) => {
      state.closed = true;
      listening.delete(service);
      for (const wake of waiters) wake();
      server.closeAllConnections();
      server.close(resolve);
    }),
  };
  listening.add(service);
  return service;
}
