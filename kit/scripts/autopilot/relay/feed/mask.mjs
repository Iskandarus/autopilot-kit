// Hides the values of the owner's secrets in any text the relay prints.

import { config } from '../../config/active.mjs';

export const MASK = '***';

const collapsed = (value) => value.replace(/\s+/g, ' ').trim();

export function masker(env) {
  const { secretVariables, service } = config();
  const raw = [...secretVariables, service.tokenVariable].map((name) => env[name]).filter((value) => typeof value === 'string' && value.trim() !== '');
  const values = [...new Set([...raw, ...raw.map(collapsed)])].sort((a, b) => b.length - a.length);
  return (text) => values.reduce((masked, value) => masked.split(value).join(MASK), text);
}
