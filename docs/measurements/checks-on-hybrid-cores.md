# The kit's checks on a hybrid processor

On the measured machine, `powercfg /powerthrottling disable` for `node.exe` gave a below-normal node process a core of its own again, but the measurements here do not show that it makes the kit's tests faster. Whole runs of the suite were dominated by the load of the machine. On a fixed set of 22 test files, three rounds with the three arms in changing order gave a run time for one arm that moved by a factor of two to four from round to round; in the first round the setting looked 27 % shorter than off, in the second the two were level, in the third it was slower. Normal priority was the fastest or level with the fastest arm in all three rounds. The measurements give no support to a gain from the setting and no cause for the spread was measured.

## What Windows does

The machine is a 12th Gen Intel Core i7-12650H with 16 logical processors: 6 fast cores with two threads each and 4 slow cores. The slow ones are logical processors 12 to 15; this was read from the load, not asked of the system: in every run those four sat at 96 to 100 % while the other twelve stayed mostly low.

For a process at below-normal priority Windows treats the process as background work and keeps it on the slow cores, the "efficiency" ones, as part of power throttling. The kit's checks run at below-normal priority so that the owner can work meanwhile, so a full run uses four slow cores while the fast threads stand nearly idle. That is the observed picture, and the reason for the trial.

## The setting

`powercfg /powerthrottling disable /path "C:\Program Files\nodejs\node.exe"` turns power throttling off for that one program. It needs no administrator rights, changes nothing for any other program, and leaves the priority as it is: the owner's own programs still go first. `node -p process.execPath` on this machine prints that same path, which is the one the shell starts.

- Undo: `powercfg /powerthrottling reset /path "C:\Program Files\nodejs\node.exe"`.
- Look: `powercfg /powerthrottling list` shows `Never On` under the program when the setting is on.
- In Git Bash the command goes through a script (`execFileSync`), because the shell rewrites an argument that starts with a slash.
- On battery the tests may use more power with it on. Not measured.

## One process

Measured earlier, three times each way, with a suite running beside: a below-normal node process got 4 to 9 % of a core without the setting and 98 to 99 % with it. A suite already running when the setting was switched did not change. These are the figures of the earlier trial, not repeated here.

## Whole runs of one commit

Under one exclusive place of the machine's queue, the driver ran the full suite, `node --test "kit/scripts/**/*.test.mjs"`, at below-normal priority, with the setting on, then off. The processor use per logical processor was sampled every 5 seconds from the operating system's counters.

| Run | Setting | Result |
|---|---|---|
| 1 | on | 1441 s, 2376 tests, 2368 passed, 0 failed, 8 skipped (measured) |
| 2 | off | stopped at 1689 s, not finished (measured) |

Run 2 was stopped by hand because the machine was needed. At that minute its log held 859 lines and 822 passed tests with none failed, while the whole log of run 1 holds 3184 lines; the two logs can differ in order, so this says only that run 2 was not near its end after 28 minutes, where run 1 had ended after 24. It is not a result of a finished run and no time is computed from it.

Average processor use per logical processor over run 1, in percent: 27 10 27 9 42 26 43 22 18 8 22 8 for the twelve fast threads, and 100 100 100 100 for the four slow ones. So with the setting on, the four slow cores were still full through the whole run and the fast threads took work only partly. In the last minute of run 2 the fast threads were at 0 to 20 % and the slow ones at 100 %.

What else used the processor, from samples of the top processes: Defender (`MsMpEng`) up to 3.85 cores in the middle of run 1 and 0.7 cores late in run 2; `agent_office` 0.4 to 2.5 cores; Task Manager, Chrome, `svchost`, the owner's editors. Three cloud runs started from this machine and the work of other sessions outside the queue may have run beside it. So run 1 and run 2 did not see the same load, and the pair is one pair with a noise that was not measured: the earlier whole gates ranged from 6 to 28 minutes with the setting off.

## A fixed set of test files

To get a shorter comparison, 22 test files were taken once from the 396: 8 that start processes (`heavy/lessons/common`, `process-tree/refused`, `process-tree/start`, `relay/window/host`, `resources/concurrent`, `steps/ready/queue/places`, `temp/temp`, `kit/install-update`) and 14 that mostly compute (`analyze/session-data/send/refusals`, `analyze/statistics/refusals`, `board/rewrite/api-surprises`, `checks/remote/entrypoint/reread`, `clean/guards`, `config/checks/priority`, `decisions/promotions`, `heavy/catalogue/entries`, `heavy/run/seen`, `leftovers/removal-guard`, `relay/stalled`, `run/merged`, `solo/done`, `testing/done`, all under `kit/scripts/autopilot/test/`). Three arms ran in turn inside one exclusive place: below normal with the setting on, below normal with it off, and normal priority with the setting on, which shows what the priority itself costs. Three rounds were run: the first in the order on, off, normal; the second and third, which ran in one exclusive place, in the orders off, normal, on and normal, on, off.

