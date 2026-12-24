// The tiers a role or an issue names in place of a model, weakest first, and the tier of a task; the model of a tier belongs to the runtime.

import { matchesPattern } from '../config/patterns.mjs';

export const TIERS = Object.freeze(['light', 'main', 'strong']);

const SUGGESTED_TIER = { heading: 'Suggested tier', words: { light: 'light', main: 'main', strong: 'strong' } };
const SUGGESTED_MODEL = { heading: 'Suggested model', words: { haiku: 'light', sonnet: 'main', opus: 'strong' } };

/** The tier the first line of the section suggests, or null when there is no section or the line cannot be read. */
function suggested(body, { heading, words }) {
  const lines = (body ?? '').split(/\r?\n/);
  const start = lines.findIndex((line) => new RegExp(`^##\\s+${heading}\\s*$`, 'i').test(line));
  if (start < 0) return null;
  const value = lines.slice(start + 1).find((line) => line.trim() !== '');
  const word = /^[\s*_`]*([a-z]+)/i.exec(value ?? '')?.[1].toLowerCase();
  return Object.hasOwn(words, word) ? words[word] : null;
}

const onSecurityPath = (file, securityPaths) => securityPaths.some(({ paths }) => paths.some((path) => matchesPattern(path, file)));

/** The tier of a task: `strong` on a security path, else what the issue suggests or `main`, raised to the tier the role writes. */
export function taskTier({ body, role, files = [], securityPaths = [] }) {
  if (files.some((file) => onSecurityPath(file, securityPaths))) return 'strong';
  const asked = suggested(body, SUGGESTED_TIER) ?? suggested(body, SUGGESTED_MODEL) ?? 'main';
  return TIERS[Math.max(TIERS.indexOf(asked), TIERS.indexOf(role?.tier))];
}
