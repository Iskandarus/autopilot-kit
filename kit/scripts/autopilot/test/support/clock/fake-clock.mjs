// A clock for tests: time starts at 0 and moves only when a sleep ends, a sleep ends on the next turn of the event loop, and a sleep cancelled before then moves no time.

const abortError = (signal) => signal.reason ?? new DOMException('This operation was aborted', 'AbortError');

export function fakeClock() {
  let time = 0;
  const sleeps = [];
  const sleep = (ms, signal) => new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError(signal));
      return;
    }
    setImmediate(() => {
      if (signal?.aborted) {
        reject(abortError(signal));
        return;
      }
      sleeps.push(ms);
      time += ms;
      resolve();
    });
  });
  return { now: () => time, sleep, sleeps };
}
