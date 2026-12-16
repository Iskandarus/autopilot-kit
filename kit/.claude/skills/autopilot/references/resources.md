# The shared resources of the machine

Every session and agent on one machine takes its turn on a shared resource through one command of the kit, in a live queue: it joins at the end of the resource's queue and is let in when its turn comes. Nobody edits the state file by hand or polls it.

The command is `node ~/.claude/resources/resources.mjs`, the machine's copy described below, once an install or update of the kit has placed it, so a session of any project and any helper of its own use the same lock whatever kit the project has; `scripts/autopilot/resources/resources.mjs` of a project with the kit installed is the same command and writes the same files under the same lock. The state file and the history live in `~/.claude`, or in the folder named by `AUTOPILOT_RESOURCES_DIR` when it is set. Every run is written in that history too (see Runs below), and the lessons live in `autopilot/lessons.json` of the repository's git common dir; when `AUTOPILOT_HEAVY_DIR` is set, `lessons.json` and `lessons.md` are directly in that folder. The variable moves only the lessons `resources run` records: `lessons.mjs` and the check gates read those of the git common dir. A run that `run` records has its stdout and stderr piped: they are copied through to the terminal as they come, and the last 64 KB of each are kept for the lessons classifier. So the child sees no terminal: a tool may drop its colour and its progress output, and the interleaving of stdout and stderr is kept only per chunk.

## The machine's copy

The kit places its queue command once per machine, in `resources/` of the resources folder (`~/.claude/resources/`, or `resources/` of `AUTOPILOT_RESOURCES_DIR`), beside the owner's `leftovers.mjs`, which it never touches. The command writes the history itself and prints it with `history`; nothing else writes or reads it, and there is no `note`: `release --outcome` says how a use ended.

- What is placed: the entry `resources.mjs`, the kit's `scripts/autopilot/` tree without `test/` and `live/` in `autopilot-kit/`, and `autopilot-kit/stamp.json`, which names the tag and the hash of every placed file. The tree goes whole because the command's imports reach beyond `resources/`. No project lock lists any of it.
- Who places it: `kit.mjs install` and `update` after their change, and on the `already at` path; and `node scripts/autopilot/resources/machine/place.mjs [--project <folder>]` from a project, at the tag of its lock, once after an update that the project's older `kit.mjs` (v10 or older) carried out. The session start does not place it.
- Which tag wins: a newer release replaces an older copy, never the other way (`machine command kept at v12.1, newer than v12.0.9`); a release is `v<major>`, `v<major>.<minor>` or `v<major>.<minor>.<patch>`, compared part by part as numbers, and `v12`, `v12.0` and `v12.0.0` are the same. A tag that is no release places only where no copy exists, and a release replaces a copy of such a tag; a tag with no `scripts/autopilot/resources/resources.mjs` places nothing. Place the copy from a project on the newest kit: the code of `v11` or older, run by hand, replaces a copy of `v12.1` by its own. A copy at the same tag is left as it is, and placed again only when a stamped file is gone.
- What is never written over: a path the kit did not place - a `resources.mjs` or `autopilot-kit/` with no stamp, a placed file whose hash differs from the stamp, a file in `autopilot-kit/` the stamp does not list, a link or junction. The kit then prints `machine command not placed: <path> is not the kit's`, and any other failure prints `machine command not placed: <reason>`; neither fails the project's install or update. The place command exits 1 on both.
- How it is written: under the lock `autopilot-kit.lock` beside it, the new tree in a staging folder that replaces the old one whole, so a running command keeps the modules it loaded.
- What the copy cannot do: `run ... --run <name>` exits 2 with no place, since the catalogue of heavy runs is each project's own configuration; `run -- <command>`, `join`, `list`, `release`, `leave` and `heartbeat` need none.

## Resources

- `cpu` - the processor, for a heavy run: a full test suite, an analyze of a whole project, a build, an emulator boot. It is the one resource a place can share, and the one that knows short places and places that stand alone.
- A device by its serial (`emulator-5554`, a phone), a port (`port:8080`), `mouse-keyboard` for a drive that clicks and types into desktop windows, and anything else two sessions must not use at once, named plainly. These are always exclusive: a place that asks to share one is stored exclusive.
- `cloud:<machine>`, for example `cloud:aws/123456789012/us-east-1` - a cloud account that runs heavy checks, see Cloud places below. Only the steps that run a check there and `run cloud` (see A run in the cloud below) take its places; `join` and `run` refuse it by that name with exit 2.

## The command

