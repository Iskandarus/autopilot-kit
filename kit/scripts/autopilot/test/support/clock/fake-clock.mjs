// A clock for tests: time starts at 0 and moves only when a sleep ends, a sleep ends on the next turn of the event loop, and a sleep cancelled before then moves no time.
// With `stepped`, time moves only by `advance(ms)` and `wait(ms)`, and a sleep ends once time reaches its end.

const abortError = (signal) => signal.reason ?? new DOMException('This operation was aborted', 'AbortError');

function steppedClock() {
  let time = 0;
  const sleeps = [];
  const pending = new Set();
  const sleep = (ms, signal) => new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError(signal));
      return;
    }
    if (ms <= 0) {
      sleeps.push(ms);
      resolve();
      return;
    }
    const sleeper = { end: time + ms, ms, resolve };
    pending.add(sleeper);
    signal?.addEventListener('abort', () => {
      if (!pending.delete(sleeper)) return;
      reject(abortError(signal));
    }, { once: true });
  });
  const advance = (ms) => {
    time += ms;
    for (const sleeper of [...pending]) {
      if (sleeper.end > time) continue;
      pending.delete(sleeper);
      sleeps.push(sleeper.ms);
      sleeper.resolve();
    }
  };
  return { now: () => time, sleep, sleeps, advance, wait: (ms) => { time += ms; } };
}

export function fakeClock({ stepped = false } = {}) {
  if (stepped) return steppedClock();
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
  return { now: () => time, sleep, sleeps, wait: (ms) => { time += ms; } };
}
