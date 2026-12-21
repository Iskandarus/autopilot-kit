// The item of the description, `<path>`, `<folder>/` or `<path>: <form> <name>`, checked against the kit.

import { exportNames, holdsLiteral, stepKeys } from './source.mjs';

const FORMS = {
  step: (text, name) => stepKeys(text).includes(name),
  export: (text, name) => exportNames(text).includes(name),
  command: (text, name) => holdsLiteral(text, name),
  text: (text, name) => text.includes(name),
};
const FORM = /^(step|export|command|text) (\S.*)$/;
const BETWEEN_WORDS = /[\s"'=]/g;

/** The path, the form and the name of `item`; the form is `file` or `folder` with no name. */
export function parseItem(item) {
  const [path, ...rest] = item.split(': ');
  if (rest.length === 0) return { path, form: path.endsWith('/') ? 'folder' : 'file' };
  const [, form, name] = FORM.exec(rest.join(': ')) ?? [];
  return { path, form, name };
}

/** Why the kit does not hold `item`, or null when it does; `seed` asks for a seed alone. */
export function itemProblem(tree, item, { seed = false } = {}) {
  const { path, form, name } = parseItem(item);
  if (form === undefined) return `${item}: the form is none of step, export, command or text`;
  if (tree.isExcluded(path)) return `${path}: the manifest leaves it out of the kit`;
  const held = form === 'folder' ? tree.isFolder(path) : tree.isKitFile(path);
  if (!held) return path;
  if (seed && !tree.seeds.has(path) && form !== 'folder') return `${path}: not a seed of the manifest`;
  if (form === 'file' || form === 'folder') return null;
  return FORMS[form](tree.read(path), name) ? null : item;
}

const spaced = (text) => ` ${text.replace(BETWEEN_WORDS, ' ')} `;

/** Whether `run` holds the name of the item `held` as a word of its own, true for an item with no name. */
export function runNamesItem(run, held) {
  const { name } = parseItem(held);
  return name === undefined || spaced(run).includes(spaced(name));
}