```
node scripts/autopilot/resources/resources.mjs run cpu --holder <session> --agent "<role task>" --project <name> --what "<what runs>" --minutes 20 [--shared | --alone] [--below-normal] [--cwd <folder>] [--kind <name>] -- <command> [args...]
node scripts/autopilot/resources/resources.mjs run cpu --short --holder <session> --agent "<role task>" --project <name> --what "<which test files>" [--cwd <folder>] -- <command> [args...]
node scripts/autopilot/resources/resources.mjs run cloud --holder <session> --agent "<role task>" --project <name> [--what "<words>"] [--kind "<name>"] [--minutes <n>] [--cwd <folder>] [--why "<reason>"] -- <command> [args...]
node scripts/autopilot/resources/resources.mjs join <resource> [--shared | --short | --alone] --holder <session> --agent "<role task>" --project <name> --what "<what>" --minutes <expected> [--pid <pid>]
node scripts/autopilot/resources/resources.mjs heartbeat --key <key> [--minutes <n>]
node scripts/autopilot/resources/resources.mjs release --key <key> [--outcome done|failed|stopped]
node scripts/autopilot/resources/resources.mjs leave --key <key>
node scripts/autopilot/resources/resources.mjs kinds [--kind <part>] [--json]
node scripts/autopilot/resources/resources.mjs list [--json] [--resource <resource>]
node scripts/autopilot/resources/resources.mjs history [--hours 24 | --all] [--resource <resource>] [--holder <part>] [--project <name>] [--kind <part>] [--json]
```

- `run` is the usual way. It joins, runs the command when let in, moves the expected end of its place forward every minute while the command runs, and releases the place whatever the end: outcome `done` on exit code 0, `failed` on any other, `stopped` when it is stopped. It exits with the command's code, 130 when stopped, and 124 when a named run outlived its limit or a short one its 3 minutes: its tree is then ended and the place released as `failed`. The command starts with its arguments unchanged: a program directly with no shell, a batch file on Windows through cmd with every argument quoted for it. A command run on `cpu` gets the key of its place in `AUTOPILOT_RESOURCES_PLACE`, by which a step of the autopilot it starts, through any shell between, knows that place while it holds; the key of a place that ended means nothing.
- `run ... --run <name> --cwd <worktree> [--main]` takes a check of the project's catalogue by name instead of a command after `--`, and is described under Heavy runs below.
- `run` on a one-attempt resource (see below) takes exactly one command and refuses `--retry <n>` and `--then <command...>` with exit 2.
- `--below-normal` starts the command at below-normal priority, so a long run gives way while the owner works; without it the priority is left as it is.
- Stopping `run` (Ctrl+C, SIGINT, SIGTERM, SIGHUP, SIGBREAK) ends the command's whole process tree and releases the place as `stopped`. A process killed outright on Windows cannot release: its place is dropped as stale once its pid is gone, and the tree of its command is not ended.
- `join` waits for the turn and prints the place as JSON, with its `key`; it exits 130 when stopped while waiting, and then gives the place up. A session that holds through `join` names the place by `--key` in `heartbeat`, `release` and `leave`, or by `--holder` and `--resource` together, and either passes `--pid` of a process that lives as long as the use or sends `heartbeat --minutes <n>` at least every 15 minutes.
- Run a `join` that may wait long in the background: a shell call that times out kills the waiting process, and a waiter whose process is gone loses its place.
- `leave` gives a place up before its turn, outcome `stopped`; `release` ends a use; both let in the places behind it.
- `list` shows every place in order per resource: the holders first, then each waiter with its position and an estimate of its wait from the expected ends before it. Its fourth column names the kind: `exclusive`, `shared`, `short` or `alone`, and `on <machine>` after the expected end and the wait names where the use runs: this computer or a cloud.
- `history` prints the runs of the last 24 hours, or of the last `--hours`, or of every month on the disk with `--all` (the two cannot be given together), one row per run in the order of its start: from `->` to in the local time of the machine, the time of the run, the wait for its place, the resource with the kind of its place (`no place` when there is none), holder / agent (project), the kind or the `what`, the result and in brackets what adds to it (`ended at 3 min`, the limit of a timed-out run, the exit code of a failed one, the provider and container time of a cloud run). A place with no run line, a `join` or one of an older kit, is a row of its own with its `what` and its outcome. A run with no end shows `now` while its place holds, else `no end`. The filters keep `--resource` and `--project` as named and `--holder` and `--kind` as a part of the text; `--json` prints the rows as an array. No row is made of the `start`, `change`, `end`, `note` and `watch` lines of the older watcher, which repeat places. With no row it prints `No run in that window.` Its output names the cloud account, so it is not copied into git or a GitHub text.
- The holder is the session name others message; without `--holder` it is `AUTOPILOT_RESOURCES_HOLDER` or `unnamed`. Without `--minutes` the expected use is 30 minutes, 3 of a short place. Without `--shared` or `--short` a place is exclusive.

### Which kind of place

