# The agent-office full test run on Fargate Spot

The full `flutter test --exclude-tags windows` of agent-office (the Flutter app of the owner's office, built for Windows only) ran 67 times as a remote step on Fargate Spot, 8 vCPU and 16 GB, from 2026-12-14 08:51 to 2026-12-16 20:25 UTC, on the image the project's own team built. The step took a median of 672 s (quartiles 642 and 800 s, range 579 to 1204 s), of which Flutter's own count of the tests is a median of 550 s over about 6,700 tests. One run costs 0.0255 USD all in on average (median 0.0234) and the image is 519,511,755 bytes compressed in ECR. No run was made for this note: they are the runs the project's own gates made, read from the machine's history and from the logs of the gates.

At the project's own rate of 27 runs a day, about 810 runs a month would cost about 20.7 USD on Spot, against about 7.1 USD for the kit and 26.0 USD for tg-resource-manager at the kit's 815 runs, see "The monthly cost". With the measured time in place of the kit's, a median ticket of 124 minutes gains 21 to 29 minutes, see "What a median ticket gains"; the kit's own estimate was up to 74 minutes.

| Measure | Value |
|---|---|
| Runs read | 67 of the full test (and 65 of `flutter analyze`, read only for the ticket) |
| Step, `seconds` (median, quartiles, range) | 672 s, 642 to 800 s, 579 to 1204 s |
| Tests, as Flutter counts them (median and range, 51 green logs) | 550 s, 470 to 802 s |
| Tests in a green run (median) | 6,682, from 5,973 to 7,152, none skipped |
| Red runs | 11 of 67 (16 percent) |
| One full run, all in, Spot | mean 0.0255 USD, median 0.0234 |
| One full run, all in, on demand | mean 0.0770 USD |
| Image in ECR | 519,511,755 bytes compressed |
| Monthly, own rate (810 runs), Spot | about 20.7 USD |

## What ran

- Where the figures come from: `resources.mjs history --all --project agent-office --json` of this computer, the 67 cloud places whose `what` ends in `flutter test` (outcome measured), and the 61 logs of the gates in the project's `.git/autopilot/logs/` that hold a `flutter test` section (51 of them green full runs). The history holds no run of the project after 2026-12-16 20:25 UTC in the files read on 2026-12-20, so the sample is two and a half days, 2.48 (computed).
- Outcome: 56 done, 11 failed, and one more place the history marks `stale` (2415 s, a place the machine dropped) that is left out of every figure. The 11 are the test runs of branches under work, see "The failures on Linux".
- Command: `flutter test --exclude-tags windows` in the folder of the app (the root of the repository), size 8 vCPU and 16 GB (`cpu` 8192, `memory` 16384), set by the project's `remote` section. The history records 8 vCPU for every place; the capacity provider is not recorded in it, so that every task ran on `FARGATE_SPOT` is the setting of the kit's step, not read from a record here.
- Image: `autopilot/agent-office:1`, 519,511,755 bytes compressed (measured with `aws ecr describe-images`, read only, pushed 2026-12-14 08:49 UTC; the project's own page gives 2.1 GB as Docker Desktop shows it). Node 22 on Debian trixie-slim, git, `tini`, the Flutter 3.44.6 SDK cloned at its tag with its universal engine artifacts, user `node`, the kit's four entrypoint files copied unchanged. The tg-resource-manager image is 519,513,293 bytes and the kit's 120,965,955 (their notes).
- Code: a `git archive` of the commit, so committed files only and no `.git`; every run installs the packages again through the `pub get` inside `flutter test`, and that time is inside the figures.
- What does not run in the cloud: the 10 tests tagged `windows` (7 files, listed in the project's `docs/ops/remote-checks.md`) run on this computer in the gate's own check `flutter test windows`, 22 to 24 s in a short place (their figures). The checks marked `cheap` (form, `pub get`, `dart format`, the Node tests) stay here as well; `flutter analyze` goes to the cloud as its own place.
- The PC for comparison: a full `flutter test` of one ticket's branch on Windows, in an exclusive place on 2026-12-14, took 604 s with 6290 passed and none skipped (history, measured); the cloud runs of the same ticket took 588 s and 766 s. Before the cloud, 30 exclusive places of a full run are in the history from 2026-12-09 to 2026-12-12, see "What a median ticket gains".

## Times

| Measure | Seconds |
|---|---|
| Step, 67 runs: minimum | 579 |
| Step, first quartile | 642 |
| Step, median | 672 |
| Step, third quartile | 800 |
| Step, 90th percentile | 929 |
| Step, maximum | 1204 |
| Step, median of the 56 green runs | 674 |
| Step, median of the 11 red runs | 656 |
| Flutter's own count of the tests, median of 51 green logs | 550 |
| Step minus tests, difference of the two medians | about 122 |

- The step is the place of the run from its admission to its end, the `seconds` the step reports, and it includes the start of the container (computed from the kit's notes: about 45 s of task time before and after the command, about 30 s of the step's own calls). The wait for a place is not in it.
- The container time of a run (`startedAt` to `executionStoppedAt`) was not read: the history holds only the step, and ECS keeps a stopped task only a short while, so the tasks were not read. The 122 s between the step and Flutter's own count is therefore the container start, the archive download and unpack, the `pub get`, the compile of the tests before the first line is counted and the step's polls, and the share of each was not measured.
- The spread has a long tail: 4 runs took more than 1000 s (1033, 1035, 1078 and 1204 s), three of them on the evening of 2026-12-14 between 20:10 and 22:26 UTC. What slowed them was not read.
- 8 of the 67 runs waited for their place in the cloud's queue, 30 to 171 s; the other 59 started at once (the history's `waitMs`).
- Against the other measured projects on the same size: the kit's suite ran 268 s as a step and tg-resource-manager's 910 s for 6316 tests. The agent-office step is 2.5 times the kit's and 0.74 of tg-resource-manager's, for a suite of about the same size as tg-resource-manager's.
- Memory: not measured in the cloud. The project's team sampled a peak of 5.9 GiB every 5 s on one plain run on Docker Desktop (their page), which is under the 16 GB; whether 8 GB would do was not tried here.

## Cost

The cost is computed from the step's seconds and the formula and unit prices of [the kit's note](fargate-spot-kit-suite.md). The AWS bill itself was not read, since the profile has no right to it.

- Billed time: the step's seconds less 45 s, rounded up to a second, at least 60 s. The 45 s is the gap between the step and the billed time in the two earlier notes (910 against 865 s, and 268 against 226 s, computed); it is an estimate, and 3 s either way changes a run by less than 0.0001 USD. The median run bills 627 s, the mean 685 s.
- Spot price: the kit's note read 0.01288352 USD a vCPU-hour and 0.0014147 a GB-hour on 2026-12-12. The file it names was read again on 2026-12-20 (Last-Modified 2026-12-20 08:37 GMT) and gives 0.01274894 and 0.00139993 for us-east-1, so 8 vCPU and 16 GB cost 0.12439 USD an hour (computed). Every Spot figure below uses the new price, the other two projects' too; the old one would put each run about 1 percent higher. The on-demand price (0.04048 and 0.004445, 0.39496 USD an hour), the address (0.005 USD an hour of task time), the log (0.50 USD a GB taken in) and the ECR storage (0.10 USD a GB-month) were not read again and are the kit's note's.
- The log of the cloud part of a run is a median of 1,728,831 bytes (the text plus 26 bytes for each of its lines, 7,636 lines, as the kit's note counts it, from the 51 green logs), about 0.00086 USD. The upload of the archive is about 0.000005 USD.

| Run | Task, Spot | Address | Log and upload | All in, Spot | All in, on demand |
|---|---|---|---|---|---|
| Median step (672 s, billed 627 s) | 0.02166 | 0.00087 | 0.00087 | 0.0234 | 0.0705 |
| Mean of the 67 runs (billed 685 s) | 0.02366 | 0.00095 | 0.00087 | 0.0255 | 0.0770 |
| Cheapest and dearest of the 67 | | | | 0.0201 and 0.0425 | |

The 67 runs cost 1.71 USD in all (computed). The 65 runs of `flutter analyze` of the same gates, a median step of 129 s (106 to 251 s), cost a median of 0.0039 USD each, 0.26 USD in all.

## The monthly cost

The three measured projects side by side, on Spot, all in, at the Spot price of 2026-12-20 (computed from each note's billed time):

| | The kit's full suite | tg-resource-manager, 8 vCPU | agent-office, 8 vCPU |
|---|---|---|---|
| One full run | 0.0087 USD | 0.0320 USD | 0.0255 USD |
| One full run, on demand | 0.0256 USD | 0.0970 USD | 0.0770 USD |
| Billed time of the run | 226 s | 865 s | 685 s (mean) |
| Runs a month used here | 815 | 815 | 810 |
| Where the runs a month come from | the machine's file, 125 places in 4.6 days, a busy spell | the kit's number, borrowed | the project's own 67 runs in 2.48 days, times 30 |
| A month, Spot | 7.1 USD | 26.0 USD | 20.7 USD |
| The same 815 runs, Spot | 7.1 USD | 26.0 USD | 20.8 USD |
| A month, on demand | 21 USD | 79 USD | 62 USD |
| The image in ECR, a month | 0.011 USD | 0.048 USD | 0.048 USD |
| 200 hours of container time, Spot, address included | 25.88 USD | 25.88 USD | 25.88 USD |

- How each was computed: runs a month times the all-in cost of a run. For the kit and tg-resource-manager the cost of a run is that of their single measured run, with only the Spot price of the task part recomputed (226 s and 865 s at 0.12439 USD an hour); for agent-office it is the mean of 67 runs. The kit's and tg-resource-manager's figures rest on one run each and the agent-office figure on 67, so the first two have no spread and the third is the better known.
- agent-office is 810 runs a month only if the three days read are typical: they are the first three days of the project's gates in the cloud, and a busy period of its work (23, 29 and 15 runs on the three days; the history ends on 2026-12-16 at 20:25 UTC). A quieter month costs proportionally less. tg-resource-manager's own number of runs was not measured, so its 26.0 USD only puts it on the kit's scale.
- On top of the test run, agent-office also sends `flutter analyze` to the cloud: 788 runs a month at the same rate would cost about 3.1 USD (computed); the other two projects' analyze runs are not in their notes and are not counted.
- 200 hours of container time cost the same for every project at one size, since the price is by the hour (0.12439 USD times 200, plus 1.00 USD for the addresses). At agent-office's median step that is about 1,070 full runs.
- The cloud buys the processor, not a faster run: on the PC an analyze and a full run took a median of 533 s of their own place before the cloud (run time only, see below), against 801 s for the two in the cloud. What it removes is the wait for the place.

## The failures on Linux

The first run of the whole suite on Linux, in the project's own page, failed 75 of 5,922 tests on Docker Desktop. Since then each one has been resolved by the project, and none is left in a green run (the later runs: 0 failed and none skipped; the project's `docs/ops/check-image.md` lists the causes):

| Cause | Tests | Decision |
|---|---|---|
| The data folder joined with the rules of the host, not of Windows | 36 | fixed in the code of the app: it is joined with the rules of Windows on every host |
| A Windows form of a path beside a Linux one | 3 | fixed in the tests: they take an absolute folder of the host |
| The launcher's lookup of a program does not find a `/tmp` path | 13 | fixed in the tests: they write their folders as Windows paths with the project's helper |
| The update code ends differently where Windows refuses to delete or move a held file | 8 | 5 keep the tag `windows` and run on this computer; 3 hold unchanged |
| A session log opened by an id in either letter case | 3 | fixed in the test rig with a link of that name; nothing changed in the app |
| The creator install through a junction | 3 | the rig links symbolically off Windows; the junction itself stays tested |
| The Windows library `kernel32.dll` | 1 | keeps the tag `windows` |
| Golden images of text, drawn on Windows | 2 | keep the tag `windows` |
| A compared settings value or a height differs | 6 | fixed in the tests |

In all 10 tests keep the tag `windows`: they need Windows itself and run on this computer in every gate (50 before the second tagging, 10 since). Skipped tests: none in any green log read (no `~` in the progress lines of 51 green runs, measured). The tests that skip in code (those read: the program lookup, the Windows terminal links and the update's foreign files) do so only when the machine refuses to make a link, which a Linux container does not.

Of the 67 runs, 11 were red. The logs of 9 of them were read:

| File | Reading of the log | Decision |
|---|---|---|
| test/tool/scratch/folder_remover_test.dart (two runs of one ticket) | `ProcessException: No such file or directory`, command `pkill -9 -f ...`: the image has no `pkill` | the cause is the image, which has no `procps`; the next run of the ticket was green, so the project changed the code or the test before the merge; add `procps` to the image only if a test needs the real call |
| test/boards/title/title_lines_test.dart (two runs), test/boards/board_states_test.dart, test/boards/update/update_boards_test.dart | a `Null check operator used on a null value`, a count of registered boards that is not the 34 expected | a fault of the branch as far as the first lines show; the next run of each ticket was green; whether Linux plays a part was not traced |
| test/stats/short_numbers_test.dart | a literal text in `lib/run/simple/simple_prompt.dart` that the repo rule refuses | a fault of the branch; the next run was green |
| test/hosting/in_place/in_place_focus_test.dart, test/projects/creator/install/install_page_test.dart, test/run/lock_refusal_test.dart | a focus assertion in the widget tree, and tests whose first lines give no cause ("Test failed. See exception logs above") | not traced here; the next run of each ticket was green |

The 2 other red runs have no log in the folder. Every ticket whose log is red has a later green log of its own, so no failure of the 9 stays open (measured from the logs). Only the first row points at the image; the others are the ordinary red runs of work in progress, which is what a gate is for.

## What a median ticket gains

The kit's study of 2026-12-12 (the issue of the image) found that waiting for the shared processor takes 46 percent of an agent-office ticket, and the estimate it gave borrowed the time of the kit's own run: up to 74 minutes less on a median ticket of 124 minutes (the same figures as [cloud-gates.md](cloud-gates.md)). The 46 percent is the study's and was not measured again here: it is 57 minutes of the 124 (computed). The measured time of the real run replaces the borrowed one as follows (computed from the history).

| | On this computer, before | In the cloud, now |
|---|---|---|
| Sample | 22 exclusive places of `analyze and full flutter test`, 2026-12-09 to 2026-12-12 | 64 pairs of an analyze place and a test place of one gate, 2026-12-14 to 2026-12-16 |
| Wait for the place, median | 910 s | 0 s (8 of 67 waited, 30 to 171 s) |
| Run of its own, median | 533 s | 129 s analyze plus 672 s test, 3 s apart (median gap) |
| Wait plus run, median | 1666 s (27.8 min) | 801 s (13.3 min) |

- One cycle of analyze and test saves 865 s, 14.4 minutes, by the medians of the wait plus run; counting the medians of the wait and of the run apart (910 + 533 s) it saves 642 s, 10.7 minutes. A cycle in the cloud runs longer than the same cycle on the PC (801 against 533 s of its own run) and the gain is the wait it removes.
- A median ticket has 2 cycles: the 29 tickets with a `flutter test` in the history ran it 1 to 6 times, the median 2 and the quartiles 1 and 2 (counting failed runs). That is 21 to 29 minutes a ticket, 17 to 23 percent of 124 minutes. The wait it removes is 2 times 910 s, 30 minutes, 53 percent of the 57 minutes of waiting. The rest of the waiting stays: builds, the Windows tests, the cheap checks and the other drives still queue on this computer.
- So the borrowed time gave up to 74 minutes and the measured one gives 21 to 29, 28 to 39 percent of that estimate. The estimate borrowed the kit's step of 268 s, and the measured cycle of analyze and test is 801 s.
- With the ticket median that the project's own history gives since (146 minutes, [cloud-gates.md](cloud-gates.md)) the share would be 14 to 20 percent.

The sample before is small, 22 places in four days of heavy use by other projects of the machine, and its `what` holds analyze with the full run, so its run time includes an analyze of about 2 minutes; 8 places of the full test alone ran a median 429 s of their own with a median wait of 798 s. The sample after was taken when the queue of the processor was lighter, since the heavy runs had gone to the cloud, so the waits of the two are not of one load. A ticket's cycles were counted by the number of gate runs (failed ones included), and the author's own full runs before a gate are not in the cloud sample at all.

## What the runs settled and what stays open

Settled:

- The kit's step runs a Flutter app built for Windows on Linux with no change to the kit: the project's image, its `remote` section and its tags were all it needed.
- A full suite of about 6,700 tests runs in 9 to 13 minutes as a step, inside the step's limit.
- The wait for the processor goes: the median wait of the cloud runs is 0 s.

Open:

- The container time of a run, the capacity of every task and any interruption of a Spot task: not recorded in the history, not read.
- The peak memory of a run in the cloud, so whether 8 GB would do.
- What made four runs take over 1000 s.
- The causes of the red runs not traced above, and whether `procps` should join the image.
- The 810 runs a month, until a quieter or a longer period of the project's gates is read.
