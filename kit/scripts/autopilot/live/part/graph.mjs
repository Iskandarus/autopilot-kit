// Who names whom in a commit: the reverse of the import graph of its files, read from git objects with the names of each blob kept between commits.

import { posix } from 'node:path';
import { readBlobs, treeFiles } from './commits.mjs';
import { kindOf, readNames, resolveName } from './imports.mjs';

/** A function from a commit to `{files, reverse}`: its paths and, for each path, the files that name it. */
export function graphReader(repo) {
  const read = new Map();
  return function graphOf(sha) {
    const tree = treeFiles(repo, sha);
    const kinds = new Map([...tree.keys()].map((path) => [path, kindOf(path)]).filter(([, kind]) => kind));
    const key = (path, kind) => `${kind}:${tree.get(path)}`;
    const missing = [...new Map([...kinds].filter(([path, kind]) => !read.has(key(path, kind))).map(([path, kind]) => [tree.get(path), kind]))];
    const texts = readBlobs(repo, missing.map(([blob]) => blob));
    for (const [blob, kind] of missing) read.set(`${kind}:${blob}`, readNames(kind, texts.get(blob) ?? ''));
    const packages = new Map();
    for (const [path, kind] of kinds) {
      const { packageName } = read.get(key(path, kind));
      if (packageName) packages.set(packageName, posix.dirname(path));
    }
    const reverse = new Map();
    for (const [path, kind] of kinds) {
      if (kind === 'pubspec') continue;
      for (const name of read.get(key(path, kind)).names) {
        const target = resolveName(kind, path, name, packages);
        if (target) (reverse.get(target) ?? reverse.set(target, []).get(target)).push(path);
      }
    }
    return { files: new Set(tree.keys()), reverse };
  };
}

/** The path and every file that reaches it by names, directly or through others. */
export function reaching(reverse, path) {
  const seen = new Set();
  const pending = [path];
  while (pending.length > 0) {
    const next = pending.pop();
    if (seen.has(next)) continue;
    seen.add(next);
    pending.push(...(reverse.get(next) ?? []));
  }
  return seen;
}
