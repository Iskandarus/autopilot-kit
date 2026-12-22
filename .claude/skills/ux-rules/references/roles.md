# The part of each role

Read your own section only. The rules are in `.claude/skills/ux-rules/SKILL.md`, the reasons and checks in `.claude/skills/ux-rules/references/rules.md`, the ways to check a platform in `.claude/skills/ux-rules/references/platforms/` or, for another platform, in the project's platform file.

## Test designer

Turn the rules into cases of the task, with observable values.

- Read the profile and the learned rules of the project first.
- For each view the task changes, list its states (none, one, many, loading, error, and its own) and the transitions between them: actions, server answers, time, leaving and returning.
- A case names the state it starts in, the event and what is seen: the text, the element that stays where it was, the input that is still filled. "Handles errors well" is not a case.
- Give a case to every state the task adds or changes, to each action that needs an undo, and to each place a person types: a failed submit and a return to the view.
- A rule the task cannot touch needs no case. A rule that only the running app can show is written as a check with its steps.

## Author

Build the states and the transitions, not only the screen with data.

- Read the profile (`docs/ux/profile.md`) and the rules the project learned, whose IDs start with `UX-P` (`docs/ux/rules.md`), or the files its configuration names instead. Those rules hold beside `UX-01` to `UX-07`.
- Before the code, write down the states of each view you change and what leads from one to another.
- Draw all of none, one, many, loading and error. A shared component that does this already is the first choice.
- Keep room for what arrives late, so nothing moves: a placeholder of the final size, a fixed place for a message, new items added where the person is not looking or announced with a button that shows them.
- While an action runs, show it at once and refuse a second start.
- Give the view one main action. Write each error text to say what happened and what to do, where the project keeps its texts.
- Keep what was typed through every failure and every way out and back; a view that cannot keep it over leaving, a reload or a restart asks before the person leaves. Make each removing or overwriting action undoable; what cannot be taken back (a sent message, a payment, a purge) asks for a confirmation that names what is lost.
- Then bring up each state in the running app, not only in a test, and look at it.

## Reviewer

Read the diff for the states and transitions it leaves out. You find these by what is absent.

- Read the profile (`docs/ux/profile.md`) and the rules the project learned, whose IDs start with `UX-P` (`docs/ux/rules.md`), or the files its configuration names instead. Those rules hold beside `UX-01` to `UX-07`.
- Each place data is loaded: is there a branch for loading, for the failure and for an empty result, or does it assume items?
- Each action that waits: what shows meanwhile, can it start twice, what happens when it fails halfway?
- Each element that appears after the first draw: what does it push?
- Each caught error: does a text reach the person, or only a log? Does the text say what to do?
- Each place a person types: what clears the value (a re-render, a reload of data, leaving the view, a failed submit that resets the form)? A view that asks before the person leaves passes.
- Each delete, overwrite or bulk change: how is it taken back? What cannot be taken back (a sent message, a payment, a purge) asks for a confirmation that names what is lost.
- How many controls of each view are styled as the main one?

Name the rule ID, the file and line, and the steps that would show the fault. A rule the diff does not let you judge is `not checked` with the reason.

## QA

Check the running app rule by rule, on the platforms of the profile.

- Start from the 3 main scenarios of the profile, through the views the task changes.
- Use the platform file for how to bring up each state, delay or fail a request, measure that nothing moved, undo and keep typed data.
- Go through `UX-01` to `UX-07` and then each learned rule of the project. For each give `pass`, `fail` or `not checked`.
- `pass` means you saw it happen: name the view and what you did. `fail` carries the steps, what you expected and what you saw, with a picture when it helps. `not checked` carries the reason, such as no way to fail this request on this device. An empty reason is no report.
- Reading the code is not a check of the running app. Change no code.
