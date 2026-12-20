# Remote checks on AWS Fargate

A heavy check of a commit can run in a one-off container on AWS Fargate Spot instead of the machine's processor: the kit creates a task for the run with the cores the project names, waits for it to stop, reads its exit code and its log, and removes what it made. Runs never share a processor, so none takes a place on this machine's; each takes a place of its own in the queue of the cloud, which every session of the machine sees (see Cloud places in [resources.md](resources.md)). This file says how a project chooses where its heavy checks run, and is the contract between that step and the container image a project builds for it, and the list of what the AWS account must allow.

## The three modes

`checks.runOn` in `autopilot.config.json` says where `baseline`, `checks N` and `ready` run the heavy checks, those not marked `cheap`. The form check and the `cheap` checks run on this machine in every mode.

| Mode | The heavy checks | A check the cloud gives no verdict on | For |
| --- | --- | --- | --- |
| `local` | all on this machine, nothing goes to the cloud | does not occur | a machine that can carry the suite, or a project with no cloud; with a `remote` section it switches the cloud off for a while and keeps the section |
| `cloud` | all in the cloud | ends the gate with the reason; no heavy check runs on this machine | a machine that must not or cannot run the suite |
| `hybrid` | those marked `"local": true` on this machine, every other one in the cloud | runs on this machine, with every check after it | a project some of whose checks need this machine: its operating system, native libraries, golden images |

```json
"checks": {
  "runOn": "hybrid",
  "areas": [{ "folder": "api", "paths": ["api/"], "checks": [
    { "run": ["ruff", "check", "."], "cheap": true },
    { "run": ["pytest", "-q", "native"], "local": true },
    { "run": ["pytest", "-q", "unit"] }
  ] }]
}
```

- With no `runOn` the mode is `hybrid` with a `remote` section and `local` without one. The configuration check refuses `cloud` and `hybrid` without the section.
- In `local` each heavy check runs in a cpu place of its own, an exclusive one or, for a check marked `"short": true` or `"shared": true`, a short or a shared one; only `baseline` of a project with no `remote` section takes none.
- `"local": true` goes on a check of `checks.always` or of an area's `checks`. It is refused beside `"cheap": true`, since a cheap check stays on this machine anyway, in the mode `cloud`, and on `checks.form`.
- A change of `runOn` keeps the records of `checks N` and the green commits; a change of a `local` mark changes the checks configuration, so an older record is not reused.
- `"short": true` goes on a local check of `checks.always` or of an area, beside `"local": true` in `hybrid`, alone in `local`: `{ "run": ["pytest", "-q", "tests/unit"], "local": true, "short": true }`. Use it for a check of a few test files whose recent passes stay under 2 minutes; never for a whole suite, a build or an analyze. The check then runs first in a short cpu place, which starts beside the exclusive places of other sessions instead of waiting for them, with a cap of 3 minutes. A run past 3 minutes gives no verdict: it stands in the history as `overLimit`, which no limit counts, it writes nothing into the lessons, its place ends as failed, the log says so and the same check runs once more in an exclusive place with its usual `timeoutMinutes`, whose result is the answer, so a check that runs near 3 minutes runs twice; where its usual limit is 3 minutes or less a timeout stays a timeout. The mark is refused beside `"cheap": true`, in the mode `cloud`, in `hybrid` without `"local": true`, and on `checks.form`. It does nothing inside a cpu place the caller holds (`resources run cpu -- ... checks N`) and after the cloud fell back: the check runs there with its usual limit. Adding or removing it keeps the records of `checks N` and the green commits, unlike `local`.
- `"shared": true` goes where `short` goes and is refused where it is, and beside `"short": true` too: `{ "run": ["pytest", "-q", "tests/machine"], "local": true, "shared": true }`. The check runs once in a shared cpu place with its usual `timeoutMinutes` and no cap of 3 minutes: it starts together with the shared and short places of other sessions, but waits for an exclusive place that holds or waits before it, and an exclusive place that comes after waits for it, so heavy runs never share the processor. A run past `checks.localLimitMinutes` is still named in `overLocalLimit` and never moves to the cloud. Like `short` it does nothing inside a cpu place the caller holds and after the cloud fell back, where the check runs with its usual limit, and adding or removing it keeps the records of `checks N` and the green commits. A kit that does not know the mark refuses the whole configuration, so set it only after the update to a kit that knows it.
- Which place a local check takes: `short` for a few test files whose recent passes stay under 2 minutes, `shared` for a few test files that take longer, and no mark, an exclusive place, for a whole suite, a build or an analyze.
- A run on this computer past `checks.localLimitMinutes` goes to the cloud when the project has one; the gates are not stopped by it and name a check marked local that passed past it as `overLocalLimit`. The rule is in The limit of a run here in [resources.md](resources.md).
- The mode rules the three gates. The step below, called by its name, runs its check in the cloud in every mode that has a `remote` section.

## The step

```
node scripts/autopilot/checks/remote/remote.mjs <check> [<commit>]
```

