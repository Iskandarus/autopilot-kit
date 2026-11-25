// The Russian texts the steps send the owner, read from strings.ru.json by key with their placeholders filled.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const TEXTS = JSON.parse(readFileSync(fileURLToPath(new URL('../strings.ru.json', import.meta.url)), 'utf8'));

export function text(key, values = {}) {
  const template = TEXTS[key];
  if (template === undefined) throw new Error(`No text "${key}" in strings.ru.json.`);
  return template.replace(/\{(\w+)\}/g, (_, name) => {
    if (!(name in values)) throw new Error(`The text "${key}" needs "${name}".`);
    return String(values[name]);
  });
}

export const RECOMMENDED_RU = TEXTS.recommendedSuffix;
