# The kit's full test suite on Fargate Spot

The full suite of the kit ran once as a remote step on Fargate Spot on 2026-12-12: the step took 268 s, of which 194.6 s were the tests in the container, on 8 vCPU and 16 GB. One run costs 0.0087 USD all in; 200 hours a month would cost 26.14 USD, and the kit's present use would cost at most about 7.1 USD a month. On the PC, 17 passed full runs recorded from 2026-12-10 to 2026-12-12 took 4.8 to 17.0 minutes, median 5.5. The share of tests that need Windows still runs on the PC.

The first full run ended with 11 failures; after the fixes the suite passes in the same image (2295 tests, 0 failed, 0 cancelled, 28 skipped), see "The green run".

| Measure | Value |
|---|---|
| Full suite as a step, on Fargate Spot | 268 s, of which 194.6 s the tests in the container |
| Size of the task | 8 vCPU, 16 GB |
| One full run, all in | 0.0087 USD (Spot) |
| 200 hours of container time a month | 26.14 USD (Spot) |
| The kit's present use, at most | about 7.1 USD a month (Spot) |
| Full runs on the PC, 17 passed | 4.8 to 17.0 minutes, median 5.5 |

## What ran

- Date: 2026-12-12. Region us-east-1, cluster `autopilot-checks`, platform 1.4.0, Linux x86_64.
- Commit: `2cb32773b6a890f2a8faeb453f5041197696a016`. A later commit only sets the encoding of the AWS CLI calls and adds its test.
- Size: 8192 CPU units (8 vCPU) and 16384 MiB (16 GB), 20 GB of ephemeral storage (the Fargate default, free).
- Image: `autopilot/autopilot-kit:1`, digest `sha256:957deb4444c34815b13a614418df5fea95dfc764f56cb5db636ac1511411bec5`, 120,965,955 bytes compressed in ECR (measured). Node 22.24.0, git 2.47.3, tini 0.19.0, GNU tar 1.35, Debian trixie slim.
- Archive: 933,015 bytes of `tar.gz`, 4,352,000 bytes unpacked (computed). It was built again with the step's own method, since the step removes the upload.
- Runs: 3 in all, two of `node --version` and one full suite. The runs called the step's module `remoteCheck` from a driver script, because `remote.mjs` on the command line reads the configuration of the main folder; the module, its arguments and its output are the same.
- Result of the full suite (measured): TAP summary: tests 2201, suites 5, pass 2166, fail 11, cancelled 0, skipped 24, todo 0, duration_ms 194386.888491 (3 min 14 s).

## Times

The times come from the `describe-tasks` output after each run, in UTC (measured). The table gives the seconds each task spent in each state (computed from those times).

| State | Check 1 (node --version) | Check 2 (node --version) | Full suite |
|---|---|---|---|
| created to pull started (waiting for the machine and the network) | 30.3 | 34.1 | 15.8 |
| image pull | 3.9 | 2.2 | 2.7 |
| pull ended to started | 1.6 | 1.9 | 1.9 |
| the command ran (startedAt to executionStoppedAt) | 0.2 | 0.1 | 194.6 |
| executionStoppedAt to stoppedAt | 23.0 | 23.5 | 26.2 |
| whole task (createdAt to stoppedAt) | 59.0 | 61.9 | 241.2 |
| whole step (its `seconds`) | 92 | 90 | 268 |

The overhead of a cloud run is about 47 s of task time and 27 to 33 s of the step's own calls, polls and upload (computed).

## Cost

The cost is computed from the measured billing times and the unit prices below. The AWS bill itself was not read, since the profile has no right to it.

The pricing page bills from the start of the image pull to the end of the task, rounded up to a second, at least 1 minute.

The formula is `billed seconds / 3600 * (8 * vCPU-hour price + 16 * GB-hour price)`, which gives 0.12570 USD an hour on Spot and 0.39496 USD an hour on demand (computed).

Unit prices, read on 2026-12-12:

| Price | USD | Read from |
|---|---|---|
| Fargate Spot, vCPU-hour | 0.01288352 | `https://dftu77xade0tc.cloudfront.net/fargate-spot-prices.json`, the file the Fargate pricing page loads (Last-Modified 2026-12-12 12:57:38 GMT); it changes over time |
| Fargate Spot, GB-hour | 0.0014147 | the same file |
| Fargate on demand, vCPU-hour | 0.04048 | the public price list, `AmazonECS`, us-east-1, published 2026-12-10 |
| Fargate on demand, GB-hour | 0.004445 | the same price list |
| Public IPv4 address, hour | 0.005 | the price list, `AmazonVPC` |
| CloudWatch Logs, GB taken in | 0.50 | the price list, `AmazonCloudWatch` |
| ECR storage, GB-month | 0.10 | the price list, `AmazonECR` |
| S3, 1000 PUT requests | 0.005 | the price list, `AmazonS3` |

Cost per run (computed):

| Run | Billed time | Spot | On demand |
|---|---|---|---|
| Check 1 | 60 s (the minimum) | 0.00210 | 0.00658 |
| Check 2 | 60 s (the minimum) | 0.00210 | 0.00658 |
| Full suite, 12:58:07.685 to 13:01:53.104 | 226 s | 0.00789 | 0.02479 |

Besides the task, one full run costs 0.00034 USD for the address (242 s), 0.0005 USD for 1,022,316 bytes of log (657,172 bytes of text and 26 bytes for each of 14,044 events) and 0.000005 USD for the upload (computed). All in, one full run costs 0.0087 USD on Spot and 0.0256 USD on demand (computed). The three runs of this measurement cost about 0.013 USD in all (computed).

Monthly figures (computed):

- One full run: 0.0087 USD. The image in ECR: 0.011 USD a month.
- 200 hours of container time: 25.14 USD on Spot plus 1.00 USD for the addresses, 26.14 USD in all; on demand 78.99 USD plus 1.00 USD. That is about 3,186 full runs of this size.
- The kit's present use: the machine's shared resources file shows 125 exclusive `cpu` places of this project from 2026-12-07 21:55 to 2026-12-12 12:00 UTC, 4.6 days (measured), about 27 a day. If each were one full run, 815 a month would cost about 7.1 USD on Spot and 21 USD on demand. That is a busy spell, so an upper guess rather than an average.

## What the run settled and what stays open

Settled:

- One configuration, one revision: all three runs used `task-definition/autopilot-autopilot-kit:1`, and the family's latest revision after them is 1 (measured).
- The fields AWS echoes back (`cpu`, `portMappings`, `environment`, `mountPoints`, `volumesFrom`, `systemControls`, `volumes`, `placementConstraints`) are all known to the match; `logConfiguration.secretOptions` and `versionConsistency` are not echoed. `definition.mjs` needs no change.
- The states: a task stayed in PROVISIONING for 6 to about 30 s and in PENDING for about 13 s at most (measured).

Open:

- No lack of Spot capacity was seen. All three tasks got FARGATE_SPOT at the first call and none was interrupted, so AWS's wording for no Spot capacity is still not confirmed.
- Whether a lack of Spot capacity keeps a task in PROVISIONING was not seen, so the question of a task still PROVISIONING at the limit stays open.

## The green run

The same image, the same size of task and the same capacity ran the full suite again after the fixes, and it passed.

| Measure | Value |
|---|---|
| Date | 2026-12-12 |
| Commit | `3cf91bd380f6b113b9f1052a0507e21c93674642` |
| Image | `autopilot/autopilot-kit:1`, the same tag |
| Size of the task | 8 vCPU, 16 GB |
| Capacity | FARGATE_SPOT |
| Command | `node --test "kit/scripts/**/*.test.mjs"`, nothing added |
| Result (TAP summary) | tests 2295, suites 5, pass 2267, fail 0, cancelled 0, skipped 28, todo 0, duration_ms 201845.195956 |
| Whole step | 270 s |