`<check>` is the name of a configured check as the gates name it (an area check with a label ends in ` (<label>)`), and `<commit>` is any name git resolves to a commit in the folder the command is started in, `HEAD` by default: started in a worktree, `HEAD` is the commit of that worktree, whichever copy of the script is called. The definition of the check, the log and the queue are those of the main folder. The step waits for its place in the queue of the cloud first, when the project sets how much the cloud takes at once. A name that several checks share (two areas that both run `pytest -q`) is `refused` with their folders named and starts nothing; a label on those areas tells them apart. The step prints one line of JSON:

```json
{"ok":true,"result":"pass","check":"pytest -q","commit":"<40 hex>","exitCode":0,"log":"<git-common-dir>/autopilot/logs/remote-pytest-q-<sha7>-<run>.log","capacity":"FARGATE_SPOT","seconds":214}
```

- `result` is `pass`, `fail`, `timedOut` or `refused`; `refused` means the check never ran to an end (it could not start, AWS refused a call, its task was still `PENDING` at the limit, the container could not run it and said so, the step was stopped, or its waiting place was given up), is no verdict, and carries `reason`, the last line of the error, at most 300 characters.
- `exitCode` is the container's exit code, `null` on `timedOut` and `refused`; `capacity` is the provider the last task ran on, `null` when none started; `seconds` covers the whole step but the wait for its place.
- `taskLeft` appears only when a `stop-task` failed: it names the task ARN that may still run, to be stopped by hand (how, when the names of the account are hidden in it, is under The names of the account below).
- `taskMayHaveStarted: true` and `startedBy` (the `--started-by` value) appear only on a `refused` line, when a `run-task` answer was lost twice, or lost once and then answered with a service error or no capacity, on either provider: a task may run in the cloud, and it ends itself at its limit.
- `stopped: true` appears only on a `refused` line a signal ended; a signal after the check's verdict, while its log is read or the upload removed, leaves that verdict as it is, except in a wait before the log is read again after a stop with 120, 121, 122, 123 or 125, where no verdict is known yet and the line is refused.
- `waiting: true` appears only on a `refused` line of a run that ended while it waited for its place in the cloud, so no task was started: by a signal, with `stopped: true` beside it, or because its place was given up (`resources.mjs leave` or `release`), with a reason that names the place.
- `notTested` appears only when the folder the command was started in has uncommitted changes on the commit that was tested: it names the files, and the check ran without them. Commit and run again to test them.
- The log is named for the check (its words joined by one dash), the short commit and a short unique part of the run, so two runs of one check and commit at once write two logs.
- The exit code is 0 on `pass`, 1 on every other result and 2 when `autopilot.config.json` does not load.
- The log has the shape of a local run: `$ <command>`, the container's output, then `=> <name> passed`, `failed with N`, `timed out after ...` or `refused: <reason>`.
- An agent's own command, which is no check of the configuration, goes to the cloud with `resources.mjs run cloud` (see A run in the cloud in [resources.md](resources.md)): the same run as this step, of the worktree as it stands, uncommitted and new files included, in place of a commit.
- A remote run writes its `started` and `finished` lines in the machine's history (see [resources.md](resources.md)), the finished one with `capacity`, the provider of its last task, and `containerMs`, that task's time from `startedAt` to `executionStoppedAt` (else `stoppedAt`); a refusal stands there as `noVerdict`. Those lines count in no limit of this computer, and the run writes nothing into the lessons or the run journal.

## The gates

In the modes `cloud` and `hybrid`, `baseline`, `checks N` and `ready` send their heavy checks, in `hybrid` but those marked `local`, to this step in the same process, the check itself and not its name, so areas may share a name there; each runs in a container of its own, one after another in the order of the configuration or side by side as `checks.cloudAtOnce` below allows, and a failure ends the heavy part (`checks N` runs them all); the form check and the `cheap` checks run locally first. `baseline` sends the commit of `origin/main`; `checks N` sends `HEAD` of the task's worktree, which it refuses with uncommitted changes; `ready` sends `HEAD` of the pull request's worktree, only when that worktree is clean and its tree is the pull request head's, else in `hybrid` it runs locally and answers `remote: {skipped: <reason>}`, and in `cloud` that reason is a missing verdict. The step writes into the log of the gate with the same lines a local run writes.

`checks.cloudAtOnce`, a whole number of 1 or more beside `runOn`, says how many containers one gate may hold at once. 1, the default, keeps the order above. Above 1 only the checks the gate sends to the cloud run side by side: the gate starts its next one, in the order of the configuration, while it holds fewer containers than the setting and none of its places waits in the queue of the cloud, so it never has more than one waiting place and never goes before a place that joined before it; with no `remote.vcpuAtOnce` it takes up to its setting at once. A check marked `local`, and in `hybrid` one the cloud gave no verdict on, runs on this machine at the same time, one at a time in the order of the configuration, so the gate holds one `cpu` place at most. Every check sent to the cloud counts as independent: the configuration has no order between checks, and each container unpacks the commit on its own. The setting is no part of the checks hash, so a change keeps the records of `checks N` and the green commits.

