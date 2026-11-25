// The clean section of the project's configuration: the build cache folders of the QA folders whose old entries the clean step removes.

import { folder, list, object, refuse } from './fields.mjs';

const plainSegment = (segment) => segment !== '' && segment !== '.' && segment !== '..' && !segment.startsWith('.git');

function cacheFolder(value, field) {
  folder(value, field);
  if (!value.split('/').every(plainSegment)) refuse(field, 'must be a folder inside the project, with no empty, . or .git segment');
  return value;
}

export function cleanSection(value = {}) {
  object(value, 'clean', ['caches']);
  return { caches: list(value.caches ?? [], 'clean.caches', cacheFolder, { empty: true }) };
}
