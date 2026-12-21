import { checkDescription } from './checker/check.mjs';
import { kitTree } from './checker/tree.mjs';

export const tree = kitTree();

export const real = () => structuredClone(tree.profile());

/** The problems of the real description after `change` altered a copy of it. */
export function changed(change) {
  const description = real();
  change(description);
  return checkDescription(description, tree);
}

/** The problems of the real description after its JSON text went through `replace`. */
export const changedText = (replace) => checkDescription(JSON.parse(replace(JSON.stringify(tree.profile()))), tree);
