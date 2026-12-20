# A script of your own

The provider `command` of the remote checks: the project names a script, and the script runs the check in any cloud or on any machine it can reach. How a project chooses where its checks run, what its gates answer and what the container gets is in [remote-checks.md](../remote-checks.md); this file holds the interface of the script.

The kit calls the script, keeps the place in the queue, writes the log and the record, and decides the result. The script brings the archive of the commit to a machine, runs the words it was given there and prints what they print. It never decides a result: its own exit code says nothing of the check.

## What the owner sets up

The kit rents nothing, makes no account and keeps no key. What stands outside the kit:

- the script itself, in the project's main folder (the kit starts it there, never from the worktree of a task, so a branch cannot change the script that holds your access), and the program that runs it on this computer's PATH: `node`, `python` or `bash` on Windows too, since the first word of `run` has to be a program file;
- the access of the script to whatever it rents: its account, its keys or its sign-in, kept where the script reads them and never in the repository or in the variables the kit passes to a container;
- the machine or the cloud the script reaches, ready for a run: room and cores for as many runs as `vcpuAtOnce` allows at once, `node` on its PATH when the check runs with no image, and the tools of the check;
- the expiry of whatever costs money, set by the script in the cloud itself, since a computer that loses its power calls no `end`;
- the section: `remote.provider` `command`, `run`, `cpu` and `memory`, as in The configuration below.

## The configuration

```json
"remote": { "provider": "command", "run": ["node", "tools/cloud-check.mjs"], "cpu": 8192, "memory": 16384 }
```

| Field | What it is |
| --- | --- |
| `run` | the words that start the script, a list with no shell between, so a check that needs a shell names it there |
| `cpu`, `memory` | any whole number above 0, 1024 of `cpu` being one vCPU and `memory` in MiB; the queue counts `cpu`, the script may use both or neither |
| `image` | optional: an image for the script to use, passed on as it is written, with its registry and beside `account` too |
| `vcpuAtOnce`, `before` | as on every provider |

- With `remote.account` the project writes `{"provider": "command", "account": "rented"}` and the entry of `cloud-accounts.json` holds `run`, with `provider` beside it: `{"rented": {"provider": "command", "run": ["node", "tools/cloud-check.mjs"], "cpu": 8192, "memory": 16384}}`. The sizes may stand in either.
- The place of a run in the queue of the machine is `cloud:command/<entry>`, or `cloud:command/<project>` for a section with no `account`. So projects that name one entry share one queue, and `vcpuAtOnce` is what keeps them from starting more than the cloud takes.
- On Windows the first word of `run` has to be a program file (`.exe`) on the PATH, such as `node`, `python` or `bash`: the command of a check has several lines, which cmd cannot pass on to a `.cmd` or a `.bat`. Such a section is refused before anything starts.
- A command too long for this computer is refused before anything starts too: on Windows the whole line takes about 32,000 characters, each quote in the command counting more than once, and elsewhere one word about 130,000 bytes.

## The call

The kit starts `<run...> <the container's command...>` in the main folder of the project, never in the worktree of a task, so a branch cannot change the script that holds your access. The script gets nothing on its standard input. Its environment is the one the autopilot runs in, with these added:

| Variable | Holds |
| --- | --- |
| `AUTOPILOT_ACTION` | `run` or `end` |
| `AUTOPILOT_RUN_ID` | `autopilot-<project>-<12 hex>`, the name for everything the script makes |
| `AUTOPILOT_ARCHIVE` | the path of the `tar.gz` on this computer |
| `AUTOPILOT_IMAGE`, `AUTOPILOT_CPU`, `AUTOPILOT_MEMORY` | from the section; the first is absent with no `image` |
| `AUTOPILOT_CONTAINER_VARIABLES` | the names, with spaces between, of the variables to pass to the container |
| the variables named there | `AUTOPILOT_CHECK_FOLDER`, `AUTOPILOT_LIMIT_SECONDS`, `AUTOPILOT_PROOF_MARK` and, when the run has them, `AUTOPILOT_COMMIT` and `AUTOPILOT_OUTPUT_MARK` |

