import { KIT_FOLDER } from './support.mjs';
import { classify, readManifest } from '../../../../kit/manifest.mjs';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, posix } from 'node:path';

const MANIFEST_PATH = join(KIT_FOLDER, '..', 'autopilot-kit.json');
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const CLOSING_FENCE = /^ {0,3}(`{3,}|~{3,}) *$/;
const CODE_SPAN = /(`+).*?\1/g;
const DEFINITION = /^ {0,3}\[[^\]\n]+\]:\s*(?:<([^>\n]+)>|(\S+))/;
const MARKUP = /<(?:a|img|link|source|iframe)\b[^>]*?\s(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi;

/** An inline link `[text](target)`: group 1 the target in angle brackets, group 2 the bare target; a title is allowed. */
export const INLINE_LINK = /\]\((?:<([^>\n]+)>|([^\s<>)]+))(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/g;

/** The target a match of INLINE_LINK names, without its fragment. */
export const targetOf = (match) => (match[1] ?? match[2]).split('#')[0];

const firstDefined = (match, groups) => groups.map((group) => match[group]).find((value) => value !== undefined);

function walk(path, found) {
  if (!existsSync(join(KIT_FOLDER, path))) return;
  if (!statSync(join(KIT_FOLDER, path)).isDirectory()) {
    found.add(path);
    return;
  }
  for (const name of readdirSync(join(KIT_FOLDER, path), { recursive: true })) {
    const child = `${path}/${name.replaceAll('\\', '/')}`;
    if (statSync(join(KIT_FOLDER, child)).isFile()) found.add(child);
  }
}

/** The kit files and the seeds the manifest at the root of the repository names, by the paths they have in a project. */
export function installed() {
  const manifest = readManifest(readFileSync(MANIFEST_PATH));
  const found = new Set();
  for (const pattern of [...manifest.files, ...manifest.seeds]) walk(literalPrefix(pattern), found);
  const entries = [...found].map((path) => ({ path: manifest.root + path, mode: '100644', type: 'blob' }));
  const { kit, seeds } = classify(manifest, entries);
  const shipped = new Set([...kit.keys(), ...seeds.keys()]);
  const texts = [...shipped].filter((path) => path.endsWith('.md')).map((path) => ({ path, text: readFileSync(join(KIT_FOLDER, path), 'utf8') }));
  return { shipped, texts };
}

const literalPrefix = (pattern) => pattern.split('/').filter((segment) => segment !== '' && !segment.includes('*')).join('/');

const openingFence = (raw) => {
  const [, marker, rest] = FENCE.exec(raw) ?? [];
  if (marker === undefined) return null;
  return marker[0] === '`' && rest.includes('`') ? null : marker;
};

const closesFence = (raw, opening) => {
  const marker = CLOSING_FENCE.exec(raw)?.[1];
  return marker !== undefined && marker[0] === opening[0] && marker.length >= opening.length;
};

/** The link targets of a text with their lines, outside fenced code and code spans. */
function linksIn(text) {
  let fence = null;
  return text.split('\n').flatMap((raw, index) => {
    if (fence !== null) {
      if (closesFence(raw, fence)) fence = null;
      return [];
    }
    const opening = openingFence(raw);
    if (opening !== null) {
      fence = opening;
      return [];
    }
    const line = raw.replace(CODE_SPAN, ' ');
    const inline = [...line.matchAll(INLINE_LINK)].map((match) => targetOf(match));
    const markup = [...line.matchAll(MARKUP)].map((match) => firstDefined(match, [1, 2, 3]));
    const definition = DEFINITION.exec(line);
    const targets = [...inline, ...markup, ...(definition ? [firstDefined(definition, [1, 2])] : [])];
    return targets.map((target) => ({ line: index + 1, target: target.split('#')[0] })).filter(({ target }) => target !== '');
  });
}

const held = (target, shipped) => {
  if (target.startsWith('..')) return false;
  if (target === '.') return shipped.size > 0;
  return shipped.has(target) || [...shipped].some((path) => path.startsWith(`${target}/`));
};

/** One line per relative or absolute link of the texts that no kit file, seed or folder of them holds in a project. */
export function unheldLinks(texts, shipped) {
  return texts.flatMap(({ path, text }) =>
    linksIn(text).flatMap(({ line, target }) => {
      if (SCHEME.test(target)) return [];
      const where = `${path}:${line}`;
      if (target.startsWith('/')) return [`${where} links ${target}, an absolute path no project has`];
      const resolved = posix.normalize(posix.join(posix.dirname(path), target)).replace(/\/+$/, '');
      return held(resolved, shipped) ? [] : [`${where} links ${resolved}, which the kit does not install`];
    }),
  );
}