The three files that stopped while loading in the first run now run; part of the growth from 2201 to 2295 is new tests.

The 28 skipped: 19 need Windows, 3 need a `.git`, and 6 are live checks. The list that a test keeps true is `kit/scripts/autopilot/test/release/pc-only/pc-only-tests.md`.

## The failures on Linux

The table describes the first run; the failures in it are fixed, and the green run above passes them.

Nine of the 11 failures have one cause: the archive holds no `.git`, and the test asks git about this repository. The form rules test is the ninth: it reads the files git knows and finds none, so its first line shows a count rather than the git error. None is a fault of the image.

Three of the 11 failures are whole files that stopped while loading, so the tests in them never ran and are not in the 2201; how many they are was not counted.

| File | Test | First error line | Decision |
|---|---|---|---|
| kit/scripts/autopilot/test/release/hooks.test.mjs | TC-kit-to-autopilot-repo-03 the source tree records both hooks as executable | `fatal: not a git repository (or any of the parent directories): .git` | keep a Windows run on the PC (it reads the mode git records, which an archive does not say) |
| kit/scripts/autopilot/test/release/hooks.test.mjs | TC-kit-to-autopilot-repo-03 the installed commit-msg hook rejects a co-author trailer and accepts a plain message | `fatal: not a git repository (or any of the parent directories): .git` | fix: `releaseSource` of `test/release/support.mjs` clones this repository; without a `.git` it can make its source repository from the files |
| kit/scripts/autopilot/test/release/install-seeds.test.mjs | the whole file, while loading | `fatal: not a git repository (or any of the parent directories): .git` | fix, the same `releaseSource`, and its question whether the tag v1 exists |
| kit/scripts/autopilot/test/release/install.test.mjs | the whole file, while loading | `fatal: not a git repository (or any of the parent directories): .git` | fix, the same `releaseSource` |
| kit/scripts/autopilot/test/release/neutral/neutral-text.test.mjs | TC-kit-neutral-text-01 the files git tracks under kit/ carry no name of the project the kit came from | `fatal: not a git repository (or any of the parent directories): .git` | fix: list the files of the folder when there is no git |
| kit/scripts/autopilot/test/release/neutral/update.test.mjs | TC-kit-neutral-text-06 an update over an edited skill refuses, names the file and leaves its bytes and the lock | `fatal: not a git repository (or any of the parent directories): .git` | fix, the same `releaseSource` |
| kit/scripts/autopilot/test/release/neutral/update.test.mjs | TC-kit-neutral-text-06 an update over an unedited skill replaces it and the lock holds its new hash | `fatal: not a git repository (or any of the parent directories): .git` | fix, the same `releaseSource` |
| kit/scripts/autopilot/test/release/rule/kit-file-rule.test.mjs | the whole file, while loading | `fatal: not a git repository (or any of the parent directories): .git` | fix, the same `releaseSource` |
| kit/scripts/form/rules/form-rules.test.mjs | TC-form-rules-config-01 this repository passes with the form rules of its configuration and prints the sections of today | `Expected values to be strictly equal: 1 !== 0` (the form check lists the files git knows) | keep a run on the PC (the form check itself always runs there) |
| kit/scripts/autopilot/test/temp/gate.test.mjs | TC-temp-gate-test-steady-04 a holder alive for the whole window fails the cleanup naming the pid and the window, and is killed | `Expected values to be strictly equal: true !== false` (line 87: a killed child is a zombie until Node reaps it, so its pid still answers) | fix: wait for the child's exit before the assert |
| kit/scripts/autopilot/test/temp/orphan/executable.test.mjs | findExecutable takes a command with a backslash as a path and does not search PATH for it | `Expected values to be strictly equal: null` (line 82: a backslash is not a separator on Linux) | skip on Linux: the function finds programs the way Windows does |

One change could answer all nine at once: make a repository of the unpacked files in the image or before the suite (`git init`, `git add`, one commit). That covers the file lists, the modes and the fixtures. It is not tried, and it hides what a check of the project may not ask in the container. The tests build their source repository from the files instead.

