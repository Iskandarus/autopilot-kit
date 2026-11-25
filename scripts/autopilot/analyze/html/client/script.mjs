// The inline script of the report: the pure model and the DOM boot module, joined into one function body.

import { readFileSync } from 'node:fs';

const read = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');

export const SCRIPT = `(function () {\n${read('model.mjs').replace(/^export /gm, '')}\n${read('boot.mjs')}\n})();`;
