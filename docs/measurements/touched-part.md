# Running only the tests a change touches

With a corrected, hand-written map, the part of the test files a merge touches is on average 0.64 of the test files in the kit and 0.57 in the Flutter project (computed over the last 100 and the last 200 merges). Without a map, and with the first two rules, the part is 0.77 to 0.93 of the files, so most of the suite runs anyway. In a cloud run on 30 merges, no break was missed. That says little, for the reasons in the next section.

## Why "no break missed" says little

149 of the 152 test files that noticed a change in the cloud run were files the merge had changed itself, and the part holds those by definition. Only 3 files could have been missed at all, and the part held all 3. Those 3 are the real question: an unchanged test that goes red because of a changed file.

With no miss in 30 merges, the rule of three still allows a rate of about 1 in 10 merges (95 percent). The result says the rate was not high, not that it is low.

One real red of the past, the one of the design tokens, the Flutter rule still misses: the red test is a script test, not a test of the `flutter test` check, so no part of that check holds it (see "The known reds").

## What the map costs

The map is written by hand. The maps here were written by the author of the measurement from greps and scans of the tests, not by the teams of the projects. Two reviews found gaps in each earlier version of it, and a scan of the tests then found more than the reviews had. Every test that reads a file or scans a folder (`File(`, `Directory(`, `listSync`, `rootBundle`, `readFileSync`, `readdirSync`, `git ls-files`, a path put together from parts, a folder constant of another module) was found by that scan and put in the map with the tests that reach the reading module.

What the scan found, as the tests that read a path of a group and that the first map left out. This is an upper bound, not a count of tests that would go red, and the groups overlap:

- Kit, tree of 456 test files: the first map left out 259 distinct tests (the groups add up to 319). Route files read by a folder scan of the fake `gh`: 224. The kit seed configuration: 67. `resources.mjs` through a folder constant: 7. The form check through the root of the form tests: 2. `quality.md` and `.mcp.json`: 3. The release and form tests that copy or scan the whole kit: 16, now `alongside`. With the first code of the measurement, which did not read joined paths, about 40 more were left out.
- Flutter project, tree of 1061 test files: the first map left out 23 distinct tests (the groups add up to 27). Arb files read through two helpers: 8. The fab listing fixture, hidden by the empty entry of `app/test/`: 6. Whole-folder scans of `lib` and `test`: 4. Android and windows files: 6. Single files read by name: 3.

What the correction changed, per merge (computed from the outputs of both maps):

- Kit, first map against corrected map: both choose a part in 88 merges. In 81 of them the corrected map adds tests to the part, in 7 the part is the same, in none does it drop a test. Tests added per merge: median 3, largest 55; 73 distinct tests across the 88 merges.
- Flutter project: 109 merges get a part under both maps. In 107 the corrected map adds tests, in 2 the part is the same, in none does it drop a test. A further 4 merges, a part under the first map, are a full run under the corrected one, because the empty entry of `app/test/` no longer calls an unread path known. Tests added per merge: median 3, largest 8; 12 distinct tests.
- The mean share rises by 0.02 on each project (kit 0.62 to 0.64, Flutter 0.55 to 0.57), and the Flutter full runs go from 13 to 17.

The check that every group of the corrected map holds the tests of its group runs against the same lists the map was made from. It is true by construction and is not evidence that the map loses no tests. The only checks made apart from the author's own lists are the two reviews and the cloud stage.

## What ran

The measurement is a command in `kit/scripts/autopilot/live/part/`, which no tag ships. It reads git objects only (`log --first-parent`, `diff-tree --no-renames`, `ls-tree`, `cat-file --batch`): nothing is checked out, written or fetched. No gate, no configuration and no file a tag ships uses it.

```
node kit/scripts/autopilot/live/part/measure.mjs --rule <file> [--repo <folder>] [--ref origin/main] [--merges 100]
```

It measures each first-parent merge of the branch under the tree of the merge itself and prints one JSON object: the choice of each merge and a summary (merges, none, part and full, the full runs by reason, the share of tests as mean, p25, p50 and p75). The share of a merge is the part's test files over all test files of that merge; a full run counts 1; a merge that is `none` is left out of the share.

The choice for one merge, in this order:

