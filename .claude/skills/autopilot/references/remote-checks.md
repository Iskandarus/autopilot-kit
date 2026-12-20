# Remote checks

A heavy check of a commit can run in a one-off container of a cloud instead of the machine's processor: the provider the project's `remote` section names starts a container for the run with the cores the section names, waits for its end, gives its exit code and its log, and removes what it made. The providers are AWS Fargate, described in [clouds/aws.md](clouds/aws.md), a Linux server with Docker over SSH, in [clouds/ssh.md](clouds/ssh.md), and a script of the project's own for any other cloud, in [clouds/command.md](clouds/command.md). Runs never share a processor, so none takes a place on this machine's; each takes a place of its own in the queue of the cloud, which every session of the machine sees (see Cloud places in [resources.md](resources.md)). This file says how a project chooses where its heavy checks run and how its gates answer, and is the contract of a provider and the one between the step and the container image a project builds for it. What an account needs, its sizes, its price and its limits are in the file of its provider.

## The three modes

`checks.runOn` in `autopilot.config.json` says where `baseline`, `checks N` and `ready` run the heavy checks, those not marked `cheap`. The form check and the `cheap` checks run on this machine in every mode.

| Mode | The heavy checks | A check the cloud gives no verdict on | For |
| --- | --- | --- | --- |
| `local` | all on this machine, nothing goes to the cloud | does not occur | a machine that can carry the suite, or a project with no cloud; with a `remote` section it switches the cloud off for a while and keeps the section |
| `cloud` | all in the cloud | ends the gate with the reason; no heavy check runs on this machine | a machine that must not or cannot run the suite |
| `hybrid` | those marked `"local": true` on this machine, every other one in the cloud or on this machine, where it is expected to end sooner (see Where a check goes in hybrid below) | runs on this machine, with every check after it | a project some of whose checks need this machine: its operating system, native libraries, golden images |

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
- A run on this computer past `checks.localLimitMinutes` goes to the cloud when the project has one; the gates stop by it only a check they chose to run here, and name a check marked local that passed past it as `overLocalLimit`. The rule is in The limit of a run here in [resources.md](resources.md).
- The mode rules the three gates. The step below, called by its name, runs its check in the cloud in every mode that has a `remote` section.

## The step

```
node scripts/autopilot/checks/remote/remote.mjs <check> [<commit>]
```

`<check>` is the name of a configured check as the gates name it (an area check with a label ends in ` (<label>)`), and `<commit>` is any name git resolves to a commit in the folder the command is started in, `HEAD` by default: started in a worktree, `HEAD` is the commit of that worktree, whichever copy of the script is called. The definition of the check, the log and the queue are those of the main folder. The step waits for its place in the queue of the cloud first, when the project sets how much the cloud takes at once. A name that several checks share (two areas that both run `pytest -q`) is `refused` with their folders named and starts nothing; a label on those areas tells them apart. The step prints one line of JSON:

```json
{"ok":true,"result":"pass","check":"pytest -q","commit":"<40 hex>","exitCode":0,"log":"<git-common-dir>/autopilot/logs/remote-pytest-q-<sha7>-<run>.log","capacity":"FARGATE_SPOT","seconds":214}
```

- `result` is `pass`, `fail`, `timedOut` or `refused`; `refused` means the check never ran to an end (it could not start, the cloud refused a call, its container had not started by the limit, the container could not run it and said so, the step was stopped, or its waiting place was given up), is no verdict, and carries `reason`, the last line of the error, at most 300 characters.
- `exitCode` is the container's exit code, `null` on `timedOut` and `refused`; `capacity` is what the last container ran on as its provider names it (`FARGATE_SPOT` or `FARGATE` on AWS, `ssh` on a server, `command` for a script), `null` when none started; `seconds` covers the whole step but the wait for its place.
- `taskLeft` appears only when the provider could not end a container it had started: it names what may still run, the ARN of the task on AWS and the container on a server, to be stopped by hand (see The names of the account in [clouds/aws.md](clouds/aws.md) and What a run does in [clouds/ssh.md](clouds/ssh.md)). When the clean-up itself broke on a run with no exit code, it names every container the run had started.
- `taskMayHaveStarted: true` and `startedBy` (`autopilot-<project>`, on AWS the `--started-by` value) appear only on a `refused` line, when the answer to a start was lost, or the run broke between a start and the name of its container: a container may run in the cloud, and it ends itself at its limit.
- `stopped: true` appears only on a `refused` line a signal ended; a signal after the check's verdict, while its log is read or the upload removed, leaves that verdict as it is, except in a wait before the log is read again after a stop with 120, 121, 122, 123 or 125, where no verdict is known yet and the line is refused.
- `waiting: true` appears only on a `refused` line of a run that ended while it waited for its place in the cloud, so no container was started: by a signal, with `stopped: true` beside it, or because its place was given up (`resources.mjs leave` or `release`), with a reason that names the place.
- `notTested` appears only when the folder the command was started in has uncommitted changes on the commit that was tested: it names the files, and the check ran without them. Commit and run again to test them.
- The log is named for the check (its words joined by one dash), the short commit and a short unique part of the run, so two runs of one check and commit at once write two logs.
- The exit code is 0 on `pass`, 1 on every other result and 2 when `autopilot.config.json` does not load.
- The log has the shape of a local run: `$ <command>`, the container's output, then `=> <name> passed`, `failed with N`, `timed out after ...` or `refused: <reason>`.
- An agent's own command, which is no check of the configuration, goes to the cloud with `resources.mjs run cloud` (see A run in the cloud in [resources.md](resources.md)): the same run as this step, of the worktree as it stands, uncommitted and new files included, in place of a commit.
- A remote run writes its `started` and `finished` lines in the machine's history (see [resources.md](resources.md)), the finished one with `capacity` and `containerMs`, the time its last container ran, when the provider gives it; a refusal stands there as `noVerdict`. Those lines count in no limit of this computer, and the run writes nothing into the lessons or the run journal.

