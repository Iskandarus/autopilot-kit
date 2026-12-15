// Reads a tracked entry for the control character check: binary by extension, or by a NUL byte with bytes that are not UTF-8; otherwise its text.

import { readFileSync, statSync } from 'node:fs';
import { isUtf8 } from 'node:buffer';
import { extensionOf } from '../rules/exemptions.mjs';

const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.ico', '.webp', '.pdf', '.zip', '.jar',
  '.so', '.dll', '.a', '.dylib', '.ttf', '.otf', '.woff', '.woff2', '.keystore', '.jks',
]);

export function readText(root, file) {
  const absolute = `${root}/${file}`;
  let stat;
  try {
    stat = statSync(absolute);
  } catch {
    return { missing: true };
  }
  if (stat.isDirectory()) return { folder: true };
  if (BINARY_EXTENSIONS.has(extensionOf(file))) return { binary: true };
  const bytes = readFileSync(absolute);
  if (bytes.includes(0) && !isUtf8(bytes)) return { binary: true };
  return { text: bytes.toString('utf8') };
}