1. No changed path counts: `none`.
2. A changed path is in `shared`: a full run, reason `shared`.
3. A changed path is no test, no test reaches it by names and no `map` entry knows it: a full run, reason `unknown`.
4. Otherwise the part is the union of the changed tests, the tests that reach a changed file directly or through others, the tests of the matching `map` entries and the tests of the matching `alongside` entries. When that is every test: a full run, reason `everything`. No run ended that way.

Names are read by text, with no parser. JavaScript: relative names in `import`, `export ... from`, `import('...')`, `new URL('...', import.meta.url)` and names a file joins from its own folder. Dart: every name in `import`, `export` and `part`, relative or `package:<name>/` of the project. Any other language: the rule file only. A name without its extension matches nothing, so the file reads as unknown and runs everything, which is the safe side.

The rule file has these fields; any other is refused:

- `paths`: the area of the check. A changed path outside it does not count.
- `tests`: the patterns that say which files are tests.
- `shared`: a changed path that matches runs everything.
- `map`: entries `{paths, tests}`. A changed path that matches `paths` is known and adds the tests that match `tests`. An entry with `"tests": []` says the paths concern no test and makes them known. An entry whose tests match nothing adds nothing, so a stale map shows as unknown paths and runs everything.
- `alongside`: entries `{paths, tests}` for tests that read whole folders. They add their tests to the part but do not make the path known, so a path no test names stays unknown. A `map` entry over a whole folder would have made every file in it known.

The merges measured: the last 100 first-parent merges of the kit's `main` at 56b254f (2026-11-28 to 2026-12-14), with 223 to 456 test files at the time of each merge, and no `paths`, since the kit's checks run on every change. For the Flutter project, the last 200 merges of its `main` at 2dbfe07 (2026-11-16 to 2026-12-14), tests `app/test/**/*_test.dart`, 788 to 1061 test files; `paths` is `app/` and `docs/design/system/`. 74 of the 200 merges touch neither and are `none`: the check does not run for them today either, so they are no saving.

## The three rules

- A: test support is shared. Any change of it runs everything.
- B: test support is followed by its imports like any file. `shared` holds only the configuration and the dependency files.
- C: B plus a map for the paths that came out unknown in B. D is the same with the corrected map (see "What the map costs").

The rules of the kit, quoted. A and B:

```json
{
  "tests": ["kit/scripts/**/*.test.mjs"],
  "shared": ["autopilot.config.json", "autopilot-kit.json", "kit/scripts/autopilot/test/support/**/*.mjs", "kit/scripts/autopilot/test/**/*support.mjs"]
}
```

For B the two support patterns are dropped from `shared`.

The corrected kit map (D) is 492 lines as a rule file, because the tests of each entry are listed as explicit paths. It is not quoted whole. It has the entries below, with one entry quoted as an example; the first map had the first four entries, and D adds the others.

- Route files of the fake `gh` (231 tests), the seed configuration `kit/autopilot.config.json` (88), `kit/.mcp.json` (2), `quality.md` and `leftovers.md` (2), `resources.mjs` (7), `check-repo-form.mjs` (7).
- `alongside` for every change under `kit/`: the release tests and the form-rules test (18). Further `alongside` entries: `kit/scripts/` (1 test), `kit/scripts/autopilot/` (1), and the relay folder (2 tests that scan their own folder).

```json
{
  "paths": ["kit/scripts/check-repo-form.mjs"],
  "tests": [
    "kit/scripts/form/rules/form-rules.test.mjs",
    "kit/scripts/form/rules/docs-output.test.mjs",
    "kit/scripts/form/docs-extension.test.mjs",
    "kit/scripts/team-plugin/enabled-team-plugins.test.mjs",
    "kit/scripts/autopilot/test/layout/form-reasons.test.mjs",
    "kit/scripts/autopilot/test/layout/office/owner.test.mjs",
    "kit/scripts/autopilot/test/steps/cloud-account/file-changed.test.mjs"
  ]
}
```

The rules of the Flutter project: `paths` is `["app/", "docs/design/system/"]`. A shares `app/pubspec.yaml`, `app/pubspec.lock`, `app/analysis_options.yaml`, `app/dart_test.yaml`, `app/l10n.yaml`, `app/test/flutter_test_config.dart` and the test support files (`*support.dart`, `*rig.dart`, `*fakes.dart`, `*fake.dart`, `*harness.dart`). B shares the first six only. The corrected map (D) is 551 lines, and is described here by what it covers.

