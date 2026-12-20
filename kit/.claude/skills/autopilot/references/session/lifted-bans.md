# Lifting a ban of the settings of a hosted session

Every session of a run's host runs with the kit's `scripts/autopilot/settings.json`, whose deny list refuses, among others, `gh api`. A deny entry wins over any permission in Claude Code, so a user who allows `gh api` in their own settings is still refused there. A project lifts that ban with an optional field of `autopilot.config.json`; without it, or with `[]`, the ban holds as before.

```json
"liftedBans": ["gh api"]
```

## What it opens

`"gh api"` is the only value the kit can lift, and it takes out exactly one deny entry, `Bash(gh api *)`. With it, an agent of an unattended session can reach the whole GitHub API: merge a pull request without the bot's Merge button, write to `main`, delete a branch or a repository, change the settings of the repository. The rules of the skill still forbid all of that, but once the ban is lifted nothing but the rules stands in the way. Every other entry of the deny list stays: the pushes that name `main`, force or delete, `gh pr merge`, `gh repo`, the gh commands that print the text of issues, pull requests and commits (`gh issue view`, `gh pr view`, any gh command with an option right after `gh` and the others of the section What is refused of `kit/docs/workflow/autopilot/host.md` in the repository the kit was installed from (`source` in `autopilot-kit.lock.json`), at the tag the lock names, which would show the text of authors outside the repository's people that `issue N` and `read` hold), the overrides of the hooks and the removals. With `gh api` lifted, a raw `gh api` read of an issue, a pull request, their comments and reviews or a commit skips that hold too, as `read` does not.

An option still goes after the subcommand: `gh api --hostname <host> user` is no longer refused, while `gh --hostname <host> api user` is, by `Bash(gh -*)`, which stays. A variable may stand in front: `GH_REPO=<repo> gh api user` is not refused either.

The kit only steps aside: it adds no permission. Auto mode and the user's own settings decide each `gh api` call; a user who wants it pre-approved adds it to their own allow list.

## Only the merged configuration lifts it

The step `host-session` reads the field from the configuration committed on `origin/main` (`git show refs/remotes/origin/main:autopilot.config.json`) before every session, never from the working file of the main folder or a local commit. So a session that edits or commits the file lifts nothing by that alone. The read sees `origin/main` as it was last fetched, so a merge that adds or removes the field counts from the next fetch of origin. Known limit: a session that moves the local ref `refs/remotes/origin/main` itself, by a `git fetch` into it or a write of the ref file, lifts the ban for the next session until the next fetch of origin puts it back, as a session that edits the kit's own `scripts/autopilot/settings.json` in the main folder already could; there, as here, only the rules of the skill stand in the way. When that read fails, or the committed file has no field or a value that does not fit, the ban holds.

Before each session `host-session` writes `.autopilot/session-settings.json`, the kit's settings with only the lifted entries taken out, and names it with `--settings`; without a lifted ban it removes that file and names the kit's own. Building it anew each time undoes any edit a session made to it, and a ban a kit update adds reaches the next session. With the field merged, the notice at the start of a hosted session names the lifted bans. The editor chat runs with the user's own settings, as before: the field changes nothing there.

## Values the check refuses

The configuration check refuses a `liftedBans` that is not a list (`liftedBans must be a list.`) and any item but `"gh api"` (`liftedBans[<i>] is not a ban the kit can lift; it can lift "gh api".`); `host-session` then ends with exit code 2 and the host starts no session. A repeated item counts once. A kit older than the tag that brought the field refuses it as `liftedBans is not a field.`, so update the kit before merging it.
