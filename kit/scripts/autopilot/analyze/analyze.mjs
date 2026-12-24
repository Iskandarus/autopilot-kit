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
import { runtime } from '../runtime/active.mjs';
import { transcriptsFolder } from '../runtime/claude-code/folders.mjs';
import { parseJournal, readEvents } from './read/journal.mjs';
import { parseSources } from './read/sources.mjs';
import { keep, readKept, withLive } from './read/kept.mjs';
import { computeEventMetrics, computeMetrics } from './metrics.mjs';
import { DEFAULT_PRICES, loadPrices } from './prices.mjs';
import { attribute } from './attribute/attribute.mjs';
import { markdownReport } from './report.mjs';
import { sendSession } from './session-data/send.mjs';

const USAGE = 'Usage: analyze.mjs [journal path] [--send] [--prices <file>] [--projects <folder>] [--session <id>] [--started-at <iso>]';

const mainFolderOfJournal = (journalPath) => dirname(dirname(dirname(resolve(journalPath))));

export const projectFolder = (journalPath, home = homedir()) => transcriptsFolder(mainFolderOfJournal(journalPath), home);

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

const startedSessions = (events) => [...new Set(events.filter((event) => event.event === 'session_start' && event.session).map((event) => event.session))];

function withKept(subagents, sessions, stem) {
  const kept = readKept(stem);
  const all = sessions.flatMap((session) => {
    kept[session] = withLive(kept, session, subagents.filter((agent) => agent.session === session).map(({ session: owner, ...agent }) => agent));
    return kept[session].map((agent) => ({ ...agent, session }));
  });
  keep(stem, kept);
  return all;
}

export function measure(journalPath, { prices = DEFAULT_PRICES, projects } = {}) {
  const stem = journalPath.replace(/\.md$/, '');
  const history = historyPathOf(journalPath);
  const current = readFileSync(journalPath, 'utf8');
  const past = existsSync(history) ? readFileSync(history, 'utf8') : '';
  const journal = parseJournal([current, past].join('\n'));
  const sources = parseSources([past, current].join('\n'));
  const { events, skippedLines: skippedEvents } = readEvents(`${stem}.events.jsonl`);
  const run = basename(stem).match(/^run-(\d{4}-\d{2}-\d{2})/)?.[1] ?? basename(stem);
  const sessions = startedSessions(events);
  const used = runtime().usage({ mainFolder: mainFolderOfJournal(journalPath), sessions, folder: projects });
  if (!used.known) {
    const metrics = computeEventMetrics({ run, events, skippedLines: skippedEvents });
    return { stem, events, metrics, work: { leads: [], agents: [], prices: {} }, times: () => [] };
  }
  const { leads, missing, times } = used;
  const subagents = withKept(used.subagents, sessions, stem);
  const skippedLines = skippedEvents + [...leads, ...subagents].reduce((total, transcript) => total + transcript.skippedLines, 0);
  const priced = loadPrices(prices);
  const computed = computeMetrics({ run, tasks: journal.tasks, events, sources, leads, subagents, prices: priced, skippedLines });
  const agents = attribute(subagents, { tasks: journal.tasks, events, sources });
  return { stem, events, times, metrics: { ...computed, missingSessions: missing }, work: { leads, agents, prices: priced } };
}

export function render({ stem, metrics }) {
  const files = { metrics: `${stem}.metrics.json`, md: `${stem}.report.md` };
  writeFileSync(files.metrics, `${JSON.stringify(metrics, null, 2)}\n`);
  writeFileSync(files.md, markdownReport(metrics));
  return { metrics, files };
}

export function analyze(journalPath, { prices, projects } = {}) {
  return render(measure(journalPath, { prices, projects }));
}

export async function main(argv, { service = connect(settingsFromEnvironment()), commonDir = gitCommonDir() } = {}) {
  const { send, prices, projects, session, startedAt, ...named } = options(argv);
  const journal = named.journal ?? (commonDir ? newestJournal(commonDir) : undefined);
  if (!journal || !existsSync(journal)) return { ok: false, error: USAGE };
  const measured = measure(journal, { prices, projects });
  const { files } = render(measured);
  const result = { ok: true, metrics: files.metrics, md: files.md };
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