## The gates

In the modes `cloud` and `hybrid`, `baseline`, `checks N` and `ready` send their heavy checks, in `hybrid` those that are to go to the cloud, to this step in the same process, the check itself and not its name, so areas may share a name there; each runs in a container of its own, one after another in the order of the configuration or side by side as `checks.cloudAtOnce` below allows, and a failure ends the heavy part (`checks N` runs them all); the form check and the `cheap` checks run locally first. `baseline` sends the commit of `origin/main`; `checks N` sends `HEAD` of the task's worktree, which it refuses with uncommitted changes; `ready` sends `HEAD` of the pull request's worktree, only when that worktree is clean and its tree is the pull request head's, else in `hybrid` it runs locally and answers `remote: {skipped: <reason>}`, and in `cloud` that reason is a missing verdict. The step writes into the log of the gate with the same lines a local run writes.

`checks.cloudAtOnce`, a whole number of 1 or more beside `runOn`, says how many containers one gate may hold at once. 1, the default, keeps the order above. Above 1 only the checks the gate sends to the cloud run side by side: the gate starts its next one, in the order of the configuration, while it holds fewer containers than the setting and none of its places waits in the queue of the cloud, so it never has more than one waiting place and never goes before a place that joined before it; with no `remote.vcpuAtOnce` it takes up to its setting at once, and on a server one at a time. A check marked `local`, and in `hybrid` one chosen to run here or that the cloud gave no verdict on, runs on this machine at the same time, one at a time in the order of the configuration, so the gate holds one `cpu` place at most. A check is chosen when the gate could start one more in the cloud; one that is sooner here while the gate already runs a check here joins no queue, and is chosen again once a check of the gate has ended. Every check sent to the cloud counts as independent: the configuration has no order between checks, and each container unpacks the commit on its own. The setting is no part of the checks hash, so a change keeps the records of `checks N` and the green commits.

- **The stop rule.** `ready` and `baseline` stop the checks still running once one fails, start none after it and name the failed check as they do with 1; the log of each stopped check ends with `(<check> was stopped, as <failed> failed)`. `checks N` lets every check end and records each. A gate that ends with no record (a signal, a check the cloud gave no verdict on in `cloud`, a waiting place given up) stops every check still running, in the cloud or here, and starts none after it. In `hybrid` a check with no verdict runs here with every check not started yet, while those already running in the cloud end there and count.
- **The logs.** Each heavy check writes a log of its own beside the gate's, `<gate log>-<n>-<check>.log`, `n` being its place among the heavy checks. When the gate ends, its log holds the header, the cheap checks and then the log of each heavy check that started, in the order of the configuration and byte for byte, whatever order they ended in. The record names the gate's log for every check, so `ready` reuses a green check of the same tree as with 1, and with 1 the gate's log is the one it always was.

### Where a check goes in hybrid

Each heavy check with no mark `local` is chosen at its own turn. A mark and the modes `cloud` and `local` leave no choice: the configuration wins. The first of these that holds decides:

1. **The word of the model.** `checks N`, `baseline` and `ready` take `--here "<why>"` or `--cloud "<why>"`, for example `node scripts/autopilot/skill.mjs checks N --here "the cloud logs are late today"`. It holds for every check with a choice in that one call, and its reason stands as `why` in the run's `finished` line. Both at once, or one with no reason, refuse the step and run nothing.
2. **A refusal of the cloud** for want of capacity or quota: the check runs here for 10 minutes after it, whichever session met it, or until a later run on that cloud had a container. It is read from `noRoom` of the `finished` lines in the machine's history.
3. **The record.** A check whose median time here is at `checks.localLimitMinutes` or above goes to the cloud however long its queue is.
4. **The expected end**: the wait in each queue and the median time of the check there. When the time is not known in one of the places, both times are left out and only the starts are compared. A tie goes to the cloud.

