import { KIT_FOLDER } from './support.mjs';
import { classify, readManifest } from '../../../../kit/manifest.mjs';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, posix } from 'node:path';

const MANIFEST_PATH = join(KIT_FOLDER, '..', 'autopilot-kit.json');
const LINK = /\]\(([^)#\s]+)(?:#[^)\s]*)?\)/g;
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;

const literalPrefix = (pattern) => pattern.split('/').filter((segment) => segment !== '' && !segment.includes('*')).join('/');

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

const held = (target, shipped) => !target.startsWith('..') && (shipped.has(target) || [...shipped].some((path) => path.startsWith(`${target}/`)));

/** One line per relative link of the texts that no kit file, seed or folder of them holds in a project. */
export function unheldLinks(texts, shipped) {
  return texts.flatMap(({ path, text }) =>
    text.split('\n').flatMap((line, index) =>
      [...line.matchAll(LINK)]
        .map(([, target]) => target)
        .filter((target) => !SCHEME.test(target))
        .map((target) => ({ path, line: index + 1, target: posix.normalize(posix.join(posix.dirname(path), target)) }))
        .filter(({ target }) => !held(target, shipped))
        .map((link) => `${link.path}:${link.line} links ${link.target}, which the kit does not install`),
    ),
  );
}
