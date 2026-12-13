# A Flutter project's full test run on Fargate Spot

The full `flutter test` of tg-resource-manager (folder `app`, `flutter test --concurrency=8 -x left-out`) ran as a remote step on Fargate Spot on 2026-12-13. On 8 vCPU and 16 GB the step took 910 s, of which 822 s were the command in the container, and one run cost 0.0323 USD all in. On 16 vCPU and 32 GB (`--concurrency=16`) the step took 682 s and one run cost 0.0446 USD, so the smaller size is cheaper per run and the larger one 228 s faster. Both runs ended with the same 6 failures of 6316 tests: four point to the missing `.git` or to a path in the Windows form, the causes of the clipboard test and the storage test were not traced here, and none is known to be a fault of the image. The image is 519,513,293 bytes compressed in ECR (measured), against 120,965,955 for the kit's.

A kit run of the same size costs 0.0087 USD, a Flutter run 3.7 times that: the command runs 4.2 times as long (822 against 195 s). Side by side, at the kit's present number of runs a month (815), the kit would cost about 7.1 USD and the Flutter project about 26.3 USD on 8 vCPU, see "The monthly cost".

| Measure | 8 vCPU, 16 GB | 16 vCPU, 32 GB |
|---|---|---|
| Whole step | 910 s | 682 s |
| The command in the container (`startedAt` to `executionStoppedAt`) | 822.2 s | 566.7 s |
| Tests, as the test runner counts them | 13 min 23 s | 9 min 11 s |
| Billed time of the task | 865 s | 614 s |
| One full run, all in, Spot | 0.0323 USD | 0.0446 USD |
| One full run, all in, on demand | 0.0970 USD | 0.1364 USD |
| Result | 6286 passed, 24 skipped, 6 failed | 6286 passed, 24 skipped, 6 failed |
| 200 hours of container time a month, Spot | 26.14 USD | 51.28 USD |

## What ran