## The skipped tests on Linux

The table describes the first run; the living list of these tests is `kit/scripts/autopilot/test/release/pc-only/pc-only-tests.md`.

No error line is given; the reason is the one the test gives.

| File | Test | Reason given | Decision |
|---|---|---|---|
| kit/scripts/autopilot/live/github/rest-reads.test.mjs | TC-rest-issue-calls-06 the REST reads of an open issue, a closed issue and the comments equal what gh issue view gives | set AUTOPILOT_LIVE_GITHUB=1 to read the real repository | nothing to do: a live check, skipped on the PC too unless asked for |
| kit/scripts/autopilot/live/github/rest-reads.test.mjs | TC-rest-pull-reads-06 the REST reads of a merged pull request, its branch list and its closing issues equal what gh pr view gives | set AUTOPILOT_LIVE_GITHUB=1 to read the real repository | nothing to do: a live check, skipped on the PC too unless asked for |
| kit/scripts/autopilot/live/idle-cut.test.mjs | TC-relay-idle-cut-02 with the ceiling at 0 a session with a 15 minute agent ends only after the agent, with the closing line | set AUTOPILOT_LIVE_CLAUDE=1 to run real claude sessions | nothing to do: a live check, skipped on the PC too unless asked for |
| kit/scripts/autopilot/live/idle-cut.test.mjs | TC-relay-idle-cut-02 control: with the ceiling at 60000 a session with a 3 minute agent is ended about a minute after the last turn, without the closing line | set AUTOPILOT_LIVE_CLAUDE=1 to run real claude sessions | nothing to do: a live check, skipped on the PC too unless asked for |
| kit/scripts/autopilot/live/window/orphan.test.mjs | TC-relay-no-orphan-session-04 a killed relay leaves no process of its session after 60 s, and one killed with its host is closed by the next start | set AUTOPILOT_LIVE_CLAUDE=1 to run a real claude session | nothing to do: a live check, skipped on the PC too unless asked for |
| kit/scripts/autopilot/live/window/relay-session.test.mjs | TC-relay-remote-control-06 a real session closes with its line and its window, its claude and its whole tree are gone within 30 s | set AUTOPILOT_LIVE_CLAUDE=1 to run a real claude session | nothing to do: a live check, skipped on the PC too unless asked for |
| kit/scripts/autopilot/test/clean/ledger/guard.test.mjs | TC-clean-leftovers-ledger-03 a gone session's entry of on Windows the share path \\localhost\c$ naming the main folder is kept with a reason by clean and clean --yes and nothing is removed | (none given; Windows paths or processes only) | keep a Windows run on the PC |
| kit/scripts/autopilot/test/clean/ledger/guard.test.mjs | TC-clean-leftovers-ledger-03 a gone session's entry of on Windows the share path \\127.0.0.1\c$ naming the main folder is kept with a reason by clean and clean --yes and nothing is removed | (none given; Windows paths or processes only) | keep a Windows run on the PC |
| kit/scripts/autopilot/test/clean/ledger/guard.test.mjs | TC-clean-leftovers-ledger-03 a gone session's entry of on Windows the share path \\?\UNC\localhost\c$ naming the main folder is kept with a reason by clean and clean --yes and nothing is removed | (none given; Windows paths or processes only) | keep a Windows run on the PC |
| kit/scripts/autopilot/test/clean/ledger/guard.test.mjs | TC-clean-leftovers-ledger-03 a gone session's entry of the main folder written with the long-path prefix is kept with a reason by clean and clean --yes and nothing is removed | (none given; Windows paths or processes only) | keep a Windows run on the PC |
| kit/scripts/autopilot/test/clean/ledger/guard.test.mjs | TC-clean-leftovers-ledger-03 a gone session's entry of on Windows a drive-letter path whose real path is the main folder on a share is kept with a reason by clean and clean --yes and nothing is removed | (none given; Windows paths or processes only) | keep a Windows run on the PC |
| kit/scripts/autopilot/test/clean/ledger/nest.test.mjs | TC-clean-leftovers-ledger-08 the share path of a staying entry of another project keeps every path that would be listed and nothing is removed | (none given; Windows paths or processes only) | keep a Windows run on the PC |
| kit/scripts/autopilot/test/clean/ledger/nest.test.mjs | TC-clean-leftovers-ledger-08 the drive-letter path of a staying entry whose real path is a share keeps every path that would be listed and nothing is removed | (none given; Windows paths or processes only) | keep a Windows run on the PC |
| kit/scripts/autopilot/test/process-tree/arguments.test.mjs | TC-spawn-without-shell-04 a cmd shim in a folder with a space gets every argument unchanged | cmd and DEP0190 concern Windows only; TC-spawn-without-shell-01 and 02 stand in elsewhere | keep a Windows run on the PC |
| kit/scripts/autopilot/test/process-tree/arguments.test.mjs | a lone quote in one argument does not let a later argument run as a command through a shim that hands its arguments on | cmd and DEP0190 concern Windows only; TC-spawn-without-shell-01 and 02 stand in elsewhere | keep a Windows run on the PC |
| kit/scripts/autopilot/test/process-tree/arguments.test.mjs | TC-spawn-without-shell-05 run, runAsync and the supervisor start node under --throw-deprecation with no DEP0190 | cmd and DEP0190 concern Windows only; TC-spawn-without-shell-01 and 02 stand in elsewhere | keep a Windows run on the PC |
| kit/scripts/autopilot/test/process-tree/refused.test.mjs | TC-spawn-without-shell-03 a refused argument starts nothing through run, runAsync and the supervisor | run, runAsync and the supervisor plan for the real platform, and only Windows refuses through cmd | keep a Windows run on the PC |
| kit/scripts/autopilot/test/resources/run/launch.test.mjs | a batch file on Windows in a folder with a space gets its arguments unchanged through cmd | batch files run only on Windows | keep a Windows run on the PC |
| kit/scripts/autopilot/test/resources/run/launch.test.mjs | a batch file named without its extension is found in the working folder and run with its exit code | batch files run only on Windows | keep a Windows run on the PC |
| kit/scripts/autopilot/test/steps/ready/reuse/guards.test.mjs | TC-reuse-green-checks-01 ready reuses a record whose worktree path differs from its own only in case | only Windows paths ignore case | keep a Windows run on the PC |
| kit/scripts/autopilot/test/support/temp-root/temp-casing.test.mjs | TC-temp-casing-02 a temp folder spelled differently from the disk gives the disk spelling | case-sensitive file system | keep a Windows run on the PC |
| kit/scripts/autopilot/test/temp/gate.test.mjs | TC-load-proof-tree-tests-05 TC-machine-load-03 TC-temp-gate-test-steady-01 TC-tests-clean-temp-03 a temp folder a process still holds fails the node test check with a line in its log | only Windows refuses to remove a folder a process works in | keep a Windows run on the PC |
| kit/scripts/autopilot/test/temp/gate.test.mjs | TC-temp-gate-test-steady-04 a held folder that outlasts the window fails the cleanup naming the folder and the pid, and is killed | only Windows refuses to remove a folder a process works in | keep a Windows run on the PC |
| kit/scripts/autopilot/test/temp/orphan/held-open.test.mjs | TC-held-open-tree-01 on Windows a check that exits 0 while a detached grandchild holds its stdout passes, and the grandchild tree is ended | (none given; Windows paths or processes only) | keep a Windows run on the PC |

## What was found on the way

The step could not read the log of the full run on Windows: the AWS CLI wrote its answer in the code page of the machine and stopped at a character outside it, so the log was empty while the run's verdict was right. The fix sets `AWS_CLI_OUTPUT_ENCODING` and `AWS_CLI_FILE_ENCODING`, and the fixed step then read all 14,044 lines of the same log stream.
