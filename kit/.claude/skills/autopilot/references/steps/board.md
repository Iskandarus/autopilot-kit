# The card and its fields

Read this when a step answers `agent` or `testOn` with `ok: false`, when a card did not move or the board is not readable, when `start` or `next` prints `valuesLeft`, and when the session has no `roadmap` tools. A heading named here with no file is one of [SKILL.md](../../SKILL.md).

## The columns Backlog and Ready for test

- Backlog: Planned but not scheduled; the loop takes the first startable Backlog row only when no Todo or reopened row can start (see `backlog` in What `next` returns); `on-hold` or an open blocker keeps it out.
- Ready for test: Waits for a tester, with what is left in `Test on` and Agent empty; `status N readytest` puts it there after the Lead review, `test-done` and `next` bring it back with what is left. The deployed service must accept the status first.

Every step that moves a card also sets the status of the task's roadmap row in the service, so the bot's `/roadmap` shows the board's columns. The roadmap itself (its order, a new row, a row moved) is read and changed with the `roadmap` MCP server of `.mcp.json`; a task never edits a file for it.

A hosted session has no `roadmap` server when the project's `.mcp.json` is missing, broken or does not name it; the session then has no MCP server at all. The Lead goes on with the run: `next`, `unplaced`, `place N` for a new row, `begin`, `status N` and every other step ask the service themselves. Only an existing row cannot be moved. The Lead leaves it where it is, notes the row and the place it should have under Open items of the journal and tells the owner in the chat, with the way back: a `roadmap` entry in `.mcp.json` gives the next session the server again. It looks for no other way to the roadmap, neither a server of the user's settings nor a request of its own to the service.

## `agent N <option|none>`

Sets the card's Agent field to that option (a role of the `project` block or an agent of `agents` in `autopilot.config.json`) or clears it; an option the field lacks is refused and nothing changes. Run it when a `test-designer` or a `fixer` starts on the task and when the author role takes the task back.

## Agent

The card also has the single select field Agent, which names who works on the task: a role of `roles`, then each agent of `agents` (the reviewer and the owner are left out because their columns say it). `begin` sets it to the role of the branch prefix when that is a role of `roles`, and leaves it unchanged for any other prefix.

The Lead sets it with `agent N <option|none>` when a `test-designer` or a `fixer` starts and when the author role takes the task back; an option the field lacks is refused and changes nothing. The testers' steps keep it themselves: empty in Ready for test, the agent of the group with one tester on the card, the agent for both groups with two, the author's role again when the last pass sends the card to In review, and empty after `reopen`.

It stays through In review, Waiting for owner and Blocked, and is cleared when `next` moves a merged card to Done or `status N cancelled` moves it to Cancelled.

The field and the item are found by name at run time; `start` adds the field with its options when the board has none and adds an option the existing field lacks, and a step that cannot set it says so in its JSON (`agent` with `ok: false` and a reason) and still does its main work.

Keep the Agent field of the card (see The board) in step with who works: `begin` sets the author's role; run `agent N test-designer` when the `test-designer` starts, `agent N fixer` when a `fixer` starts a round, and `agent N <role>` when the author role takes the task back. The testers' steps set it from Ready for test to In review; in review and with the owner the field stays as it is; a merge and `status N cancelled` clear it.

## `Test on`

The single select field `Test on`, with `Desktop`, `Mobile` and `Both`, says what is still left to check; empty means nothing is left. It is found by name, `start` adds it when the configuration names testers (a project without testers has no such field), and `test-on N` sets, clears and reads it. A step that cannot set it says so in its JSON (`testOn` with `ok: false` and a reason) and still moves the card. A new field does not show on the board's view by itself: the owner turns it on in the view's Fields menu.

## REST or GraphQL

A step reads and writes the card of its issue through the REST API of Projects whenever GitHub shows it there and it is not archived: the column it leaves, Status, Agent and Test on, one `PATCH` per field. Those calls spend the `core` limit of the account, not the GraphQL one, so `begin`, `status`, `agent`, `test-on`, `push`, `ready`, `ask`, `answered`, `test-take`, `test-done`, `reopen` and the moves `next` carries out still move the card while GitHub refuses every GraphQL call.

A card REST does not show (not on the board, archived, a project REST does not serve) is read once by GraphQL and written with `gh project` as before, and `ask --new`, `place`, `unplaced`, `settled`, `start` and the reads of `next` still need GraphQL.

A Merge press reads its pull request (branch and head) and the state of the issue its event names through REST, so it ends a task whose issue is closed while GraphQL is refused; it asks GraphQL which issues the pull request closes only when that issue is still open or the event names none, and a refused read leaves the event, the folders, the card and the row for the next `next`.

`test-take` reads the roadmap, keeps the rows in Ready for test and In test and reads the card of each through REST (the column on the card decides, one read of Status, Agent and Test on), and `test-done` and `reopen` read their card the same way; a card REST does not show is read by GraphQL, and when that is refused too the step answers `The board is not readable: ...` and changes nothing. With no service or no roadmap `test-take` reads the whole board by GraphQL.

A refused write of Agent or Test on answers with GitHub's own line in its `reason`; a refused Status prints that line as a warning (`Project status "..." not set: ...`) and is not in the answer. A repeat of the step moves the card.

## Adding an option

Adding an option rewrites the field, which drops the value of every card. `start` saves the values in `.autopilot/field-values-<field>.json` first, puts them back in batches, and removes the file only when a read shows each card holding an option the field has now. Run it while no agent moves cards: a new value is kept only when the read after the rewrite sees it, so a card moved just before the rewrite or during the restore comes back with its older value.

When `start` or `next` prints `valuesLeft: [{field, left, file}]`, the API cut it: go on, with no second `start`, because every `next` tries the restore again and removes the file, and a `begin` stays allowed, since a restore touches only cards that lost their value. Until then `next` reads the statuses from the roadmap rows' copies.

Never delete that file. A card the API always refuses stays in the file with the API's reason: set it by hand or take it off the board, and the next read takes it out.

A cut in Status also leaves the Agent options and `Test on` for the next session's `start`.
