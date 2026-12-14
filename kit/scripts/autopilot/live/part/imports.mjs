// The names a source file points at, read as text without a parser, and the paths they stand for.

import { posix } from 'node:path';
import { anchoredNames } from './anchored.mjs';

const JAVASCRIPT = /\.(?:m?js|cjs)$/;
const DART = /\.dart$/;
const JAVASCRIPT_NAME = /(?:\bfrom\s*|\bimport\s*\(?\s*|\bnew\s+URL\(\s*)(['"])([^'"\n]+)\1/g;
const DART_STATEMENT = /^[ \t]*(?:import|export|part)[ \t]+[^;]*;/gm;
const QUOTED = /(['"])([^'"\n]+)\1/g;
const PUBSPEC_NAME = /^name:[ \t]*([\w.-]+)/m;

/** The kind of a path for reading: `javascript`, `dart`, `pubspec` or null. */
export function kindOf(path) {
  if (JAVASCRIPT.test(path)) return 'javascript';
  if (DART.test(path)) return 'dart';
  return posix.basename(path) === 'pubspec.yaml' ? 'pubspec' : null;
}

/** The names a file of that kind holds in its import, export, part, URL and joined-path forms; the name of a pubspec. */
export function readNames(kind, text) {
  if (kind === 'pubspec') return { names: [], packageName: PUBSPEC_NAME.exec(text)?.[1] ?? null };
  if (kind === 'javascript') return { names: [...[...text.matchAll(JAVASCRIPT_NAME)].map((match) => match[2]), ...anchoredNames(text)], packageName: null };
  const names = [...text.matchAll(DART_STATEMENT)].flatMap((statement) => [...statement[0].matchAll(QUOTED)].map((match) => match[2]));
  return { names, packageName: null };
}

/** The path a name stands for from the file that holds it, or null when it points outside the project. */
export function resolveName(kind, from, name, packages) {
  if (kind === 'javascript') return name.startsWith('.') ? inside(posix.join(posix.dirname(from), name)) : null;
  const named = /^package:([^/]+)\/(.+)$/.exec(name);
  if (named) return packages.has(named[1]) ? inside(posix.join(packages.get(named[1]), 'lib', named[2])) : null;
  return /^[a-z][a-z0-9+.-]*:/i.test(name) ? null : inside(posix.join(posix.dirname(from), name));
}

const inside = (path) => (path.startsWith('../') || path === '..' ? null : posix.normalize(path));