- The medians are those of the record of kinds (see [resources.md](resources.md)): the last 5 runs of the check in each place, none older than 14 days, and in the cloud only those on the machine of the current section, so a change of the account or the provider compares with no old cloud.
- The wait is worked out from the expected ends in the queue. Without `remote.vcpuAtOnce` on AWS or with a script, no run waits for the cloud, so with no times known either the check goes there. A `cpu` place held by the parent of `checks N` or `baseline` counts as this machine being free, and the check runs in it; `ready`, which refuses to run inside one, then sends the check to the cloud.
- A check the gate chose itself to run here, in step 2 or 4, obeys the limit of a run here. Whether there is a cloud to go to is decided when the limit is reached, not at the choice: when there is, the check is ended and goes to the cloud, and when that gives no verdict it runs here to its own end; when a refusal as in step 2 stands then, or the cloud gave no verdict on another check of the gate meanwhile, the run goes on here to its own end, neither ended nor started again, and the log says `(<check> reached the limit of a run on this computer of 5 min; it runs on here to its own end, as <why>)`. A check sent here by `--here` runs to its own end.
- `remote.chosen: [{check, machine, reason}]` in the answer names for each check the machine it was sent to, this computer by its host name, and why. It is there only when there was a choice: a capacity is set, a refusal stands, a word was given, or the times are known in both places. The names of the account are hidden in it as in every text of a run.
- When the entry of the account cannot be read the check goes to the cloud and ends there with no verdict, and after any check with no verdict every later one of that gate runs here.

A file counts as changed when git would commit something else for it. A file rewritten with other line ends and the same text does not count, although `git status` lists it; an untracked, staged, deleted or edited file does. A project whose package tool rewrites generated files with LF where git checked them out with CRLF meets this on every run. The gates pass over that, but `push`, `begin --here` and `done-here` still refuse such a worktree, so the project sets the line ends of those files in the `.gitattributes` of the folder that holds them, for the generated plugin registrant files of a mobile or desktop app `generated_plugin* text eol=lf`.

When `ready` cannot send `HEAD` because of that, it writes `(nothing goes to the cloud, as the worktree has changes: <files>; every heavy check runs on this machine)` (in `cloud`, `...; checks.runOn is "cloud", so no heavy check runs)`) into its log and to standard error before its first heavy check joins a queue, naming the first five files; with no changed file it says that the tree is not the pull request head's. `checks N` sends the commit itself, so a change its quick checks made does not keep it from the cloud, but it writes `(the worktree has changes: <files>; the checks go on, but no record of this run will be written)` before its first heavy check.

- `pass`, `fail` and `timedOut` are verdicts and count as a local run does, within the configured `timeoutMinutes`; the lines of the remote run count in no local limit, and it writes no lesson.
- In `hybrid` a check marked `local` runs on this machine in a cpu place of its own (a short one when it is marked `short` too, a shared one when it is marked `shared`), and so does one chosen to run here, in an exclusive one, released before the next check starts, so with `checks.cloudAtOnce` 1 no place on the processor is held during a remote run; the checks after it still go to the cloud.
- Each remote run takes a place in the queue of the cloud, in the gate's name, and waits there when the cloud is full by `remote.vcpuAtOnce`; the wait counts neither in the check's limit nor in its duration. The place is given back when its run ends, with `checks.cloudAtOnce` 1 before the next check, here or in the cloud, asks for one, but for the place of a task that may still run.
- Any `refused` is no verdict. The gate reads `result` and `waiting`, never the reason.
- A run whose place in the cloud was given up while it waited was given up itself. The gate ends as it does when a waiting `cpu` place is given up, in `hybrid` too: `ok: false` with the same reason, `The queue gave <step> no place for <check>: the place <key> is no longer in the queue. Call <step> again.`, no task started, nothing run on this machine in its stead, and no entry in `fellBack` or `noVerdict`.
- In `cloud` a check with no verdict ends the heavy part there: no local run, no place on the processor, no later heavy check. The answer is `ok: false` with the reason `The cloud gave no verdict on <check>: <reason>. checks.runOn is "cloud", so nothing ran on this machine.` and `remote.noVerdict: {check, reason, taskMayHaveStarted?, startedBy?, taskLeft?}`; when a container may still run, the reason names it as `taskLeft` and `startedBy` do, on AWS its ARN or its `--started-by` value. `checks N` writes no record and names the checks that had failed by then, `ready` hands nothing over and `baseline` records no commit, green or red. Call the gate again once the cloud answers, or set another mode.
- In `hybrid` the gate runs a check with no verdict locally, in a cpu place (one place for the rest of `baseline`, one for each check of `ready` and of `checks N`, none when `baseline` or `checks N` was started by `resources.mjs run cpu`, directly or through any shell between: it then runs in that place; a place taken with `join` is no such place and is released before the call), and every heavy check after it runs locally with no further cloud attempt.
- SIGINT, SIGTERM, SIGBREAK or SIGHUP during the heavy part of a gate that uses the cloud ends the gate whatever the running check answers, a remote one, a local one, marked local or after a fallback, or the wait for a place, here or in the cloud: the local run is ended with its process tree, no further check starts, nothing is handed over, no commit is recorded green or red, `checks N` writes no record, and the answer is `ok: false` with a reason that says what ran when the signal came; a signal that comes just as the last check ends does the same. Call the step again.
- The answer of the gate carries `remote: {ran: [<check>], fellBack: [{check, reason, taskMayHaveStarted?, startedBy?, taskLeft?}], chosen?: [{check, machine, reason}], left?: [{check, taskLeft?, taskMayHaveStarted?, startedBy?}], noVerdict?: {check, reason, taskLeft?, taskMayHaveStarted?, startedBy?}}`, and its log one line for each fallback or missing verdict. Each list is in the order of the configuration. `left` is there only when a check that did not fall back (it passed its limit or a signal ended it) left a task that may still run: stop the task `taskLeft` names by hand, or leave it to end at its own limit. In the mode `local` the answer has no `remote` key.
- The record of `checks N` holds a remote check as it holds a local one, with `remote: true` besides, its `exitCode` the container's and its `durationMs` the whole step but the wait for its place, and `ready` reuses a green one for the same tree under the same checks configuration with no second run.

