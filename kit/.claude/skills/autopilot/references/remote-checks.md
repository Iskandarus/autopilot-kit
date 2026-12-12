# Remote checks on AWS Fargate

A heavy check of a commit can run in a one-off container on AWS Fargate Spot instead of the machine's processor: the kit creates a task for the run with the cores the project names, waits for it to stop, reads its exit code and its log, and removes what it made. Runs never share a processor, so they take no place in the machine queue. This file is the contract between that step and the container image a project builds for it, and the list of what the AWS account must allow.

## The step

```
node scripts/autopilot/checks/remote/remote.mjs <check> [<commit>]
```

`<check>` is the name of a configured check as the gates name it (an area check with a label ends in ` (<label>)`), and `<commit>` is any name git resolves to a commit, `HEAD` by default. A name that several checks share (two areas that both run `pytest -q`) is `refused` with their folders named and starts nothing; a label on those areas tells them apart. The step prints one line of JSON:

```json
{"ok":true,"result":"pass","check":"pytest -q","commit":"<40 hex>","exitCode":0,"log":"<git-common-dir>/autopilot/logs/remote-pytest-q-<sha7>-<run>.log","capacity":"FARGATE_SPOT","seconds":214}
```

- `result` is `pass`, `fail`, `timedOut` or `refused`; `refused` means the check never ran to an end (it could not start, AWS refused a call, its task was still `PENDING` at the limit, or the step was stopped), is no verdict, and carries `reason`, the last line of the error, at most 300 characters.
- `exitCode` is the container's exit code, `null` on `timedOut` and `refused`; `capacity` is the provider the last task ran on, `null` when none started; `seconds` covers the whole step.
- `taskLeft` appears only when a `stop-task` failed: it names the task ARN that may still run, to be stopped by hand.
- `taskMayHaveStarted: true` and `startedBy` (the `--started-by` value) appear only on a `refused` line, when a `run-task` answer was lost twice, or lost once and then answered with a service error or no capacity, on either provider: a task may run in the cloud, and it ends itself at its limit.
- `stopped: true` appears only on a `refused` line a signal ended; a signal after the check's verdict, while its log is read or the upload removed, leaves that verdict as it is.
- The log is named for the check (its words joined by one dash), the short commit and a short unique part of the run, so two runs of one check and commit at once write two logs.
- The exit code is 0 on `pass`, 1 on every other result and 2 when `autopilot.config.json` does not load.
- The log has the shape of a local run: `$ <command>`, the container's output, then `=> <name> passed`, `failed with N`, `timed out after ...` or `refused: <reason>`.
- A remote run writes nothing into the local check history, the lessons or the run journal.

## The gates

With a `remote` section, `baseline`, `checks N` and `ready` send their heavy checks (those not marked `cheap`) to this step in the same process, the check itself and not its name, so areas may share a name there; each is one container, one after another in the order of the configuration, stopping at the first failure (`checks N` runs them all); the form check and the `cheap` checks run locally first. `baseline` sends the commit of `origin/main`; `checks N` sends `HEAD` of the task's worktree, which it refuses with uncommitted changes; `ready` sends `HEAD` of the pull request's worktree, only when that worktree is clean and its tree is the pull request head's, else it runs locally and answers `remote: {skipped: <reason>}`. The step writes into the log of the gate with the same lines a local run writes.

- `pass`, `fail` and `timedOut` are verdicts and count as a local run does, within the configured `timeoutMinutes`; the remote run writes nothing into the history and lessons that set the local limits.
- Any `refused` is no verdict: the gate runs that check locally, in a cpu place as it did before (one place for the rest of `baseline`, one for each check of `ready` and of `checks N`, none when `baseline` or `checks N` was started by `resources.mjs run cpu`, directly or through any shell between: it then runs in that place; a place taken with `join` is no such place and is released before the call), and every heavy check after it runs locally with no further cloud attempt. The gate reads `result`, never the reason.
- SIGINT, SIGTERM, SIGBREAK or SIGHUP during the heavy part of a gate that uses the cloud ends the gate whatever the running check answers, a remote one, a local one after a fallback or the wait for its place: the local run is ended with its process tree, no further check starts, nothing is handed over, no commit is recorded green or red, `checks N` writes no record, and the answer is `ok: false` with a reason that says what ran when the signal came; a signal that comes just as the last check ends does the same. Call the step again.
- The answer of the gate carries `remote: {ran: [<check>], fellBack: [{check, reason, taskMayHaveStarted?, startedBy?, taskLeft?}], left?: [{check, taskLeft?, taskMayHaveStarted?, startedBy?}]}`, and its log one line for each fallback. `left` is there only when a check that did not fall back (it passed its limit or a signal ended it) left a task that may still run: stop the task `taskLeft` names by hand, or leave it to end at its own limit. Without a `remote` section the answer has no `remote` key.
- The record of `checks N` holds a remote check as it holds a local one, with `remote: true` besides, its `exitCode` the container's and its `durationMs` the whole step, and `ready` reuses a green one for the same tree under the same checks configuration with no second run.

## What a run does

