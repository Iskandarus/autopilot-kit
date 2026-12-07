// Runs the resources command with the given arguments once the wall clock reaches the start time in the first argument, so two processes join at the same moment.

import { main } from '../../resources/resources.mjs';

const [startAt, ...argv] = process.argv.slice(2);
while (Date.now() < Number(startAt));
process.exitCode = await main(argv);