Known limit: when the machine's queue cannot give a place at all (its state file broken or its lock held too long), each cloud check of a gate goes on without a place, so up to `checks.cloudAtOnce` containers run at once whatever `remote.vcpuAtOnce` says; mend the queue and run the gate again.

Known limit: in `ready` and `baseline` a cloud check that passes in the same moment another fails is named in `remote.ran` and its log shows it passed and then stopped; nothing is recorded, and the next gate runs it again.

## What a run does

1. Asks the provider whether the run can ever start, on AWS whether its command is not too long. A fault ends the run there, with no place and nothing started.
2. Takes its place in the queue of the cloud. The limit of the check starts later, with the container, a place given up while it waits ends the run, and a queue that cannot be read is noted in the log and stops nothing.
3. The provider runs the container on a `tar.gz` of the commit (`git archive`, so only committed files), or for `run cloud` of the tree of the worktree, and ends it once the check's `timeoutMinutes` (30 by default) have passed. The steps of each provider are under What a run does in its file.
4. The output of the container goes into the log, the marked lines of the outputs taken out and the secrets hidden, and the exit code is read as the container contract below says.
5. Whatever the end, including SIGINT, SIGTERM, SIGBREAK and SIGHUP, the provider ends what it started and names what it could not, then the temp folder goes, then the place is given back, or stays marked while a container may still run. A signal takes effect once the provider answers. A kill no handler sees (SIGKILL, or a forced end of the process tree, which is how one process ends another on some systems) cleans up nothing: the container then ends at its own limit.

## The contract of a provider

A provider is the part of the kit that runs one container in one kind of cloud. `checks/remote/providers.mjs` is the registry of them by the name `remote.provider` gives, and a provider lives in a folder of its own under `checks/remote/providers/`. Everything that is the same for every cloud stays in the common part, so a new provider changes no gate and no test of another one.

The common part finds the check and the commit, packs the archive, wraps the command, takes, marks and gives back the place, writes the log, the history, the line of JSON and the seconds, hides the secrets and the names of the account, takes the outputs out of the log, watches the signals and tells whose an exit code is. The answers of the gates are the same on every provider.

`open(run)` gets what one run is made of and answers the three calls below; nothing starts before `run()`:

| Field of `run` | What it is |
| --- | --- |
| `id` | `autopilot-<project>-<12 hex>`, a name of this run for all the provider makes |
| `family`, `hash` | `autopilot-<project>`, what the runs of a project share, and the commit or the tree the archive holds |
| `remote` | the complete section, the provider's own fields included |
| `command`, `environment` | the argv of the container, already wrapped, and its variables but `AUTOPILOT_ARCHIVE_URL`, which the provider adds |
| `secretVariables` | the names the project gives in `secretVariables`, from the configuration of the project the run is for; a provider never reads the active configuration, which may be of another project or missing. The common part hides their values in every text of a run before `open`, on every provider |
| `limitMs`, `limit` | the limit of the check, which `run()` keeps itself, and its words for a reason |
| `archive()` | packs the `tar.gz` when asked and answers its path on this computer |
| `folder` | an empty temp folder of the run, removed after `end()` |
| `main()` | the main folder of the project, where no branch of a task changes a file |
| `complete(log)` | only with `--out`: whether the lines read so far hold every output whole, for a cloud whose log comes late |
| `now()`, `sleep(ms, signal)`, `signal` | the clock of the step, and the signal that ends the run and stays aborted during `end()` |
| `mask` | `hide(text)` hides a secret the provider made, such as a signed URL, in every text of the run; `clean(text)` and `cut(text)` hide and cut a text. What `open` hides is hidden in the first line of the log too, which is the command as it was given |
| `write(text)`, `output({lines, unread})` | a note into the log, and the output of a container whose run goes again |
| `starting(livesMs)`, `started(name)` | called right before each start of a container, and as soon as its name is known, which for a name the provider gives it is right after `starting()`: they mark the place in the queue, so that it outlives this process while the container may run. `livesMs` is how long from now the run may live with its clean-up, for a provider whose run may outlive the limit of the check by 10 minutes or more; with none the place is marked for the limit and 10 minutes. Both may be called again with the same name, such as after a long pull of the image: the time then counts from the later `starting` |

