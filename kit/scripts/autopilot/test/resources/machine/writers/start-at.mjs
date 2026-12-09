// Runs the main of the queue command the second argument names once the wall clock reaches the start time in the first, so two writers start at the same moment.

import { pathToFileURL } from 'node:url';

const [startAt, command, ...argv] = process.argv.slice(2);
const { main } = await import(pathToFileURL(command).href);
while (Date.now() < Number(startAt));
process.exitCode = await main(argv);
