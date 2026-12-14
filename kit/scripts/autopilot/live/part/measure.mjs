#!/usr/bin/env node
// Measures which tests a past merge would have run if only the touched part ran, from git objects alone: nothing is checked out, written or fetched.
// Needs git on the path and a repository with the ref; prints one JSON object. Usage: --rule <file> [--repo <folder>] [--ref origin/main] [--merges 100]

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ConfigError, list, object, pattern, whole } from '../../config/fields.mjs';
import { GitRefusal, changedPaths, knowsCommit, recentCommits } from './commits.mjs';
import { choose } from './choose.mjs';
import { graphReader } from './graph.mjs';

const OPTIONS = ['--rule', '--repo', '--ref', '--merges'];

class Refusal extends Error {}

function readArguments(argv) {
  const given = {};
  for (let index = 0; index < argv.length; index += 2) {
    if (!OPTIONS.includes(argv[index])) throw new Refusal(`${argv[index]} is not an option.`);
    if (argv[index + 1] === undefined) throw new Refusal(`${argv[index]} needs a value.`);
    given[argv[index].slice(2)] = argv[index + 1];
  }
  if (given.rule === undefined) throw new Refusal('--rule is required.');
  const merges = given.merges === undefined ? 100 : whole(Number(given.merges), '--merges');
  return { rule: given.rule, repo: resolve(given.repo ?? '.'), ref: given.ref ?? 'origin/main', merges };
}

/** The rule file as `{paths, tests, shared, map, alongside}`, refusing what is not of its form. */
export function readRule(file) {
  let value;
  try {
    value = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    throw new Refusal(`the rule file ${file} cannot be read.`);
  }
  object(value, '', ['paths', 'tests', 'shared', 'map', 'alongside']);
  const patterns = (field, options) => list(value[field], field, pattern, options);
  const entry = (item, field) => {
    object(item, field, ['paths', 'tests']);
    return { paths: list(item.paths, `${field}.paths`, pattern), tests: list(item.tests, `${field}.tests`, pattern, { empty: true }) };
  };
  return {
    paths: value.paths === undefined ? null : patterns('paths'),
    tests: patterns('tests'),
    shared: value.shared === undefined ? [] : patterns('shared', { empty: true }),
    map: value.map === undefined ? [] : list(value.map, 'map', entry, { empty: true }),
    alongside: value.alongside === undefined ? [] : list(value.alongside, 'alongside', entry, { empty: true }),
  };
}

const share = (row) => (row.runs === 'full' || row.of === 0 ? 1 : row.tests.length / row.of);
const rounded = (value) => Math.round(value * 100) / 100;

function summarize(rows) {
  const counted = rows.filter((row) => row.runs !== 'none');
  const sorted = counted.map(share).sort((a, b) => a - b);
  const rank = (fraction) => (sorted.length === 0 ? null : rounded(sorted[Math.ceil(fraction * sorted.length) - 1]));
  const why = (reason) => rows.filter((row) => row.why === reason).length;
  return {
    merges: rows.length,
    none: rows.length - counted.length,
    part: rows.filter((row) => row.runs === 'part').length,
    full: rows.filter((row) => row.runs === 'full').length,
    why: { shared: why('shared'), unknown: why('unknown'), everything: why('everything') },
    share: { mean: sorted.length === 0 ? null : rounded(sorted.reduce((sum, value) => sum + value, 0) / sorted.length), p25: rank(0.25), p50: rank(0.5), p75: rank(0.75) },
  };
}

/** The choice of each recent merge, newest first, as `{commit, choice}`, and the summary of the choices. */
export function measure({ rule, repo, ref, merges }) {
  if (!knowsCommit(repo, ref)) throw new Refusal(`git knows no commit ${ref}.`);
  const graphOf = graphReader(repo);
  const rows = recentCommits(repo, ref, merges).map(({ sha, parent }) => ({ commit: sha, choice: choose(rule, graphOf(sha), changedPaths(repo, parent, sha)) }));
  return { rows, summary: summarize(rows.map((row) => row.choice)) };
}

function main(argv) {
  try {
    const options = readArguments(argv);
    const { rows, summary } = measure({ ...options, rule: readRule(options.rule) });
    process.stdout.write(`${JSON.stringify({ merges: rows.map((row) => row.choice), summary })}\n`);
  } catch (error) {
    if (!(error instanceof Refusal) && !(error instanceof ConfigError) && !(error instanceof GitRefusal)) throw error;
    process.stderr.write(`measure: ${error instanceof ConfigError ? `${error.field} ${error.problem}.` : error.message}\n`);
    process.exitCode = 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