Pass on the variables `AUTOPILOT_CONTAINER_VARIABLES` names and no others, since the rest of the environment may hold your secrets.

### The action `run`

The script gets the words after its own run on the archive, waits for their end and prints both their output streams as they come. There are two ways:

- **With an image of the contract** (see The image in [remote-checks.md](../remote-checks.md)): put the archive where the container can fetch it, start the container with the words as its arguments, with the named variables and with `AUTOPILOT_ARCHIVE_URL`, and print its log. The entrypoint of the image unpacks the archive and keeps the limit.
- **With no image**: unpack the archive into an empty folder of the machine, go to `AUTOPILOT_CHECK_FOLDER` in it, which is empty for the root, and run the words there with the named variables. The machine needs `node` on its PATH beside the tools of the check.

The words are an argv array. A script that hands them to a shell, as `ssh` does, quotes each one: they hold quotes and line breaks.

### The action `end`

After every `run`, whatever its end, the kit makes the same call once more with `AUTOPILOT_ACTION` `end` and the same `AUTOPILOT_RUN_ID`, and gives it 5 minutes. The script ends and removes everything it made under that name. This is the only clean-up that works everywhere, since a script on Windows gets no signal it could catch: when the autopilot is stopped, or a run passes its limit, the running script is ended at once with its process tree, and then `end` is called.

Exit with 0 when nothing is left, also when there was nothing to remove. Any other code, or a call past its 5 minutes, says that something may still run: the answer names the run id in `taskLeft`, the last line the script printed goes into the log, and the place in the queue stays marked until 20 minutes after the limit of the run, the 10 minutes of its end, the 5 of `end` and 5 more, counted from the start of the script. The result of the check does not change.

## How the result is decided

The kit wraps the command so that it prints a line with a random mark of this run as the command starts, and one with its exit code and its time as it ends. It takes these lines out of the log and reads:

| Seen in the output | Answer |
| --- | --- |
| the line of the end | `pass` or `fail` with that code, whatever the script itself ends with |
| a start or a cut head, and no end, and the last line of a stream is `autopilot-entrypoint: the limit of <n> seconds was reached`, or the kit ended the script | `timedOut` |
| a start or a cut head and no end, and the script ended by itself | `refused`: `the script ended with <n> before the check's end was seen` |
| no start | `refused` with the line of the entrypoint when there is one, else `the script ended with <n> before the check started: <last line>` |
| two ends with different codes | `refused`, since the script ran the check twice |
| an end with a code of the entrypoint and its `autopilot-entrypoint:` line right before it, anywhere behind it, or on the other stream | `refused` with that line |

A cut head is an output so long that its first part, where the start may have stood, was dropped: that of the standard output, or that of the standard error when the standard output is empty. A whole standard output with words and no start in it says that the check did not start.

A known limit: a command that ends with 120, 121, 122, 123 or 125, or in `run cloud` with 127, and itself prints a line that starts with `autopilot-entrypoint: ` right before its end, behind it or anywhere on the stream that does not hold the end is taken as one that never started. It is refused, never passed.

`refused` is no verdict: in `hybrid` the check runs on this machine, in `cloud` the gate ends. So a script that loses a part of the output never turns a check green; it only costs another run.