- **The stop rule.** `ready` and `baseline` stop the checks still running once one fails, start none after it and name the failed check as they do with 1; the log of each stopped check ends with `(<check> was stopped, as <failed> failed)`. `checks N` lets every check end and records each. A gate that ends with no record (a signal, a check the cloud gave no verdict on in `cloud`, a waiting place given up) stops every check still running, in the cloud or here, and starts none after it. In `hybrid` a check with no verdict runs here with every check not started yet, while those already running in the cloud end there and count.
- **The logs.** Each heavy check writes a log of its own beside the gate's, `<gate log>-<n>-<check>.log`, `n` being its place among the heavy checks. When the gate ends, its log holds the header, the cheap checks and then the log of each heavy check that started, in the order of the configuration and byte for byte, whatever order they ended in. The record names the gate's log for every check, so `ready` reuses a green check of the same tree as with 1, and with 1 the gate's log is the one it always was.

A file counts as changed when git would commit something else for it. A file rewritten with other line ends and the same text does not count, although `git status` lists it; an untracked, staged, deleted or edited file does. A project whose package tool rewrites generated files with LF where git checked them out with CRLF meets this on every run. The gates pass over that, but `push`, `begin --here` and `done-here` still refuse such a worktree, so the project sets the line ends of those files in the `.gitattributes` of the folder that holds them, for the generated plugin registrant files of a mobile or desktop app `generated_plugin* text eol=lf`.

When `ready` cannot send `HEAD` because of that, it writes `(nothing goes to the cloud, as the worktree has changes: <files>; every heavy check runs on this machine)` (in `cloud`, `...; checks.runOn is "cloud", so no heavy check runs)`) into its log and to standard error before its first heavy check joins a queue, naming the first five files; with no changed file it says that the tree is not the pull request head's. `checks N` sends the commit itself, so a change its quick checks made does not keep it from the cloud, but it writes `(the worktree has changes: <files>; the checks go on, but no record of this run will be written)` before its first heavy check.

- `pass`, `fail` and `timedOut` are verdicts and count as a local run does, within the configured `timeoutMinutes`; the lines of the remote run count in no local limit, and it writes no lesson.
- In `hybrid` a check marked `local` runs on this machine in a cpu place of its own (a short one when it is marked `short` too, a shared one when it is marked `shared`), released before the next check starts, so with `checks.cloudAtOnce` 1 no place on the processor is held during a remote run; the checks after it still go to the cloud.
- Each remote run takes a place in the queue of the cloud, in the gate's name, and waits there when the cloud is full by `remote.vcpuAtOnce`; the wait counts neither in the check's limit nor in its duration. The place is given back when its run ends, with `checks.cloudAtOnce` 1 before the next check, here or in the cloud, asks for one, but for the place of a task that may still run.
- Any `refused` is no verdict. The gate reads `result` and `waiting`, never the reason.
- A run whose place in the cloud was given up while it waited was given up itself. The gate ends as it does when a waiting `cpu` place is given up, in `hybrid` too: `ok: false` with the same reason, `The queue gave <step> no place for <check>: the place <key> is no longer in the queue. Call <step> again.`, no task started, nothing run on this machine in its stead, and no entry in `fellBack` or `noVerdict`.
- In `cloud` a check with no verdict ends the heavy part there: no local run, no place on the processor, no later heavy check. The answer is `ok: false` with the reason `The cloud gave no verdict on <check>: <reason>. checks.runOn is "cloud", so nothing ran on this machine.` and `remote.noVerdict: {check, reason, taskMayHaveStarted?, startedBy?, taskLeft?}`; when a task may still run, the reason names its `--started-by` value or its ARN. `checks N` writes no record and names the checks that had failed by then, `ready` hands nothing over and `baseline` records no commit, green or red. Call the gate again once the cloud answers, or set another mode.
- In `hybrid` the gate runs a check with no verdict locally, in a cpu place (one place for the rest of `baseline`, one for each check of `ready` and of `checks N`, none when `baseline` or `checks N` was started by `resources.mjs run cpu`, directly or through any shell between: it then runs in that place; a place taken with `join` is no such place and is released before the call), and every heavy check after it runs locally with no further cloud attempt.
- SIGINT, SIGTERM, SIGBREAK or SIGHUP during the heavy part of a gate that uses the cloud ends the gate whatever the running check answers, a remote one, a local one, marked local or after a fallback, or the wait for a place, here or in the cloud: the local run is ended with its process tree, no further check starts, nothing is handed over, no commit is recorded green or red, `checks N` writes no record, and the answer is `ok: false` with a reason that says what ran when the signal came; a signal that comes just as the last check ends does the same. Call the step again.
- The answer of the gate carries `remote: {ran: [<check>], fellBack: [{check, reason, taskMayHaveStarted?, startedBy?, taskLeft?}], left?: [{check, taskLeft?, taskMayHaveStarted?, startedBy?}], noVerdict?: {check, reason, taskLeft?, taskMayHaveStarted?, startedBy?}}`, and its log one line for each fallback or missing verdict. Each list is in the order of the configuration. `left` is there only when a check that did not fall back (it passed its limit or a signal ended it) left a task that may still run: stop the task `taskLeft` names by hand, or leave it to end at its own limit. In the mode `local` the answer has no `remote` key.
- The record of `checks N` holds a remote check as it holds a local one, with `remote: true` besides, its `exitCode` the container's and its `durationMs` the whole step but the wait for its place, and `ready` reuses a green one for the same tree under the same checks configuration with no second run.

