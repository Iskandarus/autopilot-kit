// The registry of the runtimes a session of the kit can run in, by the name `runtime` of the configuration gives each.
// A runtime holds `sessionVariable`, the environment variable its session id is in; `sessionId(env)`, the id, undefined or empty when `env` has none; and `sessionContext(mainFolder, session)`, `{context}` in tokens, or `{context: null, fallback}` with why it is not known.
// What it has looked for and not found differs from what it cannot know:
// `planLimits()`: `{known: true, at, windows}`, saved at `at` ms, `windows` holding `{used, resetsAt}` by `5h` and `7d`, `used` in percent and `resetsAt` in epoch seconds; or `{known: false, reason}`.

import { claudeCode } from './claude-code/runtime.mjs';

export const DEFAULT_RUNTIME = 'claude-code';

export const runtimes = new Map([[DEFAULT_RUNTIME, claudeCode]]);

/** The runtime of a loaded configuration, the default one when it names none. */
export const runtimeOf = ({ runtime = DEFAULT_RUNTIME }) => runtimes.get(runtime);