- Entries: arb files (15 tests), design documents (5), `app/lib/design/` (2), `app/android/` (6), `app/windows/` (2), `app/integration_test/` (6), `app/tool/` (4), the fab fixture (6), the bundled fonts (320 tests load them), `main.dart` (2), library panes (1), the four sources of the unspaced rule (1).
- `alongside`: the whole-repository text scan and the secrets scan for any change of the area (2 tests), the scanners of `lib` for any change in `app/lib/` (4), the scanners of `test` for any change in `app/test/` (3).

One entry as an example:

```json
{
  "paths": ["docs/design/system/"],
  "tests": [
    "app/test/design/**/*_test.dart",
    "app/test/screens/photo_viewer/save/save_photo_test.dart",
    "app/test/screens/post/layout/measure/text_measure_test.dart"
  ]
}
```

## The share of tests

All figures are computed by the command; seconds are the wall time of one process with a cold cache of blobs.

| Run | Rule | Merges | None | Part | Full | Shared | Unknown | Mean | p25 | p50 | p75 | Seconds |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| kit A | test support shared | 100 | 0 | 14 | 86 | 60 | 26 | 0.91 | 1 | 1 | 1 | 14 |
| kit B | support followed by imports | 100 | 0 | 27 | 73 | 3 | 70 | 0.86 | 0.83 | 1 | 1 | 17 |
| kit C | imports and the first map | 100 | 0 | 88 | 12 | 3 | 9 | 0.62 | 0.46 | 0.68 | 0.88 | 8 |
| kit D | imports and the corrected map | 100 | 0 | 88 | 12 | 3 | 9 | 0.64 | 0.51 | 0.69 | 0.89 | 27 |
| Flutter A | test support shared | 200 | 74 | 15 | 111 | 86 | 25 | 0.93 | 1 | 1 | 1 | 34 |
| Flutter B | support followed by imports | 200 | 74 | 59 | 67 | 7 | 60 | 0.77 | 0.55 | 1 | 1 | 30 |
| Flutter C | imports and the first map | 200 | 74 | 113 | 13 | 7 | 6 | 0.55 | 0.4 | 0.61 | 0.71 | 28 |
| Flutter D | imports and the corrected map | 200 | 74 | 109 | 17 | 7 | 10 | 0.57 | 0.4 | 0.62 | 0.73 | 35 |

Kit C is the first map with the code that reads joined names. With the first code of the measurement it gave 83 parts and 17 full runs (14 unknown), mean 0.63. No run ended as `everything`.

- Parts of at most a quarter of the tests: under C 20 of 100 (kit) and 23 of 126 (Flutter), under D 19 of 100 and 23 of 126. The 126 are the Flutter merges that are not `none`.
- Shared paths under A, kit: 60 merges, at least 57 by test support (`test/support/fake-github.mjs` in 4 merges, three `support.mjs` files in 3 each), 2 by `autopilot.config.json`, 1 by `autopilot-kit.json`. Flutter: 86 merges, 79 by test support (`outbox_fakes.dart`, `upload_harness.dart`, `post_harness.dart` in 3 each) and 7 by `pubspec.yaml` (3), `pubspec.lock` (2), `dart_test.yaml` (2).
- Paths unknown most often under B, kit (70 merges with one): `kit/.claude/skills/autopilot/references/` 43, `kit/.claude/skills/autopilot/SKILL.md` 33, `kit/scripts/autopilot/test/support/` 7. Flutter (60 merges with one): `app/lib/l10n/app_en.arb` and `app_ru.arb` 27, `app/integration_test/` 10, `docs/design/system/components.md` 11. A merge can hold several. After the corrected maps the still-unknown merges are 9 (kit) and 10 (Flutter), single files that no test names.
- Without a map (A and B) the mean share is 0.77 to 0.93, so most of the suite runs anyway.

## The known reds

Each red is taken at the tree of its merge, with the changed paths of the merge. "Caught" means the merge runs everything or the red test is in the part. The rule is answerable only for its own check: the node tests of `scripts/` are another check than `flutter test`.

