# Short runs beside the kit's full suite

Short runs that go back to back beside the kit's full suite made the suite about 28 % longer at the median: 733.4 s alone and 939.4 s beside, over three pairs. The two pairs measured under like conditions gave 23 % and 30 %. No test went red in the six suites or in the 240 short runs. The figure is rough, since the suite alone took anywhere from 495.6 to 763.3 s on one commit, and the ratio of the three pairs ranges from 1.23 to 1.87.

## What ran

The runs took place on 2026-12-13, from about 00:02 to 01:23 local time; the UTC start of each run is in the raw figures. The commit was ca16e231e4ab6894dc925aabd7b35d56a166893d. The machine is a 12th Gen Intel Core i7-12650H with 16 logical processors and 64 GB of memory, running Windows 11 Home and Node v24.13.1.

The suite ran as `node --test "kit/scripts/**/*.test.mjs"` at below-normal priority, inside one exclusive cpu place of the machine's queue. The short run was `resources.mjs run cpu --short -- node --test kit/scripts/autopilot/test/resources/concurrent.test.mjs` at normal priority, started again as soon as the last one ended. All runs took place inside that one exclusive place, while the new command worked on a queue folder of its own, set by `AUTOPILOT_RESOURCES_DIR`.

## Result by pair

| Pair | Suite alone, s | Suite beside short runs, s | Ratio | Short runs | Short run median, s |
|---|---|---|---|---|---|
| 1 | 763.3 | 939.4 | 1.23 | 77 | 11.8 |
| 2 | 495.6 | 927.8 | 1.87 | 79 | 11.4 |
| 3 | 733.4 | 955.2 | 1.30 | 84 | 11.3 |
| Median | 733.4 | 939.4 | 1.28 | 240 in all | 11.4 |

Each suite ran 2320 tests: 2312 passed, 0 failed and 8 were skipped. Every run exited with 0. No short run failed.

## How to read it

The first two pairs disagreed by more than a fifth (1.23 and 1.87), so a third pair was run, and its ratio of 1.30 is close to the first. The owner's archiver Bandizip, at idle priority, started at 00:44:23 local time, about 4.5 minutes into beside-2, and ran on through the whole third pair. So pair 1 had no archiver in either run, pair 3 had it in both, and pair 2 had it only in the run beside short runs, which is the one known reason for its ratio of 1.87; the two pairs under like conditions give 1.23 and 1.30. The suite alone swung by about 270 s on the same commit, with Defender (MsMpEng) and agent_office among the largest programs in every sample, and once the WSL virtual machine (vmmemWSL, 2.65 cores one minute into the run) in the first alone run. The suite beside the short runs held between 927.8 and 955.2 s.

The figure is an upper end. The short runs had no pause between them, the short run was at normal priority against a suite at below-normal, and the file they ran starts many processes. The busy share of the processor in the first 8 s sample before each run was 17 % to 53 %, and the busy share over each whole run was 62 %, 66 %, 63 %, 52 %, 34 % and 50 % for alone-1, beside-1, alone-2, beside-2, alone-3 and beside-3.

## What it means for a usual day

These figures are computed here from the sums of the short runs of those days, not measured in the runs above. From 2026-12-08 to 2026-12-12 the runs under 3 minutes of agent-office, tg-resource-manager and the kit took 83 + 71 + 6 = 160 minutes in all, and they waited 2143 + 1795 + 53 = 3991 minutes. If all of them had run beside a heavy run at the 28 % of the median, the heavy runs would have been about 45 minutes longer in all over those days (160 x 0.28).

## The try that is not counted

An earlier try on commit 80dbf7796e06133a032eef1aaf2d0607c04e5e9a ended after its first run alone. That run took 2707.9 s on a slowed machine, with 2 tests red: TC-kit-check-image-01, which runs the command in the unpacked archive with no folder and gets no URL, and TC-kit-check-image-03, whose tar.gz is cut half-way, so the command never starts. Both files passed alone afterwards, in 5.5 s, and in all six runs above. The cause of the slow machine was not found, and the try is in no median and in no figure of this note.

## A limit of short places

Not every single test file fits within 3 minutes. Beside the other suite, `resources/machine/install.test.mjs` took 108.9 s and `clean/ledger/guard.test.mjs` took 179.9 s, which is right at the limit. The times come from the queue's history of the short runs, not from the six runs above.
