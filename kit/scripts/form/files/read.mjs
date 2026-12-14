// Reads a tracked file for the control character check. Binary by extension only: a text file that holds a NUL byte is read, so its control characters are checked.

import { readFileSync, statSync } from 'node:fs';
import { extensionOf } from '../rules/exemptions.mjs';

const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.ico', '.webp', '.pdf', '.zip', '.jar',
  '.so', '.dll', '.a', '.dylib', '.ttf', '.otf', '.woff', '.woff2', '.keystore', '.jks',
]);

export function readText(root, file) {
  const absolute = `${root}/${file}`;
  try {
    statSync(absolute);
  } catch {
    return { missing: true };
  }
  if (BINARY_EXTENSIONS.has(extensionOf(file))) return { binary: true };
  return { text: readFileSync(absolute).toString('utf8') };
}
