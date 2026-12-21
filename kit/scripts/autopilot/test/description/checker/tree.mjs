// The kit as the files hold it: the real tree read with `fs`, never with git, and the manifest sorting it into kit files and seeds.

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { classify, readManifest } from '../../../kit/manifest.mjs';

export const REPOSITORY_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..', '..');
export const PROFILE_FILE = 'autopilot-kit.profile.json';

/** The kit under `root`: its manifest, its kit files and seeds keyed by their path in a project, and a reader of their text. */
export function kitTree(root = REPOSITORY_ROOT) {
  const manifest = readManifest(readFileSync(join(root, 'autopilot-kit.json')));
  const entries = readdirSync(join(root, manifest.root), { recursive: true })
    .map((path) => path.replaceAll('\\', '/'))
    .filter((path) => statSync(join(root, manifest.root, path)).isFile())
    .map((path) => ({ path: `${manifest.root}${path}`, mode: '100644' }));
  const { kit, seeds } = classify(manifest, entries);
  const fileOf = (path) => join(root, manifest.root, path);
  return {
    root,
    manifest,
    kit,
    seeds,
    isKitFile: (path) => kit.has(path) || seeds.has(path),
    isFolder: (path) => [...kit.keys(), ...seeds.keys()].some((held) => held.startsWith(path)),
    isExcluded: (path) => !path.endsWith('/') && !kit.has(path) && !seeds.has(path) && existsSync(fileOf(path)),
    read: (path) => readFileSync(fileOf(path), 'utf8'),
    profile: () => JSON.parse(readFileSync(join(root, PROFILE_FILE), 'utf8')),
  };
}
