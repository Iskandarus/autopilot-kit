# What `next` did, and what it could not do

Read this when `next` answers `ok: false`, or its answer holds `again`, `failed`, `notReached`, `stateNotKept` or `valuesLeft`. A heading named here with no file is one of [SKILL.md](../../SKILL.md).

## `next`

While the main folder is off `main`, returns `"stop": "now"` at once and carries out nothing.

In the editor chat renews the chat's lock, or, when a live host has taken the lock over, returns `"stop": "now"` at once and carries out nothing; otherwise carries out what the owner did in the bot (see What `next` returns), puts a card that no tester of this session took back from In test into Ready for test (see The testers), brings the roadmap rows in step with the board, and returns the rows: `reopened`, `todo`, `blocked`, `inFlight`, `waiting`;

the close of a merged task (its card moved to Done) marks the `in use` entries of the ledger of this project with that `task` `left` and adds `ledger: {ok, marked}` to its `merged` item; adds `releaseReady` or `releaseReadyNotRead` as `start` does.

## No rows

- `ok: false` with `reason`: GitHub refused the issues, mostly a spent GraphQL limit, or another step after the owner's events failed, so no rows came back; the owner's lists and `valuesLeft` still do: act on them, because the lists do not come again, apart from `failed` and the items of its events with `carriedOut: true`, which then carry `again: true` (below). Nothing is lost: start no new task, wait in the background, and run `next` again.

## Events and marks

- `again: true` on an item of the owner's lists (`notes`, `merged`, `notMerged`, `answered`, `skipped`, `sentBack`, `plansAgreed`, `plansDeclined`): an earlier answer of `next` already held it, and only its acknowledgement had failed. Nothing was carried out twice: act on it only if you have not yet, and leave the card where you moved it since.
- `failed`: events that were not acknowledged. One without `carriedOut` could not be carried out, and the next `next` tries it again. One with `carriedOut: true` is done and only its acknowledgement failed: act on its item in the lists now (a send back has its item in `sentBack`, or in `merged` with `sentBack: true`; only a stop and a limit have none); the next `next` acknowledges it without doing it again. Say them in the chat when they repeat. One with `id: null`, `kind: "merge"` and `onGitHub: true` (`issue`, `pr` when it is known, `reason`) is no event: the task was merged on GitHub and a step of ending it failed; its row stays, and the next `next` does it again, so do nothing of it by hand.
- `notReached`: events (`id`, `kind`, `issue`) left as they are, neither carried out nor acknowledged, because the waits for locks had used up their 4 minutes of the step, or because the state file could not be read (`stateNotKept` then says so), so it is not known what was carried out before; a stop is carried out all the same. Run `next` again before you start a task.
- `stateNotKept`: the last event seen, what was carried out or the warning of low limits could not be recorded, or the state file could not be read; everything else in the answer holds, so act on it (see A mark that was not kept). An item of this answer can then come once more without `again`.
- `valuesLeft`: card values a cut abandoned on disk, still there after `next` tried them again (see The board).
