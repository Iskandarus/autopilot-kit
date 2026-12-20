# AWS Fargate

The provider `aws` of the remote checks: each run is a one-off task on AWS Fargate Spot, or on demand when Spot has no room. It is the provider of a `remote` section that names none. How a project chooses where its checks run, what its gates answer and what the container gets is in [remote-checks.md](../remote-checks.md); this file holds what is AWS alone.

## What the owner sets up

The kit creates no AWS resource besides task definitions, uploads and tasks. The owner creates the cluster with the capacity providers `FARGATE_SPOT` (default) and `FARGATE`, the log group `/autopilot/checks`, the bucket with a lifecycle rule that expires objects after a day and aborts incomplete multipart uploads after a day (`AbortIncompleteMultipartUpload`, since a failed large copy leaves parts the expiry does not remove), the ECR repository `autopilot/<project>`, the execution role (ECR pull and `awslogs` writes, as `AmazonECSTaskExecutionRolePolicy` gives), and the AWS CLI profile of an IAM user whose policy allows exactly these actions:

- `s3:PutObject`, `s3:GetObject`, `s3:DeleteObject`, `s3:AbortMultipartUpload` on the bucket's objects;
- `ecs:DescribeTaskDefinition`, `ecs:RegisterTaskDefinition`, `ecs:RunTask`, `ecs:DescribeTasks`, `ecs:StopTask`;
- `iam:PassRole` on the execution role;
- `logs:GetLogEvents` on the log group.

This setup was checked with the AWS CLI 2.43.7.

The step uses no tags and no `ecs:ListTasks`; a task left behind is found by its `startedBy` value `autopilot-<project>`.

## The complete section

The complete section names the account itself, for a private repository; a public one takes the short form (see The short form in [remote-checks.md](../remote-checks.md)), where the fields from `profile` to `executionRole` and `vcpuAtOnce` stand in the entry of `cloud-accounts.json`. It is refused by the configuration check when a field other than `vcpuAtOnce` is missing, or one is not of its form or not a field:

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

For `vcpuAtOnce` set the number that worked, not the quota: 24, for example, on an account with a quota of 32.

`provider` may be `"aws"` or left out, in the section and in the entry alike. In the short form `image` is the repository and the tag alone, and the kit builds the registry from the account of `executionRole` and the region. A repository in another account or region takes the complete section.

The place of a run in the queue of the machine is `cloud:aws/<account>/<region>`, so the projects on one account and region share one queue.

## The image

The image is a full ECR URI with a tag or a digest, or in the short form the repository `autopilot/<project>` in the registry of the account. What it holds is under The image in [remote-checks.md](../remote-checks.md). Build it and push it with a profile that may push to the repository; the profile of the step needs no such right:

```
docker build --platform linux/amd64 --provenance=false -t <account>.dkr.ecr.<region>.amazonaws.com/autopilot/<project>:<tag> scripts/autopilot/checks/remote/image
aws ecr get-login-password --region <region> --profile <profile> | docker login --username AWS --password-stdin <account>.dkr.ecr.<region>.amazonaws.com
docker push <account>.dkr.ecr.<region>.amazonaws.com/autopilot/<project>:<tag>
docker logout <account>.dkr.ecr.<region>.amazonaws.com
```

## Price and limits

Fargate bills a task from the start of its image pull to its end, rounded up to a second and at least 1 minute. For a task of 8 vCPU and 16 GB in `us-east-1`, with the unit prices read on 2026-12-12, an hour is about 0.126 USD on Spot and 0.395 USD on demand (computed); the Spot price changes over time. A run of 4 minutes is under 0.01 USD on Spot, its address, log and upload about 0.001 USD of it. Nothing is billed while no task runs but the storage of the image, 0.10 USD a month for a GB.

- A task takes about a minute more than its command: the machine, the network and the pull of the image.
- A quota of the account limits the vCPU that run at once, apart for Spot and on demand; `vcpuAtOnce` keeps the runs of this machine under it.
- The command, its wrappers, its steps and the environment fit in 8192 characters (step 1 of What a run does).
- The sizes are those Fargate offers, and the ephemeral storage of a task is the Fargate default.
- Spot may have no capacity or take a task back: the run then goes once more on demand, at the price above.