Known limit: when the machine's queue cannot give a place at all (its state file broken or its lock held too long), each cloud check of a gate goes on without a place, so up to `checks.cloudAtOnce` containers run at once whatever `remote.vcpuAtOnce` says; mend the queue and run the gate again.

Known limit: in `ready` and `baseline` a cloud check that passes in the same moment another fails is named in `remote.ran` and its log shows it passed and then stopped; nothing is recorded, and the next gate runs it again.

## What a run does

1. Takes its place in the queue of the cloud. The limit of the check starts later, with the task, a place given up while it waits ends the run, and a queue that cannot be read is noted in the log and stops nothing. The last step gives the place back, or leaves it marked while a task may still run.
2. Reuses the latest revision of the task definition family `autopilot-<project>` (the project is the last segment of `repository`) only while it holds exactly the fields the kit registers, besides those AWS adds or fills with a default; a revision with anything more, such as a task role, an entry point, an environment, secrets or volumes added by hand, is never reused, and a new one is registered: `FARGATE`, `awsvpc`, the configured `cpu` and `memory`, the execution role, and one essential container `check` of the image whose log goes through `awslogs` to `/autopilot/checks` with the stream prefix `autopilot-<project>`, so a task's stream is `autopilot-<project>/check/<task id>`.
3. Uploads a `tar.gz` of the commit (`git archive`, so only committed files), or for `run cloud` of the tree of the worktree, to `s3://<bucket>/checks/autopilot-<project>/<commit or tree>-<uuid>.tar.gz`; the key is removed at the end even when the copy failed, since an object can land before the copy reports a failure.
4. Presigns a GET URL of the upload for the run's limit and runs the task on `FARGATE_SPOT` in the configured subnets with the security group and a public IP, `--started-by autopilot-<project>` and a client token of its own. A `run-task` whose answer is lost or not JSON is asked once more with the same token, so it never starts a second task; when the answer is still lost, the run answers `refused` with a reason that says a task may have started under `--started-by autopilot-<project>`.
5. Polls `describe-tasks` every 10 seconds on its own clock until the task stops; three failed polls in a row give up and stop the task. Past the check's `timeoutMinutes` (30 by default), counted from `run-task` so an image pull counts, it stops the task once and answers `timedOut`, even when the polls after that stop fail; a task still `PENDING` at the limit never ran the check, so it is stopped too and answers `refused` (one still `PROVISIONING` then answers `timedOut`).
6. Reads the task's log stream page by page into the log; a stream that is missing or has no event leaves the line `(the log of the task is empty)` there and changes no verdict, except after a stop with 120, 121, 122, 123 or 125, where the log is read again and decides whose the code is (see the container contract).
7. A Spot task stopped by an interruption, a Spot task stopped for want of capacity, or a `run-task` that finds no Spot capacity, runs once more on `FARGATE` with a fresh URL and a limit of its own; never a third time. A quota failure stays `refused`.
8. Whatever the end, including SIGINT, SIGTERM, SIGBREAK and SIGHUP: stops every task it started that is not seen stopped (on `refused`, every task it started), removes the upload and its temp files. Each stop and the removal go on their own, so one that fails or throws never skips the rest, and a stop that fails puts its task in `taskLeft`, unless the task was seen stopped and the stop answered an error. A signal takes effect only once the `aws` call in flight ends, which can take up to 2 minutes (20 for the upload), and a console that is closed leaves the process about ten seconds; when the process is gone before the clean-up is done, the task ends at its own limit and the upload at the bucket's expiry. A kill no handler sees (SIGKILL, or a forced end of the process tree, which is how one process ends another on some systems) cleans up nothing: the task then ends at the container's own limit and the upload at the bucket's expiry. JSON parameters go to the AWS CLI only as `file://` temp files, and the presigned URL is never printed to the JSON, the log or stderr.

## The container contract

What the step gives the container:

- The task definition names one container, `check`; the step overrides its command with the check's `run` array, so the image's entrypoint gets that array as its arguments. For a check with `"ownTemp": true` the array is wrapped (see A check with ownTemp below), and with `remote.before` that command is wrapped once more (see Steps before the checks below). For a `run cloud` with `--out` the whole of it is wrapped last (see The outputs of a run below).
- The image is the configured `image`, a full ECR URI with a tag or a digest, or with `remote.account` that repository in the registry of the account.
- `AUTOPILOT_ARCHIVE_URL` is a presigned GET of the `tar.gz` of the commit. `AUTOPILOT_CHECK_FOLDER` is the folder of the check's area, empty for the root; an absent one reads as an empty one. `AUTOPILOT_LIMIT_SECONDS` is the check's limit. `AUTOPILOT_COMMIT` is the full 40-hex sha of the commit the run tests, for `run cloud` the commit HEAD of the worktree, which the tree adds its uncommitted changes to; a `run cloud` before the first commit has none. It comes through the overrides of the task, so no image is rebuilt for it, and the entrypoint passes it to the command and its steps as it is.
- Ephemeral storage is the Fargate default.

What the entrypoint does:

