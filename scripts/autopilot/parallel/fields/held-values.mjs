// The values of a field's cards, on disk from before a rewrite of its options until every card has its value back.

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export function heldFile(root, field) {
  return join(root, '.autopilot', `field-values-${field}.json`);
}

export function isHeld(root, field) {
  return existsSync(heldFile(root, field));
}

function parsedOrNull(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function valuesIn(file) {
  const values = parsedOrNull(readFileSync(file, 'utf8'));
  if (values && typeof values === 'object' && !Array.isArray(values)) return values;
  throw new Error(`${file} does not hold card values; it is the only copy, so repair it by hand.`);
}

export function readHeld(root, field) {
  return isHeld(root, field) ? valuesIn(heldFile(root, field)) : null;
}

export function hold(root, field, values) {
  const file = heldFile(root, field);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.tmp`, JSON.stringify(values, null, 1));
  renameSync(`${file}.tmp`, file);
}

/** Takes a card out of the file because its value was cleared on purpose; a damaged file stays for start to report. */
export function forget(root, field, itemId) {
  if (!isHeld(root, field)) return;
  const held = parsedOrNull(readFileSync(heldFile(root, field), 'utf8'));
  if (!held || !(itemId in Object(held))) return;
  delete held[itemId];
  if (Object.keys(held).length === 0) release(root, field);
  else hold(root, field, held);
}

export function release(root, field) {
  rmSync(heldFile(root, field), { force: true });
}