| Red | Merge | Red test | Rule | Choice | Result |
|---|---|---|---|---|---|
| Skill text: `references/quality.md` named the kit's test glob (one line added); the ready gate refused twice | e677333 (10 paths) | `release/skill-generic.test.mjs` | kit A, B | full, unknown `.claude/agents/core.md` | caught |
| same | e677333 | same | kit C | part 211 of 313 | caught, the map names `release/` |
| same | e677333 | same | kit D | part 214 of 313 | caught |
| same, the one line alone | e677333 | same | kit A, B | full, unknown `quality.md` | caught |
| same, the one line alone | e677333 | same | kit C, D | part 13 and 16 of 313 | caught |
| Design tokens: a hand rename in `docs/design/` and `app/lib/design/` made `tokens.css` differ from the design file; the baseline went red because `ready` runs the node tests only when `scripts/` changes | bdbd84f (15 paths) | `scripts/design/tokens-css.test.mjs` | Flutter A, B | full, unknown `docs/design/system/scales.md` | caught |
| same | bdbd84f | same | Flutter C, D | part 403 and 404 of 617 app tests | missed: the red test is a script test, not in this check's set |
| same, with a rule of the script tests (`scripts/**/*.test.mjs`, `autopilot.config.json` shared) | bdbd84f | same | Flutter, script rule | full, unknown `app/lib/design/app_scales.dart` | caught |
| A test that compares `HEAD` with `origin/main`, red on every `main` and never before the merge | 0237a34 (11 paths) | `scripts/design/post-boards/post-boards.test.mjs` | Flutter A, B, C | none: no path of the area | not visible to any pre-merge run, with or without a part |
| same | 0237a34 | same | Flutter, script rule | full, unknown `docs/design/mockups/README.md` | the part is full, the test is red only on `main` |

- The skill red comes from a squashed merge, so the red state itself is not in the history. The paths of the merge and the one path of the line are used.
- A third red of the Flutter project was not put through: its cause is not named in the journal. No other one-line document red was found in the kit's journal.
- Hindsight: the kit C map of `kit/.claude/` was written after the skill red was known, and its entry names `release/` because that test failed. So "caught" for C is a check of a map built to catch it, not evidence that a map of this kind would catch one. For D the release tests join every kit change through a scan of what reads the whole kit, found from the sources and not from the red; the catch is still not blind, since the author knew the red when the scan began.
- Of the two Flutter reds, neither is caught by a part of the `flutter test` check: one is another check's test, the other shows only on `main`. The honest figures are the share and the net, not the catch.

## The net per session

The net is the runs saved per session minus the baselines that come back, counted in full runs of the check. Today a task has one full run before its merge, and a part replaces it.

- Saved = m x f x (1 - mean share), with m the merges per session and f the share of merges that touch the area.
- Comes back = p, the fraction of sessions that ran no baseline because a gate covered it. A gate that ran a part covers nothing, so each such session runs one more full baseline. This is an upper bound: it takes every such session as having at least one part gate.
- Sessions are the `session_start` events of the event log, each running to the next start; the last session of each log is still open and is left out. The covering began with the commit that counts a passed `ready` gate as the baseline of a `main` with the same tree (kit commit 01ad35a, 2026-12-12, in tags v11 and v12).

| | Kit | Flutter project |
|---|---|---|
| Closed sessions in the whole log | 48 | 162 |
| Merges in them | 105 | 450 |
| Merges per session | 2.19 | 2.78 |
| Covering available from | 2026-12-12 (v11) | 2026-12-13 (installed v11) |
| Closed sessions since then | 5 | 0 |
| Of them with no baseline | 2 (40 percent) | not known |
| Merges per session since then | 5.20 (26 merges) | not known |

The condition of the net: p rests on 2 of 5 sessions of the kit, and none of the sessions is from the Flutter project. The 0.40 for the Flutter project is borrowed from the kit on a sample of 5, and 0 is the other end. The two kit figures of m come from different periods: with the long-run 2.19, p was not observed; with the observed p, m is 2.4 times larger and saves more. The Flutter figures use m of 2.78 and f of 126 / 200 = 0.63. The Flutter project had no covering before v11, so its earlier sessions with no baseline are for other reasons.