1. Downloads the archive and unpacks it into an empty folder. The download is tried up to 3 times in all, with waits of 2 and then 4 seconds on the entrypoint's own clock, and only for a failure that can pass: a network error, a body broken off, HTTP 5xx, 408 and 429. Any other HTTP status, an invalid URL, the unpacking and the folder are not tried again. The waits and the tries stay inside `AUTOPILOT_LIMIT_SECONDS`, which counts from the start, so the limit ends a wait and the exit is 124. After the last try the line is `autopilot-entrypoint: the archive could not be downloaded (<error or HTTP n> after 3 tries)` and the code 120; the count is added only when more than one try was made.
2. Runs the command in the check's folder as an argv array with no shell between: nothing expands a `*`, a `$NAME` or a quote, and a check that needs a shell names it in its `run` array. The command gets no `AUTOPILOT_ARCHIVE_URL` in its environment and nothing on its standard input.
3. Passes both output streams of the command on unchanged and exits with its exit code.
4. Ends the command with its process tree, and itself, once `AUTOPILOT_LIMIT_SECONDS` have passed since the entrypoint started, the download included. The step counts its own limit from `run-task`, so it ends first; the container's limit is the guard for a step that is gone.

It prints nothing of its own while all goes well, and never the URL. When it fails itself, it writes one line `autopilot-entrypoint: <reason>` to stderr and exits with one of these codes, also when stderr does not take the line:

| Code | The entrypoint failed because |
| --- | --- |
| 120 | the archive could not be downloaded; the line names the HTTP status or the network error |
| 121 | the archive could not be unpacked |
| 122 | `AUTOPILOT_CHECK_FOLDER` is not a folder of the archive |
| 123 | a step of `remote.before` ended with a code other than 0 or could not be started, so the check never ran |
| 124 | the limit was reached |
| 125 | the container was started without a command, a URL or a limit above 0, the temp folder of a check with `ownTemp` could not be made, or the entrypoint met an error it does not know |
| 127 | the command was not found or could not be started |

A command that the signal n ended gives 128+n with no line (137 is SIGKILL, which is also what a container out of memory gives). The step tells whose a code is from the log of the task:

