// The REST API of the autopilot service: what goes to the owner, what the owner did, the roadmap, the plan limits and the feature plans the owner agrees in the bot.

import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { basename } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { config } from '../config/active.mjs';
import { realClock } from './clock.mjs';

export const LONG_POLL_SECONDS = 50;
const REQUEST_TIMEOUT_MS = 20 * 1000;
const EVENT_PAGE = 100;
const FILE_TIMEOUT_MS = 60 * 60 * 1000;
const SESSION_TIMEOUT_MS = 60 * 1000;

export class ServiceError extends Error {
  constructor(message, status, detail = undefined) {
    super(message);
    this.status = status;
    this.detail = detail;
  }
}

function userEnvironment(name) {
  if (process.platform !== 'win32') return '';
  const result = spawnSync('powershell', [
    '-NoProfile',
    '-Command',
    `[Environment]::GetEnvironmentVariable('${name}','User')`,
  ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
  return result.status === 0 ? (result.stdout ?? '').trim() : '';
}

/** The service address and token from the variables the configuration names, in `env` or, on Windows, in the user environment. */
export function settingsFromEnvironment(env = process.env) {
  const { urlVariable, tokenVariable } = config().service;
  const read = (name) => env[name] || userEnvironment(name);
  return { url: read(urlVariable), token: read(tokenVariable), urlVariable, tokenVariable };
}

function describe(data) {
  const detail = data.detail ?? data;
  return (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 300);
}

function parsed(text) {
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return { detail: text };
  }
}

function formFrame(name, fields) {
  const boundary = `autopilot-${randomBytes(12).toString('hex')}`;
  const part = (field, extra = '') => `--${boundary}\r\nContent-Disposition: form-data; name="${field}"${extra}\r\n`;
  const fieldParts = Object.entries(fields).filter(([, value]) => value !== '' && value !== undefined).map(([field, value]) => `${part(field)}\r\n${value}\r\n`).join('');
  const filePart = part('file', `; filename="${name.replace(/["\r\n]/g, '_')}"`);
  return {
    type: `multipart/form-data; boundary=${boundary}`,
    head: Buffer.from(`${fieldParts}${filePart}Content-Type: application/octet-stream\r\n\r\n`),
    tail: Buffer.from(`\r\n--${boundary}--\r\n`),
  };
}

async function* formBody({ head, tail }, path) {
  yield head;
  yield* createReadStream(path);
  yield tail;
}

function postStream(url, headers, body) {
  return new Promise((resolve, reject) => {
    const send = url.startsWith('https:') ? httpsRequest : httpRequest;
    const request = send(url, { method: 'POST', headers, signal: AbortSignal.timeout(FILE_TIMEOUT_MS) });
    let answered = false;
    request.on('response', (response) => {
      answered = true;
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => resolve({ status: response.statusCode, text: Buffer.concat(chunks).toString('utf8') }));
      response.on('error', reject);
    });
    pipeline(body, request).catch((error) => {
      if (!answered) reject(error);
    });
  });
}

async function absentIsFine(request) {
  try {
    await request;
    return true;
  } catch (error) {
    if (error.status === 404) return false;
    throw error;
  }
}

/** 'added' once the request went through, or 'there' when the service already holds what it adds. */
async function addedOrThere(request) {
  try {
    await request;
    return 'added';
  } catch (error) {
    if (error.status === 409) return 'there';
    throw error;
  }
}