## What a run does

The part of AWS in What a run does in [remote-checks.md](../remote-checks.md), with the place of the run held from step 2 on:

1. Counts the characters of the overrides of the task: the command, its wrappers, its steps and the environment with the URL of the archive together. AWS takes at most 8192. A run past that with no URL at all is refused before its place and before any call of AWS, and one past it with the URL right before `run-task`.
2. Reuses the latest revision of the task definition family `autopilot-<project>` (the project is the last segment of `repository`) only while it holds exactly the fields the kit registers, besides those AWS adds or fills with a default; a revision with anything more, such as a task role, an entry point, an environment, secrets or volumes added by hand, is never reused, and a new one is registered: `FARGATE`, `awsvpc`, the configured `cpu` and `memory`, the execution role, and one essential container `check` of the image whose log goes through `awslogs` to `/autopilot/checks` with the stream prefix `autopilot-<project>`, so a task's stream is `autopilot-<project>/check/<task id>`.
3. Uploads a `tar.gz` of the commit (`git archive`, so only committed files), or for `run cloud` of the tree of the worktree, to `s3://<bucket>/checks/autopilot-<project>/<commit or tree>-<uuid>.tar.gz`; the key is removed at the end even when the copy failed, since an object can land before the copy reports a failure.
4. Presigns a GET URL of the upload for the run's limit and runs the task on `FARGATE_SPOT` in the configured subnets with the security group and a public IP, `--started-by autopilot-<project>` and a client token of its own. A `run-task` whose answer is lost or not JSON is asked once more with the same token, so it never starts a second task; when the answer is still lost, the run answers `refused` with a reason that says a task may have started under `--started-by autopilot-<project>`.
5. Polls `describe-tasks` every 10 seconds on its own clock until the task stops; three failed polls in a row give up and stop the task. Past the check's `timeoutMinutes` (30 by default), counted from `run-task` so an image pull counts, it stops the task once and answers `timedOut`, even when the polls after that stop fail; a task still `PENDING` at the limit never ran the check, so it is stopped too and answers `refused` (one still `PROVISIONING` then answers `timedOut`).
6. Reads the task's log stream page by page into the log; a stream that is missing or has no event leaves the line `(the log of the task is empty)` there and changes no verdict, except after a stop with 120, 121, 122, 123 or 125, where the log is read again and decides whose the code is (see The container contract in [remote-checks.md](../remote-checks.md)).
7. A Spot task stopped by an interruption, a Spot task stopped for want of capacity, or a `run-task` that finds no Spot capacity, runs once more on `FARGATE` with a fresh URL and a limit of its own; never a third time. A quota failure stays `refused`; it and a want of capacity on `FARGATE` too are told as `noRoom` (see The contract of a provider in [remote-checks.md](../remote-checks.md)).
8. Whatever the end, including SIGINT, SIGTERM, SIGBREAK and SIGHUP: stops every task it started that is not seen stopped (on `refused`, every task it started), removes the upload and its temp files. Each stop and the removal go on their own, so one that fails or throws never skips the rest, and a stop that fails puts its task in `taskLeft`, unless the task was seen stopped and the stop answered an error. A signal takes effect only once the `aws` call in flight ends, which can take up to 2 minutes (20 for the upload), and a console that is closed leaves the process about ten seconds; when the process is gone before the clean-up is done, the task ends at its own limit and the upload at the bucket's expiry. A kill no handler sees (SIGKILL, or a forced end of the process tree, which is how one process ends another on some systems) cleans up nothing: the task then ends at the container's own limit and the upload at the bucket's expiry. JSON parameters go to the AWS CLI only as `file://` temp files, and the presigned URL is never printed to the JSON, the log or stderr.

`capacity` in the answer is the capacity provider of the last task, `FARGATE_SPOT` or `FARGATE`, and `containerMs` in the history that task's time from `startedAt` to `executionStoppedAt` (else `stoppedAt`). `taskLeft` is the ARN of a task whose `stop-task` failed. `taskMayHaveStarted` is said when a `run-task` answer was lost twice, or lost once and then answered with a service error or no capacity, on either capacity provider.

## The names of the account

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
