// Writes the holding exclusive cpu places of the machine's queue that the run sees as it starts and a moment later to the file the first argument names.

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const HELD_MS = 150;
const [out] = process.argv.slice(2);
const holding = () => JSON.parse(readFileSync(join(process.env.AUTOPILOT_RESOURCES_DIR, 'resources-in-use.json'), 'utf8'))
  .filter((place) => place.resource === 'cpu' && place.exclusive === true && place.state !== 'waiting');

const seen = holding();
await sleep(HELD_MS);
const later = holding();
writeFileSync(out, JSON.stringify([...seen, ...later.filter((place) => !seen.some((first) => first.key === place.key))]));
