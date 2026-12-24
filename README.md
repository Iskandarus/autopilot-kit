# Autopilot kit

The kit is the part of the Claude Code autopilot that a project commits into its own tree: the scripts that run the loop of tasks (the steps, the run reports), a repository form check, git hooks, the skills `/autopilot`, `/analyze-autopilot` and `/ux-rules` (general UX rules with the part of each role and the ways to check them on the web and in Flutter), and the read-only agent `.claude/agents/autopilot-read-only.md` that `/analyze-autopilot` forks into. A project installs it at a tag, keeps a lock of every file it wrote, and moves to a newer tag with one command. The kit holds no program that runs the autopilot for days: a project runs unattended through a host of its own, and [what a host does](kit/docs/workflow/autopilot/host.md) is the one document a host's author reads. What the kit needs of a program that starts and follows its agents is in [what the kit needs of a program that runs agents](docs/runtime/agent-runner-needs.md).

The kit is code and files only. The autopilot loop reads a roadmap and asks its owner questions through an autopilot service, a separate project that this repository does not hold; the kit names the service's address and token variables in the project's `autopilot.config.json`.

A heavy check runs on this computer or in the cloud through a provider: AWS Fargate, a [script of the project's own](kit/.claude/skills/autopilot/references/clouds/command.md), or a [Linux server over SSH](kit/.claude/skills/autopilot/references/clouds/ssh.md) with Docker. A project chooses in `checks.runOn` of its `autopilot.config.json` where its heavy checks run. `local` runs them all on the machine, in its queue, and is the default without a `remote` section. `cloud` runs every heavy check in the cloud and nothing heavy on the machine. `hybrid` runs the checks marked `"local": true` on the machine and sends every other check where it is expected to end sooner, to the cloud or to the machine; it is the default with a `remote` section. The [remote checks reference](kit/.claude/skills/autopilot/references/remote-checks.md) says how `hybrid` chooses and what each mode does with a check the cloud gives no verdict on.

## Requirements

- Node 22 or newer and git on the PATH.
- A project that is a git repository, with its own `autopilot.config.json` at the root (the kit refuses to install without one that loads).
- The GitHub CLI `gh`, signed in, for the steps that touch issues and the project board.

## Install

From a clone of this repository, into a project:

```
git clone https://github.com/Iskandarus/autopilot-kit.git
node autopilot-kit/kit/scripts/autopilot/kit/kit.mjs install --from https://github.com/Iskandarus/autopilot-kit.git --ref v6 --project <project>
```

Install writes the kit files and `autopilot-kit.lock.json`, which holds the source, the tag, the commit and the hash of every kit file it wrote. Commit the lock with the files. A second run at the same tag compares every kit file with its hash in the lock and prints `already at v6`. An install refuses a kit path that is, or lies behind, a symlink, and names the symlink, unless the file read through it already holds the kit's content.

The kit's git hooks in `.githooks/` must be executable in git, or a clone on Linux or macOS skips them. On Windows git reads no mode from the disk and would record them as `100644`, and the kit stages nothing itself. So install, update and a run at the same tag look at the modes after their writes and name every such hook on stderr, still with exit code 0: `not executable in git, so a clone on Linux or macOS skips them: <paths>; before the next commit run in the project's root: git add --chmod=+x -- <paths>`. Run the printed command in the project's root and commit; it begins with `chmod +x <paths> && ` where git does read the mode from the disk. When git cannot tell, the line is `the modes of the git hooks could not be read: <git's error>; git ls-files -s -- .githooks must show 100755 for each`.

`.autopilot/` is the kit's run state: the run lock `lock.json`, the stop marks, a host's own files and the board values held during a change. Git ignores it: install and update add the line `.autopilot/` to the project's root `.gitignore` when no rule there ignores the folder yet, and print `ignored .autopilot/ in .gitignore`. That line is the one edit the kit makes to a file the project owns; the file stays the project's and is not in `autopilot-kit.lock.json`. When the run adds the line and git already tracks files in the folder, it names them and the command that untracks them, `git rm -r --cached .autopilot`. A `.gitignore` that is a symlink is refused, because git does not read it.

## Update

From inside the project, after a clean checkout of its own changes:

```
node scripts/autopilot/kit/kit.mjs update --ref <tag>
```

A project whose installed kit is v15 or older cannot move to v16 or later with the installer it has: that installer refuses the file `.claude/agents/autopilot-read-only.md`, which the tag ships, with the line `the kit ships .claude/agents/autopilot-read-only.md, which the project owns`. The installer of the target tag takes the move. From a clone of the kit's repository, unpack the tag's installer into an empty temp folder, run the update with it, and remove the temp folder after:

```
git -C <kit clone> archive <tag> kit/scripts | tar -x -C <temp folder>
node <temp folder>/kit/scripts/autopilot/kit/kit.mjs update --ref <tag> --project <project folder>
```

From v16.1 on, the installer of a tag takes such a move by itself, so a project already on v16.1 or later needs no way round.

After an update from v10 or older, run `node scripts/autopilot/resources/machine/place.mjs` once from the project: the older `kit.mjs` that carried out the update does not place the machine's copy of the queue command in `~/.claude/resources/`.

The update to the first tag that carries the `.autopilot/` line is carried out by the older `kit.mjs`, which adds no line, so run `node scripts/autopilot/kit/kit.mjs update --ref <tag>` once more at the same tag: it prints `already at <tag>` and then `ignored .autopilot/ in .gitignore`. Commit `.gitignore` after it.

An update prints the line about hooks that are not executable, described under Install, also for a hook it did not change. The update to the first tag that carries this line is carried out by the older `kit.mjs`, which prints none, so run `node scripts/autopilot/kit/kit.mjs update --ref <tag>` once more at the same tag: it names the hooks and the command `git add --chmod=+x -- <paths>` that makes them executable. Run that command and commit.

When a tag renames a kit file only by letter case and the disk ignores the case (Windows, and macOS by default), the update writes the file under its new name; a folder that also holds files which stay keeps its spelling. Git keeps the old name on such a disk, so when it tracks that name the update prints on stderr, still with exit code 0: `renamed only by letter case, while git keeps the old name, so a clone on Linux gets that one: <new paths>; before git add run in the project's root: git mv <old> <new>`, with one `git mv` for each file, joined with `; `. Run the line in PowerShell or bash: `cmd.exe` does not split it.

Known limit: when the tag also changes the content of such a file, an update killed after it wrote the file and before it wrote the lock is refused when it runs again; commit only that file, under the old name the refusal gives, and run the update again with `--allow-replace`.

The first update to a kit that counts every byte of a change, its whitespace too, also changes what earlier verdicts cover: a review verdict or a tester's verdict given before it counts only for the very commit it names, and a UX report given before it is asked for again, so it is best to update with no pull request between its review and its merge.

### What an update replaces

A kit file belongs to the kit, and a change to it goes into this repository. So an update refuses, and changes nothing, when a kit file was edited or removed in the project, or when the project already has a file with other content at the path of a file new in the kit. A refusal over an edited or removed kit file ends with a line naming the two ways out: a kit task, made in this repository the same for every project and reaching the project with a tag; or the project's task, which moves the behaviour into the project's own files and puts the kit file back as the kit ships it. The kit ships this rule to every project as the kit file `.claude/rules/autopilot-kit.md`, which Claude Code loads for the session and every subagent of the project, except a subagent started with `omitClaudeMd`. A project sees the new refusal line only once it runs a tag that carries it.

One kind of file holds no work of the project and is replaced without a question, also at the tag already installed: an edited kit file, or a file of the project at the path of a file new in the kit, whose content equals what any tag of the source shipped at that same path as a kit file (a seed does not count). A CRLF checkout of a text counts as equal unless the file holds a NUL, the executable bit is ignored, and the file need not be committed. The update prints `replaced <path> (equals what <tag> shipped)`, or `removed <path> (equals what <tag> shipped)` when the new tag drops the file, and names the newest release that matches, or a tag that is no release when no release does. It fetches the tags, without their history, only when such a comparison is needed. When they cannot be read, nothing is replaced unasked and stdout says `not compared with the tags of <source>: <git error>`. A refusal over another file does not name these files and still changes nothing.

The user may allow the update to replace the other files in the way, with `update --ref <tag> --allow-replace`. Only the user gives this permission: an agent shows the user the files the update named and adds the option after the user's yes to them, never by itself. The permission covers files of the kit, never a file the project owns:

| In the way | With `--allow-replace` |
|---|---|
| a kit file edited in the project | replaced, or removed when the new tag drops it |
| a kit file removed in the project | put back |
| a file of the project at the path of a file new in the kit | replaced |
| a file the project owns that the tag ships | refused |
| a file with changes git does not hold, with content no tag shipped | refused: commit them first, then run the update again |
| a folder or a symlink at the path | refused |
| a kit file that git ignores in the project | refused |

One refused file refuses the whole update, and nothing is changed. An update that goes through names each file it replaced, put back or removed. At the tag already installed, `--allow-replace` brings every edited and removed kit file back to that tag.

An install or an update also refuses, before it writes anything, a kit file that git ignores in the project: the project's `.gitignore` must keep every kit file, `.claude/rules/autopilot-kit.md` and the agent file `.claude/agents/autopilot-read-only.md` included, and `git check-ignore -v <path>` names the rule that ignores it.

An install or an update also refuses a tag that ships a file the project owns: `autopilot.config.json`, `CLAUDE.md`, `.mcp.json`, the root `.gitignore`, `.claude/agents/` (except the kit's agent file `.claude/agents/autopilot-read-only.md`), the files the configuration names, the record `.claude/autopilot-team.lock.json` of a team built by the [team creator](https://github.com/Iskandarus/team-creator), or any path that record lists. The paths are compared in any case of the letters.

### An update run by a program

`--json` is an option of `update` for a program that runs it: stdout is then exactly one JSON document, on one line, at exit code 0 and 1, and stderr keeps the text. It is not a dry run: with nothing in the way the update is carried out. The exit codes are the same with and without it: 0 done, 1 refused or failed, 2 usage. Stdout with no JSON, as after a usage error or a crash, is a failure. `install` takes neither `--json` nor `--allow-replace` and exits 2 over them.

```json
{"format":1,"result":"refused","from":"v1","to":"v2","canReplace":true,"inTheWay":[{"path":"scripts/autopilot/gates.mjs","kind":"edited","blockedBy":null,"outcome":"replaced"}],"replaced":[],"reasons":["scripts/autopilot/gates.mjs of the kit was edited in the project: its hash differs from the lock"],"notCompared":null,"lines":[]}
```

| Field | Holds |
|---|---|
| `format` | 1 |
| `result` | `updated`; `already` (the tag was installed, also when files were put back, which `replaced` then names); `refused`; `failed` (nothing changed); `half-done` (the undo failed too) |
| `from`, `to` | the installed tag, null when it was not read, and the target tag |
| `canReplace` | true when files are in the way, the permission covers every one and there is no other cause to refuse |
| `inTheWay` | on a refusal, one `{path, kind, blockedBy, outcome}` for each file in the way, without those a tag shipped |
| `replaced` | on success, one `{path, kind, outcome, because, shippedIn}` for each file in the way that was replaced, put back or removed |
| `reasons` | why the update stopped |
| `lines` | what stdout holds without `--json` |
| `notCompared` | null, or the whole `not compared with the tags of ...` line, which `lines` holds too |

| Value of | Is one of |
|---|---|
| `kind` | `edited`, `removed`, `already-there` (a file of the project at the path of a file new in the kit), `project-owned`, which wins over the others |
| `blockedBy` | null when the permission covers the file, else the first that holds of `project-owned`, `not-a-file`, `symlink`, `uncommitted` |
| `outcome` | what the permission does: `replaced`, `put-back`, `removed`, `none` (already gone and dropped by the tag, or left to the project); null when blocked |
| `because` | `allowed`, or `shipped` for a file replaced without a question |
| `shippedIn` | the tag that shipped the content of a `shipped` file, else null |

A field or a value is renamed or removed only in a major release.

An installed kit of v16.3 or older answers either option with exit code 2 and `unknown or empty option <option>`, so a program that updates projects runs the installer of the target tag, unpacked as above, which works from every installed version. A target tag from v16.1 to v16.3 does not take the options: an installed kit that hands over to it refuses with `the installer of <tag> does not take <option>: run the update without it`, and its unpacked installer exits 2.

## What a tag ships

`autopilot-kit.json` at the root says what a tag ships: `root` is the folder that maps to the project's root (`kit/`), `files` are the kit files, `exclude` leaves out what stays here (the kit's own tests and live checks), and `seeds` are written only where the project has no file of that path and then belong to the project: the issue and pull request templates and `docs/workflow/test-cases.md`. `.mcp.json` is a seed the kit fills in: it is written from `service.urlVariable` and `service.tokenVariable` of the project's `autopilot.config.json`, kept whole when it exists, and never rewritten by an update.

`autopilot-kit.profile.json` at the root describes the kit at that tag: its capabilities with their commands and files, and the settings of `autopilot.config.json` a new project can be asked about. The team creator reads it to write a team, so a new release needs no change of the creator. It is not a kit file or a seed: no install or update puts it into a project, and it is [kept true to the kit by a test](docs/ops/releases.md).

The Russian texts of the autopilot are in `scripts/autopilot/strings.ru.json`, the one kit file with non-ASCII characters. A project whose form check forbids them exempts it in the form section of its `autopilot.config.json`:

```json
{
  "form": {
    "exemptions": [
      {
        "rules": ["non-ascii"],
        "path": "scripts/autopilot/strings.ru.json",
        "reason": "the Russian texts of the autopilot, kept in one data file"
      }
    ]
  }
}
```

Releases are the tags `v1`, `v2` and on, and from `v12` also `v12.1` and `v12.0.1`; a tag marks a kit release and nothing else. The workflow docs that the skills link to (`docs/workflow/autopilot.md`, `team.md` and the notes under `docs/workflow/autopilot/`) are the project's own and do not ship.

## Layout

- `kit/` - the tree that maps to a project's root: `scripts/`, `.claude/skills/`, `.claude/rules/`, `.claude/agents/autopilot-read-only.md`, `.githooks/`, `.github/`, `docs/workflow/`, `.mcp.json` and an `autopilot.config.json` the kit's own tests read
- `autopilot-kit.json` - the manifest of what a tag ships
- `autopilot-kit.profile.json` - the description of the kit for the team creator; no install or update puts it into a project
- `autopilot.config.json` - the configuration of this repository for the form check and the tests run from its root

## Refusal codes

A `Refusal` that `readTag`, `readManifest` and `classify` of `kit/scripts/autopilot/kit/` throw carries `codes`, one machine-readable code per cause in the order of `causes`, and `code`, the first of them. A caller tells the causes apart by the code and never by the message, which is for people and may change.

| Code | Meaning | Comes from |
|---|---|---|
| `bad-source-name` | no source is named, or the name cannot be a source | `readTag` |
| `bad-tag-name` | the tag is not a tag name the kit reads | `readTag` |
| `source-unreadable` | the source does not exist or cannot be read, or a git call on it failed after the tag was listed | `readTag` |
| `tag-missing` | the source holds no such tag | `readTag` |
| `manifest-missing` | the tag holds no `autopilot-kit.json` | `readTag` |
| `manifest-invalid` | the manifest is not valid, a file is both a kit file and a seed, or it names no file | `readManifest`, `classify` |
| `kit-path-unsafe` | a path of the source is absolute, has an empty, `.` or `..` part, or lies inside the git folder | `classify` |
| `kit-file-not-regular` | a kit file or seed is a symlink, a gitlink or any mode but a regular file | `classify` |

The codes are part of the kit's interface: a code is renamed or removed only in a major release, and a new one may come in a minor release. The refusals of a project's own files, from the install and update steps, carry no code: for the files in the way of an update, `update --json` names each one with its `kind` and `blockedBy`, described under [An update run by a program](#an-update-run-by-a-program).

## Tests and form check

From the root of a clone:

```
node --test "kit/scripts/**/*.test.mjs"
node kit/scripts/check-repo-form.mjs
```

The form check reads the files git tracks: a tracked entry that is a folder on disk (a submodule) is listed as skipped, read by no content rule, and still counted in its own folder. The lock `autopilot-kit.lock.json` at the root, a file the kit writes, is not held to the length rule, and a project needs no exemption for it.

The tests are offline: fake services stand in for GitHub and the autopilot service, and every test removes the temp folders it makes. A few tests run only with an environment variable that names a live check (`AUTOPILOT_LIVE_CLAUDE=1` for a signed-in `claude`) and skip without it.

## Contributing

Read [CLAUDE.md](CLAUDE.md) for the rules of the work. A change comes with its test, on a branch of its own and through a pull request; a release is a new `v<major>`, `v<major>.<minor>` or `v<major>.<minor>.<patch>` tag.
