import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const FOLDER = '.claude/agents';
const CAPS = { fixer: 40, reviewer: 80, 'test-designer': 80 };
const OTHER_CAP = 150;
const STARTERS = ['Agent', 'Task'];

const unquote = (value) => value.trim().replace(/^(["'])(.*)\1$/, '$2').trim();
const toolName = (item) => unquote(item).replace(/\(.*$/, '').trim();

function frontmatterOf(content) {
  const lines = content.replace(/\r\n?/g, '\n').split('\n');
  if (lines[0].trim() !== '---') return null;
  const end = lines.findIndex((line, index) => index > 0 && line.trim() === '---');
  return end < 0 ? null : lines.slice(1, end);
}

function valueOf(lines, key) {
  const at = lines.findIndex((line) => line.startsWith(`${key}:`));
  if (at < 0) return null;
  const inline = lines[at].slice(key.length + 1).trim();
  if (inline !== '') return inline.replace(/^\[(.*)\]$/, '$1');
  const items = [];
  for (const line of lines.slice(at + 1)) {
    const item = /^\s*-\s+(.*)$/.exec(line);
    if (!item) break;
    items.push(item[1]);
  }
  return items.join(',');
}

const namesIn = (value) => value.split(',').map(toolName).filter((name) => name !== '');

function hasCap(lines) {
  const value = valueOf(lines, 'maxTurns');
  return value !== null && /^[1-9]\d*$/.test(unquote(value));
}

function mayStartAgents(lines) {
  const denied = valueOf(lines, 'disallowedTools');
  if (denied !== null && namesIn(denied).some((name) => STARTERS.includes(name))) return false;
  const allowed = valueOf(lines, 'tools');
  return allowed === null || namesIn(allowed).some((name) => STARTERS.includes(name));
}

function warningFor(file, lines) {
  const name = file.replace(/\.md$/, '');
  const cap = CAPS[name] ?? OTHER_CAP;
  const noCap = !hasCap(lines);
  const starts = mayStartAgents(lines);
  const path = `${FOLDER}/${file}`;
  if (noCap && starts) return `${path} has no turn cap and may start agents: set maxTurns: ${cap} and deny Agent in disallowedTools in its frontmatter.`;
  if (noCap) return `${path} has no turn cap: set maxTurns: ${cap} in its frontmatter.`;
  if (starts) return `${path} may start agents: deny Agent in disallowedTools in its frontmatter.`;
  return null;
}

export function agentCapWarnings(root) {
  let files;
  try {
    files = readdirSync(join(root, FOLDER), { withFileTypes: true });
  } catch {
    return [];
  }
  return files
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md') && entry.name.toLowerCase() !== 'readme.md')
    .map((entry) => entry.name)
    .sort()
    .map((file) => warningFor(file, frontmatterOf(readFileSync(join(root, FOLDER, file), 'utf8')) ?? []))
    .filter((warning) => warning !== null);
}
