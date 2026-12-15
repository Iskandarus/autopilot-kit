# The kit's gates before and after the full suite moved to the cloud

After the full suite of the kit moved to the cloud, the part of a gate that is the suite takes a median of 179 s of the 16 gates measured, against a median of 457 s on this computer in 6 tickets before. The gate of a ticket is not that much shorter, because a check of about 20 s stays on this computer and queues for the processor like every other run, and in this sample the wait behind other projects, not the run, is what takes the time. For the last green gate of a ticket the median of wait plus run fell from 793 s to 499 s, 5 minutes; counting every attempt of a ticket, including the failed ones, it fell from 3279 s to 606 s, 45 minutes. The estimate the move was decided on, up to 74 minutes less for a median ticket of 124, holds as a top figure for the worst tickets (a ticket's gates of up to 115 minutes became 26 at most), not for the median one. 0 of the 16 gates that ran after the switch fell back to this computer. A gate run costs about 0.0055 USD on Spot, 0.088 USD for the 16 in all (computed; the bill itself was not read).

The sample is small, 6 tickets before the switch and 12 after, so every median here rests on a few values. The way of counting also changed: the 6 tickets before are only those whose gates the name of their place in the queue tells from a baseline, a form that begins on one day, so the earlier gates of the kit, named by pull request, are not in the table (see Limits).

| Measure | Before (6 tickets) | After (12 tickets) |
|---|---|---|
| Run of the suite in the last green gate, median | 457 s on this computer | 22 s here plus 179 s in the cloud, 200 s together |
| Wait in the last green gate, median | 385 s | 298 s |
| Wait plus run of the last green gate, median | 793 s | 499 s |
| Wait plus run of the largest ticket, last green gate | 4303 s | 1589 s |
| Wait plus run of all gate attempts of a ticket, median | 3279 s | 606 s |
| Gate attempts that failed | 6 of 12 | 0 of 14 |
| Share of the wait spent behind another project | 52 percent | 96 percent |
| Gates that fell back to this computer | not applicable | 0 of 16 |
| Cost of one gate run, Spot | not applicable | 0.0055 USD |

## What was measured

The switch is the merge `705cf1a` ("Run the kit's own heavy checks in the cloud"), at 2026-12-13 23:34 UTC (2026-12-14 04:34 at UTC+5). Every time below is UTC. Since the switch a gate runs the form check and a check of 14 test files (`node --test (this computer only)`, 15 to 23 s) here, and the full suite (`node --test`) in the cloud in the same gate; the configuration is `checks.runOn` of `hybrid`, so a heavy check that gets no verdict may run here.

The tickets are named by their branch, since a doc names no task number. Those after the switch are the 12 whose gate ran after it and whose merge is in the events file of the run: `core/catalogue-own-lessons`, `core/held-open-test-steady`, `core/next-keeps-events`, `core/own-files-follow-kit`, `core/cloud-settings-override`, `core/short-local-check`, `core/question-outlives-session`, `core/handoff-names-questions`, `core/touched-part-measure`, `core/line-ends-and-cloud`, `core/ack-once` and `docs/planned-releases`. Those before it are the 6 whose gates took a place named `checks N: node --test` or `ready N M: node --test` in the queue, a form that begins on 2026-12-13 at 15:58 and tells a ticket from a baseline: `core/ignore-state-folder`, `core/cloud-places`, `core/cloud-names-outside-git`, `core/dotted-releases`, `ops/release-v12` and `core/kit-checks-in-cloud`.

### Before the switch, last green gate

The suite ran here, at normal priority from 2026-12-14 only; the priority of the earlier runs was not recorded in the files read. `Gates` counts the attempts of the ticket (wait plus run over all of them in the last two columns).

| Ticket | Gates | Wait | Run | Wait, all gates | Run, all gates |
|---|---|---|---|---|---|
| `core/ignore-state-folder` | 3, 2 failed | 1022 s | 491 s | 4825 s | 2053 s |
| `core/cloud-places` | 2, 1 failed | 517 s | 246 s | 1819 s | 2050 s |
| `core/kit-checks-in-cloud` | 2, 1 failed | 3913 s | 390 s | 3948 s | 2254 s |
| `core/cloud-names-outside-git` | 1 | 252 s | 570 s | 252 s | 570 s |
| `core/dotted-releases` | 3, 2 failed | 0 s | 508 s | 1102 s | 1588 s |
| `ops/release-v12` | 1 | 62 s | 422 s | 62 s | 422 s |

Two of the failed runs ended after 1805 s and 1865 s, the length of the longest a heavy check was let run; the others ended after 215 to 1193 s. The failures themselves were not classified: no log of those runs was among the files read, and no reason was recorded in them.

### After the switch, last green gate

The columns with `here` are the check of 14 files on this computer, those with `cloud` the suite in the cloud; the two follow each other, so the gate's wait and run are their sums. A ticket with two gates (`core/ack-once`, `docs/planned-releases`) shows the second, the green one that `ready` reused; the first was green too, so no gate failed.

| Ticket | Wait here | Run here | Wait cloud | Run cloud | Wait, all gates | Run, all gates |
|---|---|---|---|---|---|---|
| `core/touched-part-measure` | 1035 s | 22 s | 0 s | 178 s | 1035 s | 200 s |
| `core/next-keeps-events` | 1272 s | 26 s | 107 s | 184 s | 1379 s | 210 s |
| `core/held-open-test-steady` | 1249 s | 26 s | 0 s | 192 s | 1249 s | 218 s |
| `core/cloud-settings-override` | 6 s | 19 s | 0 s | 165 s | 6 s | 184 s |
| `core/catalogue-own-lessons` | 1232 s | 26 s | 0 s | 169 s | 1232 s | 195 s |
| `core/ack-once` | 187 s | 22 s | 0 s | 162 s | 187 s | 393 s |
| `core/short-local-check` | 312 s | 19 s | 0 s | 181 s | 312 s | 201 s |
| `core/question-outlives-session` | 7 s | 18 s | 0 s | 176 s | 7 s | 194 s |
| `core/own-files-follow-kit` | 283 s | 23 s | 0 s | 179 s | 283 s | 202 s |
| `core/handoff-names-questions` | 0 s | 25 s | 537 s | 172 s | 537 s | 197 s |
| `core/line-ends-and-cloud` | 0 s | 26 s | 0 s | 195 s | 0 s | 222 s |
| `docs/planned-releases` | 0 s | 21 s | 0 s | 186 s | 206 s | 426 s |

The last two columns count every gate of the ticket, so for the two tickets with two gates they are larger than the sum of the four columns to their left. Two baselines of `main` ran in the same period: at `705cf1a` (1912 s of wait and 27 s here, then 0 s and 189 s in the cloud) and at `94ee588` (74 s and 22 s, then 0 s and 165 s).

## How a wait was told from a run

The files are those the autopilot keeps in the main folder's `.git/autopilot/` and the machine's history of shared resources; none was changed.

- Wait and run come from the history of the machine's queue (`resources-history/2026-12.jsonl`, `project` of `autopilot-kit`). A gate takes a place for each heavy check, named after its step (`checks N: ...`, `ready N M: ...`, `baseline <sha>: ...`). The wait is the time from the event `joined` to `admitted`, the run from `admitted` to `ended` (computed). The cloud has a queue of places of its own beside the processor's, and its rows are read the same way.
- A wait is never counted as a run. The gate of `core/touched-part-measure` held its place for the local check 22 s and waited 1035 s for it; the checks record (`checks/<n>.json`) gives the check 18.7 s, so the 22 s are the run and the 17 minutes before it are the wait.
- The checks records give the length of each check: 14.9 to 23.2 s for the local one, 162 to 198 s for the suite in the cloud, equal to the cloud place to the second. The events file gives the moment each `checks` ended, and it agrees with the end of the last place of the gate within seconds. The logs of the gates carry no times, so a time comes from none of them.
- What a wait was spent behind comes from the same history: for each wait, the seconds in which another place was running on the same resource and had been let in before this one, split by the `project` of that place, with the overlaps counted once. A short place (`short`) is not counted, as it does not hold an exclusive one back; a place with no project (10 s in all) is left out of both halves.
- A place that ended `stale` or `stopped` with no admission, dropped by the queue when its session ended while it waited, is no run and is in no table: it happened for `core/cloud-names-outside-git`, `core/dotted-releases`, `core/question-outlives-session` and once for `core/cloud-places`, and each of those gates was run again, which is the row shown.

### What the waits were spent behind

Before the switch the 6 tickets waited 12,006 s in all, of which 6,240 s (52 percent) behind another project (other projects of this computer are not named here) and the rest behind this project's own other runs. A second of a wait counts as behind another project when a place of another project, not of the short kind, was running on the same resource and had been let in before this one. In this history such places never ran two at a time, so the rule that gives a second to one of several (the one that joined first, the one that joined last, the one that ends first) gives the same 6,240 s; counting the short places too, the figure is 6,173 to 6,249 s by that rule (51 to 52 percent). After it the local part and the cloud part of the 12 tickets waited 6,433 s, of which 6,146 s (96 percent) behind another project, 5,609 s of them on the processor and 537 s in the cloud, and 288 s behind this project's own runs. So the wait did not go away with the move: it left the suite and stayed with the 20-second check, which takes an exclusive place for a minute like the suite did, since a gate's own check is not a place of the short kind. The cloud itself kept a gate waiting twice in 16, 107 s behind this project's own run and 537 s behind another project's.

## How many fell back to this computer

None. The configuration is `hybrid`, so a heavy check that gets no verdict from the cloud goes on here, and the gate then writes a line `(the remote run of <check> gave no verdict: <reason>; it runs here)` into its log, or `(nothing goes to the cloud, as <reason>; every heavy check runs on this machine)` when the worktree is not clean. Of the 16 gates, 13 left a log in `logs/`: a search of those 13 finds neither line, and nor does the log of the one earlier run that ended before its heavy part; the form of each log shows the suite ran as `node --test` with the cloud's `# pass 2776` to `# pass 3000`, 0 failed, 29 skipped. The other 3 (the baseline at `705cf1a`, and the gates of `core/held-open-test-steady` and `core/next-keeps-events`) left no log: the queue shows each with a cloud place that ended `done` and no place of the full suite on the processor. So 16 of 16 gates ran the suite in the cloud and 0 of 16 fell back.

## Cost

The AWS bill was not read, since the profile has no right to it. The cost is computed as in `fargate-spot-kit-suite.md`: the task is billed from the start of the image pull to its end at 0.12570 USD an hour on Spot (0.39496 on demand) for 8 vCPU and 16 GB, the size the configuration names, plus the public address, the log and the upload.

- The unit prices are those read on 2026-12-12 and listed in that note; they were not read again, and Spot changes over time. The image is now another tag of the same repository; its size and the size of the task are the same.
- The billed time of a run is its step's seconds less 42 s (computed from the earlier measurement, where a step of 268 s was billed 226 s), at least 60 s. The step's seconds are the cloud place's length: 162 to 198 s, median 179 s, so about 120 to 156 s are billed, median 137 s.
- Besides the task each run costs about 0.0002 USD for the address, about 0.0005 USD for the 0.87 to 0.93 MB of log and 0.000005 USD for the upload.

| Measure | Spot | On demand |
|---|---|---|
| One gate run, median run of 179 s | 0.0055 USD | 0.0157 USD |
| The 16 gate runs after the switch | 0.088 USD | 0.253 USD |
| The 65 cloud runs of this project since the switch, gates and others, by the same rule | about 0.59 USD | not computed |

The 65 runs counted at 2026-12-14 13:28 UTC, the time of writing, are 44 that ended `done` and 21 `failed`, 16 of the first being the gates; the rest are runs an agent started itself with the remote command. The figure is rough: their lengths are the places' lengths and their size was not read.

A run here costs no bill, and its price is the wait and the load on the processor: the suite ran 246 to 570 s (median 457 s) in the 6 tickets before and 293 to 1394 s (median 330 s, 16 runs) in the history of heavy runs from 2026-12-11 to 2026-12-12.

## Against the estimate of 74 minutes

The estimate was up to 74 minutes less for a median ticket of 124 minutes. The data says:

- Held, for the tickets with the longest gates: the largest gate time before was 6878 s (115 minutes, `core/ignore-state-folder`, with two failed attempts) and the largest after 1589 s (26 minutes), so the move is worth up to 88 minutes for such a ticket.
- Not held at the median. The median ticket here spent 55 minutes at the gates before and 10 after, 45 minutes less, counting the failed attempts; counting only the last green gate it spent 13 and 8 minutes, 5 minutes less. Only 2 of the 6 tickets before spent more than 74 minutes at the gates.

What the data cannot say:

- Whether the median ticket takes 124 minutes: the 110 tickets of the run, from the first event of its begin to that of its merge, have a median of 146 minutes, 147 for the 97 merged before the switch and 87 for the 13 merged after it (the last event of its begin gives 145, 147 and 87); those are not the same kind of ticket, and the 12 were merged on one day, so they say nothing of the effect of the move on the whole ticket.
- How much of the drop from 6 failed gates to 0 is the cloud. A suite in a clean container does not fail for the load of the machine, but the tickets after the switch could also have been tried by their agents in the cloud before the gate; the files read hold no reason of any failure.
- How the waits would have fallen had the 20-second check had a place that does not queue; its waits of 18 to 21 minutes (`core/touched-part-measure`, `core/held-open-test-steady`, `core/next-keeps-events`, `core/catalogue-own-lessons`) are most of what is left of the gate.
- The effect of other changes of the same days that cut time spent at the gates, such as the ready gate's reuse of a green record and the short place for a few test files.

## Limits

- 6 tickets before and 12 after, each side in about a day, with a period of heavy use of the processor by other projects in both; the medians of 6 values rest on two middle ones.
- The tickets before are those of a single day and had gates of the same form; the earlier gates (2026-12-10 to 2026-12-12) were named by pull request, not ticket, and are not in the tables. Their waits ran 1255 to 5672 s, and were not split by what they waited behind.
- A gate is one place per check and the checks record has no start time, so the span of a ticket from first gate to merge is not measured, only the time at the places.
- The sources of every figure are in the main folder's `.git/autopilot/` (`run-*.events.jsonl`, `checks/*.json`, `heavy/history.json`, `logs/`) and in the machine's `resources-history/2026-12.jsonl`; the history is outside the repository and does not outlive its six months.