- `--short` is for a run of a few named test files that ends within 3 minutes. It is let in beside the heavy run that holds the processor instead of waiting behind it, one short run at a time on the machine. A whole suite, an analyze of a project, a build, an emulator and a full check never take it, however quick they are today: the 3 minutes bound the time of a short run, and this rule its weight.
- `--alone` is for a run whose timings are the point: a measurement, a profile, an emulator drive that measures. It is an exclusive place with no short run beside it. A gate or a suite does not need it, since no verdict of theirs rests on a timing.
- `--shared` is for a light run of more than 3 minutes that others may stand beside; it waits behind every exclusive place. Everything else is exclusive, the default.
- `--short` and `--alone` are for `cpu` alone. `--short` with `--exclusive`, `--shared`, `--alone`, `--run` or more than 3 `--minutes`, and `--alone` with `--shared`, are refused with exit 2 and join nothing.
- `run --short` ends its command with the whole process tree 3 minutes after its start, whatever smaller `--minutes` it was given, releases the place as `failed`, exits 124 and says to run it again without `--short`. Its run stands in the history as `overLimit`, which no limit counts, and no lesson is recorded. `join --short` has no command to end: its place is dropped as `stale` 4 minutes after it was let in, and its process is left alone.
- A gate ends the short run of a check marked `"short": true` itself, with the 3 minute cap of its own runner and the whole process tree, not through `resources run --short`, so no exit code 124 reaches it: a run past the cap gives no verdict and goes once more in an exclusive place, so a check near 3 minutes runs twice. Mark a check so for a local check of a few test files whose recent passes stay under 2 minutes, never for a whole suite, a build or an analyze. The mark is refused beside `cheap`, in the mode `cloud`, in `hybrid` without `local` and on `checks.form`; adding or removing it keeps the records of `checks N` and the green commits, unlike `local`.
- A copy of the command that answers `unknown option or missing value: --short` is older than short places: take `--shared` there.

## The queue rules

- First come, first served per resource: the order of the queue is the order of the places in the state file, and nobody overtakes; only a short place goes in before others, and it keeps nobody but an alone place waiting.
- A shared place is let in with the shared places around it while no exclusive place holds or waits before it.
- An exclusive place is let in when nothing holds the resource and nothing waits before it.
- Both rules pass over short places: a heavy place goes in while a short one still runs.
- A short place is let in while no other short place and no alone place holds, whoever waits before it. Only an alone place that waits before it stops it, and only once no exclusive or shared place holds any more, so short runs that keep coming cannot push an alone place back.
- An alone place is let in as an exclusive one, and only when no short place holds either.
- An entry with no `state`, written by hand by a session that has not moved to the command yet, counts as holding.
- A place is stale, and dropped with outcome `stale`, when a pid it names is gone (for a waiting place also the pid of the process that waits), or when its expected end passed more than 15 minutes ago and its last heartbeat is older than 15 minutes. The same rule drops a stale hand-written entry. A holding exclusive `cpu` place has no such grace (see below), and a holding short place is stale 4 minutes after it was let in, whatever its heartbeats say: they never move its expected end past the 3 minutes.
- A command of an older kit on the same machine reads a short place as a shared one and an alone place as an exclusive one, and keeps the keys. It lets nothing exclusive in beside a short run; the next heartbeat of that run, a minute later at most, does.
- Whoever changes the state drops the stale places and lets in every place whose turn came; a waiting process learns it from a watch of the state file and at most once per 30 s otherwise. A waiting process keeps its place alive itself.

## Cloud places

Every place names its machine: this computer by its host name, or `aws/<account>/<region>` for a check that runs in the cloud (see [remote-checks.md](remote-checks.md)), the account read from `executionRole`: the one of the `remote` section, or with `remote.account` the one of its entry in `cloud-accounts.json`, beside the file of the queue. An entry with no `machine` is on this computer. So `list` shows every session which runs of the others go on and where. It and the history name the account, so their output is not copied into a pull request, an issue or a comment.

- `baseline`, `checks N`, `ready` and `remote.mjs` take one place per cloud run, before its first call of the cloud, and give it back when the result is in: `done` on a pass, `stopped` when a signal ended it, `failed` on any other end. A check that falls back to this computer has given its cloud place back before it asks for a `cpu` place.
- The places of one cloud stand in a queue of its own, beside the one of the processor and never in it. A place carries its `vcpu`, and the `capacity` set in `vcpuAtOnce` of the `remote` section or of its entry in `cloud-accounts.json`. It is let in once its vCPU and those of the holders fit the strictest capacity among it and them, in order: nobody overtakes. A place with no capacity waits for nobody.
- On a cloud place `minutes` and `until` mean two things: `minutes` is what the run is expected to take and feeds the estimates, `until` is the last moment its task may run. Just before the task is started `until` is set to the check's limit and 10 minutes from then, once more for a second run of the same check, and no heartbeat moves it.
- A cloud place has no `pid`: its process is `runnerPid`. When that process is gone before `cloudTask` is set, the place is dropped at once as `stale`. With `cloudTask` set a task may still run, so the place stays until its `until` has passed, whoever is gone.
- A run that ends while its task may still run (the task could not be stopped, or the run ended with no verdict after an answer that started a task was lost) keeps its place, marked `left` with the ARN of the task or its `--started-by` value. It goes as `stale` after its `until`; once you have seen the task stopped, give it back with `release --key <key>`.
- A waiting cloud place given up with `leave` or `release` ends its run before any task starts, as a waiting `cpu` place does: nothing runs on this computer in its stead.
- A queue that cannot be read never stops a cloud run: it goes on without a place and says so in one line of its log. So does a run whose place is gone by the time its task starts, as after a sleep of the computer or a release by hand.
- A command of an older kit on the same machine reads a cloud place as a place on a resource it does not know: it never counts it as a use of the processor, and keeps its keys.
- The file holds what the sessions of this computer do. The runs another computer starts on the same account are not in it, so a place here is no promise of the cloud: its own answer is the last word.

## A run in the cloud

