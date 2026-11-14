import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { ghEnvironment } from '../../config/active.mjs';

const execFileAsync = promisify(execFile);
const TIMEOUT_MS = 30000;

const numbersOf = (issues) => [...new Set(issues.map(Number).filter((number) => Number.isInteger(number) && number > 0))];

export function titlesQuery(issues) {
  const fields = numbersOf(issues).map((number) => `i${number}: issueOrPullRequest(number: ${number}) { ... on Issue { number title } }`);
  return `query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { ${fields.join(' ')} } }`;
}

export async function ghTitles(issues) {
  const args = ['api', 'graphql', '-F', 'query=@-', '-F', 'owner={owner}', '-F', 'name={repo}'];
  const call = execFileAsync('gh', args, { env: ghEnvironment(), timeout: TIMEOUT_MS, shell: process.platform === 'win32', windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
  call.child.stdin.end(titlesQuery(issues));
  const { stdout } = await call;
  return stdout;
}

function withTimeout(promise, timeoutMs) {
  let timer;
  const limit = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('timed out')), timeoutMs);
  });
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}

function parseList(answer) {
  const repository = JSON.parse(answer)?.data?.repository;
  return repository !== null && typeof repository === 'object' ? Object.values(repository) : [];
}

export async function fetchTitles(issues, lookup = ghTitles, timeoutMs = TIMEOUT_MS) {
  const wanted = new Set(numbersOf(issues).map(String));
  if (wanted.size === 0) return {};
  let list;
  try {
    list = parseList(await withTimeout((async () => lookup([...wanted]))(), timeoutMs));
  } catch {
    return {};
  }
  const titles = {};
  for (const entry of list) {
    if (entry === null || typeof entry !== 'object') continue;
    const key = String(entry.number);
    if (wanted.has(key) && typeof entry.title === 'string' && entry.title.trim() !== '') titles[key] = entry.title.trim();
  }
  return titles;
}