| Round | Arm | Seconds | Result |
|---|---|---|---|
| 1 | below normal, setting on | 66.7 | all passed (measured) |
| 1 | below normal, setting off | 91.1 | all passed (measured) |
| 1 | normal priority, setting on | 39.6 | all passed (measured) |
| 2 | below normal, setting off | 30.7 | all passed (measured) |
| 2 | normal priority, setting on | 21.1 | all passed (measured) |
| 2 | below normal, setting on | 30.6 | all passed (measured) |
| 3 | normal priority, setting on | 21.0 | all passed (measured) |
| 3 | below normal, setting on | 24.1 | all passed (measured) |
| 3 | below normal, setting off | 21.1 | all passed (measured) |

The same arm differs between rounds by far more than the arms differ within rounds 2 and 3. Below normal with the setting on took 66.7, 30.6 and 24.1 s; with it off 91.1, 30.7 and 21.1 s; normal priority 39.6, 21.1 and 21.0 s. Within round 3 the three arms lie within 3.1 s of each other, within round 2 the two below-normal arms differ by 0.1 s and normal priority is 9.6 s ahead of both. The order of the arms was different in each round, and what made the first round so much slower than the others was not measured.

The per-core use differs between the rounds as well. In round 1 the fast threads averaged 7 to 14 % over the arms, each between 0 and 34 %, and the four slow cores were at 96 to 100 %. In rounds 2 and 3 the fast threads took much more work in every arm: their average over the twelve was 32 to 51 %, each between 7 and 82 %. The slow cores stayed at 96 to 100 % with the setting off in round 2 and with normal priority in both rounds, but were at 92 to 95 % with the setting on in round 2 and at 82 to 91 % with it on and 84 to 89 % with it off in round 3. The mean of the fast threads over the three rounds was 14, 50 and 51 % at normal priority, 7, 40 and 32 % with the setting off and 10, 39 and 36 % with it on, so in rounds 2 and 3 normal priority used them most, though in every arm they were busy.

The top other processes were the same few in all rounds: `MsMpEng` 0.05 to 1.7 cores, `svchost` up to 1.5, `agent_office` 0.06 to 1.0, `WmiPrvSE` 1.9 at the start of the first arm of round 1.

## Reading it

- Does the setting help a whole run: not shown. Run 1 with it on took 1441 s, a time the machine had also shown with it off; the cut run 2 gives no time. On the set of files, on against off was 66.7 against 91.1 s in round 1, 30.6 against 30.7 s in round 2 and 24.1 against 21.1 s in round 3, so the first round's 27 % shorter does not repeat and the third is slower. The set shows no gain from the setting.
- What the below-normal priority costs: normal priority was the fastest arm in rounds 1 and 2 (39.6 and 21.1 s) and level with the fastest in round 3 (21.0 s against 21.1 s with the setting off). Against below normal with the setting on it was 1.7, 1.45 and 1.15 times as fast, so the cost is not one figure; the machine was not quiet, and Defender and the owner's programs were seen in every sample.
- The spread between rounds is larger than any gap between arms inside rounds 2 and 3, so what the set can show is limited: a difference of a few seconds between two arms is inside it. Three rounds of three arms are also too few to say what the spread is made of.
- The setting on its own does not unlock the fast cores for a whole run: the slow cores stayed full with it on. On the set of files in rounds 2 and 3 the fast threads were busy in every arm, and the slow cores were less full than at normal priority with the setting on in both rounds and with it off in round 3; no cause for this was measured. Two reasons seen earlier still stand as possible: the setting covers `node.exe` only, so `git`, `powershell` and the other children of the tests stay on the slow cores, and Defender takes cores of its own.
- Whether the priority should change is the owner's decision; this note gives only the figures.

## Other programs

A project whose checks run other programs, such as `dart.exe` or `flutter_tester.exe`, would need the same setting for each of them by its path, since the setting is per program. Not tried here: only `node.exe` was measured.

## The state left

The setting is on for `node.exe` on the measured machine. The trial driver set it back to on after each use.