`run cloud` sends one command of an agent to the cloud of the project, with the same words as `run cpu`, so an agent keeps one command for its own runs. It runs in a one-off container of the project's image (`remote.image`, with the size of its checks; see [remote-checks.md](remote-checks.md)) on the worktree `--cwd` names, or the folder the command is started in, as it stands.

- **What goes.** The committed, the uncommitted and the new files of the worktree, but no file git ignores and no file of `secretFiles` in any letter case, staged, committed or on disk. An entry of `secretFiles` is read without its `.` and empty segments and may be a pattern: the file or folder it names and everything it matches as a git pattern from the root, where `*` crosses folders too (`*.pem` matches `k.pem` and `dir/k.pem`), stay on this computer. A copy of the git index in a temp folder takes `git add --all` of the worktree with those files left out, every one of them is then taken out of that copy, outside a sparse checkout's cone too, and `git write-tree` names the tree that `git archive` packs. Nothing is committed and no ref is made; the branch, the real index and the files stay as they were, and git drops the loose objects by itself. The command runs in the folder of the archive that `--cwd` names.
- **The configuration** is read at each call from the main folder of the repository `--cwd` is in, so the machine's copy of the command runs it too.
- **The place.** The run waits for its place in the queue of the cloud as a check does (see Cloud places above) and takes none on this computer, where nothing runs. Its `started` and `finished` lines carry its kind (see Runs above), `commit` being `HEAD` of the worktree.
- **The limit** is 30 minutes, or `--minutes` when that is more; `--minutes` is also the expected time of the place.
- **The end.** The log of the container goes to stdout as it is read, after `$ <command>`, and to `<git-common-dir>/autopilot/logs/cloud-run-<id>.log`. The last line of stderr names the result, the seconds, the provider and the log: `resources run: passed in the cloud (214 s on FARGATE_SPOT, log <path>)`, or `failed with <n> in the cloud`, `timed out in the cloud at its limit of <n> min`, `stopped by <signal> in the cloud` or `no verdict of the cloud: <reason>` before the brackets. A line before it names a task that may still run.
- **The exit code** is the command's, 124 past the limit, 130 on a signal and 125 when the cloud gave no verdict: the task could not start, AWS refused a call, the container could not run the command, or the image lacks the program. A container that ends with 127 and the entrypoint's own line `autopilot-entrypoint: the command "<program>" could not be started (...)` is `no verdict of the cloud: the image could not start "<program>"` here; for a check of the configuration 127 stays a failure.
- **What cannot go** is refused with exit 2 and its reason before anything starts, with no place and no call of AWS: a project with no `remote` section (`this project has no cloud: ...`) or with `checks.runOn` `local` (`this project sends nothing to the cloud: ...`); `cmd`, `powershell` and `pwsh`, which run only here; a word of the command that is a path of this computer (a drive, `/`, `\` or `~` at its start, also after the `=` of an option) or whose `..` leave the repository from the folder of the run; and `--short`, `--alone`, `--shared`, `--exclusive`, `--pid`, `--run` and `--below-normal`. `--why "<reason>"` is allowed: it sends a kind recorded as here only to the cloud anyway (see The record of kinds below) and is written into the `why` of the run's `finished` line.
- **The names of the account** are hidden in its output and its log as in those of a check (see The names of the account in [remote-checks.md](remote-checks.md)).

Known limit: a `--cwd` reached through a junction, a `subst` drive or a short name is not refused up front, since the folder of the run then seems to leave the repository, and the run ends with no verdict; run it again from the real path.

## The limit of a run here

A run on this computer has a limit of its own, beside the limit of a check: `checks.localLimitMinutes` in `autopilot.config.json`, a number of minutes above 0 or `false` for none, 5 when the project names none. The limit of a check says the check is broken; this one says the run is in the wrong place. It is read from the main folder's configuration at every run and is no part of the checks hash, so a change keeps every record of `checks N` and every green commit. A change goes through a pull request, whose body says the old value, the new one and the reason; one run that cannot wait takes `--why` instead.

- **What it stops.** `run cpu -- <command>` and `run cpu --run <name>`, counted from the start of the command, not from the join. Past the limit the command's whole process tree is ended, its place is given back as `stopped`, its run stands in the history as `overLimit` with the `limitMs` it ran under, which no limit counts and no lesson records, and stderr says `resources run: ended here after 5 min (limit 5 min); the same run goes to the cloud`. The same command then runs in the cloud as `run cloud` runs it (see A run in the cloud above), on the tree of the worktree taken as the command started, so an edit made since and a file the ended run left stay out of it; a check of the catalogue keeps its `timeoutMinutes` there, a free command has 30 minutes or `--minutes` when that is more. The answer is the cloud's: its exit code and its last line.
- **No verdict.** When the cloud gives none, stderr says `resources run: no verdict of the cloud: <reason>; the run goes here again, to its own end`, and the command runs here once more in a new place at the end of the queue, with no limit here. A run has at most three steps: here, the cloud, here to its end. A signal while the cloud runs ends it with 130 and nothing more runs.
- **What it does not stop**: a project with no `remote` section or with `checks.runOn` `local`, and `checks.localLimitMinutes` `false`, where there is no cloud to go to; a check marked `"local": true`, since the project says it needs this computer and moved it could give a false green; a check marked `"cheap": true` and the form check, which hold nobody up; each of these whether it is named with `--run` or given after `--` in exactly its words, while other words (`pytest -q tests/a.py` beside the check `pytest -q`) are a run like any other; `--short`, which keeps its 3 minutes and its advice; `--alone`, whose timings are the point; `--why "<reason>"`, which keeps the run here to its own end and writes the reason into the `why` of its `finished` line; a resource other than `cpu`; and a project whose main folder has no `scripts/autopilot/resources/cloud/move.mjs`, as the machine's copy may be newer than its kit. A command the cloud refuses (see What cannot go under A run in the cloud), a configuration that does not load and a tree of the worktree that cannot be taken keep the run here too, each with one line on stderr at the start.
- **The limit of a check** still holds: whichever comes first ends the run. An end at the limit of a check is a timeout, 124 with its lesson, and goes nowhere; an end at the limit here is no timeout, so it raises no limit.
- **The gates** are not stopped by it: their heavy checks go to the cloud already, stay here by their mark, or fell back. A check marked `"local": true` that passed here in more than the limit is named in the answer of `checks N`, `baseline` and `ready` as `overLocalLimit: [{check, minutes}]`, the key absent otherwise; such a check is one to look at, a candidate to split or to run in the cloud.

## The record of kinds

Before a run of a kind the model sees where the last runs of it went and how long they took, so a run the limit already stopped is not started here again. `resources.mjs kinds [--kind <part>] [--json]` prints, for the repository of the folder, every kind of the last 14 days with a proposal, one line each, or with `--json` an array of `{kind, here, cloud, hereOnly, propose}` ordered by kind. Everything is worked out from the `finished` lines of the machine's history; nothing is stored.

- **What counts.** The last 5 runs in each place, none older than 14 days. Of a run here, `passed`, `failed` and `overLimit` count, an `overLimit` as its `limitMs` and only while that is not below today's limit: a stop at 5 min says nothing once the limit is 10. Of a run in the cloud, every one with a verdict (`passed`, `failed`, `timedOut`). `here` is `{runs, medianMinutes, overLimit}` and `cloud` `{runs, medianMinutes}`, each `null` with no run that counts; `hereOnly` is `{why, at}` or `null`.
- **The proposal.** `here` only, with the reason, when the newest run of the kind with a `--why` here is younger than 14 days and no cloud run of it has had a verdict since. Else `cloud` when the median here is at the limit or above, and `here` in every other case, also with no limit. The median of five forgives one slow run on a busy computer (2, 2, 6, 2, 2 stays here). A kind that went to the cloud loses its runs here after 14 days and starts here once more; a raised limit does it at once, and `--why` at any moment.
- **The model decides.** With no conflict `run` prints one line of the record before it joins and goes on. `run cpu` meeting the proposal `cloud`, or `run cloud` meeting `here only`, with no `--why`, exits 2, joins nothing and prints the record with both ways on: `run cloud` or `--why "<reason>"` for the first, `run cpu` or `--why "<reason>"` for the second. With `--why` the run goes where it was sent and the reason is in the `why` of its line. A kind here only runs past the limit to its own end, with one line that names the reason and its age, and writes no `why` of its own, so the 14 days run from the run that gave the reason.
- **Never asked**: a project with no cloud or no limit, a run with no kind (a check of the catalogue), and `--short` and `--alone` runs.

## One attempt per place

The resources named in `ONE_ATTEMPT` of `scripts/autopilot/resources/rules.mjs` give one attempt per place; today that is `['cpu']`, and only an exclusive place counts (a shared or short `cpu` place is none, an alone one is). The list lives in the kit and not in `autopilot.config.json` because the queue is one for the whole machine, so a per-project list could disagree about the same place. The reason: a failed heavy run that retried under its own place would make everyone behind it wait twice.

- A place covers one run of one command. `run` releases it the moment the command ends, passed or failed; a second command or a retry is a new `join` or `run`, which goes to the end of the queue. `run` refuses `--retry` and `--then` there, exit 2 with a message naming "one attempt" and the resource; on any other place they are the plain unknown-option error.
- A holding one-attempt place made by the command is stale as soon as `now` passes its `until`, with no 15-minute grace. `run` moves `until` forward by its heartbeat; a holder of a plain `join` sends `heartbeat --minutes <n>` before the end or loses the place.
- A `joined` history line carries `retryOf: <key of the failed place>` when the same holder, resource and `what` (for `run` without `--what`, the command line) joined within 60 minutes of the failed end of the last place of that kind, so a check that fails and then passes shows in the history.

## The state file

`resources-in-use.json` is one JSON array, one entry per place, changed only by the command: under the lock `resources-in-use.json.lock`, written whole to a temp file beside it and renamed over it, retried while Windows answers `EPERM`. A file that is not a JSON array is never taken for an empty one. The lock names its owner's pid and a nonce; it is taken over when that pid is gone or the lock is over a minute old (ten seconds when it names no owner), and only by the one taker that creates the claim file `resources-in-use.json.lock.<nonce>.<n>.claim` and still finds the same lock, so two takers of one gone lock never both get in. A claim left by a taker that died is passed by the next number.

| Key | Meaning |
| --- | --- |
| `resource` | `cpu`, a device serial, `port:<n>`, `mouse-keyboard`, `cloud:<machine>` or another name |
| `machine` | where the use runs: the host name of this computer or `aws/<account>/<region>`; absent in a hand-written entry and in one of an older kit, which are on this computer |
| `exclusive` | whether no other exclusive or shared place holds beside it |
| `short` | `true` on a short place, which has `exclusive: false`; absent on any other |
| `alone` | `true` on a place that stands alone, which has `exclusive: true`; absent on any other |
| `holder`, `agent`, `project`, `what` | who holds or waits and for what |
| `pid` | the process that lives as long as the use, when given; `run` gives its own |
| `since` | when the place joined while it waits, when it was let in once it holds |
| `until` | the expected end, ISO time; on a cloud place the last moment its task may run |
| `state` | `waiting` or `holding`; absent in a hand-written entry, which counts as holding |
| `joinedAt` | when the place joined |
| `heartbeatAt` | the last sign of life |
| `minutes` | the expected minutes of the use |
| `vcpu`, `capacity` | on a cloud place: the vCPU of its run, and what its project lets the cloud take at once, when set |
| `runnerPid` | on a cloud place: the process that runs the check there, in place of `pid` |
| `cloudTask` | on a cloud place: `starting` just before a task is started, then its ARN; absent before |
| `left` | on a cloud place whose run ended: the task that may still run |
| `waiterPid` | the process that waits, while the place waits |
| `key` | the place's own key, `<resource>\|<holder>\|<joinedAt>\|<pid>\|<nonce>` |

A place may carry more keys; a reader keeps the ones it does not know.

## The history

The history is one file per month, `resources-history/<YYYY-MM>.jsonl`. The command appends one JSON line per event, under the same lock, to the file of the month of the line's `at` in UTC:

- `joined` when a place joins the queue,
- `admitted` when it is let in,
- `rejoined` when a waiter whose place vanished with no `ended` line of its key, or with a `stale` one, joins again at its old standing,
- `ended` when it ends, with `outcome`: `done`, `failed`, `stopped` or `stale`.

A `joined` line may carry `retryOf`, see above. Every line has `at`, `event`, `key`, `resource`, `machine`, `holder`, `agent`, `project`, `what`, `pid`, `exclusive`, `since` and `until`; `ended` adds `outcome`, and the lines of a short or an alone place carry `short: true` or `alone: true`, those of a cloud place its `vcpu` and no `pid`. A line with no `machine`, as every line before it was written, is this computer's; a line on a `cloud:<machine>` resource that an older kit wrote has none either, and its resource names the machine. A hand-written entry dropped as stale is keyed as the logon watcher keys it, `<resource>|<holder>|<since>|<pid>|`. Lines may carry more keys, and the outcome set may grow. The `watch`, `start`, `change`, `end` and `note` lines of the older watcher and history tools stand in the same month files.

- **What is kept.** The six newest month files on the disk, counted and not worked out from the clock. The command deletes the older ones at its first write of a UTC day, after that write, at most once a day, and only files named `<YYYY-MM>.jsonl`, never the month its own clock stands in. Nobody else deletes or edits a month file, and a reader never does.
- **The single file `resources-history.jsonl`.** Where a tool still appends to it, with or without the lock, the command copies its new lines unchanged into their months at its first write of a UTC day, and never renames, shortens or deletes it. Its lines since that write are in no month yet. A command of an older kit writes there too and reads only that file, so it finds neither the end of a place nor a failed run that a newer one wrote. The file may go once nothing writes to it and the offset below equals its size.
- **`resources-history/.split.json`** says how far the single file is copied: `offset` in bytes, `month` of the last line taken and `day` of the last copy. It is written last, so after a crash a line can stand both in a month and past the offset; the next copy does not double it. One that cannot be read counts as offset 0: the single file is compared with the months from its start, and only what they miss is added.
- **When the copy or the deletion fails**, the queue goes on and its own line is still written. The command says it in one line on stderr, `resources history: the drain failed: <code> at <path>`, or `the sweep failed` for the deletion, and does not wait for a busy file there. A failed copy is tried again at the next write, so the line comes back at every write until its cause is gone; a failed deletion is tried again on the next UTC day.
- **Reading it.** Take the month files you need and the whole lines of the single file from `offset` on, count a line found in both once, and sort by `at`: a month is not in the order of time, since a day's lines of the single file come in after the command's own. The command itself looks up a retry, a rejoin and the end of a place in the newest month, the one before it and those lines of the single file.

### Runs

Every run adds two lines to the same month files: `started` as its command starts and `finished` as it ends, joined by a key of their own, `run|<12 hex>`. That holds for a run of `baseline`, `checks N` and `ready`, of `resources run` (a short one too) and of the remote step in the cloud, with a place or without one: the form check, a `cheap` check and `baseline` with no `remote` section take no place, one place may hold several runs (the fallback of `baseline`, a gate inside a parent's `resources run`), and a gate inside a parent's place names that place. A process killed outright leaves only `started`.

| Field | On | Meaning |
| --- | --- | --- |
| `at`, `event`, `key` | both | as on other lines; the key is the run's own |
| `repo` | both | the main folder of the repository, with `/` and in lower case, which every worktree shares; absent outside a repository |
| `project`, `holder`, `agent` | both | as on a place, when known |
| `kind` | both | see below; absent when none can be told |
| `command` | both | only for a check of the configuration: its command line, which is in git |
| `commit` | both | the commit a gate checks, or `HEAD` of the folder of `resources run`; absent outside a repository |
| `machine`, `resource`, `place` | both | where it ran; `resource` and `place`, the key of the place, are absent for a run with no place |
| `result` | finished | `passed`, `failed`, `timedOut`, `stopped`, `overLimit` (the 3 minutes of a short place ended it) or `noVerdict` (a cloud run with no verdict) |
| `exitCode`, `ms`, `limitMs` | finished | `ms` runs from the start of the command, the wait for a place left out; `exitCode` is null unless the command ended by itself |
| `short` | finished | `true` for a run in a short place |
| `capacity`, `containerMs` | finished, cloud | the provider of the last task, and its time from `startedAt` to `executionStoppedAt`, else `stoppedAt` |

`finished` repeats the fields of `started`, so one line is enough for a reader. No reason text, output, environment or option value goes into a run line, but for what the kind below keeps: the value of an interpreter's first option and the limits it names.

- **The kind.** A check of the configuration is named as the gates name it. A free command with `--kind "<name>"` is `run: <name>`. Any other free command is `run: ` with the program (no folder, lower case, no `.exe`, `.cmd` or `.bat`), the words before its first path or option, and its folders: relative to the root of the worktree, with `/`, sorted, each once; a file or a one-level glob gives `<folder>/*`, a folder or a `**` glob `<folder>/**`, and no path the working folder with `/**` (`**` at the root). A script right after its interpreter keeps its own name. An option that stands right after the program is kept by its name alone, a long option up to its first `=` or `:` and a short option as its letter only (`mysql -p<password>` is `run: mysql -p **`); after it an interpreter (`node`, `python`, `deno`, `bun` and the like) goes on with its leading words and folders (`node --test kit/a/`, `python -m pytest`), any other program with its folders alone. A leading word is kept only when it looks like a name (letters, digits and `_`, `.`, `@`, `+`, `-`). The word after any option with no `=` is that option's value, never a leading word and never a folder, but for the first option of an interpreter; a word that holds `=`, or a `:` other than a drive letter's (`TOKEN=x`, `/p:Token=x`, `user:pass`), is never a path. Every other option, value and URL is left out, and a shell or an interpreter with a command text (`bash -c`, `cmd /c`, `powershell -Command`, `node -e`, `node -p`, `bun -e`, `tsx -e`, `deno eval`, `python -c`, `ruby -e`, `perl -e`) has no kind unless one is given, in every spelling the program takes (`cmd /cdir`, `cmd /r`, `pwsh -com`, `powershell -enc`, `powershell "<text>"`, `deno -q eval`). Windows PowerShell (`powershell`) gets a kind only when `-File` comes after its options alone, an option being followed by a word only when it is one that takes a value (`-ExecutionPolicy`, `-ep`, `-WindowStyle`, `-Version`, `-PSConsoleFile`, `-InputFormat`, `-OutputFormat`, `-ConfigurationName`): `powershell` with no `-File` after its options alone has no kind, as in `powershell -NoProfile "<text>" -File x.ps1`, and a name missing from that list only gives no kind. Nor has a command whose program word holds `=` (`TOKEN=<value> node a.mjs`). The price of not knowing which options take a value: a path after an option of a program that is no interpreter is taken for that value, so `pytest -v tests/unit/` is `run: pytest -v **`. A secret stays in the kind when it is given as a plain word after the program rather than as the value of an option (`tool login <token>`), as the value of an interpreter's first option in a word of its own (`python -W <value> x.py`, `node -r <module> a.mjs`), as the name of an option (`tool --<value>`), or as a word of its own with a `/` in it after a Windows-style option (`signtool sign /p <password> app.exe`), or glued to one with no `:` or `=` (`tool /p<value>`), since a word that starts with `/` is read as a path and the word after it as no option value: run such a command with `--kind`. So `node --test kit/a/x.test.mjs` and `node --test --test-reporter=spec .\kit\a\y.test.mjs` are both `run: node --test kit/a/*`, and `python -m pytest --token abc tests/unit/` is `run: python -m pytest tests/unit/**`.
- **No run waits for its line.** A run line is appended with one write, without the lock of the queue and with no copy or deletion; those stay with the writes under the lock.
- **The history never stops a run or a place.** A run line that cannot be written is dropped with one line on stderr, `resources history: a run was not written: <code> at <path>`. A line of a place that cannot be written after the state was is said the same way, `resources history: a line of a place was not written: <code> at <path>`, and the place stands. A history that cannot be read reads as empty: no retry is found, a vanished waiter joins again, and a limit is the configured one.
- **The limits** read the `finished` lines of the same repository, kind and command that ran on this computer, as [quality.md](quality.md) says.

Old and new side by side, on one state file, which does not change:

| Who writes | Who reads | What happens |
| --- | --- | --- |
| this kit | an older kit's command | it looks only for `joined`, `rejoined` and `ended`, and passes over the lines of runs |
| an older kit | this kit | its places have no run lines: they stand in the history and count in no limit |
| the machine's copy of this kit, called in a project on an older kit | that project's gates | they keep their own `heavy/history.json` and limits; only its `runs.mjs` stops listing newly seen free runs |

**Undo.** An install never puts an older copy over a newer one, so going back is by hand: remove `resources.mjs` and `autopilot-kit/` from `~/.claude/resources/`, then run `node scripts/autopilot/resources/machine/place.mjs` from a project on the older tag. Nothing is converted: the older command passes over the lines of runs, and the older gates find their `heavy/history.json` as it was left.

### Past the queue

A heavy check started by hand in a relay session, past `resources run` and the gates, leaves a line in the same month files. `scripts/autopilot/settings.json`, which the relay's sessions run with, has a `PreToolUse` hook for `Bash` and `PowerShell`: `node` with `${CLAUDE_PROJECT_DIR}/scripts/autopilot/resources/past/hook.mjs` in exec form, in the background (`async`). Claude Code enforces no `timeout` on a running async hook, so the hook ends itself within its own waits: 5 seconds for its input and 3 seconds for git.

- **What it sees.** It splits the command text at `&&`, `||`, `;`, `|`, `&`, brackets and line ends outside quotes, takes the quotes off and leaves out redirections (`2>&1`, `> out.log`), comments and the bodies of here-documents. A part that is exactly the `run` words of a heavy check of the project's `autopilot.config.json` (`checks.always` and the areas' checks not marked `cheap`) gives one line; a check only named in a quote, after `echo`, after `resources run --` or with more words (`pytest -q tests/a.py`) gives none.
- **The line.** `{"at", "event": "past", "kind", "repo", "project", "holder"}`: the kind is the check's name as the gates name it, `repo` as on a run line, `project` the last segment of `repository` and `holder` the id of the session. It is appended with one write, without the lock of the queue and with no copy or deletion.
- **It never stops a call.** It prints nothing and always exits 0: input that is not JSON, a missing configuration or a month file that cannot be written leaves no line and says nothing.
- **Reading it.** `history` shows the line as a row with no place, length or end and the result `past the queue`; `--json` gives that row the result `past`. An older kit's command passes over it.
- **What it does not see.** A spelling other than the check's own words (`timeout 600 pytest -q`, a script that runs the check), a check inside `"$(...)"` or `bash -c "..."`, a part of a suite, and a session started without the relay's settings.
- **Known limit:** an odd `"` inside the body of a commit message written as `git commit -m "$(cat <<'EOF' ... EOF)"`, or in PowerShell inside a `<# ... #>` block comment or an `@"..."@` here-string, can make a body line that is exactly a check's words count as a `past` line; the history then shows one row too many, and nothing else changes.

## Heavy runs

`run cpu --run <name>` runs a check of the project's catalogue (the form check, `checks.always` and the areas' checks of `autopilot.config.json`): its command, arguments, priority and limit come from the catalogue, and it is recorded under the check's name. Its folder is the one `--cwd` names, or the folder the command is started in without it, and an area's check runs in its subfolder of that folder.

- `--run` refuses the main folder of the repository, unless `--main` names it, because a check belongs to a task worktree. The main-folder check ignores letter case and the direction of slashes on every platform, so on Linux a folder that differs from the main folder only by case is refused too. The refusal is recorded as a `wrong-folder` lesson.
- `--main` is given only with `--run`; without it, `run` refuses the option.
- `--run` and a command after `--` cannot be given together.
- A plain `run ... -- <command>` is not checked against any folder and gets no limit of a check, only the limit of a run here above: its run is written under its kind (see Runs above), its lessons under `run: <command line>`, and `runs.mjs` lists it by its kind, with no command, no arguments and no limit, since one kind stands for every spelling of the run. `--kind <name>` names the kind of a command whose spelling says nothing, such as a shell with a command text; it is refused beside `--run`.

The limit of a named run and what the history and the lessons do with its end are in [quality.md](quality.md).

To read them:

- `node scripts/autopilot/heavy/catalogue/runs.mjs [--json]` prints the catalogue: each check with its folder, its configured and effective limit, its priority and its log.
- `node scripts/autopilot/heavy/lessons/lessons.mjs [--counts] [--json]` prints the lessons of the repository, one line each, or the count per kind with `--counts`.

## After a red run

After a red run, rerun only the failed test files on this machine, one at a time in a short place (`run cpu --short`, or `--shared` for a file that needs more than 3 minutes), and only once they pass alone do the full run again, with the whole command `node scripts/autopilot/skill.mjs checks N` and no `resources.mjs run` around it. The command goes remote or local by the project's configuration, and the rule is the same for both: a check that failed in the cloud is fixed by its failed files alone on the machine, never by sending the whole run again to see. A gate is never queued while a test of its tree is known red, and `checks N` warns of nothing when it is called too early, whichever way it ran: the lesson `requeued-red` (see [quality.md](quality.md)) is recorded only for a full run started through `resources.mjs run`.