1. Reuses the latest revision of the task definition family `autopilot-<project>` (the project is the last segment of `repository`) only while it holds exactly the fields the kit registers, besides those AWS adds or fills with a default; a revision with anything more, such as a task role, an entry point, an environment, secrets or volumes added by hand, is never reused, and a new one is registered: `FARGATE`, `awsvpc`, the configured `cpu` and `memory`, the execution role, and one essential container `check` of the image whose log goes through `awslogs` to `/autopilot/checks` with the stream prefix `autopilot-<project>`, so a task's stream is `autopilot-<project>/check/<task id>`.
2. Uploads a `tar.gz` of the commit (`git archive`, so only committed files) to `s3://<bucket>/checks/autopilot-<project>/<commit>-<uuid>.tar.gz`; the key is removed at the end even when the copy failed, since an object can land before the copy reports a failure.
3. Presigns a GET URL of the upload for the run's limit and runs the task on `FARGATE_SPOT` in the configured subnets with the security group and a public IP, `--started-by autopilot-<project>` and a client token of its own. A `run-task` whose answer is lost or not JSON is asked once more with the same token, so it never starts a second task; when the answer is still lost, the run answers `refused` with a reason that says a task may have started under `--started-by autopilot-<project>`.
4. Polls `describe-tasks` every 10 seconds on its own clock until the task stops; three failed polls in a row give up and stop the task. Past the check's `timeoutMinutes` (30 by default), counted from `run-task` so an image pull counts, it stops the task once and answers `timedOut`, even when the polls after that stop fail; a task still `PENDING` at the limit never ran the check, so it is stopped too and answers `refused` (one still `PROVISIONING` then answers `timedOut`).
5. Reads the task's log stream page by page into the log.
6. A Spot task stopped by an interruption, a Spot task stopped for want of capacity, or a `run-task` that finds no Spot capacity, runs once more on `FARGATE` with a fresh URL and a limit of its own; never a third time. A quota failure stays `refused`.
7. Whatever the end, including SIGINT, SIGTERM, SIGBREAK and SIGHUP: stops every task it started that is not seen stopped (on `refused`, every task it started), removes the upload and its temp files. Each stop and the removal go on their own, so one that fails or throws never skips the rest, and a stop that fails puts its task in `taskLeft`. A signal takes effect only once the `aws` call in flight ends, which can take up to 2 minutes (20 for the upload), and a console that is closed leaves the process about ten seconds; when the process is gone before the clean-up is done, the task ends at its own limit and the upload at the bucket's expiry. A kill no handler sees (SIGKILL, or a forced end of the process tree, which is how one process ends another on some systems) cleans up nothing: the task then ends at the container's own limit and the upload at the bucket's expiry. JSON parameters go to the AWS CLI only as `file://` temp files, and the presigned URL is never printed to the JSON, the log or stderr.

## The container contract

- The task definition names one container, `check`; the step overrides its command with the check's `run` array.
- The image is the configured `image`, a full ECR URI with a tag or a digest.
- The environment holds `AUTOPILOT_ARCHIVE_URL` (a presigned GET of the `tar.gz` of the commit), `AUTOPILOT_CHECK_FOLDER` (the folder of the check's area, empty for the root) and `AUTOPILOT_LIMIT_SECONDS` (the check's limit).
- The entrypoint downloads and unpacks the archive, changes into the folder, runs the command, and exits with its exit code. It never echoes the URL, and it ends itself once `AUTOPILOT_LIMIT_SECONDS` have passed.
- The archive holds no `.git` folder, no submodule and no Git LFS content; an image that needs them brings them itself.
- Ephemeral storage is the Fargate default.

## The configuration

The optional `remote` section of `autopilot.config.json`, refused by the configuration check when a field is missing, not of its form or not a field:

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
  "memory": 8192
}
```

`cpu` is in ECS units (256, 512, 1024, 2048, 4096, 8192 or 16384) and `memory` in MiB, one of the sizes Fargate offers with that cpu. No field holds an account id or a key: the access key lives only in the AWS CLI profile, which the kit names and never reads.

## What the owner sets up

The kit creates no AWS resource besides task definitions, uploads and tasks. The owner creates the cluster with the capacity providers `FARGATE_SPOT` (default) and `FARGATE`, the log group `/autopilot/checks`, the bucket with a lifecycle rule that expires objects after a day and aborts incomplete multipart uploads after a day (`AbortIncompleteMultipartUpload`, since a failed large copy leaves parts the expiry does not remove), the ECR repository `autopilot/<project>`, the execution role (ECR pull and `awslogs` writes, as `AmazonECSTaskExecutionRolePolicy` gives), and the AWS CLI profile of an IAM user whose policy allows exactly these actions:

- `s3:PutObject`, `s3:GetObject`, `s3:DeleteObject`, `s3:AbortMultipartUpload` on the bucket's objects;
- `ecs:DescribeTaskDefinition`, `ecs:RegisterTaskDefinition`, `ecs:RunTask`, `ecs:DescribeTasks`, `ecs:StopTask`;
- `iam:PassRole` on the execution role;
- `logs:GetLogEvents` on the log group.

The step uses no tags and no `ecs:ListTasks`; a task left behind is found by its `startedBy` value `autopilot-<project>`.