- 120, 121, 122, 123 and 125 are `refused` (`exitCode` `null`, `reason` the entrypoint's own line with its prefix, masked, at most 300 characters) when the last non-empty message of the log starts with `autopilot-entrypoint: ` (a CR at its end is trimmed). The gate then goes on as for every other `refused`; in `cloud` the sentence it answers gives the line without the prefix. All of them happen before the command starts, 123 after the output of the steps, so the line is always the last message: a line in the middle of the log, or one followed by more output, is the command's.
- 124 and 127 are `fail` with their code, also with the line in the log, and so is every code of the command's own, 128+n and 137 included. The one exception is `run cloud`: there 127 with the line as the last message is no verdict, since the image lacks the program.
- When the container stopped with 120, 121, 122, 123 or 125 and the log does not show the line, the log is read again up to twice more, after waits of 5 and 10 seconds. A log that was read and still ends with something else is the command's: `fail` with its code, and the log of the run notes `(the code <n> is taken as the command's: the log holds no autopilot-entrypoint: line)`. A log that is still empty or could not be read (the log of the run marks them with `(the log of the task is empty)` or `(the log of the task could not be read: ...)`) says nothing of whose the code is, so the answer is `refused` with the reason `the container ended with <n> and its log could not be read`; a wrong `refused` costs one more run, a wrong `fail` would make a gate red on code that never ran.

A known limit: a command that prints exactly such a line last and exits with 120, 121, 122, 123 or 125 is taken as the entrypoint's, which costs one more run and never a wrong verdict.

Known limit: in `run cloud` a program that is there but cannot run (EACCES, such as a script added to git without its executable bit) also ends with 127 and the entrypoint's line, and reads `the image could not start "<program>"`.

The archive holds the committed files of one commit, or for `run cloud` the files of the worktree but those git ignores and those an entry of `secretFiles` names or, as a pattern, matches, in any letter case, staged, committed or on disk, and nothing else: no `.git` folder, no submodule and no Git LFS content, and no file the project ignores. A check that asks git about the project (its files, its history, its branch, its root) therefore fails in the container, while one that makes repositories of its own works; one that only needs the sha of its commit reads `AUTOPILOT_COMMIT`. An image that needs more brings it itself, or a step of `remote.before` brings it for every run.

### The outputs of a run

`run cloud --out` (see A run in the cloud in [resources.md](resources.md)) brings files back through the log of the task, so it needs no other image and nothing more in the account. The step wraps the command, outside the wrappers of `remote.before` and `ownTemp`, as `node --input-type=module -e <wrappers/outputs.mjs> -- <the paths as JSON> <command>`:

- The overrides carry `AUTOPILOT_OUTPUT_MARK`, 32 random hex characters of this run. The wrapper takes it out of the environment of the command, runs the command and ends with its exit code.
- After an exit of 0, and only then, it prints a line end and the line `autopilot-output-<mark>:start`, so a last line of the command with no line end never runs into a marked one, and then each output as lines of 4096 base64 characters, `autopilot-output-<mark>:<n>:data:<base64>`, and ends it with `autopilot-output-<mark>:<n>:end:<size>:<sha256>`, or prints `autopilot-output-<mark>:<n>:fault:<kind>` for one that is missing, no file, too large, past the total or unreadable. `<n>` is the place of the output in the list: the log never names a path, so nothing the command prints can choose where a file goes.
- The step takes the marked lines out of the log before it hides the names of the account, so they reach neither stdout nor the log of the run. It writes a file only when its size and sha256 are those of its end line. An output that came back cut makes the log be read again, after waits of 5 and 10 seconds.
- The folder an output goes into is resolved through every link when the file is written, not when the run starts, and has to be inside the worktree and outside its git folder. The file is written beside its place under a temporary name and renamed over it; on Linux and macOS it keeps the mode of the file it replaces.
- A file that holds a name of the cloud account is not written. The names are those hidden in the output of a run, so with a project's own complete `remote` section there are none to look for.

The wrapper and the paths count in the 8192 characters AWS takes for the overrides; a run past them starts no task and gets no verdict.

### A check with ownTemp

A check with `"ownTemp": true` gets an empty temp folder of its own in the cloud as it does on this machine, and fails on what it leaves there. The step does this with the command and not with the image, so every image of the contract does it with no rebuild: the container is started with `node --input-type=module -e <the text of own-temp.mjs> -- <the run array>`, under 2000 characters more of the 8192 AWS takes for the overrides of a task. The log still begins with `$ <command>`, the command as configured. A check without `ownTemp` is sent as configured and nobody looks at what it leaves.

The script makes the folder in the temp folder of the container, names it in `TEMP`, `TMP` and `TMPDIR`, runs the command with no shell between and its streams passed on, and looks into the folder after it:

- Nothing left: the container ends with the code of the command and the script prints nothing.
- Something left: the last line of the log is `autopilot: the command ended with 0, and left in its temp folder: leak-abc`, with the names sorted and joined by `, `, and the code is the command's own, or 1 when that was 0. The answer is `fail`.
- The folder cannot be read afterwards, as when the command removed it: `autopilot: the command ended with 0, and its temp folder could not be read (ENOENT)`, with the same code and answer.
- The folder cannot be made: `autopilot-entrypoint: the temp folder of the check could not be made (<code>)` and 125. The command was not started, so the answer is `refused`.
- The command cannot be started: the line of the entrypoint and 127.

The folder is read as soon as the command ends. What a process the command left running writes there later is not seen in the cloud, while the check on this machine waits up to two seconds for a process that still holds the output.

So the image needs `node` on its PATH. One without it ends every check with `ownTemp` with 127, a red check and never a green one that nobody looked at.

### Steps before the checks

`remote.before`, a list of commands, each an argv array with no shell between, names steps the container runs before every command it is given: before every check of the gates and of the step, and before the command of `run cloud`. A step brings what a check needs and the archive lacks, such as a script of a service that only a fetch brings:

```json
"remote": { "account": "main", "image": "autopilot/example:1", "before": [["node", "tools/fetch.mjs", "--add-project"]] }
```

- The step does it with the command and not with the image, as for `ownTemp`, so every image of the contract does it with no rebuild: the container is started with `node --input-type=module -e <the text of wrappers/before.mjs> -- <the root and the steps as JSON> <command>`, the command being the one of the check, or its `ownTemp` wrapper. The log still begins with `$ <command>`, the command as configured. With no `before`, or an empty one, the command is sent as before.
- The steps run in order in the root of the unpacked tree, whatever the check's folder, with the environment of the command, `AUTOPILOT_COMMIT` included, and their output goes into the log of the run. Then the command runs in the check's folder. All of it stays inside `AUTOPILOT_LIMIT_SECONDS`, which ends a step as it ends the command.
- A step that ends with a code other than 0 stops there: the command never runs, the last line of the log is `autopilot-entrypoint: the step "<program>" before the check ended with <n>`, or `... could not be started (<code>)` for one the image cannot start, and the container ends with 123. The answer is `refused`, no verdict, since the check never ran: in `hybrid` the check then runs on this machine, in `cloud` the gate says `The cloud gave no verdict on <check>: the step "<program>" before the check ended with <n>.` and runs nothing here, and `run cloud` answers no verdict.
- AWS takes at most 8192 characters for the overrides of a task, the command, its steps and the environment with the URL of the archive together. A run past that is refused by the step before `run-task`, and one that is past it with no URL at all before any call of AWS.
- `before` is a field of the project in both forms of the section and is refused in an entry of the machine's file (`cloud-accounts.json: <entry>.before is not a field.`). The configuration check refuses one that is not a list, and a step that is not a list of words that is not empty.
- A `before` that is not empty is part of the checks hash, since it changes what runs, so adding or changing a step does not reuse an older record of `checks N` or a green commit; with no `before`, or an empty one, the hash is the one of a kit that did not know the field.

### A test that needs the cloud's container to know more

A test that runs on this machine only because the container lacks something is not marked `local`: the commit it asserts is in `AUTOPILOT_COMMIT`, and a file or a script a fetch or a setup brings comes with a step of `remote.before`, so the test runs in the cloud and waits in no queue of this machine. `"local": true` stays for what only this machine has: its operating system, native libraries, golden images, devices.

## The image

A project runs its checks in an image of its own, with the tools they need. The kit ships one for a Node project with no dependency in `scripts/autopilot/checks/remote/image/`: a `Dockerfile` with Node 22 and git, and the entrypoint of the contract above, which imports only its own folder and the standard library of Node. Commands run in it as the user `node`, not root, git has a name and an email, and `tini` is the first process, so a process left without a parent is reaped.

An image for other tools starts from their base, adds Node 22 with `node` on the PATH, `tar` with gzip and `tini`, copies the `.mjs` files of that folder side by side and keeps the same `ENTRYPOINT`. Its Dockerfile is a file of the project, outside the kit's folder.

Build with the installed folder as the context and the project's Dockerfile named by `-f`, so that its `COPY` reads the files an update wrote and the project keeps no copy: `docker build -f <folder>/Dockerfile`, with the other flags of the command below and `scripts/autopilot/checks/remote/image` as the context. Every image built from that folder, from the kit's own Dockerfile or this way, is built again under a new tag at every update that prints `the check image's files changed`; a project that keeps copies beside its Dockerfile refreshes them from the installed ones first.

