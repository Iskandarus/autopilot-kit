// A clock the test advances by hand: timers fire in the order they fall due, at the time they fall due.

export function idleClock(start = 0) {
  let at = start;
  let next = 1;
  const timers = new Map();
  return {
    now: () => at,
    setTimer: (fn, ms) => {
      const handle = next++;
      timers.set(handle, { fn, due: at + ms });
      return handle;
    },
    clearTimer: (handle) => { timers.delete(handle); },
    pending: () => timers.size,
    advance(ms) {
      const target = at + ms;
      for (;;) {
        const [handle, timer] = [...timers].sort((a, b) => a[1].due - b[1].due)[0] ?? [];
        if (!timer || timer.due > target) break;
        timers.delete(handle);
        at = timer.due;
        timer.fn();
      }
      at = target;
    },
  };
}
