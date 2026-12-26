// The registry of the runtimes a session of the kit can run in, by the name `runtime` of the configuration gives each.
// A runtime holds `sessionVariable`, the environment variable its session id is in; `sessionId(env)`, the id, undefined or empty when `env` has none; and `sessionContext(mainFolder, session)`, `{context}` in tokens, or `{context: null, fallback}` with why it is not known.
// What it has looked for and not found differs from what it cannot know:
// `lastActivity(mainFolder, sessions, agent)`: `{known: true, at}`, the time in ms a subagent of those sessions last did something, null when it left nothing; or `{known: false}`.
// `planLimits()`: `{known: true, at, windows}`, saved at `at` ms, `windows` holding `{used, resetsAt}` by `5h` and `7d`, `used` in percent and `resetsAt` in epoch seconds; or `{known: false, reason}`.
// `usage({mainFolder, sessions, folder})`, `folder` naming where the runtime keeps them when the caller knows: `{known: true, leads, subagents, missing, times(session)}`, or `{known: false}` as a whole.
// `sessionFiles(mainFolder, session, {home, temp})`: the `{base, target}` folders of a session that may be removed, empty when it keeps none.
// `tiers`: `{model, effort}` by each tier of tiers.mjs, what an agent of that tier is started with.

import { claudeCode } from './claude-code/runtime.mjs';

export const DEFAULT_RUNTIME = 'claude-code';

export const runtimes = new Map([[DEFAULT_RUNTIME, claudeCode]]);

/** The runtime of a loaded configuration, the default one when it names none. */
export const runtimeOf = ({ runtime = DEFAULT_RUNTIME }) => runtimes.get(runtime);
