// The step `milestone`: sets or clears an issue's milestone and makes a milestone, through REST alone.

import { config } from '../config/active.mjs';
import { text } from '../service/texts.mjs';
import { issuePath, restPages, restWrite } from '../gh-rest/rest.mjs';
import { reasonOf } from '../issues/args.mjs';

const USAGE = 'Usage: milestone <issue> <title>, milestone <issue> --clear, or milestone --create <title> [--description <text>] [--due YYYY-MM-DD].';
const NUMBER = /^[1-9]\d*$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const CREATE_FLAGS = new Set(['--description', '--due']);

const refusal = (reason) => ({ ok: false, reason });
const validDate = (text) => DATE.test(text) && !Number.isNaN(Date.parse(`${text}T00:00:00Z`)) && new Date(`${text}T00:00:00Z`).toISOString().slice(0, 10) === text;
const findByTitle = (root, title) => restPages(root, 'repos/{owner}/{repo}/milestones', { state: 'all' }).find((milestone) => milestone.title === title);

function createOptions(rest) {
  const options = {};
  for (let at = 0; at < rest.length; at += 2) {
    const flag = rest[at];
    if (!CREATE_FLAGS.has(flag) || rest[at + 1] === undefined || flag.slice(2) in options) return { reason: USAGE };
    options[flag.slice(2)] = rest[at + 1];
  }
  if (options.due !== undefined && !validDate(options.due)) return { reason: `The due date ${options.due} is not a date of the form YYYY-MM-DD.` };
  return { options };
}

async function told(service, title, due) {
  if (!config().release.tellNumber || !service) return {};
  const sent = await service.notify(due === undefined ? text('releaseNumberUndated', { title }) : text('releaseNumber', { title, date: due })).catch(() => 'failed');
  return sent === 'sent' ? { told: true } : { told: false, toldReason: sent === 'missing' ? 'The service has no /api/notices yet.' : 'The service did not take the notice.' };
}

async function create({ root, service }, [title, ...rest]) {
  if (title === undefined || title.startsWith('--')) return refusal('Name the milestone to make: milestone --create <title> [--description <text>] [--due YYYY-MM-DD].');
  const { options, reason } = createOptions(rest);
  if (reason) return refusal(reason);
  const existing = findByTitle(root, title);
  if (existing) return { ok: true, already: true, number: existing.number, title, url: existing.html_url };
  const body = { title, ...(options.description === undefined ? {} : { description: options.description }), ...(options.due === undefined ? {} : { due_on: `${options.due}T00:00:00Z` }) };
  const made = JSON.parse(restWrite(root, 'POST', 'repos/{owner}/{repo}/milestones', body));
  return { ok: true, number: made.number, title: made.title, url: made.html_url, ...(await told(service, made.title, options.due)) };
}

function assign(root, [issue, ...rest]) {
  const clear = rest.length === 1 && rest[0] === '--clear';
  if (!NUMBER.test(issue ?? '') || rest.length !== 1 || (!clear && rest[0].startsWith('--'))) return refusal(USAGE);
  let milestone = null;
  if (!clear) {
    milestone = findByTitle(root, rest[0]);
    if (!milestone) return refusal(`No milestone is titled "${rest[0]}", so nothing was set; make it first with milestone --create "${rest[0]}".`);
  }
  restWrite(root, 'PATCH', issuePath(issue), { milestone: milestone ? milestone.number : null });
  return { ok: true, issue: Number(issue), milestone: milestone ? milestone.title : null };
}

export async function milestoneStep(context, args) {
  try {
    return args[0] === '--create' ? await create(context, args.slice(1)) : assign(context.root, args);
  } catch (error) {
    return refusal(reasonOf(error));
  }
}
