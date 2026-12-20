// The field readers the configuration loaders share: each refuses with a line that names the field and never a value.

import { isAnywhere, parsePattern } from './patterns.mjs';

export const CONFIG_FILE = 'autopilot.config.json';

/** The form of an environment variable's name. */
export const VARIABLE = /^[A-Z][A-Z0-9_]*$/;

/** A refusal of a configuration; one of a field holds its name in `field` and what is wrong with it in `problem`. */
export class ConfigError extends Error {}

export class ConfigMissing extends ConfigError {}

const SECRET_KEY = /token|secret|password|key$/i;

export const refuse = (field, problem) => {
  throw Object.assign(new ConfigError(`${CONFIG_FILE}: ${field} ${problem}.`), { field, problem });
};

export function object(value, field, keys) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) refuse(field || 'the file', 'must be an object');
  for (const key of Object.keys(value)) {
    if (keys && !keys.includes(key)) refuse(field ? `${field}.${key}` : key, SECRET_KEY.test(key) ? 'holds a secret: name its environment variable instead' : 'is not a field');
  }
  return value;
}

export function text(value, field, pattern = /\S/) {
  if (typeof value !== 'string' || !pattern.test(value)) refuse(field, 'is missing or not of its form');
  return value;
}

export function list(value, field, each, { empty = false } = {}) {
  if (!Array.isArray(value) || (!empty && value.length === 0)) refuse(field, empty ? 'must be a list' : 'must be a list that is not empty');
  return value.map((item, index) => each(item, `${field}[${index}]`));
}

export function flag(value, field) {
  if (typeof value !== 'boolean') refuse(field, 'must be true or false');
  return value;
}

export function whole(value, field) {
  if (!Number.isInteger(value) || value < 1) refuse(field, 'must be a whole number above 0');
  return value;
}

export function pattern(value, field) {
  if (!parsePattern(value)) refuse(field, 'is not a path, a folder/ or folder/**/*suffix');
  return value;
}

export function folderPattern(value, field) {
  if (isAnywhere(value)) refuse(field, 'is not a path, a folder/ or folder/**/*suffix');
  return pattern(value, field);
}

export function folder(value, field) {
  text(value, field);
  if (value.startsWith('/') || /^[A-Za-z]:/.test(value) || value.includes('\\') || value.split('/').includes('..')) refuse(field, 'must be a folder inside the project');
  return value;
}

const UNCARRIED = /["%^&|<>!\u0000-\u001f\u007f]/;
const SESSION_NAME_LENGTH = 64;

export function sessionName(value, field) {
  if (typeof value !== 'string' || !/\S/.test(value) || value.length > SESSION_NAME_LENGTH || UNCARRIED.test(value)) {
    refuse(field, `must be 1 to ${SESSION_NAME_LENGTH} characters and hold none of " % ^ & | < > ! or a control character`);
  }
  return value;
}
