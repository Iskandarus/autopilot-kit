# The rules, one by one

## UX-01

Design the transitions between states, not a screen.

Why: a person never sees a screen alone. They see it arrive, change under their hand and leave, and most confusion happens in between: a press that shows nothing, a list that empties before the new one comes, a dialog that closes and leaves no trace of what it did.

Bad: a person presses "Save" on a slow connection. The button stays as it was and nothing else changes for four seconds, so they press it again and get two records.

Check: list the states of the view and every way from one to another: the person's actions, the answers of the server, the passing of time and leaving the view. Go through each one and watch the moment of the change: something answers the press at once, the same action cannot start twice, and the end says whether it worked.

## UX-02

Every view has the states none, one, many, loading and error.

Why: a view is built with a few tidy sample items, and people meet it empty on their first day, with a thousand items a year later, and with no network on the train. A state nobody designed shows as a blank area, a broken layout or an endless spinner.

Bad: a new user opens "Projects" and sees a table header over nothing, with no word that there are no projects yet and no way to make the first one.

Check: bring up each of the five in the running app: no items, exactly one, far more than fit (with the longest name the data allows), a slow answer and a failed one. Each says what is going on and what can be done next. "One" also covers the singular of a counter text ("1 files" is a fail) and "none" covers an empty result of a search or filter, which differs from having no data at all.

## UX-03

What a person looks at or is about to press does not move without their action.

Why: a person aims before they press. Content that moves in that half second makes them press something else, sometimes something they cannot take back, and text that jumps loses their place.

Bad: a person reaches for "Cancel" on an order. A delivery banner loads above the list, the rows move down, and the press lands on "Delete" of the row above.

Check: note the position of the thing a person looks at or would press, then let everything that happens by itself happen: late data, images, banners, a refresh, a live update, a validation message. Measure the position again: it is the same. A move that the person's own press caused is expected (a section they open), as long as the thing they pressed stays under the pointer.

## UX-04

One main action.

Why: when several things look equally important, a person has to read all of them to find the next step, and picks the wrong one.

Bad: a form ends with "Save", "Save and close", "Save as draft" and "Publish", all four as filled buttons of the same colour.

Check: in each state of the view, find the elements styled as the main action: there is at most one, it is the step the main scenario takes next, and a destructive action is never it. A dialog counts as a view of its own.

## UX-05

Errors say what happened and what to do.

Why: an error is the moment a person cannot go on by habit. A code or "Something went wrong" leaves them to guess whether their work is saved and whether trying again helps.

Bad: a payment form answers "Error 422" above the page, and the field with the mistake, the expiry date, looks like all the others.

Check: cause each failure the view can meet: no network, a server error, a refused input, no permission, something already deleted. Read the text as a person who never saw the code: it says in their words what did not happen, and what they can do now (try again, fix this field, sign in). It stays until they have read it, stands next to the thing it is about, and shows no stack trace, status code alone or internal name.

## UX-06

There is an undo.

Why: people press the wrong thing, and a confirmation they see every day is pressed without reading. A way back after the action protects them where a question before it does not.

Bad: a person selects a folder instead of one file and presses "Delete". "Are you sure?" looks as it always does, they press "Yes", and 300 files are gone.

Check: for every action that removes, overwrites, moves, sends or changes many things, do it and take it back: the data is as before, with its order, links and selection. What truly cannot be taken back (a sent message, a payment, a purge) says so before it happens and asks for a confirmation that names what will be lost.

## UX-07

Entered data is never lost.

Why: what a person typed exists nowhere else. Losing it once costs their time, and they stop trusting the app with anything long.

Bad: a person writes a long comment, the session has expired, the press on "Send" opens the sign-in page, and after signing in the field is empty.

Check: fill the view with text and choices, then in turn: submit into a failure, go back and return, switch to another view or tab and return, let the session expire, reload or restart the app, change the size of the view. The input is still there. A view that cannot keep it over leaving, a reload or a restart asks before the person leaves, and that passes too; losing it with no question fails. Where keeping a field would be wrong (a password, a card number), only that field is empty and the rest stays.
