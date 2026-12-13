// Logs 50 lines of the name in the second argument through the store of the folder in the first, on a clock that stands at the time in the third.

import { openStore } from '../../../../resources/store.mjs';

const [dir, name, at] = process.argv.slice(2);
const store = openStore(dir, { now: () => Date.parse(at) });
for (let index = 0; index < 50; index += 1) store.log([{ at, event: 'probe', key: `${name}-${index}` }]);
