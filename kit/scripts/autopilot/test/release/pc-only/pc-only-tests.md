# Tests that skip on one platform

The tests that skip on a platform, without a `.git` or without a live variable, by test file and title. `pc-only-list.test.mjs` fails when a test file with such a skip is not here, or when a row names a file or a title that is not there, or a file that no longer skips. Columns: the file, a unique part of the test title, when it is skipped (`off Windows`, `on Windows`, `no .git`, `no live variable`) and the reason. A Windows-only test runs on the PC; a POSIX-only test is proved by the run in the check image on Linux.

## Windows only

| File | Test | Skipped when | Reason |
|---|---|---|---|
| `kit/scripts/autopilot/test/clean/ledger/guard.test.mjs` | `on Windows the share path` | off Windows | a share path of the form `\\localhost\c$` exists only on Windows |
| `kit/scripts/autopilot/test/clean/ledger/guard.test.mjs` | `the main folder written with the long-path prefix` | off Windows | the `\\?\` prefix exists only on Windows |
| `kit/scripts/autopilot/test/clean/ledger/guard.test.mjs` | `on Windows a drive-letter path whose real path` | off Windows | a drive letter mapped to a share exists only on Windows |
| `kit/scripts/autopilot/test/clean/ledger/nest.test.mjs` | `the share path of a staying entry of another project` | off Windows | a share path exists only on Windows |
| `kit/scripts/autopilot/test/clean/ledger/nest.test.mjs` | `the drive-letter path of a staying entry whose real path is a share` | off Windows | a drive letter mapped to a share exists only on Windows |
| `kit/scripts/autopilot/test/process-tree/arguments.test.mjs` | `TC-spawn-without-shell-04` | off Windows | cmd shims and DEP0190 concern Windows only |
| `kit/scripts/autopilot/test/process-tree/arguments.test.mjs` | `a lone quote in one argument` | off Windows | cmd shims concern Windows only |
| `kit/scripts/autopilot/test/process-tree/arguments.test.mjs` | `TC-spawn-without-shell-05` | off Windows | DEP0190 concerns Windows only |
| `kit/scripts/autopilot/test/process-tree/exits/cut-after-exit.test.mjs` | `TC-stand-in-tree-list-04` | off Windows | only on Windows is the process list read while the check can exit |
| `kit/scripts/autopilot/test/process-tree/exits/never-listed.test.mjs` | `TC-stand-in-tree-list-01` | off Windows | only on Windows is the process list read while the check can exit |
| `kit/scripts/autopilot/test/process-tree/exits/never-listed.test.mjs` | `TC-stand-in-tree-list-02` | off Windows | only on Windows is the process list read while the check can exit |
| `kit/scripts/autopilot/test/process-tree/exits/never-listed.test.mjs` | `TC-stand-in-tree-list-03` | off Windows | only on Windows is a tree ended after a process list is read |
| `kit/scripts/autopilot/test/process-tree/exits/never-listed.test.mjs` | `TC-stand-in-tree-list-05` | off Windows | the process list read is that of Windows |
| `kit/scripts/autopilot/test/process-tree/exits/never-listed.test.mjs` | `the stand-in list leaves out a live process` | off Windows | a live file is held by a Windows share mode |
| `kit/scripts/autopilot/test/process-tree/refused.test.mjs` | `TC-spawn-without-shell-03` | off Windows | only Windows refuses an argument through cmd |
| `kit/scripts/autopilot/test/process-tree/tree-names.test.mjs` | `TC-tree-names-04` | off Windows | the listing of the tree of a check is a PowerShell one |
| `kit/scripts/autopilot/test/process-tree/tree-names.test.mjs` | `TC-exit-while-listed-01` | off Windows | only on Windows is the process list read while the check can exit |
| `kit/scripts/autopilot/test/process-tree/tree-names.test.mjs` | `TC-exit-while-listed-02` | off Windows | only on Windows is the process list read while the check can exit |
| `kit/scripts/autopilot/test/resources/run/launch.test.mjs` | `a batch file on Windows in a folder with a space` | off Windows | batch files run only on Windows |
| `kit/scripts/autopilot/test/resources/run/launch.test.mjs` | `a batch file named without its extension` | off Windows | batch files run only on Windows |
| `kit/scripts/autopilot/test/resources/unsent/refused.test.mjs` | `is refused in the cloud and stays here with the mark` | off Windows | a case-sensitive file system has no other spelling of a file |
| `kit/scripts/autopilot/test/steps/ready/reuse/guards.test.mjs` | `TC-reuse-green-checks-01` | off Windows | only Windows paths ignore case |
| `kit/scripts/autopilot/test/support/temp-root/temp-casing.test.mjs` | `TC-temp-casing-02` | off Windows | a case-sensitive file system has no other spelling of a folder |
| `kit/scripts/autopilot/test/temp/gate.test.mjs` | `a temp folder a process still holds fails the node test check` | off Windows | only Windows refuses to remove a folder a process works in |
| `kit/scripts/autopilot/test/temp/gate.test.mjs` | `a held folder that outlasts the window` | off Windows | only Windows refuses to remove a folder a process works in |
| `kit/scripts/autopilot/test/temp/orphan/executable.test.mjs` | `findExecutable takes a command with a backslash` | off Windows | a backslash separates a path only on Windows |
| `kit/scripts/autopilot/test/temp/orphan/held-open.test.mjs` | `TC-held-open-tree-01` | off Windows | the detached grandchild that holds a stdout is the Windows case |
| `kit/scripts/autopilot/test/temp/orphan/tree-orphan.test.mjs` | `TC-hidden-test-windows-01` | off Windows | console windows exist only on Windows |

## POSIX only

| File | Test | Skipped when | Reason |
|---|---|---|---|
| `kit/scripts/autopilot/test/temp/orphan/held-open.test.mjs` | `TC-held-open-tree-02` | on Windows | a process group exists only on POSIX |
| `kit/scripts/autopilot/test/checks/remote/image/command.test.mjs` | `a command that ends itself with SIGKILL gives 137` | on Windows | the exit code 137 of SIGKILL exists only on POSIX |
| `kit/scripts/autopilot/test/resources/cloud-outputs/written.test.mjs` | `an output that replaces a file keeps its mode` | on Windows | the permission bits of a file exist only on POSIX |

## Needs .git

| File | Test | Skipped when | Reason |
|---|---|---|---|
| `kit/scripts/autopilot/test/release/hooks.test.mjs` | `the source tree records both hooks as executable` | no .git | the archive of a commit holds no .git, and the mode of a hook is read from git's own record |
| `kit/scripts/autopilot/test/release/install-seeds.test.mjs` | `TC-kit-release-test-tag-02` | no .git | the archive of a commit holds no .git, so no clone of the kit holds the tag v1 |
| `kit/scripts/form/rules/form-rules.test.mjs` | `TC-form-rules-config-01` | no .git | the archive of a commit holds no .git, and the form check lists the files git knows |

## Live checks

| File | Test | Skipped when | Reason |
|---|---|---|---|
| `kit/scripts/autopilot/live/github/rest-reads.test.mjs` | `TC-rest-issue-calls-06` | no live variable | AUTOPILOT_LIVE_GITHUB is not set, and it reads the real repository |
| `kit/scripts/autopilot/live/github/rest-reads.test.mjs` | `TC-rest-pull-reads-06` | no live variable | AUTOPILOT_LIVE_GITHUB is not set, and it reads the real repository |
| `kit/scripts/autopilot/live/github/archived-card.test.mjs` | `TC-close-archived-card-04` | no live variable | AUTOPILOT_LIVE_ARCHIVED is not set, and it archives and writes a card of the real board |
| `kit/scripts/autopilot/live/github/card-moves.test.mjs` | `TC-card-catches-up-12` | no live variable | AUTOPILOT_LIVE_CARD is not set, and it moves a card of the real board |
| `kit/scripts/autopilot/live/github/graphql-headers.test.mjs` | `TC-rate-limit-own-counter-06` | no live variable | AUTOPILOT_LIVE_LIMIT is not set, and it reads the GraphQL endpoint of the real account |
| `kit/scripts/autopilot/live/host/no-servers.test.mjs` | `TC-hosted-session-servers-04` | no live variable | AUTOPILOT_LIVE_CLAUDE is not set, and it runs two real claude sessions |
| `kit/scripts/autopilot/live/read-only/analyze-fork.test.mjs` | `TC-read-only-guard-07` | no live variable | AUTOPILOT_LIVE_CLAUDE is not set, and it runs a real claude session in a folder Claude Code trusts |
