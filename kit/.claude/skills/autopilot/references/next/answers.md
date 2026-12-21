# The answers and the send backs `next` returns

Read this when an entry of `answered` or `sentBack` carries a key its bullet in the skill does not explain, or when the two words of the owner differ. A heading named here with no file is one of [SKILL.md](../../SKILL.md).

## `answered`

`answered`: the owner's answers to questions, each with its `issue`, the `answer`, the `question` it answers with its `options`, `noTask: true` for a question of `ask --new` (do what the answer says, then close its issue), and `decide`; only the first 200 characters of the question come, or none, when the state file does not hold it, and no question or options when the owner pressed an option of an older question of the issue, whose newer one then stays open, unless the chat has answered it.

`mergesResumed: true` says the owner pressed Resume on the question of a pause of merges by the session after a red main: the pause is lifted, so `ready` may answer `merge: "session"` again (see `baseline` in [gates.md](../steps/gates.md)).

`before: "<words>"` says the owner had answered in the chat with those words while the buttons were still in the bot: the answer is on the issue and the card was left where it stands. With `question` both are answers to that question: when they differ, follow the newer word, this one, and decide what it changes in the work begun since; with `crossed: true` as well the bot had this answer before `answered` recorded the one of the chat, so it may be the older word: when the two differ, `ask N` which of them holds.

`before` without `question` says the press may belong to an older question of the issue: the answer of the chat holds, and you read the comments of the issue to see which question the press was for.

`issueClosed: true` says the issue was closed already, so the answer is on it and its card was not moved: begin nothing for it; a task merged on GitHub is in `merged` of the same answer, in `failed` when ending it failed, or in a later answer when a stop waits or no rows came back.

Before anything else, decide for each whether the answer holds beyond its task (a rule of the design, the tests, the workflow or the machine); one that does goes into the decisions files at once with `decide "<one short line>" --for <roles it concerns>`.

## `skipped` and `sentBack`

- `skipped`: cards the owner left for later; the bot closed them, and nothing changes on the board or the issue.
- `sentBack`: the send backs the owner pressed, each `{issue, pr}`, with `cardUnarchived: true` when its card was brought out of the archive; present only when there is one. An entry without `closedBy` is of a task that is not in `merged`, and the task is in `reopened` of the same answer. `closedBy: <n>` says another pull request than `pr` closed the issue before the send back was carried out: the issue stays closed, the owner's words and a line naming that pull request are on it, and its card, label and row were not touched, so that merge ends the task as any other: the task is not in `reopened`, and the entry of that pull request is in `merged` of the same or a later answer. Tell the owner the send back came after the task was merged.

## How `next` carries them out

Send back and an answer are carried out by `next` itself: the owner's text goes on the issue, and the card goes to Todo (with the `reopened` label for a send back), so the task comes back in `reopened` or `todo`. A send back on a closed issue posts the words and opens the issue again first, unless another pull request than the one it names closed it (then the issue stays closed, see `closedBy` above), and on that reopen a task whose row the roadmap no longer holds gets one at the top, with the status `todo` and the reason `Sent back by the owner.`; when its pull request was merged, the task is also in `merged` with `sentBack: true`.

The owner's words go on the issue before its card or what closed it is read, and before its issue, label, card, row or folders are written.

A card that is archived is brought out of the archive first, since the press says the task goes on, and its entry in `sentBack`, `answered` or `merged` carries `cardUnarchived: true`; when GitHub refuses that, the event is in `failed` with a reason that says the card is archived and was not brought back, the words stay on the issue once, and the next `next` tries again; when the card was brought back but its move then failed, the retry moves it and reports no `cardUnarchived`, since the card is no longer archived.

Other steps, such as `status` and `begin`, still refuse an archived card.

Known limit: what closed the issue of a send back is read by GraphQL, so while that limit is spent a send back that names a pull request, on a closed issue, waits in `failed` for up to an hour, its words already on the issue, and the first `next` after the limit resets carries it out.