| Run | m | Saved | Net at p 0.40 | Net at p 0 | p at which the net is 0 |
|---|---|---|---|---|---|
| kit D | 2.19 | 2.19 x 1 x 0.36 = 0.79 | +0.39 | +0.79 | 0.79 |
| kit D | 5.20 | 5.20 x 1 x 0.36 = 1.87 | +1.47 | +1.87 | above 1 |
| Flutter D | 2.78 | 2.78 x 0.63 x 0.43 = 0.75 | +0.35 | +0.75 | 0.75 |

The p at which the net is 0 equals the saved figure, since the cost is one baseline per session at rate p. The first maps give a similar net: kit C +0.41 at m 2.19 and +1.52 at 5.20, Flutter C +0.39 at p 0.40. Without a map the net is about zero or negative at the long-run m (kit A -0.20, kit B -0.09, Flutter A -0.28, all at p 0.40). The net of the corrected maps is positive at p 0.40 and stays positive up to 0.75 (Flutter) and 0.79 (kit, long-run m); the observed 0.40 is about half of each. Neither p is measured well enough to call the margin safe.

## The cloud stage

The question: how often would the part have missed a break that the full set notices. It ran on the newest merges that kit D and Flutter D give a part, 20 of the kit and 10 of the Flutter project, none picked by hand. The 20 kit merges run from ddf6f25 (2026-12-13) to e86a92d (2026-12-14), and the 10 Flutter merges from 1f8ecab (2026-12-12) to 9ad4b5d (2026-12-13).

How a noticed change was found. For each merge two trees were made as git commits in a clone: the merge itself, and the merge with every changed path that is no test put back as its parent had it (added paths removed, deleted ones restored; documents and configuration included). Test files stay as in the merge. A merge with no changed non-test path has the same tree twice and ran once (kit 215b974). Both trees ran the full set. A test file is red when any test in it failed or it failed to load. A file that is green on the merge and red on the second tree notices the change; if it is not in the part, it is a miss. Each such file was to run three times more alone on both trees, and to count only when it was red and green the same way each time. Files red on the merge itself are left out.

Each tree ran as the kit's remote step on the project's existing image, 8 vCPU and 16 GB, in the machine's cloud queue (at most 3 runs at once). Kit: `node --test` with a small reporter that prints one pass or fail count per test file. Flutter: `flutter test --concurrency=8 -x left-out --reporter=json` in `app`. The commit is archived by the step from the clone, so nothing was pushed.

Result: 152 test files noticed a change in 30 merges (kit 77, Flutter 75), and 0 were missed. No miss means no repeat run of a miss was needed. 149 of the 152 are test files the merge itself changed. The 3 others are kit 633bd2a `release/pc-only/pc-only-list.test.mjs`, and Flutter 32920b2 `repo_rules/repo_rules_all_test.dart` and `storage/storage_all_test.dart`. All three are in the part.

The kit, 20 merges (rule kit D, tests `kit/scripts/**/*.test.mjs`). None of the 20 had a file red on the merge itself.

| Merge | Tests in the part | Tests that notice | Missed | Left out |
|---|---|---|---|---|
| e86a92d | 318 of 459 | 4 (0 not changed by the merge) | 0 | 0 |
| 56b254f | 278 of 456 | 7 (0) | 0 | 0 |
| d29c78b | 398 of 449 | 3 (0) | 0 | 0 |
| deed0cf | 395 of 446 | 5 (0) | 0 | 0 |
| 94ee588 | 368 of 442 | 3 (0) | 0 | 0 |
| f551f8a | 23 of 439 | 1 (0) | 0 | 0 |
| 215b974 | 22 of 439 | 0 (0) | 0 | 0 |
| 0c1b880 | 26 of 435 | 0 (0) | 0 | 0 |
| 0b8fab1 | 221 of 435 | 3 (0) | 0 | 0 |
| bb0f901 | 384 of 433 | 7 (0) | 0 | 0 |
| 16b181b | 217 of 426 | 1 (0) | 0 | 0 |
| d0d0f08 | 390 of 425 | 12 (0) | 0 | 0 |
| 156e34f | 25 of 416 | 0 (0) | 0 | 0 |
| 2806ee9 | 248 of 416 | 6 (0) | 0 | 0 |
| 633bd2a | 32 of 410 | 3 (1) | 0 | 0 |
| b24b908 | 29 of 409 | 0 (0) | 0 | 0 |
| 6318f43 | 320 of 409 | 11 (0) | 0 | 0 |
| a547026 | 368 of 404 | 5 (0) | 0 | 0 |
| f16c524 | 232 of 399 | 6 (0) | 0 | 0 |
| ddf6f25 | 7 of 396 | 0 (0) | 0 | 0 |

