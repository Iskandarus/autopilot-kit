# The merged tasks `next` returns

Read this when an entry of `merged` carries any key but `issue`, `pr` and `pulled`, and when `next` answers `notMerged` or `removed`. A heading named here with no file is one of [SKILL.md](../../SKILL.md).

## `merged`

`merged`: pull requests the service merged on the owner's press (or found merged before, `mergedBefore`). `next` has already pulled `main` in the main folder (`pulled: false` when it could not), removed the task's worktree and branch, moved the card to Done, removed the row from the roadmap and marked the task's `in use` ledger entries `left` (`ledger: {ok, marked}`; with `ok: false` and a `reason` the ledger is as it was: note it under Open items of the journal and go on).

`cardArchived: true` says the card is archived, so it was not written and stays in its column with its Agent; the rest was done as above: tell the owner the card is archived and stayed where it was. Say it in the chat.

When the pull request did not close the issue and it is still open, the entry carries `stillOpen: true` and the `status` its card went back to instead of Done, `todo` or `blocked` when the card was in Blocked at `ready` or `ask`; the row stays and a comment on the issue names the pull request, so the rest of the task comes back as any other row. `cardUnarchived: true` on an entry with `stillOpen` says its card was archived and `next` brought it out of the archive before it moved it, since the task goes on; say it in the chat.

Once the rest is proved, tick its criteria with `edit-body`, write the evidence to a file and run `finish N --evidence-file <file>`; never set the column by hand.

`alsoClosed` lists the other issues of this repository the pull request closed whose cards `next` moved to Done with their Agent cleared, the way the task's own card moves; an issue still open, one of another repository, one with no card, an archived card and a card already in Done are left as they are. `alsoNotMoved` lists the `{issue, reason}` of those whose card did not move or whose Agent was not cleared (`issue` is null when the issues the pull request closes could not be read): the merge of the task went on, so move such a card to Done and clear its Agent by hand, and say it in the chat.

`onGitHub: true` says no press brought the entry: `next` found the issue of a roadmap row closed and the pull request of the branch of its `begin` merged on GitHub itself, and did all of the above. Say it in the chat like any other merge.

`sentBack: true` (with `sha: null`, `stillOpen: true`, `status: "todo"` and `mergedBefore: true`) says the owner sent back a task whose pull request was merged on GitHub: the issue was opened again with the owner's words on it and the `reopened` label, its card went to Todo, its row came back, and the worktree and the branch of the merged pull request were removed as a merge removes them unless `worktreeNotRemoved` names them; a Send back that failed after the issue was opened again answers the same entry when the next `next` carries it out, with `pulled` and `worktreeNotRemoved` as its first try left them; its ledger entries stay `in use`, since the task goes on, and it is in `reopened` of the same answer: begin it on a new branch, such as `<role>/<slug>-2`.

An entry with `mergedBefore: true` and `stillOpen: true` but no `pulled` is a Merge pressed on the old card of a pull request that closes an issue open again since: nothing was tidied, moved or posted, `status` names the column its card stands in, and the task is still open; say so in the chat.

Known limit: an issue that only a sidebar link or a commit message ties to the pull request is not seen when the task's own issue is already closed, since the pull request body is searched for the other issues first; move the card of such an issue to Done by hand.

## A folder or an Agent that stayed

- `worktreeNotRemoved` on a `merged` entry (`path`, `reason`): the merged task's folder is still there after `git worktree remove` and the removal of its files; the record is pruned all the same.

  A worktree outside the worktree folder is removed only by git; a folder at the task's path that holds a `.git` is removed only when it is the branch's own worktree of this project (its `.git` points back to the record of the branch) or links to an admin folder of this project that is gone or on the branch; any other such folder is left as it is, with a `reason` naming its path, and the branch is removed all the same: another repository's worktree, a record of this project whose folder now holds another repository's worktree, the worktree of another branch whose folder name collides (the `reason` names that branch), or one moved there by hand; while `AUTOPILOT_WORKTREES_ROOT` is refused nothing is removed and `reason` names the variable (`path` is null when git has no worktree of the branch or its list cannot be read).

  On an entry with `onGitHub: true` or `mergedBefore: true` the folder and the branch also stay when the worktree has uncommitted changes (or git could not list them) or the branch holds commits the merged pull request does not, with the `reason` saying which: look at that work before anything is removed, since no merge has it. Tell the owner in the chat with the path and the reason.
- `agent` on a `merged` entry (`ok: false`, `reason`): the card reached Done but its Agent field was not cleared. Clear it with `agent N none` or tell the owner.

## A merge refused, and a row removed

- `notMerged`: a Merge the service refused, with its `refusal` code and `reason`; the owner saw the reason in the bot, and the card stays in Waiting for owner. Say it in the chat. On `conflict` or `head_moved`, `push N`, which rebases the branch on `origin/main` and pushes it (a `conflict: true` from it goes through a conflict round as in step 2 of One task), and `ready` again for a new card; on any other code, wait for the owner (`merge <pr>` in the bot retries).
  - `head_moved`: the head of the pull request at the press was not the commit the card names, the one its checks passed on, so the branch has commits the checks did not see, and nothing was merged. The old card stays in the bot with its buttons, but its Merge is refused again; the new card of the next `ready` names the new head and replaces it. When `push N` refuses because `origin/<branch>` holds commits the worktree does not have, do not bring them in: they were pushed from somewhere else, so `ask N` the owner whose they are and whether they belong in the task.
- `removed`: rows whose issue is closed and whose branch of its `begin` has no pull request, an open one, or a newest one that is not merged, or one that `merged` names already for another issue or with `stillOpen`, or with no `begin`; only the row left the roadmap, and a worktree, a branch and a card stay as they are. A task merged on GitHub is in `merged` instead.