export function connect({ url = '', token = '', urlVariable = config().service.urlVariable, tokenVariable = config().service.tokenVariable, clock = realClock }) {
  const base = url.trim().replace(/\/+$/, '');
  const configured = base !== '' && token !== '';
  const unset = [...(base ? [] : [urlVariable]), ...(token ? [] : [tokenVariable])];

  async function call(method, path, { body, timeoutMs = REQUEST_TIMEOUT_MS, signal } = {}) {
    if (!base || !token) throw new ServiceError(`${unset.join(' or ')} is not set.`, 0);
    const headers = { authorization: `Bearer ${token}` };
    if (body !== undefined) headers['content-type'] = 'application/json';
    const timeout = new AbortController();
    const timer = new AbortController();
    clock.sleep(timeoutMs, timer.signal).then(() => timeout.abort(new DOMException('The operation was aborted due to timeout', 'TimeoutError')), () => {});
    try {
      let response;
      try {
        response = await fetch(`${base}${path}`, {
          method,
          headers,
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: signal ? AbortSignal.any([signal, timeout.signal]) : timeout.signal,
        });
      } catch (error) {
        throw new ServiceError(`The service at ${base} does not answer: ${error.cause?.code ?? error.name}`, 0);
      }
      const data = parsed(await response.text());
      if (!response.ok) throw new ServiceError(`${method} ${path.split('?')[0]} answered ${response.status}: ${describe(data)}`, response.status, Array.isArray(data?.detail) ? data.detail : undefined);
      return data;
    } finally {
      timer.abort();
    }
  }

  async function events({ after = 0, wait = 0, limit = EVENT_PAGE, signal } = {}) {
    const query = `after=${after}&limit=${limit}&wait=${wait}`;
    return (await call('GET', `/api/events?${query}`, { timeoutMs: wait * 1000 + REQUEST_TIMEOUT_MS, signal })).events;
  }

  async function pendingEvents() {
    const pending = [];
    for (let after = 0; ;) {
      const page = await events({ after });
      pending.push(...page);
      if (page.length < EVENT_PAGE) return pending;
      after = page.at(-1).id;
    }
  }

  async function notify(text) {
    try {
      await call('POST', '/api/notices', { body: { text } });
      return 'sent';
    } catch (error) {
      return error.status === 404 ? 'missing' : 'failed';
    }
  }

  async function sendFile(path, caption = '') {
    const { size } = await stat(path);
    const name = basename(path);
    let limit;
    try {
      limit = (await call('GET', '/api/files')).max_bytes;
    } catch (error) {
      if (error.status === 404) return 'missing';
      throw error;
    }
    if (size > limit) throw new ServiceError(`${name} is ${size} bytes, over the ${limit} the service sends.`, 413);
    const form = formFrame(name, { caption });
    const headers = { authorization: `Bearer ${token}`, 'content-type': form.type, 'content-length': form.head.length + size + form.tail.length };
    let answer;
    try {
      answer = await postStream(`${base}/api/files`, headers, formBody(form, path));
    } catch (error) {
      throw new ServiceError(`The service at ${base} did not take ${name}: ${error.code ?? error.name}`, 0);
    }
    if (answer.status === 404) return 'missing';
    if (answer.status !== 201) throw new ServiceError(`POST /api/files answered ${answer.status}: ${describe(parsed(answer.text))}`, answer.status);
    return 'sent';
  }

  return {
    url: base,
    configured,
    unset,
    tokenVariable,
    clock,
    health: ({ timeoutMs } = {}) => call('GET', '/health', { timeoutMs }),
    cards: async () => (await call('GET', '/api/cards')).cards,
    postCard: (card) => call('POST', '/api/cards', { body: card }),
    postQuestion: (question) => call('POST', '/api/questions', { body: question }),
    notify,
    sendFile,
    sessionSchema: () => call('GET', '/api/sessions/schema'),
    postSession: (body) => call('POST', '/api/sessions', { body, timeoutMs: SESSION_TIMEOUT_MS }),
    sessions: ({ from, to } = {}) => {
      const query = new URLSearchParams(Object.entries({ from, to }).filter(([, value]) => value !== undefined)).toString();
      return call('GET', `/api/sessions${query ? `?${query}` : ''}`, { timeoutMs: SESSION_TIMEOUT_MS });
    },
    events,
    pendingEvents,
    ack: (id) => call('POST', `/api/events/${id}/ack`),
    roadmap: async () => (await call('GET', '/api/roadmap')).rows.sort((a, b) => a.position - b.position),
    addRow: (row) => addedOrThere(call('POST', '/api/roadmap/rows', { body: row })),
    setRowStatus: (issue, status) => absentIsFine(call('PATCH', `/api/roadmap/rows/${issue}`, { body: { status } })),
    removeRow: (issue) => absentIsFine(call('DELETE', `/api/roadmap/rows/${issue}`)),
    reportLimits: (report) => call('PUT', '/api/limits', { body: report }),
    postPlan: (plan) => call('POST', '/api/plans', { body: plan }),
    readPlan: (plan, version) => call('GET', version === undefined ? `/api/plans/${plan}` : `/api/plans/${plan}?version=${version}`),
  };
}

const TOLD_REASONS = { none: 'No service is connected, so the bot was not told.', missing: 'The service has no /api/notices yet.', failed: 'The service did not take the notice.' };

/** `{told: true}` when the service took the notice `text`, otherwise `{told: false, toldReason}`. */
export async function toldOwner(service, text) {
  const sent = service ? await service.notify(text).catch(() => 'failed') : 'none';
  return sent === 'sent' ? { told: true } : { told: false, toldReason: TOLD_REASONS[sent] ?? TOLD_REASONS.failed };
}