- **The log** holds the standard output of the script and then its standard error, so print the output of the check as it is, with no word before each line. The kit keeps the last 64 MiB of each.
- **The limit.** The container keeps `AUTOPILOT_LIMIT_SECONDS`, as the entrypoint of the image does by itself. The kit ends the script 10 minutes after that limit, counted from the start of the script, which leaves room to rent a machine and pull an image. With no image and no limit of its own a check that hangs is ended there.
- **The mark** stands in `AUTOPILOT_PROOF_MARK`. The command of the check, its steps of `before` and the log never get it.
- **Secrets.** In the log and every answer the kit hides the value of each variable of your environment whose name ends in `token`, `secret`, `password`, `passwd`, `passphrase`, `credential`, `credentials` or `key`, when it has at least 8 characters, and of each one the project names in `secretVariables` of its configuration, whatever its name and length. With `remote.account` it also hides the words of the entry's `run` that are a value of 6 characters or more, each as `<run>`. A secret the script gets elsewhere the kit does not know, so the script must not print it.

## What the kit cannot check

It checks the section, that the program starts, the marked lines, both limits, the place and the outputs. It does not see what the script rents or which files it ran the check on. So:

- Name everything by `AUTOPILOT_RUN_ID`, so `end` finds it with no memory of `run`.
- Give what costs money an expiry of its own in the cloud, at least the limit and 10 minutes away: a computer that loses its power calls no `end`.
- Unpack into a new folder each time. A folder that still holds an older commit gives a true result of the wrong code.

## Price and limits

The kit costs nothing here; whatever the script rents does, billed by that cloud and not seen by the kit. The place in the queue, `cloud:command/<entry>` or `cloud:command/<project>`, counts the `cpu` of the section, and `vcpuAtOnce` keeps the projects that share it from starting more runs than the cloud takes.

- The kit ends the script 10 minutes after the limit of the check, counted from the start of the script, then calls it once more with `end` and gives that call 5 minutes. A script that is stopped, or a run past its limit, is ended at once with its process tree.
- A call of `end` that exits with another code than 0, or runs past its 5 minutes, leaves the run id in `taskLeft` and the place marked until 20 minutes after the limit of the run: look for what is still billed under that name.
- The log keeps the last 64 MiB of each stream of the script.
- A command too long for this computer is refused before anything starts: about 32,000 characters on Windows, each quote counting more than once, and one word of about 130,000 bytes elsewhere.

## An example script

The smallest whole script runs the check in a folder of this computer. It rents nothing, so it is good for trying the section; the tests of the kit run this very text. Save it as `tools/cloud-check.mjs`:

```js
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { AUTOPILOT_ACTION, AUTOPILOT_RUN_ID, AUTOPILOT_ARCHIVE, AUTOPILOT_CHECK_FOLDER, AUTOPILOT_CONTAINER_VARIABLES, PATH } = process.env;
const machine = join(tmpdir(), AUTOPILOT_RUN_ID);

function containerEnvironment() {
  const names = ['SystemRoot', 'TEMP', 'TMP', 'TMPDIR', ...AUTOPILOT_CONTAINER_VARIABLES.split(' ')];
  return Object.fromEntries([['PATH', PATH], ...names.filter((name) => name in process.env).map((name) => [name, process.env[name]])]);
}

function run([program, ...words]) {
  mkdirSync(machine);
  const unpacked = spawnSync('tar', ['-xzf', '-'], { cwd: machine, input: readFileSync(AUTOPILOT_ARCHIVE), stdio: ['pipe', 'inherit', 'inherit'] });
  if (unpacked.status !== 0) throw new Error('the archive could not be unpacked');
  const ran = spawnSync(program, words, { cwd: join(machine, AUTOPILOT_CHECK_FOLDER), env: containerEnvironment(), stdio: 'inherit' });
  if (ran.error) throw ran.error;
  return ran.status ?? 1;
}

function end() {
  rmSync(machine, { recursive: true, force: true });
  return 0;
}

process.exitCode = AUTOPILOT_ACTION === 'end' ? end() : run(process.argv.slice(2));
```

A script for a real cloud keeps this shape. In `run` it creates a machine named `AUTOPILOT_RUN_ID` with an expiry, copies the archive to it, unpacks it there, runs the words with the named variables and streams the output back. In `end` it deletes the machine of that name, and exits with another code than 0 when the cloud did not confirm it.