| Call | When | Answer |
| --- | --- | --- |
| `fault()` | before the place; it starts nothing | the reason the run can never start, or null |
| `run()` | with the place held | `{exitCode, lines, readable, reasons}`, `{timedOut: true, ranMs, lines}` or `{refused: <reason>}` |
| `end(result)` | once after `run()` was called, whatever its end, a throw and a signal included, with the result the run is answered with | a list of the names that may still run, an empty one when none |

What `run()` starts and answers:

- The container runs the configured `image` with the `cpu` and `memory` of the section, its own entrypoint, `command` as the arguments and `environment`. `AUTOPILOT_ARCHIVE_URL` is fetched with a GET over HTTP from inside the container and is good for the whole limit; a URL that is a secret goes through `mask.hide` before anything else sees it.
- `exitCode` is the code of the container as the cloud tells it, never that of a tool that started or watched it: a lost connection, a tool that failed and one that a signal ended are `refused`. So is a container that can no longer be seen.
- `lines` are the output of the container, one text for each line, both streams in the order they were written, since the entrypoint writes to stderr and its line is looked for at the very end. They may stand beside every answer; `unread` is why they could not be read to their end. `readable` says that the log was read whole and held something, without which a code of the entrypoint is no verdict. `entrypoint` is the entrypoint's own line on a failure, or null for none, from a provider whose `lines` may hold other words behind it; without the field it is looked for at the end of `lines`. `reasons` are lines on how the container ended, written into the log unless it passed.
- Any answer may carry `capacity`, a text that says what the container ran on, `containerMs`, how long it ran, and `mayHaveStarted: true` when the answer to a start was lost. A `refused` answer carries `noRoom: true` when the cloud refused for want of capacity or of a quota that the end of another run frees, such as the limit of vCPU at once on AWS: the common part writes the reason into the history, and no gate with a choice tries that cloud for 10 minutes. A provider leaves it out when it cannot tell or has no such refusal, as `command` and `ssh` always do: a script has no word for it, and a server never refuses for want of room. A `refused` without it never counts as a want of room. Every text is shown with the secrets and the names hidden, and a reason and `capacity` as their last line, at most 300 characters.
- Past `limitMs`, counted on `now()` from the start it asked for, `run()` stops the container itself and answers `timedOut`, or `refused` when the container never got to run.
- Once `signal` aborts, `run()` starts nothing more and returns as soon as it can, with `refused` unless it had already seen the container end by itself: the code of a container or a tool that the signal ended is no verdict. The common part waits for every call of the provider with no limit of its own, so each call the provider makes to its cloud has one.
- Only a whole exit code with no `refused` and no `timedOut` beside it is a `pass` or a `fail`; `timedOut` goes before a code, and `refused` before both. A `run()` that throws is `refused` with the error. When it throws after a `starting()` that no `started(name)` followed, the common part says that a container may run, unless `end()` names a container that `started(name)` did not; a provider that knows that nothing started answers `refused` instead of throwing.

What `end()` does:

- It stops every container of the run that was not seen to end, and removes all the run made, such as an upload, each on its own, so that one failure skips nothing else. It is called after a `run()` that started nothing too.
- After a signal `signal` is aborted already, so a call or a `sleep` that is given it ends at once: `end()` works without it.
- It names a container whose stop was not accepted, unless that was seen to end. What could not be removed and runs nothing is a note in the log, not a name; `write` throws when the log takes no text, so a note never stands in the way of a stop.
- An `end()` that throws, or answers anything but a list, has failed: the verdict stays as it is, and the error is in the log. When the run had no exit code, everything `started(name)` named counts as still running.

Beside `open` a provider gives what the configuration and the queue ask of it:

| Field | What it is |
| --- | --- |
| `accountKeys`, `accountFields(value, at)` | the names of its own fields, which stand in an entry of the machine's file in the short form, and their reader |
| `imageField(remote, {short})`, `fullImage(account, image)` | the reader of `image` as `{image}`, or `{}` when the provider needs none, and the image of the short form with the account's part |
| `sizes` | `isCpu(cpu)`, `isMemory(memory, cpu)`, whose `cpu` is undefined when the section leaves it to the entry, and the words `cpuProblem` and `memoryProblem` |
| `place(remote, {project, account})` | `{machine, vcpu, capacity?}`; `machine` names the queue as `cloud:<machine>` and always holds a `/`, by which the record of kinds tells a cloud from a computer |
| `hidesNames(remote)` | from the complete section, the function that hides the names of the entry in a text; asked for in the short form only |
| `proof` | optional: `true` for a provider with no word of its own on how the container ended. The common part then runs the command in `wrappers/proof.mjs`, inside the steps of `before` and outside `ownTemp`, and `environment` holds a new `AUTOPILOT_PROOF_MARK`; the provider reads the lines `autopilot-proof-<mark>:start` and `autopilot-proof-<mark>:end:<code>:<ms>` and takes them out of `lines` |
| `lostStart(startedBy)` | the words for how to find a container whose start was never answered; `startedBy` is the `family` of the run, so every container carries it, in its name or a label |

