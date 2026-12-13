# Where the heavy checks run

The heavy checks of this repository (`baseline`, `checks N` and `ready`) run in the mode `hybrid`: the suite goes to the cloud and this computer runs only what needs Windows or a `.git`. How the modes, the `remote` section and the names of the account work is the kit's reference, [remote-checks.md](../../kit/.claude/skills/autopilot/references/remote-checks.md); this file says what that means here. The `remote` section holds the entry `main` of the machine's names file and no name of the account, and none is written in this repository. On a computer where that file or its entry is missing or broken the cloud gives no verdict, so the suite runs on that computer, and the answer of the gate says why in `remote.fellBack`.

## What runs where

- The first check of `checks.always` is marked `"local": true`. It runs on this computer, in a cpu place of its own, the test files that skip on the cloud's Linux or without a `.git` in its archive: the files of the sections "Windows only" and "Needs .git" of [pc-only-tests.md](../../kit/scripts/autopilot/test/release/pc-only/pc-only-tests.md).
- The other check is the whole suite, `node --test "kit/scripts/**/*.test.mjs"`. It runs in the cloud, where the tests of the list skip, so every test runs at least once where it can run.
- A test fails when the local check and the list part: a listed file the local check does not run, a file that is not in the tree, a file whose rows are only `on Windows` or `no live variable`, no check marked local, or a local check with no `ownTemp`.
- The checks that stay here run at normal priority (`checks.priority`). At the lowered priority the kit gives them by default, Windows kept the suite on the slow cores of this computer, and on 2026-12-14 it was cut at 30 minutes while the processor was half used.

## Turning the cloud off

1. Set `checks.runOn` to `"local"` in `autopilot.config.json`, in a pull request like any change, and merge it.
2. Every step reads the configuration of the main folder, the one at the root of the repository's common git directory, not that of the worktree it runs for. A branch that does not hold the change yet therefore runs in the cloud while the main folder still has `hybrid`, and the change takes effect for every branch once the main folder holds it. Testing the switch on its own branch does not turn it on for a gate called from the main folder.
3. A step loads the configuration once, when it starts. A gate in progress goes on in the mode it started with, and the next call of a gate reads the file again. To end a run in the cloud at once, stop the gate: a signal stops its tasks and removes its upload, and records no commit green or red.
4. In `local` every heavy check, the local one and the suite, runs on this computer in a cpu place of its own, and the answer has no `remote` key.
5. The `remote` section, the local check and its mark stay. The records of `checks N` and the green commits stay too, since a change of `runOn` changes where a check runs and not what it checks. To turn the cloud on again, put `hybrid` back or remove the field, which means `hybrid` while the section is there.

## Before a release tag

The cloud runs on Linux, so it does not catch what goes wrong only on Windows in a test that runs on both. On 2026-12-13 a gate on Windows found a fault the cloud had passed. So before every release tag the full suite runs once on this computer, green, on the commit that gets the tag. From the root of the repository:

```
node scripts/autopilot/resources/resources.mjs run cpu --holder <session> --agent "<role>" --project autopilot-kit --what "the suite before a tag" --minutes 20 -- node --test "kit/scripts/**/*.test.mjs"
```

The command runs `node --test` itself in a cpu place of this computer and sends nothing to the cloud, whatever `checks.runOn` says. The tests that skip off Windows run too. The tag is cut only after that run and the form check, `node kit/scripts/check-repo-form.mjs`, are green.
