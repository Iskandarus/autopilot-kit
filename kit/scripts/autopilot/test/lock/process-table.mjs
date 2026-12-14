// A stand-in for the process list of the machine, so no test of the lock starts PowerShell: it answers with the rows it was given and keeps the options of every read.

export const processRow = (pid, created, name = 'node.exe') => ({ pid, ppid: 1, name, commandLine: name, created });

/** `rows` is the list, or a function of the 1-based number of the read that returns one or throws. */
export function processTable(rows = []) {
  const options = [];
  const take = (asked) => {
    options.push(asked);
    return typeof rows === 'function' ? rows(options.length) : rows;
  };
  return { take, options, reads: () => options.length };
}
