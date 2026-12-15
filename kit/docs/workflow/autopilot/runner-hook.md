# The runner hook

`wrapRunner(wrapper)` of `scripts/autopilot/shell.mjs` is the supported way for a tool built on the kit to wrap the kit's command runner, for example to wait out GitHub's rate limits in every `gh` call. It covers both `run` and `runAsync`.

- The wrapper is called as `wrapper(next, command, args, options)` and answers what `next(command, args, options)` answers, or its own result.
- `wrapRunner` answers `unwrap()`, which removes only that wrapper, in any order; a second call changes nothing.
- Wrappers compose in the order they were added: the first added is the outermost.
- The kit's own retry of a refused `gh` call, 3 tries with pauses of 60 s and 120 s, stays in force around the wrappers.

`replaceRunner` stays the seam for tests: a fake in place also switches the retry pauses off, which a wrapper never does. A tool never uses `replaceRunner` in its product code.