A test of a provider imports `checks/remote/providers.mjs` before any file of the provider itself: the configuration reads the registry, so a provider that is loaded first is met by it half made.

## The container contract

What the step gives the container:

- The image's entrypoint gets the check's `run` array as its arguments. For a check with `"ownTemp": true` the array is wrapped (see A check with ownTemp below), and with `remote.before` that command is wrapped once more (see Steps before the checks below). For a `run cloud` with `--out` the whole of it is wrapped last (see The outputs of a run below).
- The image is the configured `image`, with `remote.account` as the provider completes it, on AWS that repository in the registry of the account.
- `AUTOPILOT_ARCHIVE_URL` is a URL the `tar.gz` of the commit is fetched from, on AWS a presigned GET. `AUTOPILOT_CHECK_FOLDER` is the folder of the check's area, empty for the root; an absent one reads as an empty one. `AUTOPILOT_LIMIT_SECONDS` is the check's limit. `AUTOPILOT_COMMIT` is the full 40-hex sha of the commit the run tests, for `run cloud` the commit HEAD of the worktree, which the tree adds its uncommitted changes to; a `run cloud` before the first commit has none. It comes with the run, so no image is rebuilt for it, and the entrypoint passes it to the command and its steps as it is.

What the entrypoint does:

1. Downloads the archive and unpacks it into an empty folder. The download is tried up to 3 times in all, with waits of 2 and then 4 seconds on the entrypoint's own clock, and only for a failure that can pass: a network error, a body broken off, HTTP 5xx, 408 and 429. Any other HTTP status, an invalid URL, the unpacking and the folder are not tried again. The waits and the tries stay inside `AUTOPILOT_LIMIT_SECONDS`, which counts from the start, so the limit ends a wait and the exit is 124. After the last try the line is `autopilot-entrypoint: the archive could not be downloaded (<error or HTTP n> after 3 tries)` and the code 120; the count is added only when more than one try was made.
2. Runs the command in the check's folder as an argv array with no shell between: nothing expands a `*`, a `$NAME` or a quote, and a check that needs a shell names it in its `run` array. The command gets no `AUTOPILOT_ARCHIVE_URL` in its environment and nothing on its standard input.
3. Passes both output streams of the command on unchanged and exits with its exit code.
4. Ends the command with its process tree, and itself, once `AUTOPILOT_LIMIT_SECONDS` have passed since the entrypoint started, the download included. The provider counts its own limit from the start it asks for, so it ends first; the container's limit is the guard for a step that is gone.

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
- When the container stopped with 120, 121, 122, 123 or 125 and the log does not show the line, a provider whose log comes late reads it again, on AWS up to twice more, after waits of 5 and 10 seconds. A log that was read and still ends with something else is the command's: `fail` with its code, and the log of the run notes `(the code <n> is taken as the command's: the log holds no autopilot-entrypoint: line)`. A log that is still empty or could not be read (the log of the run marks them with `(the log of the task is empty)` or `(the log of the task could not be read: ...)`) says nothing of whose the code is, so the answer is `refused` with the reason `the container ended with <n> and its log could not be read`; a wrong `refused` costs one more run, a wrong `fail` would make a gate red on code that never ran.

A known limit: a command that prints exactly such a line last and exits with 120, 121, 122, 123 or 125 is taken as the entrypoint's, which costs one more run and never a wrong verdict.

Known limit: in `run cloud` a program that is there but cannot run (EACCES, such as a script added to git without its executable bit) also ends with 127 and the entrypoint's line, and reads `the image could not start "<program>"`.

The archive holds the committed files of one commit, or for `run cloud` the files of the worktree but those git ignores and those an entry of `secretFiles` names or, as a pattern, matches, in any letter case, staged, committed or on disk, and nothing else: no `.git` folder, no submodule and no Git LFS content, and no file the project ignores. A check that asks git about the project (its files, its history, its branch, its root) therefore fails in the container, while one that makes repositories of its own works; one that only needs the sha of its commit reads `AUTOPILOT_COMMIT`. An image that needs more brings it itself, or a step of `remote.before` brings it for every run.

### The outputs of a run

`run cloud --out` (see A run in the cloud in [resources.md](resources.md)) brings files back through the log of the task, so it needs no other image and nothing more in the account. The step wraps the command, outside the wrappers of `remote.before` and `ownTemp`, as `node --input-type=module -e <wrappers/outputs.mjs> -- <the paths as JSON> <command>`:

- The environment of the container holds `AUTOPILOT_OUTPUT_MARK`, 32 random hex characters of this run. The wrapper takes it out of the environment of the command, runs the command and ends with its exit code.
- After an exit of 0, and only then, it prints a line end and the line `autopilot-output-<mark>:start`, so a last line of the command with no line end never runs into a marked one, and then each output as lines of 4096 base64 characters, `autopilot-output-<mark>:<n>:data:<base64>`, and ends it with `autopilot-output-<mark>:<n>:end:<size>:<sha256>`, or prints `autopilot-output-<mark>:<n>:fault:<kind>` for one that is missing, no file, too large, past the total or unreadable. `<n>` is the place of the output in the list: the log never names a path, so nothing the command prints can choose where a file goes.
- The step takes the marked lines out of the log before it hides the names of the account, so they reach neither stdout nor the log of the run. It writes a file only when its size and sha256 are those of its end line. An output that came back cut makes a provider whose log comes late read it again.
- The folder an output goes into is resolved through every link when the file is written, not when the run starts, and has to be inside the worktree and outside its git folder. The file is written beside its place under a temporary name and renamed over it; on Linux and macOS it keeps the mode of the file it replaces.
- A file that holds a name of the cloud account is not written. The names are those hidden in the output of a run, so with a project's own complete `remote` section there are none to look for.

The wrapper and the paths make the command longer, and a cloud may take only so much: on AWS see What a run does in [clouds/aws.md](clouds/aws.md).

### A check with ownTemp

A check with `"ownTemp": true` gets an empty temp folder of its own in the cloud as it does on this machine, and fails on what it leaves there. The step does this with the command and not with the image, so every image of the contract does it with no rebuild: the container is started with `node --input-type=module -e <the text of own-temp.mjs> -- <the run array>`, under 2000 characters more. The log still begins with `$ <command>`, the command as configured. A check without `ownTemp` is sent as configured and nobody looks at what it leaves.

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
- A command that its steps make longer than the cloud takes is refused before anything starts (the number of AWS is under What a run does in [clouds/aws.md](clouds/aws.md)).
- `before` is a field of the project in both forms of the section and is refused in an entry of the machine's file (`cloud-accounts.json: <entry>.before is not a field.`). The configuration check refuses one that is not a list, and a step that is not a list of words that is not empty.
- A `before` that is not empty is part of the checks hash, since it changes what runs, so adding or changing a step does not reuse an older record of `checks N` or a green commit; with no `before`, or an empty one, the hash is the one of a kit that did not know the field.

### A test that needs the cloud's container to know more

A test that runs on this machine only because the container lacks something is not marked `local`: the commit it asserts is in `AUTOPILOT_COMMIT`, and a file or a script a fetch or a setup brings comes with a step of `remote.before`, so the test runs in the cloud and waits in no queue of this machine. `"local": true` stays for what only this machine has: its operating system, native libraries, golden images, devices.

## The image

A project runs its checks in an image of its own, with the tools they need. The kit ships one for a Node project with no dependency in `scripts/autopilot/checks/remote/image/`: a `Dockerfile` with Node 22 and git, and the entrypoint of the contract above, which imports only its own folder and the standard library of Node. Commands run in it as the user `node`, not root, git has a name and an email, and `tini` is the first process, so a process left without a parent is reaped.

An image for other tools starts from their base, adds Node 22 with `node` on the PATH, `tar` with gzip and `tini`, copies the `.mjs` files of that folder side by side and keeps the same `ENTRYPOINT`. Its Dockerfile is a file of the project, outside the kit's folder.

Build with the installed folder as the context and the project's Dockerfile named by `-f`, so that its `COPY` reads the files an update wrote and the project keeps no copy: `docker build -f <folder>/Dockerfile`, with the other flags of the provider's build command (for AWS under The image in [clouds/aws.md](clouds/aws.md)) and `scripts/autopilot/checks/remote/image` as the context. Every image built from that folder, from the kit's own Dockerfile or this way, is built again under a new tag at every update that prints `the check image's files changed`; a project that keeps copies beside its Dockerfile refreshes them from the installed ones first.

