# Questions, answers and corrections

Read this when `ask` or `answered` refuses or prints `"retry":true`, when a note of the owner arrives, and when the owner answers a question in the chat. A heading named here with no file is one of [SKILL.md](../../SKILL.md).

## `ask N "<question>" "<option>"... --ru-question "<question in Russian>" --ru-option "<option in Russian>" ... [--ru-title "<title in Russian>"]`

The English question on the issue and the Russian question in the bot with the options as buttons: one `--ru-option` per English option, in the same order, the first ending with the Russian recommended suffix of `scripts/autopilot/strings.ru.json` as the English one ends with `(recommended)`, or the step refuses and posts nothing.

An option, a question or a title longer than the service takes is refused before anything is posted, naming which one, its length and the limit.

It also refuses and posts nothing when the question holds at least three of an entry's words of four letters or more, and at least a third of them, listing such entries of any decisions file or archive in `decisions`; call it again with `--decisions-read` only when none of them answers it.

Once the service takes it, the card goes to Waiting for owner, which is checked: when the card does not move the answer is `"ok":false` with `"retry":true`, and a repeated call only moves the card, with no second question in the bot; a mark of the post that could not be cleared after the move answers `"retry":true` the same way; a state file that could not be written before the post answers `"retry":true` too, with nothing sent to the bot.

## `ask --new "<title>" "<question>" "<option>"...` with the same flags

A question to the owner that belongs to no task: makes an issue with that title, with no roadmap row, and goes on as `ask N` on it, so the answer comes back through `next` in whichever session runs then. Every refusal of `ask N` but that of the service comes before the issue is made, and every answer after it carries `issue`.

A repeat with the same title and question, whatever its options, uses the open issue it already has: it finishes what was cut, or answers `already: true` when the owner has the question. Another title makes it another question. `ok: false` with no `retry` after the issue was found names what to do with that issue or, when the service refused what was sent, what to fix: call `ask --new` again with the same title and question then, which uses that issue.

Such a question is not part of the shift and does not hold the session. Once it is answered, do what the answer says and close the issue with a comment that says what was done.

## `answered N "<the owner's words>"`

Closes the open question of issue N with the answer the owner gave in this chat, as `next` does with one from the bot, also when another session asked it: puts the words on the issue, moves the card to Todo only when it stands in Waiting for owner, and answers one item as in `answered` of `next` (see What `next` returns). When the owner chose one of the options, give that option word for word as the question holds it in English; give any other words as the owner wrote them.

`ok: false` with `retry: true` says it is not recorded yet: call it again with the same words, and nothing is posted twice.

A refusal because the issue has no open question carries `lastAnswer: {question, answer, at}` when an answer of the chat closed one before: when that is the same word of the owner, a repeated call found it recorded and nothing is left to do.

## A question of a task

When the task needs a decision or a secret, or `round` refused: commit what is done and send it with `push N`, then `ask N "<what is done, what blocks, your recommendation>" "<option>" ...` with up to four options under 60 characters each, written as if the owner had forgotten the task: the background of the task, the source of the conflict, the essence of the decision and each option with the result of choosing it, the recommended one first and ending with `(recommended)`, no internal name left unexplained (see Questions for the owner in references/quality.md).

Do not wait for the answer; the row comes back as to do once the owner answers.

A wait for an action only the owner can take (trust a folder, sign in, give a code, take a token from BotFather) is such a question too: `ask N` with an option that says the action is done, so the card stands in Waiting for owner and the bot shows it. Blocked is only for a wait on another issue, named with `depend`, or on another project; a card in Blocked sends the owner nothing.

When `ask` prints `"retry":true`, the question is on the issue, but it did not reach the bot or its card did not move: call the same `ask` again later, which repeats neither the comment nor the question.

Without `retry` and with `the service refused what was sent`, the same call is refused again until its cause is fixed. When the reason names a field, change that text and keep the English question and the title of `--new`: another English question is another comment, and after `--new` another question or title is another issue, so then close the first one. When it names the token or the address (401, 404), fix that and call the same `ask` again.

Write the question and the options in English for the issue and in Russian for the bot (`--ru-question`, `--ru-option`, `--ru-title`); the Russian text is passed at run time and never committed.

## Corrections

The owner corrects the work in two ways: a message in this chat, which reaches you between steps, or a message to the bot, which `next` returns in `notes`. A note that starts with `#N` is about that task, and `next` has already posted it on the issue as the owner's note:

- If the agent working on the task now would do the wrong thing without it, stop that agent and start it again with the note; otherwise give the note to the task's next agent.

A note without a task number is about how you run the work: follow it from now on, and say in the chat in one line what you changed. When the owner asks to change a limit threshold, run `limit [5h|7d] <percent>` or `limit [5h|7d] reset`. In the bot the owner does it with `/limit 7d 70`, `/limit 30` or the buttons of `/limit`, which also shows what is left of each window and when it resets.

A message in this chat that answers an open question, one you asked or one `start` listed in `openQuestions`, is an answer and no correction: run `answered N "<the owner's words>"` before you act on it, or the question stays open for the next session. Its buttons stay in the bot, so the owner can still press one: `next` then reports that press with `before`. A press does not say which question it answers: once you have asked a new question on the same issue, typed words, or an option both questions have, count for the new one, so do not repeat an option of the old question in the new one.

`answered` is only for the open question of the issue. When the owner changes their mind in this chat about a question the chat has answered already, put the words on the issue with `comment N` and follow them: `answered` would close the open question of that issue with them, or refuse when there is none.