- Date: 2026-12-13. Region us-east-1, cluster `autopilot-checks`, Linux x86_64, capacity `FARGATE_SPOT` for every task, none interrupted.
- Code: the commit `d118224d31894a5c32c1f8d5c6c52bdaacc69f01` of the project's `origin/main`, sent as the step sends it (`git archive` of the commit, so committed files only).
- Image: `autopilot/tg-resource-manager:1`, digest `sha256:5e4748718f5935d7c8204c43099be10717874f59ebdbba622073b5eb8700f740`, 519,513,293 bytes compressed in ECR (measured; 2.1 GB as Docker Desktop shows it). Flutter 3.44.6, Dart 3.12.2, Node 22.24, user `node`. It was built by the project's team from `ops/check-image` and pushed from the PC without a new build.
- Runs: 3 in all, a smoke run (`flutter --version`, passed) and the full check on each size. The runs called `remoteCheck`'s module `runRemote` from a driver script with a configuration made in the script, since `remote.mjs` on the command line reads the configuration of the main folder; the module and its output are the same.
- Limit: 45 minutes for each full run, none came near it.
- Memory: no run ended out of memory (both exits were 1, with the tests' own summary), but the peak memory was not measured, so whether 8 GB would do is not known.
- The PC: the run was not repeated on the PC here. The project's team measured 11 min 16 s on Docker Desktop with 16 threads and no limit, 6206 passed, 24 skipped, 6 failed, on an earlier commit; that figure is theirs and is not repeated here as measured.

Every run installs the packages again: the archive holds no `.dart_tool`, so `flutter test` runs `pub get` first (the first 67 lines of each log). Whether a native library is fetched too was not checked. The time is inside the figures above and was not split out.

## Times

The times come from the `describe-tasks` output after each run (measured). The table gives the seconds each task spent in each state (computed from those times).

| State | Smoke | Full, 8 vCPU | Full, 16 vCPU |
|---|---|---|---|
| created to pull started (waiting for the machine and the network) | 15.7 | 13.5 | 15.2 |
| image pull | 8.4 | 9.2 | 10.0 |
| pull ended to started | 11.0 | 10.4 | 11.0 |
| the command ran (startedAt to executionStoppedAt) | 0.3 | 822.2 | 566.7 |
| executionStoppedAt to stoppedAt | 25.6 | 22.9 | 26.3 |
| whole task (createdAt to stoppedAt) | 61.1 | 878.2 | 629.2 |
| whole step (its `seconds`) | 101 | 910 | 682 |

The pull of the 520 MB image took 8 to 10 s, against 2 to 4 s for the kit's 121 MB image. The step adds 32 s (8 vCPU) and 53 s (16 vCPU) to the task's time for its calls, polls and the log read (computed).

Twice the cores cut the command by 31 percent, not by half (computed: 566.7 against 822.2 s). Why it is not half was not measured.

## Cost

The cost is computed from the measured billing times and the unit prices of the kit's note on the same suite of measurements ([fargate-spot-kit-suite.md](fargate-spot-kit-suite.md)), read on 2026-12-12 and not read again; they change over time. The AWS bill itself was not read, since the profile has no right to it.

The billed time runs from the start of the image pull to the end of the task, rounded up to a second, at least 1 minute: 60 s (the smoke run, 45.3 s), 865 s (8 vCPU, 864.7 s) and 614 s (16 vCPU, 614.0 s).

The formula is `billed seconds / 3600 * (vCPU * vCPU-hour price + GB * GB-hour price)`, with 0.01288352 and 0.0014147 USD on Spot and 0.04048 and 0.004445 on demand. That gives 0.12570 USD an hour on Spot and 0.39496 on demand for 8 vCPU and 16 GB, and 0.25141 and 0.78992 for 16 vCPU and 32 GB (computed).

| Run | Billed time | Task, Spot | Address | Log | All in, Spot | All in, on demand |
|---|---|---|---|---|---|---|
| Smoke | 60 s | 0.00210 | 0.00008 | about 0 | 0.0022 | 0.0067 |
| Full, 8 vCPU | 865 s | 0.03020 | 0.00122 | 0.00083 | 0.0323 | 0.0970 |
| Full, 16 vCPU | 614 s | 0.04288 | 0.00087 | 0.00082 | 0.0446 | 0.1364 |

The address is 0.005 USD an hour for the whole task time. The log is 0.50 USD a GB taken in, counted as the kit's note counts it: the bytes of the text of the local log plus 26 bytes for each of its lines, 1,448,948 bytes and 8,045 lines for the 8 vCPU run and 1,437,210 bytes and 8,015 lines for the other (computed; the lines stand for the events). The upload of the archive is about 0.000005 USD. The three runs cost about 0.079 USD in all (computed).

The 16 vCPU size costs 0.0123 USD more a run for 251 s less billed time; to be cheaper per run it would have to cut the billed time to under half, and it cut it by 29 percent (computed).

## The monthly cost

The kit and a Flutter project side by side, on Spot, all in (computed from the figures above):

| | The kit's full suite, 8 vCPU | The Flutter project, 8 vCPU | The Flutter project, 16 vCPU |
|---|---|---|---|
| One full run | 0.0087 USD | 0.0323 USD | 0.0446 USD |
| One full run, on demand | 0.0256 USD | 0.0970 USD | 0.1364 USD |
| Full runs in 200 hours of container time | about 3,186 | about 832 | about 1,173 |
| 200 hours a month (the task and the address) | 26.14 USD | 26.14 USD | 51.28 USD |
| 815 full runs a month | 7.1 USD | 26.3 USD | 36.3 USD |
| The image in ECR, a month (by the GiB) | 0.011 USD | 0.048 USD | 0.048 USD |

- The 815 runs a month is the kit's own number: the machine's shared resources file showed 125 exclusive `cpu` places of the kit from 2026-12-07 21:55 to 2026-12-12 12:00 UTC, about 27 a day, and each stood for one full run. It was a busy spell, so an upper guess for the kit. The Flutter project's own number of full runs a month was not measured; the 815 is shown only to put the two on one scale.
- The 200 hours is the container time the kit's note priced: it costs the same for both projects at one size, since the price is by the hour. What differs is how many runs it holds: about 832 Flutter runs, against about 3,186 of the kit.
- The kit's figures are those of its note, taken on the tree of 2026-12-12: a step of 268 s and 194.6 s of tests, 0.0087 USD a run. After a later change the kit's tests took 83 to 94 s in the container and its step 165 to 200 s on the trees of 2026-12-13; those runs were not repeated here, so the kit's per-run cost today is lower than 0.0087 USD, by an amount not computed here.
- On the PC the same suite runs without any bill; the cloud buys the processor, not a faster run: 11 min 16 s on the project's 16-thread Docker Desktop, against 13 min 42 s of the command on 8 vCPU. The cloud frees the PC for as long as the run lasts.

## The failures on Linux

Both full runs failed in the same 6 tests of 4 files, with the same first lines (measured). The tests that need the PC stay there and the others are the project's to change; none was changed here. The first error lines come from the log of the 8 vCPU run.

| File | Tests | First error line | Decision |
|---|---|---|---|
| app/test/repo_rules/repo_rules_all_test.dart | TC-probe-sign-in-values-05 no text file git knows puts a sign-in value on a command line or into a build; TC-library-probe-values-05 no text file git knows puts a library value on a command line or into a build; TC-probe-sign-in-values-05 no command touches human-input in the owner's QA app | `Expected: <0>`, `Actual: <128>`, `fatal: not a git repository (or any of the parent directories): .git` | fix in the project: the archive holds the committed files and nothing else, so listing the files of the unpacked folder gives the same set as asking git; make the test do that when there is no `.git`. Until then, keep a run on the PC |
| app/test/screens/post/files/show_in_folder_test.dart | TC-windows-download-folder-05 Show in folder asks Explorer to select the downloaded file | `Expected: ['/tmp/post-downloads.../pump-drawings.zip']`, `Actual: ['\\tmp\\post-downloads...\\pump-drawings.zip']` | fix in the project: the code under a Windows platform writes the path in the Windows form and the test expects the Linux one; compare with the path in the form the code is meant to give. If that cannot be done, keep a run on the PC |
| app/test/screens/post/edit/paste/png_clipboard_test.dart | TC-post-editor-fixes-04 files and a DIB image are read as before | `type 'String' is not a subtype of type 'Uint8List' in type cast` | fix in the project: the clipboard plugin gives a String on Linux; the project's team reads this as the platform plugin, so the test should fake the channel, or skip on Linux and keep a run on the PC |
| app/test/storage/storage_all_test.dart | TC-picker-copy-cleanup-02 a path outside the picker folder stays a dotted path | `Expected: true`, `Actual: <false>` (the assertion at line 49 of `test/storage/parts/picker_discard_cases.dart`, that the file is still there after `discard`) | fix in the project: the project's team names the cause as a path compared in the Windows form; the cause was not traced here. Until it is, keep a run on the PC |

One change could answer the first row at once without touching the tests: make a repository of the unpacked files before the tests (`git init`, `git add`, one commit). It is not tried, and it hides what the project's checks may not ask in the container, so the tests are better changed.

24 tests were skipped in both runs (measured); they were not listed one by one.

## What the runs settled and what stays open

Settled:

- The kit's step runs a Flutter project's full check with no change to the kit: an image built for the container contract, the remote section and the check's folder and command are all it needs.
- A run of 9 to 15 minutes fits the step's limit and the polling, and the log of 8,000 lines was read whole.
- No task was left running: a `list-tasks` for the cluster with the status `RUNNING` answered an empty list after the last run, and the three tasks of the measurement are `STOPPED` with `EssentialContainerExited` (measured).

Open:

- The peak memory of the run, so whether the 16 GB can be cut.
- The share of the run spent in `pub get` and in compiling.
- No lack of Spot capacity was seen, as in the kit's measurement.