Build it and push it to the registry the provider reads, with a profile that may push to the repository; the commands for AWS are under The image in [clouds/aws.md](clouds/aws.md), and the one that builds it on a server with no registry is under The image in [clouds/ssh.md](clouds/ssh.md).

A changed image gets a new tag and the `image` field names it, so each run says which image it ran in. To try it without the cloud, serve a `tar.gz` of `git archive` on the machine and run the container with the three variables and the command as its arguments.

## The configuration

The modes and the mark `local` stand in `checks` (see the three modes above). The optional `remote` section of `autopilot.config.json` names the cloud. These fields mean the same on every provider:

| Field | What it is |
| --- | --- |
| `provider` | the provider that runs the checks: `"aws"`, meant when the field is left out, `"command"`, a script of the project's own, or `"ssh"`, a Linux server with Docker |
| `account` | the entry of the machine's file that holds the names of the account (see The short form below) |
| `image` | the image of the checks |
| `cpu`, `memory` | the size of one run: 1024 of `cpu` is one vCPU, `memory` is in MiB; which sizes there are is the provider's |
| `vcpuAtOnce` | optional: how many vCPU the cloud takes at once for the runs of this machine; left out it is no limit on AWS and one run at a time on a server |
| `before` | optional: the steps before every command (see Steps before the checks above) |