Build it and push it with a profile that may push to the repository; the profile of the step needs no such right:

```
docker build --platform linux/amd64 --provenance=false -t <account>.dkr.ecr.<region>.amazonaws.com/autopilot/<project>:<tag> scripts/autopilot/checks/remote/image
aws ecr get-login-password --region <region> --profile <profile> | docker login --username AWS --password-stdin <account>.dkr.ecr.<region>.amazonaws.com
docker push <account>.dkr.ecr.<region>.amazonaws.com/autopilot/<project>:<tag>
docker logout <account>.dkr.ecr.<region>.amazonaws.com
```

A changed image gets a new tag and the `image` field names it, so each run says which image it ran in. To try it without the cloud, serve a `tar.gz` of `git archive` on the machine and run the container with the three variables and the command as its arguments.

## The configuration

The modes and the mark `local` stand in `checks` (see the three modes above). The optional `remote` section of `autopilot.config.json` has two forms, and the field `account` tells them apart: with it the section is the short form, without it the complete one. The complete section names the account itself and is refused by the configuration check when a field other than `vcpuAtOnce` is missing, or one is not of its form or not a field:

```json
"remote": {
  "profile": "autopilot",
  "region": "us-east-1",
  "cluster": "autopilot-checks",
  "bucket": "autopilot-checks-123456789012",
  "subnets": ["subnet-0a1b2c3d4e5f60718"],
  "securityGroup": "sg-0123456789abcdef0",
  "executionRole": "arn:aws:iam::123456789012:role/autopilot-check-execution",
  "image": "123456789012.dkr.ecr.us-east-1.amazonaws.com/autopilot/example:1",
  "cpu": 4096,
  "memory": 8192,
  "vcpuAtOnce": 24
}
```

`cpu` is in ECS units (256, 512, 1024, 2048, 4096, 8192 or 16384) and `memory` in MiB, one of the sizes Fargate offers with that cpu. `executionRole` and `image` hold the account id, which is no secret and names the cloud in the queue of the machine. No field holds a key: the access key lives only in the AWS CLI profile, which the kit names and never reads.

`vcpuAtOnce` is optional: how many vCPU the cloud takes at once for the runs of this machine, at least those of one run (`cpu` / 1024). A run past that waits in order for its place instead of being refused by the cloud; without the field no run waits. Set the number that worked, not the quota: 24, for example, on an account with a quota of 32. Projects on one account each set their own, and the strictest among the runs that stand together holds. Runs another computer starts on the account are not counted.

### The short form

A public repository takes the short form; the complete section is for a private one, because a name that was committed once stays in the history. The project keeps only what it decides, and the size of a run may stay in the file of the machine:

```json
"remote": { "account": "main", "image": "autopilot/example:1" }
```

The names of the account stand in `cloud-accounts.json`, one file of the machine beside `resources-in-use.json` (in `~/.claude/`, or in the folder `AUTOPILOT_RESOURCES_DIR` names), and every project of the machine names its entry in `remote.account`. The file is JSON saved as UTF-8, with or without a byte order mark:

```json
{
  "main": {
    "profile": "autopilot",
    "region": "us-east-1",
    "cluster": "autopilot-checks",
    "bucket": "autopilot-checks-123456789012",
    "subnets": ["subnet-0a1b2c3d4e5f60718"],
    "securityGroup": "sg-0123456789abcdef0",
    "executionRole": "arn:aws:iam::123456789012:role/autopilot-check-execution",
    "vcpuAtOnce": 24,
    "cpu": 4096,
    "memory": 8192
  }
}
```

The two layers are read field by field: the file of the machine first, and the project's `autopilot.config.json` over it. A `cpu` or `memory` the project writes is the one used, and one it leaves out is the entry's. With the entry above, the section shown runs with 4096 and 8192, a project that adds `"memory": 16384` with 4096 and 16384, and one that adds `"cpu": 8192` and `"memory": 16384` with 8192 and 16384. The project's value always wins, and a value it overrides is not checked in the entry. Where a check runs (`runOn`) is never read from the file.

