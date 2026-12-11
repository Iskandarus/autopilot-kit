# How the kit starts a command on Windows

The kit starts the commands of the autopilot (git, gh, node and the tools a project runs) through one start plan, `startPlan` in `kit/scripts/autopilot/process-tree/start.mjs`. Off Windows the command starts as given, with its arguments unchanged and no shell. This page says what the plan does on Windows, why it is that way, what it refuses, and which limits it cannot remove.

## The two ways a command starts

The plan first looks up the command on the PATH. An `.exe` that is found starts directly, with its arguments passed unchanged and no shell option. Nothing in such an argument is read by a shell, so there is nothing to escape.

Everything else goes through one cmd line: a `.cmd` or `.bat` shim, a built-in such as `echo`, and a name that is not found. The plan starts `cmd.exe` as `cmd.exe /d /s /c "<line>"` with the options `windowsVerbatimArguments: true` and no `shell` option. The line holds the program and then each argument, quoted and caret-escaped, so that cmd hands the shim the same arguments the caller gave.

A shim under `node_modules/.bin` is a special case. Its own script hands its arguments to cmd a second time, so the arguments in its line are escaped twice. The test `TC-spawn-without-shell-02` pins the arguments of both forms: `/d /s /c`, with one escaping for a plain shim and two for a `node_modules/.bin` shim.

## Why an inner quote is doubled

Each argument is first quoted for the C runtime, the way `CommandLineToArgvW` reads it. A quote inside the argument is doubled, not backslash-escaped, and the backslashes before a quote or before the end are doubled too. Then cmd's special characters are caret-escaped.

The reason for doubling is that cmd reads the line again. A forwarding batch file reads `%*` through cmd a second time, and a backslash-escaped quote (`\"`) ends the quoting early there. The text after it is then read as a command: with backslash escaping, a later argument such as `& echo INJECTED` ran as a command when the old launcher forwarded it. With doubled quotes the whole argument stays one quoted word.

For the argument `say "hi"` the quoted form is `"say ""hi"""`, and the single-pass cmd line is `^"say^ ^"^"hi^"^"^"`. The test `TC-spawn-without-shell-02` asserts that line for the argument list `say "hi"`, an empty argument and `tail\`.

## What is refused

Some arguments cannot pass through cmd unchanged, so the plan refuses them and starts nothing. The refusal is a one-line reason that names the argument in JSON form, and the plan returns it as `refused` instead of a start.

- A line break or a NUL in the program or in an argument. cmd cannot carry them.
- A pair of `%` signs inside one argument, such as `%PATH%`. cmd expands `%NAME%` before the carets apply, so the value would be replaced.
- A `%` in an argument that closes a pair of `%` signs with an earlier part of the line. For the arguments `a%b` and `c%d` the second is refused, because `%b` and `%c` would make a pair.

A refused command is reported with its reason, and the caller decides what to do. The test `TC-spawn-without-shell-03` asserts that `%PATH%`, `a%b%c`, a line break and a NUL are refused in a shim, that the same arguments are not refused for an `.exe`, and that the reason names the argument.

## Limits cmd cannot keep intact

The refusals above stop what would run or expand a different value. Two effects remain that the plan does not refuse, because the arguments reach the shim as cmd leaves them. Both were checked with small shims in a scratch folder, started through the plan.

### Delayed expansion

When a shim's own script runs `setlocal enabledelayedexpansion`, cmd expands `!NAME!` in the line, and a `!` and a `^` in the argument are lost. A shim with a plain `echo` shows the argument unchanged (`a!b^c` came out as `a!b^c`). The same shim with `setlocal enabledelayedexpansion` gave `abc` for `a!b^c`, and `ab` for `a!b`. An argument with a `^` and no `!` (`a^b`) was not changed in that probe.

Delayed expansion also turns on when the registry sets it for the machine or the user. The plan does not read the registry. The probes did not test `/v:off`; it is meant to switch off the registry setting for the line the plan starts, and it would not switch off a shim's own `setlocal enabledelayedexpansion`.

### Forwarding through call

A shim that forwards its arguments with `call` runs them through cmd once more. Under a `node_modules/.bin` shim, the probe with `call :inner %*` gave `a^^b` for the argument `a^b`, so each `^` is doubled. The same shim gave `ab` for `a%b`, so a `%` is dropped. The argument `a&b` came through as `a&b`.

The plan does not change for such a shim: the arguments stay `/d /s /c` and the same escaping, because the plan cannot know what the shim does with them.

## The /v:off option

cmd's `/v:off` on the outer line turns delayed expansion off for the line the plan starts. It would protect the registry case above, and it would not protect a shim's own `setlocal enabledelayedexpansion` or the doubling of a `call` forward. It would also change the arguments the plan passes to `cmd.exe`, so the test `TC-spawn-without-shell-02` would change with it.

The start plan today has no `/v:off`. The owner has not yet decided whether it joins the shim's command line; until then the plan stays as described on this page.