Every other field belongs to one provider and is described in its file. The section has two forms, and the field `account` tells them apart: with it the section is the short form, without it the complete one, which names the account itself (for AWS see The complete section in [clouds/aws.md](clouds/aws.md)).

- The configuration check names the field it refuses: `remote.provider must be "aws", "command" or "ssh"` for a provider the kit does not know, `remote.<field> is a field of the provider "<name>", not of "<name>"` for one of another provider, `remote.<field> is not a field` for one nobody has. It needs no file of the machine for that, since the project names the provider.
- A kit that does not know `provider` refuses the whole configuration and runs no step. So update the kit first and write the field in a later pull request, and take it out before a return to the older kit. An entry of the machine's file that names it is refused by the older kit in the same way, so write it there only once every project that names the entry has the new kit. Neither needs it on AWS.
- No field holds a key or a password: a secret lives only in the tool the provider calls, which the kit names and never reads.

`vcpuAtOnce` is at least the vCPU of one run (`cpu` / 1024). A run past it waits in order for its place instead of being refused by the cloud; without the field no run on AWS waits. Projects on one account each set their own, and the strictest among the runs that stand together holds. Runs another computer starts on the account are not counted.

### The short form

A public repository takes the short form; the complete section is for a private one, because a name that was committed once stays in the history. The project keeps only what it decides, and the size of a run may stay in the file of the machine:

```json
"remote": { "account": "main", "image": "autopilot/example:1" }
```

The names of the account stand in `cloud-accounts.json`, one file of the machine beside `resources-in-use.json` (in `~/.claude/`, or in the folder `AUTOPILOT_RESOURCES_DIR` names), and every project of the machine names its entry in `remote.account`. An entry is of one provider: it holds the fields of that provider, and it names `provider` as the section does, or neither does for AWS. The two must agree: an entry of another provider makes the check `refused` with `cloud-accounts.json: <entry>.provider is not the remote.provider of autopilot.config.json.`, before any call and with no place taken. The file is JSON saved as UTF-8, with or without a byte order mark; here with an entry of AWS:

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

- The fields of an entry have the forms of the complete section, and every one but `provider`, `vcpuAtOnce`, `cpu` and `memory` is needed; a size is needed in the entry only when the project does not write it. Beside `remote.account` a project may write `cpu` and `memory` of them, and `before`, which is the project's own, and the configuration check refuses every other one; `vcpuAtOnce` is a limit of the account, so it stands in the entry only. A project that needs other values names another entry or writes the complete section.
- `image` is a repository and a tag or a digest with no registry, and one with a registry is refused. The repository and `account` are in git, so a run of exactly 12 digits, the form of an account number, is refused in both; a tag may hold one, as a date and a time do. These two refusals of `image` are rules of AWS: the providers `command` and `ssh` take the image as it is written, with its registry, and an account number in it would stand in git. The provider completes it with the account's part, on AWS the registry of the account before it.
- Only a run of a check in the cloud reads the file, each run anew, before it takes a place and before any call of the cloud. The configuration check and every other step work without it.
- A file that is missing or broken, or an entry at fault, makes the check `refused`, which is no verdict: `hybrid` runs it on this machine and `cloud` ends the gate, each with a reason that begins with `cloud-accounts.json:`, or with `autopilot.config.json:` in the one case of a `memory` of the project that does not fit the `cpu` of the entry. The configuration check sees only what the project wrote, so a pair made of both layers that does not fit shows only at a run: `hybrid` then runs the check here and says why.
- A change or a loss of the file keeps the green records and commits: it says where a check runs, not what it checks.
- A kit that does not know the short form refuses the whole configuration and runs no step, so install the kit that knows it first and change the section in a later pull request, and put the complete section back before a return to the older kit. The sizes in the entry are the same trap: an older kit refuses an entry with a field it does not know and a configuration without the sizes, so until every project of the machine that names an entry has the new kit, keep the sizes in a second entry that only the updated projects name, and let a project drop its own sizes only after its update.

### The names of the account

With the short form every answer and log of a run, the output of the container included, is written with the names of the account hidden, each as the name of its field. With the complete section, whose names are in git, the texts stay as they are. Which names those are, and where they stay readable, is the provider's: for AWS and a server see The names of the account in [clouds/aws.md](clouds/aws.md) and [clouds/ssh.md](clouds/ssh.md), for a script How the result is decided in [clouds/command.md](clouds/command.md). Read a log before you copy it, or a part of it, anywhere public.