The Flutter project, 10 merges (rule Flutter D, tests `app/test/**/*_test.dart`). The number in brackets is the tests not changed by the merge.

| Merge | Tests in the part | Tests that notice | Missed | Left out |
|---|---|---|---|---|
| 9ad4b5d | 781 of 1056 | 7 (0) | 0 | 0 |
| 32920b2 | 8 of 1048 | 2 (2) | 0 | 0 |
| 741bb89 | 746 of 1048 | 21 (0) | 0 | 4 |
| 9366288 | 432 of 1037 | 6 (0) | 0 | 4 |
| d62f3c3 | 796 of 1034 | 8 (0) | 0 | 4 |
| 3ac89ef | 746 of 1027 | 7 (0) | 0 | 4 |
| 0921cc9 | 705 of 1014 | 11 (0) | 0 | 4 |
| 80d4d2d | 716 of 1011 | 6 (0) | 0 | 4 |
| 1881863 | 38 of 1005 | 2 (0) | 0 | 4 |
| 1f8ecab | 408 of 1003 | 5 (0) | 0 | 4 |
| Total | 5376 | 75 (2) | 0 | 32 |

"Of" in the part column is the number of test files of the merge by the rule. The container ran fewer (about 1000 of 1056 to 947 of 1003), because the check excludes the tag `left-out`. The 4 files left out are the known reds on Linux: `repo_rules_all_test.dart`, `show_in_folder_test.dart`, `png_clipboard_test.dart` and `storage_all_test.dart`; the two newest merges have them green.

### Time and cost

- Kit: 39 runs of the plan (140 s to 446 s a run, 7651 s in all), and 4 more runs of merges that an earlier map had chosen and kit D did not. Flutter: 20 runs, 794 s to 1170 s each, 19083 s in all (about 5.3 hours of task time). Wall clock from the first run at 11:16 to the last at 15:44 local time, in cloud places shared with other gates.
- The first kit run, merge 56b254f, took 160 s and cost about 0.0052 USD, against 0.0087 in the earlier measurement of the kit's step. The first Flutter run, 9ad4b5d, took 929 s and cost about 0.033, against 0.0323.
- The cost is computed from the step's seconds at the rate of the earlier measurements (0.0087 USD for 268 s of kit step, 0.0323 for 910 s of Flutter step), not read from a bill: kit about 0.48 USD (about 0.2 of it for the hung runs), Flutter about 0.68 USD, about 1.16 USD in all.
- Four runs hung. The full set of kit trees a4f02db (both trees), 01ad35a (the merge) and deed0cf (the second tree) ran to the 25 minute limit with no result, and the cause was not found: the log has no file result before the end. After the third the reporter was changed to `--test-timeout=90000 --test-force-exit`, and deed0cf on the second tree then ran in 207 s and failed as expected. a4f02db and 01ad35a are not among the 20 merges of kit D, and their runs are not in the tables.

## What the result cannot say

- It does not say the rate of misses is low. With 0 in 30, the rule of three allows about 1 in 10.
- The break measured is the change itself taken away. 149 of 152 noticing files are files the merge changed, which the part holds by definition. The real question, an unchanged test red because of a changed file, was met in 3 cases and the rule caught it each time. A break made by a mistake in the change can sit in a place no revert shows.
- Tests that run only on the owner's computer are not in it: the 14 files of the kit's local check, and the Windows and native tests of the Flutter project. The Flutter run also leaves out the files tagged `left-out` and the 4 reds of Linux.
- The maps were written by the author of the measurement, not by the teams, and the corrected maps' own check is not independent.
- The Flutter share counts the `flutter test` check only; its node tests are another check.
- p rests on 5 sessions of the kit and none of the Flutter project.
- The kit's share is close to the line of 0.67 that the design set for going on (0.64, a margin of 0.03).
- The 30 merges are of three days, so they are one stretch of work and not a cross-section of the project.
