// The run analyzer: node analyze.mjs [journal path] [--send] [--prices <file>] [--projects <folder>] [--session <id>] [--started-at <iso>]; prints one line of JSON.

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { config, openProject } from '../config/active.mjs';
import { ConfigError } from '../config/load.mjs';
import { connect, settingsFromEnvironment } from '../service/api.mjs';
import { historyPathOf } from '../run/rotate.mjs';
import { projectName, projectsFolder } from './read/folders.mjs';
import { parseJournal, readEvents } from './read/journal.mjs';
import { parseSources } from './read/sources.mjs';
import { keep, readKept, withLive } from './read/kept.mjs';
import { computeMetrics } from './metrics.mjs';
import { DEFAULT_PRICES, loadPrices } from './prices.mjs';
import { attribute } from './attribute/attribute.mjs';
import { htmlReport, markdownReport } from './report.mjs';
import { sendSession } from './session-data/send.mjs';
import { fetchTitles, ghTitles } from './html/titles.mjs';
import { readSubagents, readTranscript } from './read/transcripts.mjs';

const USAGE = 'Usage: analyze.mjs [journal path] [--send] [--prices <file>] [--projects <folder>] [--session <id>] [--started-at <iso>]';

export function projectFolder(journalPath, home = homedir()) {
  const main = dirname(dirname(dirname(resolve(journalPath))));
  return projectsFolder(main, home) ?? join(home, '.claude', 'projects', projectName(main));
}

export function newestJournal(commonDir) {
  const folder = join(commonDir, 'autopilot');
  if (!existsSync(folder)) return undefined;
  const names = readdirSync(folder).filter((name) => /^run-\d{4}-\d{2}-\d{2}-\d{4}\.md$/.test(name)).sort();
  return names.length === 0 ? undefined : join(folder, names.at(-1));
}

export function gitPath(flag) {
  try {
    return execFileSync('git', ['rev-parse', '--path-format=absolute', flag], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return undefined;
  }
}

export const gitCommonDir = () => gitPath('--git-common-dir');

function options(argv) {
  const value = (flag) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : undefined);
  const flagValues = new Set([value('--prices'), value('--projects'), value('--session'), value('--started-at')]);
  return {
    journal: argv.find((arg) => !arg.startsWith('--') && !flagValues.has(arg)),
    send: argv.includes('--send'),
    prices: value('--prices') ?? DEFAULT_PRICES,
    projects: value('--projects'),
    session: value('--session'),
    startedAt: argv.includes('--started-at') ? (value('--started-at') ?? '') : undefined,
  };
}

function transcriptsOf(events, folder, kept) {
  const leads = [];
  const subagents = [];
  const missing = [];
  for (const session of new Set(events.filter((event) => event.event === 'session_start' && event.session).map((event) => event.session))) {
    const file = join(folder, `${session}.jsonl`);
    if (existsSync(file)) leads.push({ ...readTranscript(file), session });
    else missing.push(session);
    kept[session] = withLive(kept, session, readSubagents(join(folder, session)));
    subagents.push(...kept[session].map((agent) => ({ ...agent, session })));
  }
  return { leads, subagents, missing };
}

export function measure(journalPath, { prices = DEFAULT_PRICES, projects } = {}) {
  const stem = journalPath.replace(/\.md$/, '');
  const history = historyPathOf(journalPath);
  const current = readFileSync(journalPath, 'utf8');
  const past = existsSync(history) ? readFileSync(history, 'utf8') : '';
  const journal = parseJournal([current, past].join('\n'));
  const sources = parseSources([past, current].join('\n'));
  const { events, skippedLines: skippedEvents } = readEvents(`${stem}.events.jsonl`);
  const kept = readKept(stem);
  const folder = projects ?? projectFolder(journalPath);
  const { leads, subagents, missing } = transcriptsOf(events, folder, kept);
  keep(stem, kept);
  const skippedLines = skippedEvents + [...leads, ...subagents].reduce((total, transcript) => total + transcript.skippedLines, 0);
  const run = basename(stem).match(/^run-(\d{4}-\d{2}-\d{2})/)?.[1] ?? basename(stem);
  const priced = loadPrices(prices);
  const computed = computeMetrics({ run, tasks: journal.tasks, events, sources, leads, subagents, prices: priced, skippedLines });
  const agents = attribute(subagents, { tasks: journal.tasks, events, sources });
  return { stem, events, folder, metrics: { ...computed, missingSessions: missing }, work: { leads, agents, prices: priced } };
}

export const issuesOf = (metrics) => Object.keys(metrics.tasks).filter((key) => /^[0-9]+$/.test(key));

export function render({ stem, metrics }, { titles = {} } = {}) {
  const files = { metrics: `${stem}.metrics.json`, html: `${stem}.report.html`, md: `${stem}.report.md` };
  writeFileSync(files.metrics, `${JSON.stringify(metrics, null, 2)}\n`);
  writeFileSync(files.html, htmlReport(metrics, { titles }));
  writeFileSync(files.md, markdownReport(metrics));
  return { metrics, files };
}

export function analyze(journalPath, { prices, projects, titles } = {}) {
  return render(measure(journalPath, { prices, projects }), { titles });
}

export async function main(argv, { service = connect(settingsFromEnvironment()), commonDir = gitCommonDir(), lookupTitle = ghTitles, titleTimeoutMs } = {}) {
  const { send, prices, projects, session, startedAt, ...named } = options(argv);
  const journal = named.journal ?? (commonDir ? newestJournal(commonDir) : undefined);
  if (!journal || !existsSync(journal)) return { ok: false, error: USAGE };
  const measured = measure(journal, { prices, projects });
  const titles = await fetchTitles(issuesOf(measured.metrics), lookupTitle, titleTimeoutMs);
  const { files } = render(measured, { titles });
  const result = { ok: true, metrics: files.metrics, html: files.html, md: files.md };
  if (!send) return result;
  return { ...result, ...(await sendSession(service, measured, { session, startedAt, project: config().repository })) };
}

export function openProjectOf(folder) {
  try {
    if (folder) openProject(folder);
    return true;
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    console.error(error.message);
    process.exitCode = 2;
    return false;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const commonDir = gitCommonDir();
  if (openProjectOf(gitPath('--show-toplevel'))) console.log(JSON.stringify(await main(process.argv.slice(2), { commonDir })));
}
