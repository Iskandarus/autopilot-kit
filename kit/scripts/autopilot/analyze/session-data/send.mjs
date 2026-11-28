// Sends the data of one session to the service in the format the service answers just before, and says whether a failed send is worth another try.

import { ServiceError } from '../../service/api.mjs';
import { sessionBody, sessionSource } from './body.mjs';

const SCHEMA_ROUTE = 'GET /api/sessions/schema';
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/;
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

function schemaFault(answer) {
  if (!isObject(answer) || !Number.isInteger(answer.schema_version)) return 'it holds no whole-number schema_version';
  if (!isObject(answer.schema) || !isObject(answer.schema.properties) || Object.keys(answer.schema.properties).length === 0) return 'it holds no schema with properties';
  return null;
}

const refusal = (error) => ({ ok: false, retry: false, error });
const isTime = (value) => ISO_TIME.test(value) && Number.isFinite(Date.parse(value));

function failure(error) {
  if (!(error instanceof ServiceError)) throw error;
  if (error.status === 422 && Array.isArray(error.detail)) {
    const refused = error.detail.map((item) => ({ field: String(item?.field ?? ''), reason: String(item?.reason ?? '') }));
    return { ok: false, retry: false, refused, error: `POST /api/sessions answered 422: ${refused.map(({ field, reason }) => `${field}: ${reason}`).join('; ')}` };
  }
  return { ok: false, retry: error.status === 0 || error.status >= 500, error: error.message };
}

/** `{ok: true, sent: true}`, with `duplicate: true` when the service already kept the session, or `{ok: false, retry, error}`. */
export async function sendSession(service, measured, { session, project, startedAt }) {
  if (!session) return refusal('Name the session: --session <id>. Nothing was sent.');
  if (startedAt !== undefined && !isTime(startedAt)) return refusal(`--started-at takes an ISO time such as 2026-10-18T11:00:00.000Z, not "${startedAt}". Nothing was sent.`);
  const source = sessionSource(measured, { session, project, passedStart: startedAt });
  if (source === undefined) return refusal(`Session ${session} has no line in the events or in its transcript: there is nothing to report.`);
  try {
    const answer = await service.sessionSchema();
    const fault = schemaFault(answer);
    if (fault !== null) return refusal(`${SCHEMA_ROUTE} answered 200 with no usable schema: ${fault}. Nothing was sent.`);
    const posted = await service.postSession(sessionBody(answer, source));
    return { ok: true, sent: true, ...(posted?.duplicate === true ? { duplicate: true } : {}) };
  } catch (error) {
    return failure(error);
  }
}