Make the file yourself, or tell the Lead in the chat to make it; no step and no install writes it. Call the entry a plain word such as `main`, never the number of the account: the name is in git. To check the file, run one short check by its name: a fault of the file is answered at once, with the field and no value.

- The fields of an entry have the forms of the complete section, and every one but `vcpuAtOnce`, `cpu` and `memory` is needed; a size is needed in the entry only when the project does not write it. Beside `remote.account` a project may write `cpu` and `memory` of them, and `before`, which is the project's own, and the configuration check refuses every other one; `vcpuAtOnce` is a limit of the account, so it stands in the entry only. A project that needs other values names another entry or writes the complete section.
- `image` is a repository and a tag or a digest with no registry, and one with a registry is refused. The repository and `account` are in git, so a run of exactly 12 digits, the form of an account number, is refused in both; a tag may hold one, as a date and a time do. The kit builds the registry from the account of `executionRole` and the region. A repository in another account or region takes the complete section.
- Only a run of a check in the cloud reads the file, each run anew, before it takes a place and before any call of AWS. The configuration check and every other step work without it.
- A file that is missing or broken, or an entry at fault, makes the check `refused`, which is no verdict: `hybrid` runs it on this machine and `cloud` ends the gate, each with a reason that begins with `cloud-accounts.json:`, or with `autopilot.config.json:` in the one case of a `memory` of the project that does not fit the `cpu` of the entry. The configuration check sees only what the project wrote, so a pair made of both layers that does not fit shows only at a run: `hybrid` then runs the check here and says why.
- A change or a loss of the file keeps the green records and commits: it says where a check runs, not what it checks.
- A kit that does not know the short form refuses the whole configuration and runs no step, so install the kit that knows it first and change the section in a later pull request, and put the complete section back before a return to the older kit. The sizes in the entry are the same trap: an older kit refuses an entry with a field it does not know and a configuration without the sizes, so until every project of the machine that names an entry has the new kit, keep the sizes in a second entry that only the updated projects name, and let a project drop its own sizes only after its update.

### The names of the account

With the short form every answer and log of a run, the output of the container included, is written with the names of the account hidden. With the complete section, whose names are in git, the texts stay as they are. The table stands in the order the names are hidden, the cluster and the profile in one pass, where the word that stands first takes the whole name after it:

| In the text | Shown as |
| --- | --- |
| the ARN of the execution role | `<executionRole>` |
| in an `iam` or `sts` ARN of any account, its number and the name after `user/`, `role/`, `assumed-role/`, `policy/`, `mfa/` or another kind | `<account>`, `<hidden>` |
| the cluster after `cluster`, `clusters`, `clusterName`, `task/`, `service/` or `container-instance/` | `<cluster>` |
| the profile after the word `profile` | `<profile>` |
| the bucket | `<bucket>` |
| a subnet, the security group | `<subnet>`, `<securityGroup>` |
| the number of the account | `<account>` |

- Hidden everywhere, whole or cut: the number of the account, the bucket, the subnets and the security group, and the execution role and every other IAM name wherever its ARN stands.
- Hidden only where a text names them as such, in the places of the table: the cluster and the profile, which are ordinary words, so hiding them everywhere would change most lines of a log. Anywhere else they stay readable, and so does an IAM name with no ARN before it.
- Shown: the region, `vcpuAtOnce` and the name of the entry. The last line of a log, `=> <check> ...`, holds the name of the check as the configuration has it, which is in git, and only its reason is hidden, so `ready` finds a check whose name holds the profile.

So read a log before you copy it, or a part of it, anywhere public.

To stop a task `taskLeft` names: `aws ecs stop-task --cluster <cluster> --task <task id> --profile <profile> --region <region>` with the values of the entry. Its whole ARN stands in `cloudTask` or `left` of its place in `resources.mjs list --json` until the task's limit has passed. The output of `list` names the account, so it is not copied into a pull request, an issue or a comment.

## What the owner sets up

The kit creates no AWS resource besides task definitions, uploads and tasks. The owner creates the cluster with the capacity providers `FARGATE_SPOT` (default) and `FARGATE`, the log group `/autopilot/checks`, the bucket with a lifecycle rule that expires objects after a day and aborts incomplete multipart uploads after a day (`AbortIncompleteMultipartUpload`, since a failed large copy leaves parts the expiry does not remove), the ECR repository `autopilot/<project>`, the execution role (ECR pull and `awslogs` writes, as `AmazonECSTaskExecutionRolePolicy` gives), and the AWS CLI profile of an IAM user whose policy allows exactly these actions:

- `s3:PutObject`, `s3:GetObject`, `s3:DeleteObject`, `s3:AbortMultipartUpload` on the bucket's objects;
- `ecs:DescribeTaskDefinition`, `ecs:RegisterTaskDefinition`, `ecs:RunTask`, `ecs:DescribeTasks`, `ecs:StopTask`;
- `iam:PassRole` on the execution role;
- `logs:GetLogEvents` on the log group.

This setup was checked with the AWS CLI 2.43.7.

The step uses no tags and no `ecs:ListTasks`; a task left behind is found by its `startedBy` value `autopilot-<project>`.
